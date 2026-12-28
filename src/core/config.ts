import type { GuardianXConfig } from '../types/index.ts';

export const DEFAULT_TIER2_THRESHOLD = 40;
export const DEFAULT_TIER3_THRESHOLD = 85;

export function defineGuardianXConfig(config: GuardianXConfig): GuardianXConfig {
  if (!config.network?.rpcUrl) {
    throw new Error('GuardianX config requires network.rpcUrl');
  }
  if (!Array.isArray(config.contracts)) {
    throw new Error('GuardianX config requires a contracts array');
  }
  if (!Array.isArray(config.invariants)) {
    throw new Error('GuardianX config requires an invariants array');
  }

  return {
    ...config,
    tier2Threshold: config.tier2Threshold ?? DEFAULT_TIER2_THRESHOLD,
    tier3Threshold: config.tier3Threshold ?? DEFAULT_TIER3_THRESHOLD,
  };
}
