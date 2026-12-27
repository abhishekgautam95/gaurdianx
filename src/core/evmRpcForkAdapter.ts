import type {
  AccountStateSnapshot,
  ChainStateSnapshot,
  TransactionCandidate,
} from '../types/index.ts';

interface PrestateAccountDiff {
  balance?: string;
  storage?: Record<string, string>;
}

interface PrestateDiffResult {
  pre: Record<string, PrestateAccountDiff>;
  post: Record<string, PrestateAccountDiff>;
}

function parseHexBigInt(hex?: string): bigint {
  if (!hex || hex === '0x') return 0n;
  return BigInt(hex);
}

function mapAccounts(raw: Record<string, PrestateAccountDiff>): Record<string, AccountStateSnapshot> {
  const mapped: Record<string, AccountStateSnapshot> = {};
  for (const [address, diff] of Object.entries(raw || {})) {
    mapped[address] = {
      balanceWei: parseHexBigInt(diff.balance),
      storage: diff.storage ? { ...diff.storage } : undefined,
    };
  }
  return mapped;
}

export interface EvmRpcForkAdapterOptions {
  rpcUrl: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Live JSON-RPC adapter using `debug_traceCall` with `prestateTracer` (diffMode: true)
 * to extract exact pre/post balances and storage slots without spinning up a full node.
 */
export class EvmRpcForkAdapter {
  private readonly rpcUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: EvmRpcForkAdapterOptions) {
    this.rpcUrl = options.rpcUrl;
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async traceTransactionDiff(
    tx: TransactionCandidate,
    blockTag: string | number = 'latest'
  ): Promise<{ preState: ChainStateSnapshot; postState: ChainStateSnapshot }> {
    const blockParam = typeof blockTag === 'number'
      ? `0x${blockTag.toString(16)}`
      : blockTag;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(this.rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'debug_traceCall',
          params: [
            {
              from: tx.from,
              to: tx.to,
              data: tx.data,
              value: `0x${tx.valueWei.toString(16)}`,
            },
            blockParam,
            {
              tracer: 'prestateTracer',
              tracerConfig: { diffMode: true },
            },
          ],
        }),
      });

      if (!response.ok) {
        throw new Error(`RPC trace failed with HTTP ${response.status}`);
      }

      const payload = (await response.json()) as {
        result?: PrestateDiffResult;
        error?: { message?: string };
      };

      if (payload.error) {
        throw new Error(payload.error.message || 'Unknown JSON-RPC trace error');
      }

      if (!payload.result) {
        throw new Error('JSON-RPC debug_traceCall returned empty result');
      }

      const blockNumber = typeof blockTag === 'number' ? blockTag : 0;
      const timestamp = Date.now();

      return {
        preState: {
          blockNumber,
          timestamp,
          accounts: mapAccounts(payload.result.pre),
        },
        postState: {
          blockNumber,
          timestamp,
          accounts: mapAccounts(payload.result.post),
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
