import type {
  AgentPolicy,
  AnalysisFlag,
  AnalysisReport,
  InvariantRule,
  ReplayScenarioId,
  SimulationResult,
  TransactionCandidate,
} from '../types/index.ts';
import { evaluateAgentTransaction } from '../agents/guardrailMiddleware.ts';
import { ActiveMitigationEngine } from './circuitBreaker.ts';
import { EvmRpcForkAdapter } from './evmRpcForkAdapter.ts';
import { MockAttackEngine } from './mockAttackEngine.ts';
import { SimulationRunner, generateFoundryPoE } from './simulationRunner.ts';

export interface TransactionAnalyzerOptions {
  mitigationEngine?: ActiveMitigationEngine;
  forkAdapter?: EvmRpcForkAdapter;
  invariants?: InvariantRule[];
}

export class TransactionAnalyzer {
  private readonly mitigationEngine: ActiveMitigationEngine;
  private readonly forkAdapter?: EvmRpcForkAdapter;
  private readonly invariants: InvariantRule[];
  private readonly mockAttackEngine = new MockAttackEngine();

  constructor(options?: ActiveMitigationEngine | TransactionAnalyzerOptions) {
    if (options instanceof ActiveMitigationEngine) {
      this.mitigationEngine = options;
      this.invariants = [];
    } else {
      this.mitigationEngine = options?.mitigationEngine ?? new ActiveMitigationEngine();
      this.forkAdapter = options?.forkAdapter;
      this.invariants = options?.invariants ?? [];
    }
  }

  async analyze(
    tx: TransactionCandidate,
    options?: {
      policy?: AgentPolicy;
      simulation?: SimulationResult;
      blockTag?: string | number;
    }
  ): Promise<AnalysisReport> {
    const flags: AnalysisFlag[] = [];
    const agentFirewall = evaluateAgentTransaction(tx, options?.policy);

    if (agentFirewall.detectedPromptInjection) {
      flags.push({
        code: 'prompt_injection',
        severity: 'critical',
        points: 45,
        message: 'Prompt injection / semantic intent mismatch blocked by Agent Firewall',
      });
    }

    if (agentFirewall.dangerousSelector) {
      flags.push({
        code: 'dangerous_selector',
        severity: 'critical',
        points: 40,
        message: `Dangerous selector detected: ${agentFirewall.dangerousSelector}`,
      });
    }

    for (const violation of agentFirewall.policyViolations) {
      flags.push({
        code: 'policy_violation',
        severity: 'high',
        points: 25,
        message: violation,
      });
    }

    let simulation: SimulationResult;
    if (options?.simulation) {
      simulation = options.simulation;
    } else if (this.forkAdapter && tx.chain !== 'solana') {
      try {
        const { preState, postState } = await this.forkAdapter.traceTransactionDiff(
          tx,
          options?.blockTag ?? 'latest'
        );
        const runner = new SimulationRunner(this.invariants);
        simulation = runner.simulateWithStates(tx, preState, postState, 'rpc-fork');
      } catch (err) {
        flags.push({
          code: 'rpc_trace_unavailable',
          severity: 'low',
          points: 0,
          message: `Live RPC trace unavailable (${err instanceof Error ? err.message : String(err)}); fell back to static/firewall checks.`,
        });
        simulation = {
          success: false,
          chain: tx.chain,
          blockNumber: 0,
          preState: { blockNumber: 0, timestamp: Date.now(), accounts: {} },
          postState: { blockNumber: 0, timestamp: Date.now(), accounts: {} },
          violations: [],
          proofOfExploit: null,
          gasUsedEstimate: 0,
          mode: 'offline-simulation',
          durationMs: 0.4,
        };
      }
    } else {
      simulation = {
        success: true,
        chain: tx.chain,
        blockNumber: 0,
        preState: { blockNumber: 0, timestamp: Date.now(), accounts: {} },
        postState: { blockNumber: 0, timestamp: Date.now(), accounts: {} },
        violations: [],
        proofOfExploit: null,
        gasUsedEstimate: 120_000,
        mode: 'offline-simulation',
        durationMs: 0.4,
      };
    }

    for (const invViolation of simulation.violations) {
      flags.push({
        code: `invariant_${invViolation.invariantId}`,
        severity: invViolation.severity,
        points: invViolation.severity === 'critical' ? 60 : 35,
        message: `Invariant '${invViolation.invariantId}' violated in ephemeral ${tx.chain} fork: ${invViolation.details}`,
      });
    }

    // Generate PoE even for critical selector/injection threats when no fork diff was supplied
    const hasConfirmedPoE = simulation.violations.length > 0;
    const proofOfExploit = simulation.proofOfExploit
      ?? (flags.some((f) => f.severity === 'critical')
        ? generateFoundryPoE(
            tx,
            [
              {
                invariantId: 'agent-runtime-policy-violation',
                description: 'Critical selector or prompt injection intercepted prior to signing',
                target: tx.to,
                severity: 'critical',
                details: flags.map((f) => f.message).join('; '),
              },
            ],
            simulation.blockNumber || 21_000_000
          )
        : null);

    const rawScore = flags.reduce((sum, f) => sum + f.points, 0);
    const baseScore = Math.max(0, Math.min(100, rawScore));
    const riskScore = hasConfirmedPoE
      ? Math.max(baseScore, this.mitigationEngine.getTier3Threshold())
      : baseScore;

    const mitigation = await this.mitigationEngine.execute({
      tx,
      riskScore,
      hasConfirmedPoE,
      flags: flags.map((f) => `[${f.severity.toUpperCase()}] ${f.message}`),
      blockNumber: simulation.blockNumber,
    });

    const verdict = mitigation.riskTier === 3
      ? 'Critical Threat (Tier-3 Active Mitigation)'
      : mitigation.riskTier === 2
        ? 'Elevated Risk (Tier-2 Throttling)'
        : 'Low Risk (Tier-1 Verified)';

    const explanation = flags.length === 0
      ? `No invariant violations, dangerous selectors, or prompt-injection indicators were detected for this ${tx.chain} transaction.`
      : `Detected ${flags.length} risk indicator${flags.length === 1 ? '' : 's'} resulting in a score of ${riskScore}/100 (Tier-${mitigation.riskTier}). ${mitigation.reason}`;

    return {
      riskScore,
      riskTier: mitigation.riskTier,
      verdict,
      chain: tx.chain,
      txHash: tx.txHash ?? null,
      targetContract: tx.to,
      flags,
      explanation,
      simulation: {
        violatedInvariants: simulation.violations,
        proofOfExploit,
        mode: simulation.mode,
        durationMs: simulation.durationMs,
      },
      agentFirewall,
      mitigation,
      mode: simulation.mode === 'rpc-fork' ? 'live' : 'demo',
      timestamp: new Date().toISOString(),
    };
  }

  async replayExploit(scenarioId: ReplayScenarioId): Promise<AnalysisReport> {
    const replay = this.mockAttackEngine.replayScenario(scenarioId);
    const report = await this.analyze(replay.transaction, {
      simulation: replay.simulation,
    });

    return {
      ...report,
      benchmark: replay.benchmark,
    };
  }
}
