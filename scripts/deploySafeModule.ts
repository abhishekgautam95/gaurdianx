import { deterministicHexDigest } from '../src/signers/index.ts';
import {
  SELECTOR_FREEZE_VAULT,
  SELECTOR_PAUSE,
  SELECTOR_PAUSE_AND_SWEEP,
  SELECTOR_SWEEP_ERC20,
  SELECTOR_SWEEP_NATIVE,
  SELECTOR_TRIGGER_FREEZE,
  SELECTOR_TRIGGER_PAUSE,
} from '../src/relays/privateRelay.ts';

export interface SafeModuleDeploymentManifest {
  contractName: string;
  solidityVersion: string;
  chainId: number;
  avatar: string;
  safeTreasury: string;
  owner: string;
  initialGuardian: string;
  create2Salt: string;
  allowedSelectors: {
    pause: string;
    freezeVault: string;
  };
  safeModuleSelectors: {
    triggerEmergencyPause: string;
    triggerFreezeVault: string;
    pauseAndSweepNative: string;
    sweepNativeToSafeTreasury: string;
    sweepERC20ToSafeTreasury: string;
  };
  securityControls: string[];
  generatedAt: string;
}

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const EVM_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

function assertValidNonZeroAddress(label: string, value: string): string {
  if (!EVM_ADDRESS_REGEX.test(value) || value.toLowerCase() === ZERO_ADDRESS) {
    throw new Error(`Invalid non-zero EVM address for ${label}: ${value}`);
  }
  return value;
}

export function generateSafeModuleManifest(params?: Partial<SafeModuleDeploymentManifest>): SafeModuleDeploymentManifest {
  const avatar = assertValidNonZeroAddress(
    'avatar',
    params?.avatar ?? process.env.SAFE_AVATAR_ADDRESS ?? '0x0000000000000000000000000000000000001001'
  );
  const safeTreasury = assertValidNonZeroAddress(
    'safeTreasury',
    params?.safeTreasury ?? process.env.SAFE_TREASURY_ADDRESS ?? '0x000000000000000000000000000000000000CAFE'
  );
  const owner = assertValidNonZeroAddress(
    'owner',
    params?.owner ?? process.env.SAFE_OWNER_ADDRESS ?? '0x000000000000000000000000000000000000A11C'
  );
  const initialGuardian = assertValidNonZeroAddress(
    'initialGuardian',
    params?.initialGuardian ?? process.env.GUARDIAN_SIGNER_ADDRESS ?? '0x000000000000000000000000000000000000B0B1'
  );
  const chainId = params?.chainId ?? (Number(process.env.CHAIN_ID) || 1);

  const create2Salt = deterministicHexDigest(
    `GuardianXSafeModule:v2.2:${chainId}:${avatar}:${safeTreasury}:${owner}`
  );

  return {
    contractName: 'GuardianXSafeModule',
    solidityVersion: '0.8.20',
    chainId,
    avatar,
    safeTreasury,
    owner,
    initialGuardian,
    create2Salt,
    allowedSelectors: {
      pause: SELECTOR_PAUSE,
      freezeVault: SELECTOR_FREEZE_VAULT,
    },
    safeModuleSelectors: {
      triggerEmergencyPause: SELECTOR_TRIGGER_PAUSE,
      triggerFreezeVault: SELECTOR_TRIGGER_FREEZE,
      pauseAndSweepNative: SELECTOR_PAUSE_AND_SWEEP,
      sweepNativeToSafeTreasury: SELECTOR_SWEEP_NATIVE,
      sweepERC20ToSafeTreasury: SELECTOR_SWEEP_ERC20,
    },
    securityControls: [
      'immutable-safe-treasury',
      'no-delegatecall',
      'two-step-ownership-transfer',
      'cancelable-ownership-transfer',
      'per-action-guardian-cooldown',
      'atomic-pause-and-sweep',
      'safe-erc20-staticcall-sweep',
    ],
    generatedAt: new Date().toISOString(),
  };
}

const isDirectExecution = process.argv[1]?.includes('deploySafeModule');
if (isDirectExecution) {
  console.log(JSON.stringify(generateSafeModuleManifest(), null, 2));
}
