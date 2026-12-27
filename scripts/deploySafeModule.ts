import { deterministicHexDigest } from '../src/signers/index.ts';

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
  securityControls: string[];
  generatedAt: string;
}

export function generateSafeModuleManifest(params?: Partial<SafeModuleDeploymentManifest>): SafeModuleDeploymentManifest {
  const avatar = params?.avatar ?? process.env.SAFE_AVATAR_ADDRESS ?? '0x0000000000000000000000000000000000001001';
  const safeTreasury = params?.safeTreasury ?? process.env.SAFE_TREASURY_ADDRESS ?? '0x000000000000000000000000000000000000CAFE';
  const owner = params?.owner ?? process.env.SAFE_OWNER_ADDRESS ?? '0x000000000000000000000000000000000000A11C';
  const initialGuardian = params?.initialGuardian ?? process.env.GUARDIAN_SIGNER_ADDRESS ?? '0x000000000000000000000000000000000000B0B1';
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
      pause: '0x8456cb59',
      freezeVault: '0x62a5af3b',
    },
    securityControls: [
      'immutable-safe-treasury',
      'no-delegatecall',
      'two-step-ownership-transfer',
      'guardian-action-cooldown',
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
