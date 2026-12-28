import type { AgentPolicy, SupportedChain } from '../types/index.ts';
import { evaluateAgentTransaction } from './guardrailMiddleware.ts';
import { GuardianFirewallError } from './createGuardianWallet.ts';

export interface GuardableToolInput {
  to?: string;
  targetContract?: string;
  data?: string;
  valueWei?: string | bigint;
  slippageBps?: number;
  naturalLanguageObjective?: string;
}

export interface GuardableTool<TInput extends GuardableToolInput, TOutput> {
  name: string;
  description: string;
  invoke: (input: TInput) => Promise<TOutput>;
}

export interface ToolGuardrailOptions {
  agentId: string;
  chain?: SupportedChain;
  from?: string;
  policy?: AgentPolicy;
  getDailySpentWei?: () => bigint;
  onBlocked?: (reasons: string[], input: GuardableToolInput) => void;
}

/**
 * Drop-in guardrail wrapper compatible with LangChain, Coinbase AgentKit, and ElizaOS tool interfaces.
 */
export function withGuardianToolGuardrails<TInput extends GuardableToolInput, TOutput>(
  tool: GuardableTool<TInput, TOutput>,
  options: ToolGuardrailOptions
): GuardableTool<TInput, TOutput> {
  const chain: SupportedChain = options.chain ?? 'ethereum';

  return {
    name: tool.name,
    description: `${tool.description} [Protected by GuardianX Firewall]`,
    async invoke(input: TInput): Promise<TOutput> {
      const target = input.to || input.targetContract || '0x0000000000000000000000000000000000000000';
      const valueWei = typeof input.valueWei === 'bigint'
        ? input.valueWei
        : input.valueWei
          ? BigInt(input.valueWei)
          : 0n;

      const check = evaluateAgentTransaction(
        {
          chain,
          from: options.from ?? '0x0000000000000000000000000000000000000000',
          to: target,
          data: input.data ?? '0x',
          valueWei,
          slippageBps: input.slippageBps,
          naturalLanguageObjective: input.naturalLanguageObjective ?? tool.description,
        },
        options.policy,
        { dailySpentWei: options.getDailySpentWei?.() }
      );

      if (!check.allowed) {
        const reasons = check.blockedReasons.map((reason) => `[agent:${options.agentId}] ${reason}`);
        options.onBlocked?.(reasons, input);
        throw new GuardianFirewallError(reasons);
      }

      return tool.invoke(input);
    },
  };
}
