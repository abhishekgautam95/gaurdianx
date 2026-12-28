import type {
  AccountStateSnapshot,
  ChainStateSnapshot,
  TransactionCandidate,
} from '../types/index.ts';
import type { ResilientRpcManager } from '../providers/resilientRpcManager.ts';

interface PrestateAccountDiff {
  balance?: string;
  storage?: Record<string, string>;
}

interface PrestateDiffResult {
  pre: Record<string, PrestateAccountDiff>;
  post: Record<string, PrestateAccountDiff>;
}

const HEX_QUANTITY_REGEX = /^0x[0-9a-fA-F]+$/;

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
  rpcUrl?: string;
  rpcManager?: ResilientRpcManager;
  resolveBlockNumber?: boolean;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Live JSON-RPC adapter using `debug_traceCall` with `prestateTracer` (diffMode: true)
 * to extract exact pre/post balances and storage slots without spinning up a full node.
 * Supports multi-RPC failover via ResilientRpcManager.
 */
export class EvmRpcForkAdapter {
  private readonly rpcUrl?: string;
  private readonly rpcManager?: ResilientRpcManager;
  private readonly resolveBlockNumber: boolean;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: EvmRpcForkAdapterOptions) {
    if (!options.rpcUrl && !options.rpcManager) {
      throw new Error('EvmRpcForkAdapter requires either rpcUrl or rpcManager');
    }
    this.rpcUrl = options.rpcUrl;
    this.rpcManager = options.rpcManager;
    this.resolveBlockNumber = options.resolveBlockNumber ?? true;
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async rpcCall<T>(method: string, params: unknown[]): Promise<T> {
    if (this.rpcManager) {
      const { result } = await this.rpcManager.request<T>(method, params);
      return result;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(this.rpcUrl!, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params,
        }),
      });

      if (!response.ok) {
        throw new Error(`RPC trace failed with HTTP ${response.status}`);
      }

      const payload = (await response.json()) as {
        result?: T;
        error?: { message?: string };
      };

      if (payload.error) {
        throw new Error(payload.error.message || 'Unknown JSON-RPC trace error');
      }

      if (payload.result === undefined || payload.result === null) {
        throw new Error(`JSON-RPC ${method} returned empty result`);
      }

      return payload.result;
    } finally {
      clearTimeout(timer);
    }
  }

  private async getNumericBlockNumber(blockTag: string | number): Promise<number> {
    if (typeof blockTag === 'number' && Number.isFinite(blockTag) && blockTag >= 0) {
      return Math.floor(blockTag);
    }
    if (typeof blockTag === 'string' && HEX_QUANTITY_REGEX.test(blockTag)) {
      return Number.parseInt(blockTag, 16);
    }
    if (!this.resolveBlockNumber) {
      return 0;
    }
    try {
      const hexBlock = await this.rpcCall<string>('eth_blockNumber', []);
      if (typeof hexBlock === 'string' && HEX_QUANTITY_REGEX.test(hexBlock)) {
        return Number.parseInt(hexBlock, 16);
      }
    } catch {
      // Non-fatal: keep blockNumber at 0 when eth_blockNumber is unavailable
    }
    return 0;
  }

  async fetchTotalSupplyWei(contractAddress: string, blockTag: string | number = 'latest'): Promise<bigint | undefined> {
    const blockParam = typeof blockTag === 'number' ? `0x${blockTag.toString(16)}` : blockTag;
    try {
      const hex = await this.rpcCall<string>('eth_call', [
        { to: contractAddress, data: '0x18160ddd' }, // totalSupply()
        blockParam,
      ]);
      if (typeof hex === 'string' && HEX_QUANTITY_REGEX.test(hex)) {
        return BigInt(hex);
      }
    } catch {
      // Non-ERC20 targets simply omit totalSupplyWei
    }
    return undefined;
  }

  async traceTransactionDiff(
    tx: TransactionCandidate,
    blockTag: string | number = 'latest'
  ): Promise<{ preState: ChainStateSnapshot; postState: ChainStateSnapshot }> {
    const blockParam = typeof blockTag === 'number'
      ? `0x${blockTag.toString(16)}`
      : blockTag;

    const result = await this.rpcCall<PrestateDiffResult>('debug_traceCall', [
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
    ]);

    if (!result || typeof result !== 'object' || !result.pre || !result.post) {
      throw new Error('JSON-RPC debug_traceCall returned invalid prestateTracer diff');
    }

    const blockNumber = await this.getNumericBlockNumber(blockTag);
    const timestamp = Date.now();

    return {
      preState: {
        blockNumber,
        timestamp,
        accounts: mapAccounts(result.pre),
      },
      postState: {
        blockNumber,
        timestamp,
        accounts: mapAccounts(result.post),
      },
    };
  }
}
