import { TransactionAnalyzer } from '../src/core/transactionAnalyzer.ts';
import { BuiltInInvariants } from '../src/core/invariantEngine.ts';
import { EvmRpcForkAdapter } from '../src/core/evmRpcForkAdapter.ts';
import { ResilientRpcManager } from '../src/providers/resilientRpcManager.ts';
import { IncidentNotifier } from '../src/alerts/incidentNotifier.ts';
import { resolveChainRpcUrls } from '../api/_security.ts';
import { listMonitors, saveAlert, saveScan } from './store.ts';
import type { SupportedChain } from '../src/types/index.ts';

interface RpcBlockTx {
  hash?: string;
  from?: string;
  to?: string | null;
  input?: string;
  value?: string;
}

interface RpcBlock {
  number?: string;
  transactions?: Array<RpcBlockTx | string>;
}

export interface WatcherCycleResult {
  monitorsChecked: number;
  transactionsAnalyzed: number;
  alertsTriggered: number;
}

export interface WatcherOptions {
  intervalMs?: number;
  fetchImpl?: typeof fetch;
  notifier?: IncidentNotifier;
  resolveRpcUrls?: (chain: SupportedChain) => string[];
}

const lastSeenBlocks = new Map<string, string>();

export function resetWatcherState(): void {
  lastSeenBlocks.clear();
}

export function createNotifierFromEnv(fetchImpl?: typeof fetch): IncidentNotifier {
  return new IncidentNotifier({
    discordWebhookUrl: process.env.DISCORD_WEBHOOK_URL,
    slackWebhookUrl: process.env.SLACK_WEBHOOK_URL,
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
    telegramChatId: process.env.TELEGRAM_CHAT_ID,
    pagerDutyRoutingKey: process.env.PAGERDUTY_ROUTING_KEY,
    fetchImpl,
  });
}

/**
 * Runs a single polling cycle over all enabled contract monitors that have
 * RPC endpoints configured for their chain. Safe to call directly in tests.
 */
export async function runWatcherCycle(options: WatcherOptions = {}): Promise<WatcherCycleResult> {
  const resolveUrls = options.resolveRpcUrls ?? resolveChainRpcUrls;
  const notifier = options.notifier ?? createNotifierFromEnv(options.fetchImpl);
  const monitors = listMonitors().filter((m) => m.enabled && m.chain !== 'solana');

  let monitorsChecked = 0;
  let transactionsAnalyzed = 0;
  let alertsTriggered = 0;

  // Group enabled monitors by chain to share one eth_getBlockByNumber call per chain
  const byChain = new Map<SupportedChain, typeof monitors>();
  for (const mon of monitors) {
    const group = byChain.get(mon.chain) ?? [];
    group.push(mon);
    byChain.set(mon.chain, group);
  }

  for (const [chain, chainMonitors] of byChain.entries()) {
    const urls = resolveUrls(chain);
    if (urls.length === 0) continue;

    monitorsChecked += chainMonitors.length;
    const rpcManager = new ResilientRpcManager({ urls, fetchImpl: options.fetchImpl });

    let block: RpcBlock | null = null;
    try {
      const resp = await rpcManager.request<RpcBlock | null>('eth_getBlockByNumber', ['latest', true]);
      block = resp.result;
    } catch {
      continue;
    }

    if (!block?.number || lastSeenBlocks.get(chain) === block.number) {
      continue;
    }
    lastSeenBlocks.set(chain, block.number);

    const txs = Array.isArray(block.transactions) ? block.transactions : [];
    const monitorMap = new Map(chainMonitors.map((m) => [m.address.toLowerCase(), m]));

    for (const tx of txs) {
      if (typeof tx !== 'object' || tx === null || !tx.to) continue;
      const monitor = monitorMap.get(tx.to.toLowerCase());
      if (!monitor) continue;

      transactionsAnalyzed += 1;
      const forkAdapter = new EvmRpcForkAdapter({ rpcManager, fetchImpl: options.fetchImpl });
      const analyzer = new TransactionAnalyzer({
        forkAdapter,
        invariants: [BuiltInInvariants.maxBalanceDrainPercentage(monitor.address, monitor.maxDrainPercentPerBlock)],
      });

      const report = await analyzer.analyze({
        chain,
        txHash: tx.hash,
        from: tx.from ?? '0x0000000000000000000000000000000000000000',
        to: monitor.address,
        data: tx.input ?? '0x',
        valueWei: tx.value ? BigInt(tx.value) : 0n,
      }, { blockTag: block.number });

      const stored = saveScan(report);

      if (report.riskTier >= 2) {
        alertsTriggered += 1;
        const severity = report.riskTier === 3 ? 'critical' : 'high';
        const title = `Tier-${report.riskTier} Alert on ${monitor.name} (${chain})`;
        const delivery = await notifier.notifyAll({
          severity,
          title,
          summary: report.explanation,
          chain,
          riskScore: report.riskScore,
          riskTier: report.riskTier,
          targetContract: monitor.address,
          bundleHash: report.mitigation.bundleHash,
          flags: report.flags.map((f) => f.message),
          timestamp: new Date().toISOString(),
        });

        saveAlert({
          severity,
          title,
          summary: report.explanation,
          chain,
          targetContract: monitor.address,
          riskScore: report.riskScore,
          riskTier: report.riskTier,
          scanId: stored.id,
          bundleHash: report.mitigation.bundleHash,
          channels: delivery.filter((d) => d.delivered).map((d) => d.channel),
        });
      }
    }
  }

  return { monitorsChecked, transactionsAnalyzed, alertsTriggered };
}

export function startBackgroundWatcher(options: WatcherOptions = {}): () => void {
  const intervalMs = Math.max(2_000, options.intervalMs ?? (Number(process.env.GUARDIANX_WATCHER_INTERVAL_MS) || 12_000));
  let running = true;
  let inFlight = false;

  const tick = async () => {
    if (!running || inFlight) return;
    inFlight = true;
    try {
      await runWatcherCycle(options);
    } catch {
      // Keep daemon alive across transient errors
    } finally {
      inFlight = false;
    }
  };

  const timer = setInterval(() => {
    void tick();
  }, intervalMs);
  timer.unref?.();

  return () => {
    running = false;
    clearInterval(timer);
  };
}
