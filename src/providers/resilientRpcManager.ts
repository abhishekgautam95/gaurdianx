export interface ResilientRpcOptions {
  urls: string[];
  timeoutMs?: number;
  cooldownMs?: number;
  maxQueueSize?: number;
  fetchImpl?: typeof fetch;
}

interface EndpointHealth {
  url: string;
  failures: number;
  cooldownUntil: number;
}

/**
 * Multi-RPC failover client with endpoint health cooldowns and a bounded mempool event buffer.
 */
export class ResilientRpcManager {
  private readonly endpoints: EndpointHealth[];
  private readonly timeoutMs: number;
  private readonly cooldownMs: number;
  private readonly maxQueueSize: number;
  private readonly fetchImpl: typeof fetch;
  private readonly mempoolBuffer: string[] = [];
  private droppedEvents = 0;

  constructor(options: ResilientRpcOptions) {
    if (!options.urls.length) {
      throw new Error('ResilientRpcManager requires at least one RPC URL');
    }
    this.endpoints = options.urls.map((url) => ({
      url,
      failures: 0,
      cooldownUntil: 0,
    }));
    this.timeoutMs = options.timeoutMs ?? 5_000;
    this.cooldownMs = options.cooldownMs ?? 15_000;
    this.maxQueueSize = options.maxQueueSize ?? 500;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  enqueueMempoolTx(txHash: string): boolean {
    if (this.mempoolBuffer.length >= this.maxQueueSize) {
      this.mempoolBuffer.shift();
      this.droppedEvents += 1;
      this.mempoolBuffer.push(txHash);
      return false;
    }
    this.mempoolBuffer.push(txHash);
    return true;
  }

  drainMempoolBatch(maxItems = 50): string[] {
    return this.mempoolBuffer.splice(0, maxItems);
  }

  getBufferStats(): { queued: number; dropped: number; maxQueueSize: number } {
    return {
      queued: this.mempoolBuffer.length,
      dropped: this.droppedEvents,
      maxQueueSize: this.maxQueueSize,
    };
  }

  getHealthyEndpoints(now = Date.now()): EndpointHealth[] {
    const healthy = this.endpoints.filter((e) => e.cooldownUntil <= now);
    return healthy.length > 0 ? healthy : [...this.endpoints];
  }

  async request<T = unknown>(method: string, params: unknown[] = []): Promise<{ url: string; result: T }> {
    const candidates = this.getHealthyEndpoints();
    let lastError: Error | null = null;

    for (const endpoint of candidates) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const response = await this.fetchImpl(endpoint.url, {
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
          throw new Error(`HTTP ${response.status}`);
        }

        const payload = (await response.json()) as {
          result?: T;
          error?: { message?: string };
        };

        if (payload.error) {
          throw new Error(payload.error.message || 'RPC error');
        }

        endpoint.failures = 0;
        endpoint.cooldownUntil = 0;
        return { url: endpoint.url, result: payload.result as T };
      } catch (err) {
        endpoint.failures += 1;
        endpoint.cooldownUntil = Date.now() + this.cooldownMs;
        lastError = err instanceof Error ? err : new Error(String(err));
      } finally {
        clearTimeout(timer);
      }
    }

    throw new Error(`All RPC endpoints failed for ${method}: ${lastError?.message ?? 'unknown error'}`);
  }
}
