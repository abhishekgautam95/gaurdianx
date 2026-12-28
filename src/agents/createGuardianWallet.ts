import type { AgentPolicy, SupportedChain } from '../types/index.ts';
import { evaluateAgentTransaction } from './guardrailMiddleware.ts';

export interface WalletTxRequest {
  to: string;
  data?: string;
  value?: bigint;
  slippageBps?: number;
  naturalLanguageObjective?: string;
}

export interface WalletClientLike {
  account?: { address?: string };
  chain?: { name?: string };
  sendTransaction: (request: WalletTxRequest) => Promise<string>;
}

export class GuardianFirewallError extends Error {
  readonly reasons: string[];

  constructor(reasons: string[]) {
    super(`GuardianX Agent Firewall blocked transaction: ${reasons.join(' | ')}`);
    this.name = 'GuardianFirewallError';
    this.reasons = reasons;
  }
}

export interface DailySpendState {
  windowStartMs: number;
  spentWei: bigint;
}

export interface CreateGuardianWalletOptions<TClient extends WalletClientLike> {
  client: TClient;
  chain?: SupportedChain;
  policy?: AgentPolicy;
  windowDurationMs?: number;
  nowFn?: () => number;
  initialState?: DailySpendState;
  onSpendUpdated?: (state: DailySpendState) => void;
  onBlocked?: (reasons: string[], request: WalletTxRequest) => void;
}

const DEFAULT_WINDOW_MS = 24 * 60 * 60 * 1000;

export function createGuardianWallet<TClient extends WalletClientLike>(
  options: CreateGuardianWalletOptions<TClient>
) {
  const windowDurationMs = options.windowDurationMs ?? DEFAULT_WINDOW_MS;
  const nowFn = options.nowFn ?? (() => Date.now());
  const chain: SupportedChain = options.chain ?? 'ethereum';

  let windowStartMs = options.initialState?.windowStartMs ?? nowFn();
  let dailySpentWei = options.initialState?.spentWei ?? 0n;

  const syncWindow = () => {
    const now = nowFn();
    if (now - windowStartMs >= windowDurationMs) {
      windowStartMs = now;
      dailySpentWei = 0n;
      options.onSpendUpdated?.({ windowStartMs, spentWei: dailySpentWei });
    }
  };

  return {
    client: options.client,
    policy: options.policy ?? {},

    getDailySpentWei(): bigint {
      syncWindow();
      return dailySpentWei;
    },

    getSpendState(): DailySpendState {
      syncWindow();
      return { windowStartMs, spentWei: dailySpentWei };
    },

    resetDailySpend(): void {
      windowStartMs = nowFn();
      dailySpentWei = 0n;
      options.onSpendUpdated?.({ windowStartMs, spentWei: dailySpentWei });
    },

    async sendTransaction(request: WalletTxRequest): Promise<string> {
      syncWindow();
      const valueWei = request.value ?? 0n;
      const evaluation = evaluateAgentTransaction(
        {
          chain,
          from: options.client.account?.address ?? '0x0000000000000000000000000000000000000000',
          to: request.to,
          data: request.data ?? '0x',
          valueWei,
          slippageBps: request.slippageBps,
          naturalLanguageObjective: request.naturalLanguageObjective,
        },
        options.policy,
        { dailySpentWei }
      );

      if (!evaluation.allowed) {
        options.onBlocked?.(evaluation.blockedReasons, request);
        throw new GuardianFirewallError(evaluation.blockedReasons);
      }

      // Reserve spend synchronously before awaiting RPC/wallet so concurrent calls cannot exceed the daily cap
      const reservedWindowStartMs = windowStartMs;
      dailySpentWei += valueWei;
      options.onSpendUpdated?.({ windowStartMs, spentWei: dailySpentWei });

      try {
        return await options.client.sendTransaction(request);
      } catch (err) {
        if (windowStartMs === reservedWindowStartMs) {
          dailySpentWei = dailySpentWei >= valueWei ? dailySpentWei - valueWei : 0n;
          options.onSpendUpdated?.({ windowStartMs, spentWei: dailySpentWei });
        }
        throw err;
      }
    },
  };
}
