import { TransactionAnalyzer } from '../src/core/transactionAnalyzer.ts';
import { BuiltInInvariants } from '../src/core/invariantEngine.ts';
import { EvmRpcForkAdapter } from '../src/core/evmRpcForkAdapter.ts';
import { ResilientRpcManager } from '../src/providers/resilientRpcManager.ts';
import { saveAlert, saveScan } from '../server/store.ts';
import type { AnalysisReport, SupportedChain } from '../src/types/index.ts';
import {
  applyCorsHeaders,
  applySecurityHeaders,
  checkRateLimit,
  parseRequestBody,
  resolveChainRpcUrls,
  validateApiAnalyzeBody,
  type ApiRequestLike,
  type ApiResponseLike,
} from './_security.ts';

const defaultAnalyzer = new TransactionAnalyzer();

function createAnalyzerForRequest(chain: SupportedChain, targetContract: string): TransactionAnalyzer {
  if (chain === 'solana') return defaultAnalyzer;
  const rpcUrls = resolveChainRpcUrls(chain);
  if (rpcUrls.length === 0) return defaultAnalyzer;

  const rpcManager = new ResilientRpcManager({ urls: rpcUrls });
  const forkAdapter = new EvmRpcForkAdapter({ rpcManager });
  return new TransactionAnalyzer({
    forkAdapter,
    invariants: [BuiltInInvariants.maxBalanceDrainPercentage(targetContract, 15)],
  });
}

export interface ApiAnalyzeResponse {
  status: number;
  payload: (AnalysisReport & { scanId?: string }) | { error: string };
}

export async function analyzePayload(body: unknown): Promise<ApiAnalyzeResponse> {
  const { value, error } = validateApiAnalyzeBody(body);
  if (error || !value) {
    return { status: 400, payload: { error: error ?? 'Invalid request payload.' } };
  }

  let report: AnalysisReport;
  if (value.scenario) {
    report = await defaultAnalyzer.replayExploit(value.scenario);
  } else {
    const analyzer = createAnalyzerForRequest(value.chain, value.targetContract);
    report = await analyzer.analyze({
      chain: value.chain,
      txHash: value.txHash,
      from: value.from,
      to: value.targetContract,
      data: value.txData,
      valueWei: value.valueWei,
      naturalLanguageObjective: value.naturalLanguageObjective,
      slippageBps: value.slippageBps,
    }, {
      policy: value.policy,
      blockTag: value.blockTag,
    });
  }

  const stored = saveScan(report);
  if (report.riskTier === 3) {
    saveAlert({
      severity: 'critical',
      title: `Tier-3 Threat Detected (${report.chain})`,
      summary: report.explanation,
      chain: report.chain,
      targetContract: report.targetContract,
      riskScore: report.riskScore,
      riskTier: 3,
      scanId: stored.id,
      bundleHash: report.mitigation.bundleHash,
      channels: ['api'],
    });
  }
  return { status: 200, payload: { ...report, scanId: stored.id } };
}

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  applySecurityHeaders(res);
  const originAllowed = applyCorsHeaders(req, res, 'POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    return originAllowed ? res.status(204).end() : res.status(403).json({ error: 'Origin not allowed.' });
  }

  if (!originAllowed) {
    return res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  if (!checkRateLimit(req, res)) {
    return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  }

  const parsedBody = parseRequestBody(req);

  try {
    const { status, payload } = await analyzePayload(parsedBody);
    return res.status(status).json(payload);
  } catch {
    return res.status(500).json({ error: 'Internal analysis error.' });
  }
}
