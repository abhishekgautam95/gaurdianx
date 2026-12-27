import { TransactionAnalyzer } from '../core/transactionAnalyzer.ts';
import { MockAttackEngine } from '../core/mockAttackEngine.ts';
import { EvmRpcForkAdapter } from '../core/evmRpcForkAdapter.ts';
import { BuiltInInvariants } from '../core/invariantEngine.ts';
import { ResilientRpcManager } from '../providers/resilientRpcManager.ts';
import type { ReplayScenarioId, SupportedChain } from '../types/index.ts';

function printUsage(): void {
  console.log(`GuardianX v2.2 CLI

Usage:
  guardianx init                     Print starter guardianx.config.ts template
  guardianx simulate [options]       Replay exploit scenarios and output PoE summary
    --scenario <id>                  euler-2023 | curve-2023 | eip1967-hijack-2024
    --target <address>               Optional target contract label
  guardianx listen [options]         Monitor blocks/transactions via ResilientRpcManager
    --rpc <url>                      Primary RPC URL (defaults to ETH_RPC_URL)
    --fallback-rpc <url>             Optional comma-separated fallback RPC URLs
    --chain <name>                   ethereum | arbitrum | base | optimism | avalanche | polygon
    --target <address>               Protected contract address (max 15% drain invariant)
    --interval-ms <ms>               Poll interval in ms (default: 4000)
    --max-cycles <n>                 Stop after n polling cycles (useful for CI/smoke tests)
`);
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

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

async function runListener(args: string[]): Promise<void> {
  const primaryRpc = getArg(args, '--rpc') ?? process.env.ETH_RPC_URL;
  if (!primaryRpc) {
    console.error('Missing RPC endpoint. Pass --rpc <url> or set ETH_RPC_URL.');
    process.exitCode = 1;
    return;
  }

  const fallbackArg = getArg(args, '--fallback-rpc') ?? process.env.ETH_FALLBACK_RPC_URLS ?? '';
  const urls = [
    primaryRpc,
    ...fallbackArg.split(',').map((u) => u.trim()).filter(Boolean),
  ];

  const chain = (getArg(args, '--chain') ?? 'ethereum') as SupportedChain;
  const target = getArg(args, '--target');
  const intervalMs = Math.max(500, Number(getArg(args, '--interval-ms')) || 4000);
  const maxCyclesRaw = getArg(args, '--max-cycles');
  const maxCycles = maxCyclesRaw ? Math.max(1, Number(maxCyclesRaw)) : Infinity;

  const rpcManager = new ResilientRpcManager({ urls });
  const forkAdapter = new EvmRpcForkAdapter({ rpcUrl: primaryRpc });
  const invariants = target ? [BuiltInInvariants.maxBalanceDrainPercentage(target, 15)] : [];
  const analyzer = new TransactionAnalyzer({ forkAdapter, invariants });

  let running = true;
  let lastSeenBlock = '';
  let cycles = 0;

  const stop = () => {
    running = false;
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  console.log(`GuardianX listener started on ${chain} (${urls.length} RPC endpoint${urls.length === 1 ? '' : 's'}).`);

  while (running && cycles < maxCycles) {
    cycles += 1;
    try {
      const { result: block } = await rpcManager.request<RpcBlock | null>('eth_getBlockByNumber', ['latest', true]);
      if (block?.number && block.number !== lastSeenBlock) {
        lastSeenBlock = block.number;
        const txs = Array.isArray(block.transactions) ? block.transactions : [];
        const relevant = txs.filter((tx): tx is RpcBlockTx => (
          typeof tx === 'object'
          && tx !== null
          && Boolean(tx.to)
          && (!target || tx.to?.toLowerCase() === target.toLowerCase())
        ));

        for (const tx of relevant) {
          if (tx.hash) {
            rpcManager.enqueueMempoolTx(tx.hash);
          }
          const report = await analyzer.analyze({
            chain,
            txHash: tx.hash,
            from: tx.from ?? '0x0000000000000000000000000000000000000000',
            to: tx.to ?? '0x0000000000000000000000000000000000000000',
            data: tx.input ?? '0x',
            valueWei: tx.value ? BigInt(tx.value) : 0n,
          }, { blockTag: block.number });

          if (report.riskTier >= 2) {
            console.log(JSON.stringify({
              block: block.number,
              txHash: tx.hash,
              riskScore: report.riskScore,
              riskTier: report.riskTier,
              verdict: report.verdict,
              bundleHash: report.mitigation.bundleHash,
            }));
          }
        }
      }
    } catch (err) {
      console.error(`Cycle ${cycles} RPC error:`, err instanceof Error ? err.message : String(err));
    }

    if (running && cycles < maxCycles) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  const stats = rpcManager.getBufferStats();
  console.log(`GuardianX listener stopped after ${cycles} cycle(s) (queued=${stats.queued}, dropped=${stats.dropped}).`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || command === '--help' || command === '-h') {
    printUsage();
    return;
  }

  if (command === 'init') {
    console.log(`// guardianx.config.ts
import { defineGuardianXConfig, BuiltInInvariants } from './src/index.ts';

export default defineGuardianXConfig({
  network: {
    chain: 'ethereum',
    rpcUrl: process.env.ETH_RPC_URL ?? 'https://eth.llamarpc.com',
    privateRelayUrl: 'https://relay.flashbots.net',
  },
  contracts: [
    {
      name: 'CoreLiquidityVault',
      address: '0x1111111111111111111111111111111111111111',
      maxDrainPercentPerBlock: 15,
    },
  ],
  invariants: [
    BuiltInInvariants.maxBalanceDrainPercentage('0x1111111111111111111111111111111111111111', 15),
  ],
});`);
    return;
  }

  if (command === 'simulate') {
    const scenario = (getArg(args, '--scenario') ?? 'euler-2023') as ReplayScenarioId;
    const analyzer = new TransactionAnalyzer();
    const mockEngine = new MockAttackEngine();

    const validIds = mockEngine.listBenchmarks().map((b) => b.id);
    if (!validIds.includes(scenario)) {
      console.error(`Unknown scenario "${scenario}". Valid options: ${validIds.join(', ')}`);
      process.exitCode = 1;
      return;
    }

    const report = await analyzer.replayExploit(scenario);
    console.log(JSON.stringify({
      scenario,
      verdict: report.verdict,
      riskScore: report.riskScore,
      riskTier: report.riskTier,
      targetContract: getArg(args, '--target') ?? report.targetContract,
      violatedInvariants: report.simulation.violatedInvariants.map((v) => v.invariantId),
      poeFileName: report.simulation.proofOfExploit?.fileName ?? null,
      bundleHash: report.mitigation.bundleHash,
      builders: report.mitigation.relayTelemetry.map((r) => `${r.builder}:${r.status}`),
    }, null, 2));
    return;
  }

  if (command === 'listen') {
    await runListener(args);
    return;
  }

  console.error(`Unknown command: ${command}`);
  printUsage();
  process.exitCode = 1;
}

main().catch((err) => {
  console.error('GuardianX CLI error:', err);
  process.exitCode = 1;
});
