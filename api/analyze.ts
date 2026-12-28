import { TransactionAnalyzer } from '../src/core/transactionAnalyzer.ts';
import type { AnalysisReport } from '../src/types/index.ts';
import {
  applyCorsHeaders,
  applySecurityHeaders,
  checkRateLimit,
  validateApiAnalyzeBody,
  type ApiRequestLike,
  type ApiResponseLike,
} from './_security.ts';

const analyzer = new TransactionAnalyzer();

export interface ApiAnalyzeResponse {
  status: number;
  payload: AnalysisReport | { error: string };
}

export async function analyzePayload(body: unknown): Promise<ApiAnalyzeResponse> {
  const { value, error } = validateApiAnalyzeBody(body);
  if (error || !value) {
    return { status: 400, payload: { error: error ?? 'Invalid request payload.' } };
  }

  const report = value.scenario
    ? await analyzer.replayExploit(value.scenario)
    : await analyzer.analyze({
        chain: value.chain,
        txHash: value.txHash,
        from: '0x000000000000000000000000000000000000cafe',
        to: value.targetContract,
        data: value.txData,
        valueWei: 0n,
        naturalLanguageObjective: value.naturalLanguageObjective,
        slippageBps: value.slippageBps,
      }, { policy: value.policy });

  return { status: 200, payload: report };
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

  const parsedBody = typeof req.body === 'string'
    ? (() => {
        try {
          return JSON.parse(req.body) as unknown;
        } catch {
          return null;
        }
      })()
    : req.body;

  const { status, payload } = await analyzePayload(parsedBody);
  return res.status(status).json(payload);
}
