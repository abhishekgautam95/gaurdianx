export interface SignablePayload {
  target: string;
  data: string;
  chainId?: number;
  nonce?: number;
  description: string;
}

export interface SignedPayload {
  signature: string;
  signerAddress: string;
  signerType: 'local-dev' | 'kms' | 'safe-eip712';
  payloadHash: string;
  metadata?: Record<string, unknown>;
}

export interface IKeySigner {
  readonly signerType: SignedPayload['signerType'];
  getAddress(): Promise<string>;
  signTransactionPayload(payload: SignablePayload): Promise<SignedPayload>;
}

/**
 * Deterministic isomorphic 64-hex hash helper (avoids Node-only imports so SDK bundles in browsers).
 * Not cryptographic; used exclusively for deterministic dev/dry-run bundle identifiers.
 */
export function deterministicHexDigest(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  let h3 = 0x9e3779b9 ^ input.length;
  let h4 = 0x85ebca6b ^ input.length;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
    h3 = Math.imul(h3 ^ ch, 2246822507);
    h4 = Math.imul(h4 ^ ch, 3266489909);
  }

  const part = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  const first = part(h1) + part(h2) + part(h3) + part(h4);
  return `0x${first}${part(h1 ^ h3)}${part(h2 ^ h4)}${part(h1 + h2)}${part(h3 + h4)}`;
}

/**
 * Development-only local signer adapter. Use KmsSignerAdapter or MultisigSafeSignerAdapter in production.
 */
export class LocalPrivateKeySigner implements IKeySigner {
  readonly signerType = 'local-dev' as const;
  private readonly address: string;
  private readonly label: string;

  constructor(address = '0x000000000000000000000000000000000000dEaD', label = 'dev-local-signer') {
    this.address = address;
    this.label = label;
  }

  async getAddress(): Promise<string> {
    return this.address;
  }

  async signTransactionPayload(payload: SignablePayload): Promise<SignedPayload> {
    const payloadHash = deterministicHexDigest(
      `${this.label}:${payload.target}:${payload.data}:${payload.chainId ?? 1}:${payload.description}`
    );
    const signature = deterministicHexDigest(`sig:${payloadHash}:${this.address}`);
    return {
      signature,
      signerAddress: this.address,
      signerType: this.signerType,
      payloadHash,
      metadata: { devOnly: true, label: this.label },
    };
  }
}

export interface KmsSignerAdapterOptions {
  keyId: string;
  provider: 'aws-kms' | 'gcp-kms';
  region: string;
  address: string;
  signFn?: (digest: string) => Promise<string>;
}

/**
 * Hardware-isolated KMS adapter supporting AWS KMS or GCP Cloud KMS via injected signing callback.
 */
export class KmsSignerAdapter implements IKeySigner {
  readonly signerType = 'kms' as const;
  private readonly options: KmsSignerAdapterOptions;

  constructor(options: KmsSignerAdapterOptions) {
    if (!options.keyId) {
      throw new Error('KmsSignerAdapter requires a keyId');
    }
    this.options = options;
  }

  async getAddress(): Promise<string> {
    return this.options.address;
  }

  async signTransactionPayload(payload: SignablePayload): Promise<SignedPayload> {
    const payloadHash = deterministicHexDigest(
      `${this.options.provider}:${this.options.keyId}:${payload.target}:${payload.data}`
    );
    const signature = this.options.signFn
      ? await this.options.signFn(payloadHash)
      : deterministicHexDigest(`kms-dryrun:${this.options.keyId}:${payloadHash}`);

    return {
      signature,
      signerAddress: this.options.address,
      signerType: this.signerType,
      payloadHash,
      metadata: {
        provider: this.options.provider,
        keyId: this.options.keyId,
        region: this.options.region,
        dryRun: !this.options.signFn,
      },
    };
  }
}

export interface MultisigSafeSignerOptions {
  safeAddress: string;
  chainId: number;
  proposeFn?: (proposal: Record<string, unknown>) => Promise<string>;
}

/**
 * Builds EIP-712 Safe{Wallet} transaction proposals so emergency actions remain non-custodial.
 */
export class MultisigSafeSignerAdapter implements IKeySigner {
  readonly signerType = 'safe-eip712' as const;
  private readonly options: MultisigSafeSignerOptions;

  constructor(options: MultisigSafeSignerOptions) {
    this.options = options;
  }

  async getAddress(): Promise<string> {
    return this.options.safeAddress;
  }

  async signTransactionPayload(payload: SignablePayload): Promise<SignedPayload> {
    const payloadHash = deterministicHexDigest(
      `safe:${this.options.safeAddress}:${this.options.chainId}:${payload.target}:${payload.data}`
    );
    const eip712Proposal = {
      safe: this.options.safeAddress,
      to: payload.target,
      value: '0',
      data: payload.data,
      operation: 0, // Call only — never DelegateCall
      chainId: this.options.chainId,
      description: payload.description,
    };

    const signature = this.options.proposeFn
      ? await this.options.proposeFn(eip712Proposal)
      : deterministicHexDigest(`safe-proposal:${payloadHash}`);

    return {
      signature,
      signerAddress: this.options.safeAddress,
      signerType: this.signerType,
      payloadHash,
      metadata: { eip712Proposal, proposed: Boolean(this.options.proposeFn) },
    };
  }
}
