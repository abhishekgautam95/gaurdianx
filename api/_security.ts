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
const SOLANA_SIG_REGEX = /^[1-9A-HJ-NP-Za-km-z]{43,90}$/;
const HEX_CALLDATA_REGEX = /^0x[a-fA-F0-9]*$/;

const MAX_TX_DATA_LENGTH = 50_000;
const MAX_OBJECTIVE_LENGTH = 2_000;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

export interface ApiRequestLike {
  method?: string;
  body?: unknown;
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

export function applySecurityHeaders(res: ApiResponseLike): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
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
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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

export function checkRateLimit(
  req: ApiRequestLike,
  res: ApiResponseLike,
  maxRequests = Number(process.env.API_RATE_LIMIT) || 100
): boolean {
  const forwarded = req.headers?.['x-forwarded-for'];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : forwarded?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';

  const now = Date.now();
  const entry = rateStore.get(rawIp);

  if (!entry || now - entry.windowStart >= RATE_LIMIT_WINDOW_MS) {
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
  targetContract: string;
  naturalLanguageObjective?: string;
  slippageBps?: number;
  policy?: AgentPolicy;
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

  const slippageBps = typeof input.slippageBps === 'number' && Number.isFinite(input.slippageBps) && input.slippageBps >= 0
    ? input.slippageBps
    : undefined;

  let policy: AgentPolicy | undefined;
  if (input.policy && typeof input.policy === 'object' && !Array.isArray(input.policy)) {
    const rawPolicy = input.policy as Record<string, unknown>;
    policy = {
      maxSlippageBps: typeof rawPolicy.maxSlippageBps === 'number' && Number.isFinite(rawPolicy.maxSlippageBps) && rawPolicy.maxSlippageBps >= 0
        ? rawPolicy.maxSlippageBps
        : undefined,
      requireNaturalLanguageIntent: typeof rawPolicy.requireNaturalLanguageIntent === 'boolean'
        ? rawPolicy.requireNaturalLanguageIntent
        : undefined,
      allowedContracts: Array.isArray(rawPolicy.allowedContracts)
        ? rawPolicy.allowedContracts.filter((addr): addr is string => typeof addr === 'string' && addr.trim().length > 0).slice(0, 20)
        : undefined,
    };
  }

  return {
    value: {
      chain,
      txHash,
      txData: txData || '0x',
      targetContract,
      naturalLanguageObjective: objective,
      slippageBps,
      policy,
    },
  };
}
