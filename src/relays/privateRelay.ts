import type { MitigationAction } from '../types/index.ts';
import { deterministicHexDigest } from '../signers/index.ts';

// Verified Keccak-256 4-byte selectors matching contracts/GuardianXSafeModule.sol
export const SELECTOR_PAUSE = '0x8456cb59'; // pause()
export const SELECTOR_FREEZE_VAULT = '0xe9aa774f'; // freezeVault()
export const SELECTOR_TRIGGER_PAUSE = '0x3a671993'; // triggerEmergencyPause(address)
export const SELECTOR_TRIGGER_FREEZE = '0x05c75718'; // triggerFreezeVault(address)
export const SELECTOR_PAUSE_AND_SWEEP = '0xf1c77042'; // pauseAndSweepNative(address,uint256)
export const SELECTOR_SWEEP_NATIVE = '0x19db51be'; // sweepNativeToSafeTreasury(uint256)
export const SELECTOR_SWEEP_ERC20 = '0x8895fd56'; // sweepERC20ToSafeTreasury(address)

const RAW_HEX_TX_REGEX = /^0x[0-9a-fA-F]{2,}$/;

export function encodeAddressWord(address: string): string {
  const normalized = address.trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(normalized)) {
    throw new Error(`Invalid EVM address for ABI encoding: ${address}`);
  }
  return normalized.slice(2).padStart(64, '0');
}

export function encodeUint256Word(value: bigint): string {
  if (value < 0n) {
    throw new Error('uint256 value cannot be negative');
  }
  const hex = value.toString(16);
  if (hex.length > 64) {
    throw new Error('uint256 value exceeds 256 bits');
  }
  return hex.padStart(64, '0');
}

export function encodeSafeModuleCalldata(params: {
  targetContract: string;
  actions: MitigationAction[];
  sweepAmountWei?: bigint;
  erc20Token?: string;
}): string {
  const hasPause = params.actions.includes('pause');
  const hasFreeze = params.actions.includes('freezeVault');
  const hasSweep = params.actions.includes('sweepToSafeTreasury');
  const sweepAmount = params.sweepAmountWei ?? 0n;

  if (hasPause && hasSweep && sweepAmount > 0n) {
    return `${SELECTOR_PAUSE_AND_SWEEP}${encodeAddressWord(params.targetContract)}${encodeUint256Word(sweepAmount)}`;
  }
  if (hasPause) {
    return `${SELECTOR_TRIGGER_PAUSE}${encodeAddressWord(params.targetContract)}`;
  }
  if (hasFreeze) {
    return `${SELECTOR_TRIGGER_FREEZE}${encodeAddressWord(params.targetContract)}`;
  }
  if (hasSweep && params.erc20Token) {
    return `${SELECTOR_SWEEP_ERC20}${encodeAddressWord(params.erc20Token)}`;
  }
  if (hasSweep && sweepAmount > 0n) {
    return `${SELECTOR_SWEEP_NATIVE}${encodeUint256Word(sweepAmount)}`;
  }
  return `${SELECTOR_TRIGGER_PAUSE}${encodeAddressWord(params.targetContract)}`;
}

export interface PrivateBundle {
  bundleHash: string;
  targetContract: string;
  actions: MitigationAction[];
  signedTransactions: string[];
  targetBlockNumber: number;
  isDryRun: boolean;
  createdAt: string;
}

export function encodeMitigationAction(action: MitigationAction): string {
  if (action === 'pause') return SELECTOR_PAUSE;
  if (action === 'freezeVault') return SELECTOR_FREEZE_VAULT;
  if (action === 'sweepToSafeTreasury') return SELECTOR_SWEEP_NATIVE;
  return '0x';
}

export function isValidRawSignedTransactions(txs: readonly string[]): boolean {
  return txs.length > 0 && txs.every((tx) => RAW_HEX_TX_REGEX.test(tx));
}

export class PrivateRelayBundleBuilder {
  buildBundle(params: {
    targetContract: string;
    actions: MitigationAction[];
    signature: string;
    targetBlockNumber?: number;
    /** Real RLP-encoded EIP-1559 signed raw transactions for live MEV relay submission. */
    signedTransactions?: string[];
  }): PrivateBundle {
    const hasProvidedRaw = Array.isArray(params.signedTransactions) && params.signedTransactions.length > 0;
    const isDryRun = !hasProvidedRaw;

    const signedTransactions = hasProvidedRaw
      ? [...params.signedTransactions!]
      : params.actions.map((action) => {
          const selector = encodeMitigationAction(action);
          return `${selector}:${params.targetContract}:${params.signature.slice(0, 18)}`;
        });

    const digest = deterministicHexDigest(
      `bundle:${params.targetContract}:${params.actions.join(',')}:${params.signature}:${params.targetBlockNumber ?? 0}:${signedTransactions.join(',')}`
    );

    return {
      bundleHash: `0xfb_multi_builder_${digest.slice(2, 50)}`,
      targetContract: params.targetContract,
      actions: params.actions,
      signedTransactions,
      targetBlockNumber: params.targetBlockNumber ?? 0,
      isDryRun,
      createdAt: new Date().toISOString(),
    };
  }
}
