import type {
  ChainStateSnapshot,
  InvariantRule,
  InvariantViolation,
  TransactionCandidate,
} from '../types/index.ts';

function normalizeAddress(addr: string): string {
  return addr.toLowerCase();
}

function getAccount(snapshot: ChainStateSnapshot, target: string) {
  const key = normalizeAddress(target);
  const direct = snapshot.accounts[target];
  if (direct) return direct;
  const match = Object.keys(snapshot.accounts).find((k) => normalizeAddress(k) === key);
  return match ? snapshot.accounts[match] : undefined;
}

function formatEth(wei: bigint): string {
  const whole = wei / 10n ** 18n;
  const frac = ((wei % 10n ** 18n) * 100n) / 10n ** 18n;
  return `${whole}.${frac.toString().padStart(2, '0')} ETH`;
}

export const BuiltInInvariants = {
  maxBalanceDrainPercentage(target: string, maxDrainPercent: number): InvariantRule {
    if (maxDrainPercent < 0 || maxDrainPercent > 100) {
      throw new Error('maxDrainPercent must be between 0 and 100');
    }

    return {
      id: `vault-max-drain-${maxDrainPercent}pct`,
      description: `Reserve balance for ${target} must not drop by more than ${maxDrainPercent}% in a single transaction/block.`,
      target,
      severity: 'critical',
      evaluate(preState, postState) {
        const pre = getAccount(preState, target);
        const post = getAccount(postState, target);
        if (!pre || !post || pre.balanceWei <= 0n) return null;

        if (post.balanceWei >= pre.balanceWei) return null;
        const dropWei = pre.balanceWei - post.balanceWei;
        const dropPercentTimes100 = (dropWei * 10000n) / pre.balanceWei;
        const thresholdTimes100 = BigInt(Math.round(maxDrainPercent * 100));

        if (dropPercentTimes100 > thresholdTimes100) {
          const dropPct = (Number(dropPercentTimes100) / 100).toFixed(2);
          return {
            invariantId: `vault-max-drain-${maxDrainPercent}pct`,
            description: `Reserve balance dropped ${dropPct}%, exceeding max threshold of ${maxDrainPercent}%`,
            target,
            severity: 'critical',
            details: `Pre-state ${formatEth(pre.balanceWei)} -> Post-state ${formatEth(post.balanceWei)} (drain: ${dropPct}%)`,
            preValue: pre.balanceWei.toString(),
            postValue: post.balanceWei.toString(),
          };
        }

        return null;
      },
    };
  },

  immutableStorageSlot(target: string, slot: string): InvariantRule {
    return {
      id: 'eip1967-impl-slot-immutable',
      description: `Storage slot ${slot} on ${target} must remain immutable.`,
      target,
      severity: 'critical',
      evaluate(preState, postState) {
        const pre = getAccount(preState, target);
        const post = getAccount(postState, target);
        if (!pre?.storage || !post?.storage) return null;

        const preVal = pre.storage[slot];
        const postVal = post.storage[slot];
        if (preVal === undefined || postVal === undefined) return null;

        if (preVal.toLowerCase() !== postVal.toLowerCase()) {
          return {
            invariantId: 'eip1967-impl-slot-immutable',
            description: `Protected storage slot ${slot} mutated during execution`,
            target,
            severity: 'critical',
            details: `Slot changed from ${preVal} to ${postVal}`,
            preValue: preVal,
            postValue: postVal,
          };
        }

        return null;
      },
    };
  },

  maxTotalSupplyDeltaPercentage(target: string, maxDeltaPercent: number): InvariantRule {
    return {
      id: `supply-max-delta-${maxDeltaPercent}pct`,
      description: `Total supply on ${target} must not change by more than ${maxDeltaPercent}% in a single block.`,
      target,
      severity: 'high',
      evaluate(preState, postState) {
        const pre = getAccount(preState, target);
        const post = getAccount(postState, target);
        if (
          !pre?.totalSupplyWei
          || !post?.totalSupplyWei
          || pre.totalSupplyWei <= 0n
        ) {
          return null;
        }

        const delta = post.totalSupplyWei > pre.totalSupplyWei
          ? post.totalSupplyWei - pre.totalSupplyWei
          : pre.totalSupplyWei - post.totalSupplyWei;
        const deltaPctTimes100 = (delta * 10000n) / pre.totalSupplyWei;
        if (deltaPctTimes100 > BigInt(Math.round(maxDeltaPercent * 100))) {
          const pct = (Number(deltaPctTimes100) / 100).toFixed(2);
          return {
            invariantId: `supply-max-delta-${maxDeltaPercent}pct`,
            description: `Total supply changed by ${pct}%, exceeding limit of ${maxDeltaPercent}%`,
            target,
            severity: 'high',
            details: `Pre-supply ${pre.totalSupplyWei} -> Post-supply ${post.totalSupplyWei}`,
            preValue: pre.totalSupplyWei.toString(),
            postValue: post.totalSupplyWei.toString(),
          };
        }

        return null;
      },
    };
  },

  custom(
    id: string,
    description: string,
    target: string,
    evaluator: InvariantRule['evaluate'],
    severity: InvariantViolation['severity'] = 'high'
  ): InvariantRule {
    return {
      id,
      description,
      target,
      severity,
      evaluate: evaluator,
    };
  },
};

export class InvariantEngine {
  private readonly rules: InvariantRule[];

  constructor(rules: InvariantRule[] = []) {
    this.rules = [...rules];
  }

  addRule(rule: InvariantRule): void {
    this.rules.push(rule);
  }

  getRules(): readonly InvariantRule[] {
    return this.rules;
  }

  evaluateAll(
    preState: ChainStateSnapshot,
    postState: ChainStateSnapshot,
    tx: TransactionCandidate
  ): InvariantViolation[] {
    const violations: InvariantViolation[] = [];
    for (const rule of this.rules) {
      const violation = rule.evaluate(preState, postState, tx);
      if (violation) {
        violations.push(violation);
      }
    }
    return violations;
  }
}
