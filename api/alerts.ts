import { clearAlerts, listAlerts } from '../server/store.ts';
import type { Severity, SupportedChain } from '../src/types/index.ts';
import {
  SUPPORTED_CHAINS,
  applyCorsHeaders,
  applySecurityHeaders,
  checkRateLimit,
  getQueryParam,
  verifyApiKey,
  type ApiRequestLike,
  type ApiResponseLike,
} from './_security.ts';

const SEVERITIES = new Set<Severity>(['info', 'low', 'medium', 'high', 'critical']);

export default function handler(req: ApiRequestLike, res: ApiResponseLike) {
  applySecurityHeaders(res);
  const originAllowed = applyCorsHeaders(req, res, 'GET, DELETE, OPTIONS');

  if (req.method === 'OPTIONS') {
    return originAllowed ? res.status(204).end() : res.status(403).json({ error: 'Origin not allowed.' });
  }

  if (!originAllowed) {
    return res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
  }

  if (!checkRateLimit(req, res)) {
    return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  }

  if (req.method === 'GET') {
    const limitRaw = getQueryParam(req, 'limit');
    const limit = limitRaw ? Number(limitRaw) : 50;
    const rawSeverity = getQueryParam(req, 'severity')?.toLowerCase();
    const severity = rawSeverity && SEVERITIES.has(rawSeverity as Severity)
      ? (rawSeverity as Severity)
      : undefined;
    const rawChain = getQueryParam(req, 'chain')?.toLowerCase();
    const chain = rawChain && SUPPORTED_CHAINS.includes(rawChain as SupportedChain)
      ? (rawChain as SupportedChain)
      : undefined;

    return res.status(200).json({
      alerts: listAlerts({
        limit: Number.isFinite(limit) ? limit : 50,
        severity,
        chain,
      }),
    });
  }

  if (req.method === 'DELETE') {
    if (!verifyApiKey(req)) {
      return res.status(401).json({ error: 'Invalid or missing X-API-Key.' });
    }
    const cleared = clearAlerts();
    return res.status(200).json({ cleared });
  }

  return res.status(405).json({ error: 'Method not allowed. Use GET or DELETE.' });
}
