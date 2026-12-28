import type { RelayBuilderStatus } from '../types/index.ts';
import { isValidRawSignedTransactions, type PrivateBundle } from './privateRelay.ts';

export interface BuilderConfig {
  builder: RelayBuilderStatus['builder'];
  endpoint: string;
  baselineLatencyMs: number;
}

export const DEFAULT_MEV_BUILDERS: readonly BuilderConfig[] = [
  { builder: 'Flashbots Protect', endpoint: 'https://relay.flashbots.net', baselineLatencyMs: 18 },
  { builder: 'Titan Builder', endpoint: 'https://rpc.titanbuilder.xyz', baselineLatencyMs: 14 },
  { builder: 'Beaverbuild', endpoint: 'https://rpc.beaverbuild.org', baselineLatencyMs: 21 },
  { builder: 'MEV-Blocker', endpoint: 'https://rpc.mevblocker.io', baselineLatencyMs: 19 },
];

export type BuilderSubmitFn = (builder: BuilderConfig, bundle: PrivateBundle) => Promise<{
  accepted: boolean;
  bundleId?: string;
  error?: string;
}>;

export interface HttpBundleSubmitOptions {
  /** Optional callback returning an `X-Flashbots-Signature` header (`<address>:<signature>`). */
  getFlashbotsSignature?: (body: string, builder: BuilderConfig) => Promise<string>;
  /** When true (recommended for live relays), rejects dry-run placeholder strings before hitting HTTP endpoints. */
  requireRawHexTransactions?: boolean;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Creates a real JSON-RPC `eth_sendBundle` submitter compatible with Flashbots,
 * Titan Builder, Beaverbuild, and MEV-Blocker relays.
 */
export function createHttpBundleSubmitter(options: HttpBundleSubmitOptions = {}): BuilderSubmitFn {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 5_000;
  const requireRawHex = options.requireRawHexTransactions ?? false;

  return async (builder, bundle) => {
    if (requireRawHex && !isValidRawSignedTransactions(bundle.signedTransactions)) {
      return {
        accepted: false,
        error: 'Bundle contains non-RLP dry-run transactions; provide raw signed EIP-1559 hex payloads for live relays.',
      };
    }

    const blockHex = bundle.targetBlockNumber > 0
      ? `0x${bundle.targetBlockNumber.toString(16)}`
      : '0x0';

    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_sendBundle',
      params: [
        {
          txs: bundle.signedTransactions,
          blockNumber: blockHex,
        },
      ],
    });

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (options.getFlashbotsSignature) {
      headers['X-Flashbots-Signature'] = await options.getFlashbotsSignature(body, builder);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(builder.endpoint, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
      });

      if (!response.ok) {
        return { accepted: false, error: `HTTP ${response.status}` };
      }

      const payload = (await response.json()) as {
        result?: { bundleHash?: string } | string;
        error?: { message?: string };
      };

      if (payload.error) {
        return { accepted: false, error: payload.error.message ?? 'Builder rejected bundle' };
      }

      const bundleId = typeof payload.result === 'string'
        ? payload.result
        : payload.result?.bundleHash ?? bundle.bundleHash;

      return { accepted: true, bundleId };
    } finally {
      clearTimeout(timer);
    }
  };
}

export class MultiBuilderBroadcaster {
  private readonly builders: readonly BuilderConfig[];
  private readonly submitFn?: BuilderSubmitFn;

  constructor(options?: { builders?: readonly BuilderConfig[]; submitFn?: BuilderSubmitFn }) {
    this.builders = options?.builders ?? DEFAULT_MEV_BUILDERS;
    this.submitFn = options?.submitFn;
  }

  getBuilders(): readonly BuilderConfig[] {
    return this.builders;
  }

  async fanOutBundle(bundle: PrivateBundle): Promise<RelayBuilderStatus[]> {
    const tasks = this.builders.map(async (builder): Promise<RelayBuilderStatus> => {
      const start = performance.now();

      if (!this.submitFn) {
        return {
          builder: builder.builder,
          endpoint: builder.endpoint,
          latencyMs: builder.baselineLatencyMs,
          status: 'DRY_RUN',
          bundleId: `${bundle.bundleHash.slice(0, 18)}_${builder.builder.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
        };
      }

      try {
        const res = await this.submitFn(builder, bundle);
        const latencyMs = Math.max(1, Math.round(performance.now() - start));
        return {
          builder: builder.builder,
          endpoint: builder.endpoint,
          latencyMs,
          status: res.accepted ? 'ACCEPTED' : 'FAILED',
          bundleId: res.bundleId,
          error: res.error,
        };
      } catch (err) {
        const latencyMs = Math.max(1, Math.round(performance.now() - start));
        return {
          builder: builder.builder,
          endpoint: builder.endpoint,
          latencyMs,
          status: 'FAILED',
          error: err instanceof Error ? err.message : String(err),
        };
      }
    });

    return Promise.all(tasks);
  }
}
