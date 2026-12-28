import crypto from 'node:crypto';
import type { AgentPolicy, ReplayScenarioId, SupportedChain } from '../src/types/index.ts';

export const SUPPORTED_CHAINS: readonly SupportedChain[] = [
  'ethereum',
  'arbitrum',
  'base',
  'optimism',
  'avalanche',
  'polygon',
  'solana',
];

const REPLAY_IDS = new Set<ReplayScenarioId>([
  'euler-2023',
  'curve-2023',
  'eip1967-hijack-2024',
]);

const EVM_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;
const EVM_TX_HASH_REGEX = /^0x[a-fA-F0-9]{64}$/;
const EVM_SELECTOR_REGEX = /^0x[a-fA-F0-9]{8}$/;
const SOLANA_SIG_REGEX = /^[1-9A-HJ-NP-Za-km-z]{43,90}$/;
const HEX_CALLDATA_REGEX = /^0x[a-fA-F0-9]*$/;
const UINT_STRING_REGEX = /^(0x[0-9a-fA-F]+|[0-9]+)$/;
const BLOCK_TAG_KEYWORDS = new Set(['latest', 'safe', 'finalized', 'pending']);

const MAX_TX_DATA_LENGTH = 50_000;
const MAX_OBJECTIVE_LENGTH = 2_000;
const MAX_RATE_STORE_ENTRIES = 10_000;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

export interface ApiRequestLike {
  method?: string;
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

export interface ApiResponseLike {
  setHeader(name: string, value: string): void;
  status(code: number): ApiResponseLike;
  json(body: unknown): unknown;
  end(): unknown;
}

const rateStore = new Map<string, { count: number; windowStart: number }>();

export function resetRateLimitStore(): void {
  rateStore.clear();
}

export function getRateLimitStoreSize(): number {
  return rateStore.size;
}

function pruneRateLimitStore(now: number): void {
  for (const [key, entry] of rateStore.entries()) {
    if (now - entry.windowStart >= RATE_LIMIT_WINDOW_MS) {
      rateStore.delete(key);
    }
  }
  while (rateStore.size >= MAX_RATE_STORE_ENTRIES) {
    const oldestKey = rateStore.keys().next().value;
    if (!oldestKey) break;
    rateStore.delete(oldestKey);
  }
}

export function applySecurityHeaders(res: ApiResponseLike): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
}

function getAllowedOrigins(): string[] {
  const configured = process.env.CORS_ORIGIN
    ?? 'https://gaurdianx.vercel.app,http://localhost:5173,http://127.0.0.1:5173';
  return configured
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function applyCorsHeaders(
  req: ApiRequestLike,
  res: ApiResponseLike,
  methods: string
): boolean {
  const allowed = getAllowedOrigins();
  const originHeader = req.headers?.origin;
  const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;

  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-API-Key');
  res.setHeader('Vary', 'Origin');

  if (!origin) {
    return true;
  }

  if (allowed.includes('*') || allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    return true;
  }

  return false;
}

/**
 * Optional API key guard for mutating endpoints. When GUARDIANX_API_KEY is unset,
 * requests pass freely (convenient for local dev / public demo sandboxes).
 */
export function verifyApiKey(req: ApiRequestLike): boolean {
  const configured = process.env.GUARDIANX_API_KEY?.trim();
  if (!configured) return true;

  const rawHeader = req.headers?.['x-api-key'];
  const provided = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (!provided) return false;

  const expectedBuf = Buffer.from(configured, 'utf8');
  const providedBuf = Buffer.from(provided.trim(), 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function getQueryParam(req: ApiRequestLike, key: string): string | undefined {
  const fromQuery = req.query?.[key];
  if (typeof fromQuery === 'string' && fromQuery.trim()) return fromQuery.trim();
  if (Array.isArray(fromQuery) && fromQuery[0]?.trim()) return fromQuery[0].trim();

  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const val = parsed.searchParams.get(key);
      if (val?.trim()) return val.trim();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function parseRequestBody(req: ApiRequestLike): unknown {
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as unknown;
    } catch {
      return null;
    }
  }
  return req.body;
}

export function validatePolicyObject(
  rawInput: unknown,
  chain: SupportedChain = 'ethereum'
): { value?: AgentPolicy; error?: string } {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return { error: 'policy must be a JSON object.' };
  }
  const rawPolicy = rawInput as Record<string, unknown>;
  const policy: AgentPolicy = {};

  if (rawPolicy.maxSlippageBps !== undefined) {
    if (
      typeof rawPolicy.maxSlippageBps !== 'number'
      || !Number.isFinite(rawPolicy.maxSlippageBps)
      || rawPolicy.maxSlippageBps < 0
      || rawPolicy.maxSlippageBps > 10_000
    ) {
      return { error: 'Invalid policy.maxSlippageBps (expected number between 0 and 10000).' };
    }
    policy.maxSlippageBps = rawPolicy.maxSlippageBps;
  }

  if (rawPolicy.requireNaturalLanguageIntent !== undefined) {
    if (typeof rawPolicy.requireNaturalLanguageIntent !== 'boolean') {
      return { error: 'Invalid policy.requireNaturalLanguageIntent (expected boolean).' };
    }
    policy.requireNaturalLanguageIntent = rawPolicy.requireNaturalLanguageIntent;
  }

  if (rawPolicy.maxSingleTransferWei !== undefined) {
    const parsed = parseUintBigInt(rawPolicy.maxSingleTransferWei, 'policy.maxSingleTransferWei');
    if (parsed.error) return { error: parsed.error };
    policy.maxSingleTransferWei = parsed.value;
  }

  if (rawPolicy.maxDailySpendWei !== undefined) {
    const parsed = parseUintBigInt(rawPolicy.maxDailySpendWei, 'policy.maxDailySpendWei');
    if (parsed.error) return { error: parsed.error };
    policy.maxDailySpendWei = parsed.value;
  }

  if (rawPolicy.allowedContracts !== undefined) {
    if (!Array.isArray(rawPolicy.allowedContracts)) {
      return { error: 'policy.allowedContracts must be an array of addresses.' };
    }
    const list = rawPolicy.allowedContracts.slice(0, 50);
    for (const addr of list) {
      if (typeof addr !== 'string' || (chain !== 'solana' && !EVM_ADDRESS_REGEX.test(addr.trim()))) {
        return { error: `Invalid address in policy.allowedContracts: ${String(addr)}` };
      }
    }
    policy.allowedContracts = list.map((addr) => addr.trim());
  }

  if (rawPolicy.blockedSelectors !== undefined) {
    if (!Array.isArray(rawPolicy.blockedSelectors)) {
      return { error: 'policy.blockedSelectors must be an array of 4-byte hex selectors.' };
    }
    const list = rawPolicy.blockedSelectors.slice(0, 50);
    for (const sel of list) {
      if (typeof sel !== 'string' || !EVM_SELECTOR_REGEX.test(sel.trim())) {
        return { error: `Invalid selector in policy.blockedSelectors (expected 0x + 8 hex chars): ${String(sel)}` };
      }
    }
    policy.blockedSelectors = list.map((sel) => sel.trim().toLowerCase());
  }

  return { value: policy };
}

export function isValidEvmAddress(address: string): boolean {
  return EVM_ADDRESS_REGEX.test(address.trim());
}

const CHAIN_RPC_ENV_PREFIX: Record<Exclude<SupportedChain, 'solana'>, string> = {
  ethereum: 'ETH',
  arbitrum: 'ARBITRUM',
  base: 'BASE',
  optimism: 'OPTIMISM',
  avalanche: 'AVALANCHE',
  polygon: 'POLYGON',
};

export function resolveChainRpcUrls(chain: SupportedChain): string[] {
  if (chain === 'solana') return [];
  const prefix = CHAIN_RPC_ENV_PREFIX[chain];
  const primary = process.env[`${prefix}_RPC_URL`]?.trim();
  const fallbackRaw = process.env[`${prefix}_FALLBACK_RPC_URLS`] ?? '';
  const urls = [
    ...(primary ? [primary] : []),
    ...fallbackRaw.split(',').map((u) => u.trim()).filter(Boolean),
  ];
  return urls.filter((url) => /^https?:\/\//i.test(url));
}

function getClientIp(req: ApiRequestLike): string {
  const realIp = req.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) return realIp.trim();
  if (Array.isArray(realIp) && realIp[0]?.trim()) return realIp[0].trim();

  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded)
    ? forwarded[0]
    : forwarded?.split(',')[0]?.trim();
  return raw || req.socket?.remoteAddress || 'unknown';
}

export function checkRateLimit(
  req: ApiRequestLike,
  res: ApiResponseLike,
  maxRequests = Number(process.env.API_RATE_LIMIT) || 100
): boolean {
  const rawIp = getClientIp(req);
  const now = Date.now();
  const entry = rateStore.get(rawIp);

  if (!entry || now - entry.windowStart >= RATE_LIMIT_WINDOW_MS) {
    if (!entry && rateStore.size >= MAX_RATE_STORE_ENTRIES) {
      pruneRateLimitStore(now);
    }
    rateStore.set(rawIp, { count: 1, windowStart: now });
    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - 1)));
    return true;
  }

  entry.count += 1;
  const remaining = Math.max(0, maxRequests - entry.count);
  res.setHeader('X-RateLimit-Limit', String(maxRequests));
  res.setHeader('X-RateLimit-Remaining', String(remaining));
  return entry.count <= maxRequests;
}

export interface ValidatedAnalyzeInput {
  scenario?: ReplayScenarioId;
  chain: SupportedChain;
  txHash?: string;
  txData: string;
  from: string;
  valueWei: bigint;
  blockTag?: string | number;
  targetContract: string;
  naturalLanguageObjective?: string;
  slippageBps?: number;
  policy?: AgentPolicy;
}

function parseUintBigInt(raw: unknown, fieldName: string): { value?: bigint; error?: string } {
  if (raw === undefined || raw === null || raw === '') return {};
  if (typeof raw === 'bigint') {
    return raw >= 0n ? { value: raw } : { error: `${fieldName} must be non-negative.` };
  }
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw) || raw < 0) {
      return { error: `${fieldName} must be a non-negative integer.` };
    }
    return { value: BigInt(raw) };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!UINT_STRING_REGEX.test(trimmed)) {
      return { error: `Invalid ${fieldName} (expected non-negative decimal or 0x hex integer string).` };
    }
    return { value: BigInt(trimmed) };
  }
  return { error: `Invalid ${fieldName}.` };
}

export function validateApiAnalyzeBody(
  body: unknown
): { value?: ValidatedAnalyzeInput; error?: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object.' };
  }

  const input = body as Record<string, unknown>;

  if (typeof input.scenario === 'string' && input.scenario.trim()) {
    const scenario = input.scenario.trim() as ReplayScenarioId;
    if (!REPLAY_IDS.has(scenario)) {
      return {
        error: `Unsupported scenario "${scenario}". Valid: ${Array.from(REPLAY_IDS).join(', ')}`,
      };
    }
    return {
      value: {
        scenario,
        chain: 'ethereum',
        txData: '0x',
        from: '0x000000000000000000000000000000000000cafe',
        valueWei: 0n,
        targetContract: '0x27182842E098f60e3D576794A5bFFb0777E025d3',
      },
    };
  }

  const rawChain = typeof input.chain === 'string' ? input.chain.trim().toLowerCase() : 'ethereum';
  if (!SUPPORTED_CHAINS.includes(rawChain as SupportedChain)) {
    return {
      error: `Unsupported chain "${rawChain}". Supported: ${SUPPORTED_CHAINS.join(', ')}`,
    };
  }
  const chain = rawChain as SupportedChain;

  const txHash = typeof input.txHash === 'string' && input.txHash.trim()
    ? input.txHash.trim()
    : undefined;
  const txData = typeof input.txData === 'string' ? input.txData.trim() : '';
  const objective = typeof input.naturalLanguageObjective === 'string'
    ? input.naturalLanguageObjective.trim()
    : undefined;
  const from = typeof input.from === 'string' && input.from.trim()
    ? input.from.trim()
    : '0x000000000000000000000000000000000000cafe';
  const targetContract = typeof input.targetContract === 'string' && input.targetContract.trim()
    ? input.targetContract.trim()
    : '0x1111111111111111111111111111111111111111';

  if (!txHash && !txData && !objective) {
    return { error: 'Provide at least one of scenario, txHash, txData, or naturalLanguageObjective.' };
  }

  if (txData.length > MAX_TX_DATA_LENGTH) {
    return { error: `txData exceeds maximum allowed length (${MAX_TX_DATA_LENGTH} chars).` };
  }

  if (objective && objective.length > MAX_OBJECTIVE_LENGTH) {
    return { error: `naturalLanguageObjective exceeds maximum length (${MAX_OBJECTIVE_LENGTH} chars).` };
  }

  if (chain !== 'solana') {
    if (!EVM_ADDRESS_REGEX.test(from)) {
      return { error: 'Invalid from address (expected 0x followed by 40 hex chars).' };
    }
    if (!EVM_ADDRESS_REGEX.test(targetContract)) {
      return { error: 'Invalid targetContract address (expected 0x followed by 40 hex chars).' };
    }
    if (txHash && !EVM_TX_HASH_REGEX.test(txHash)) {
      return { error: 'Invalid EVM txHash (expected 0x followed by 64 hex chars).' };
    }
    if (txData && !HEX_CALLDATA_REGEX.test(txData)) {
      return { error: 'Invalid EVM txData (expected 0x-prefixed hexadecimal calldata).' };
    }
  } else if (txHash && !SOLANA_SIG_REGEX.test(txHash)) {
    return { error: 'Invalid Solana transaction signature (expected 43-90 base58 chars).' };
  }

  const parsedValueWei = parseUintBigInt(input.valueWei, 'valueWei');
  if (parsedValueWei.error) {
    return { error: parsedValueWei.error };
  }

  let blockTag: string | number | undefined;
  if (input.blockTag !== undefined && input.blockTag !== null && input.blockTag !== '') {
    if (typeof input.blockTag === 'number' && Number.isInteger(input.blockTag) && input.blockTag >= 0) {
      blockTag = input.blockTag;
    } else if (typeof input.blockTag === 'string') {
      const normalizedTag = input.blockTag.trim().toLowerCase();
      if (BLOCK_TAG_KEYWORDS.has(normalizedTag) || /^0x[0-9a-f]+$/.test(normalizedTag)) {
        blockTag = normalizedTag;
      } else {
        return { error: 'Invalid blockTag (expected non-negative block number, 0x hex, latest, safe, finalized, or pending).' };
      }
    } else {
      return { error: 'Invalid blockTag.' };
    }
  }

  let slippageBps: number | undefined;
  if (input.slippageBps !== undefined) {
    if (typeof input.slippageBps !== 'number' || !Number.isFinite(input.slippageBps) || input.slippageBps < 0 || input.slippageBps > 10_000) {
      return { error: 'Invalid slippageBps (expected finite number between 0 and 10000).' };
    }
    slippageBps = input.slippageBps;
  }

  let policy: AgentPolicy | undefined;
  if (input.policy !== undefined) {
    const validatedPolicy = validatePolicyObject(input.policy, chain);
    if (validatedPolicy.error) {
      return { error: validatedPolicy.error };
    }
    policy = validatedPolicy.value;
  }

  return {
    value: {
      chain,
      txHash,
      txData: txData || '0x',
      from,
      valueWei: parsedValueWei.value ?? 0n,
      blockTag,
      targetContract,
      naturalLanguageObjective: objective,
      slippageBps,
      policy,
    },
  };
}
