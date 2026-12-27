import type {
  MitigationAction,
  MitigationResult,
  RiskTier,
  TransactionCandidate,
} from '../types/index.ts';
import { DEFAULT_TIER2_THRESHOLD, DEFAULT_TIER3_THRESHOLD } from './config.ts';
import { LocalPrivateKeySigner, type IKeySigner } from '../signers/index.ts';
import { PrivateRelayBundleBuilder } from '../relays/privateRelay.ts';
import { MultiBuilderBroadcaster } from '../relays/multiBuilderBroadcaster.ts';
import type { IncidentNotifier } from '../alerts/incidentNotifier.ts';

export interface ActiveMitigationEngineOptions {
  signer?: IKeySigner;
  broadcaster?: MultiBuilderBroadcaster;
  notifier?: IncidentNotifier;
  tier2Threshold?: number;
  tier3Threshold?: number;
}

export class ActiveMitigationEngine {
  private readonly signer: IKeySigner;
  private readonly bundleBuilder = new PrivateRelayBundleBuilder();
  private readonly broadcaster: MultiBuilderBroadcaster;
  private readonly notifier?: IncidentNotifier;
  private readonly tier2Threshold: number;
  private readonly tier3Threshold: number;

  constructor(options: ActiveMitigationEngineOptions = {}) {
    this.signer = options.signer ?? new LocalPrivateKeySigner();
    this.broadcaster = options.broadcaster ?? new MultiBuilderBroadcaster();
    this.notifier = options.notifier;
    this.tier2Threshold = options.tier2Threshold ?? DEFAULT_TIER2_THRESHOLD;
    this.tier3Threshold = options.tier3Threshold ?? DEFAULT_TIER3_THRESHOLD;
  }

  classifyTier(riskScore: number): RiskTier {
    if (riskScore >= this.tier3Threshold) return 3;
    if (riskScore >= this.tier2Threshold) return 2;
    return 1;
  }

  getTier3Threshold(): number {
    return this.tier3Threshold;
  }

  async execute(params: {
    tx: TransactionCandidate;
    riskScore: number;
    hasConfirmedPoE: boolean;
    flags: string[];
    blockNumber?: number;
  }): Promise<MitigationResult> {
    const effectiveScore = params.hasConfirmedPoE
      ? Math.max(params.riskScore, this.tier3Threshold)
      : params.riskScore;
    const riskTier = this.classifyTier(effectiveScore);

    if (riskTier === 1) {
      return {
        riskTier,
        triggered: false,
        actions: ['log'],
        bundleHash: null,
        relayTelemetry: [],
        signerType: this.signer.signerType,
        reason: 'Low risk — structured telemetry logged with no circuit breaker action required.',
        dispatchedAt: new Date().toISOString(),
      };
    }

    if (riskTier === 2) {
      return {
        riskTier,
        triggered: true,
        actions: ['throttle'],
        bundleHash: null,
        relayTelemetry: [],
        signerType: this.signer.signerType,
        reason: 'Elevated risk — dynamic rate-limit and timelock throttling recommended.',
        dispatchedAt: new Date().toISOString(),
      };
    }

    // Tier 3: Active private MEV rescue bundle fan-out
    const actions: MitigationAction[] = ['pause', 'sweepToSafeTreasury'];
    const signed = await this.signer.signTransactionPayload({
      target: params.tx.to,
      data: '0x8456cb59',
      description: `GuardianX Tier-3 emergency pause & safe sweep for ${params.tx.to}`,
    });

    const bundle = this.bundleBuilder.buildBundle({
      targetContract: params.tx.to,
      actions,
      signature: signed.signature,
      targetBlockNumber: params.blockNumber,
    });

    const relayTelemetry = await this.broadcaster.fanOutBundle(bundle);

    if (this.notifier) {
      await this.notifier.notifyAll({
        severity: 'critical',
        title: `Tier-3 Circuit Breaker Activated (${params.tx.chain})`,
        summary: `Emergency pause + sweep bundle dispatched across ${relayTelemetry.length} MEV builders.`,
        chain: params.tx.chain,
        riskScore: effectiveScore,
        riskTier: 3,
        targetContract: params.tx.to,
        bundleHash: bundle.bundleHash,
        flags: params.flags,
        timestamp: new Date().toISOString(),
      });
    }

    return {
      riskTier: 3,
      triggered: true,
      actions,
      bundleHash: bundle.bundleHash,
      relayTelemetry,
      signerType: signed.signerType,
      reason: 'Confirmed critical threat — private multi-builder rescue bundle dispatched.',
      dispatchedAt: new Date().toISOString(),
    };
  }
}
