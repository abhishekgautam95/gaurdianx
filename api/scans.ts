import { clearScans, deleteScan, getPlatformStats, getScan, listScans } from '../server/store.ts';
import type { RiskTier, SupportedChain } from '../src/types/index.ts';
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

  const id = getQueryParam(req, 'id');

  if (req.method === 'GET') {
    if (id) {
      const scan = getScan(id);
      if (!scan) return res.status(404).json({ error: 'Scan report not found.' });
      return res.status(200).json(scan);
    }

    const limitRaw = getQueryParam(req, 'limit');
    const limit = limitRaw ? Number(limitRaw) : 50;
    const rawChain = getQueryParam(req, 'chain')?.toLowerCase();
    const chain = rawChain && SUPPORTED_CHAINS.includes(rawChain as SupportedChain)
      ? (rawChain as SupportedChain)
      : undefined;
    const tierRaw = getQueryParam(req, 'tier');
    const tierNum = tierRaw ? Number(tierRaw) : NaN;
    const tier = (tierNum === 1 || tierNum === 2 || tierNum === 3)
      ? (tierNum as RiskTier)
      : undefined;

    return res.status(200).json({
      scans: listScans({ limit: Number.isFinite(limit) ? limit : 50, chain, tier }),
      stats: getPlatformStats(),
    });
  }

  if (req.method === 'DELETE') {
    if (!verifyApiKey(req)) {
      return res.status(401).json({ error: 'Invalid or missing X-API-Key.' });
    }

    if (id) {
      const deleted = deleteScan(id);
      if (!deleted) return res.status(404).json({ error: 'Scan report not found.' });
      return res.status(200).json({ deleted: true, id });
    }

    const cleared = clearScans();
    return res.status(200).json({ cleared });
  }

  return res.status(405).json({ error: 'Method not allowed. Use GET or DELETE.' });
}
