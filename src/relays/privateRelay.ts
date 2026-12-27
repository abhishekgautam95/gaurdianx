import type { MitigationAction } from '../types/index.ts';
import { deterministicHexDigest } from '../signers/index.ts';

export const SELECTOR_PAUSE = '0x8456cb59';
export const SELECTOR_FREEZE_VAULT = '0x62a5af3b';
export const SELECTOR_SWEEP_NATIVE = '0x573a6f7f';

export interface PrivateBundle {
  bundleHash: string;
  targetContract: string;
  actions: MitigationAction[];
  signedTransactions: string[];
  targetBlockNumber: number;
  createdAt: string;
}

export function encodeMitigationAction(action: MitigationAction): string {
  if (action === 'pause') return SELECTOR_PAUSE;
  if (action === 'freezeVault') return SELECTOR_FREEZE_VAULT;
  if (action === 'sweepToSafeTreasury') return SELECTOR_SWEEP_NATIVE;
  return '0x';
}

export class PrivateRelayBundleBuilder {
  buildBundle(params: {
    targetContract: string;
    actions: MitigationAction[];
    signature: string;
    targetBlockNumber?: number;
  }): PrivateBundle {
    const signedTransactions = params.actions.map((action) => {
      const selector = encodeMitigationAction(action);
      return `${selector}:${params.targetContract}:${params.signature.slice(0, 18)}`;
    });

    const digest = deterministicHexDigest(
      `bundle:${params.targetContract}:${params.actions.join(',')}:${params.signature}`
    );

    return {
      bundleHash: `0xfb_multi_builder_${digest.slice(2, 50)}`,
      targetContract: params.targetContract,
      actions: params.actions,
      signedTransactions,
      targetBlockNumber: params.targetBlockNumber ?? 0,
      createdAt: new Date().toISOString(),
    };
  }
}
