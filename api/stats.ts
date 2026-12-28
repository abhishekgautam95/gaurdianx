import { getPlatformStats } from '../server/store.ts';
import {
  applyCorsHeaders,
  applySecurityHeaders,
  checkRateLimit,
  type ApiRequestLike,
  type ApiResponseLike,
} from './_security.ts';

export default function handler(req: ApiRequestLike, res: ApiResponseLike) {
  applySecurityHeaders(res);
  const originAllowed = applyCorsHeaders(req, res, 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    return originAllowed ? res.status(204).end() : res.status(403).json({ error: 'Origin not allowed.' });
  }

  if (!originAllowed) {
    return res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed. Use GET.' });
  }

  if (!checkRateLimit(req, res)) {
    return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  }

  return res.status(200).json(getPlatformStats());
}
