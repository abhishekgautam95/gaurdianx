import { DEFAULT_MEV_BUILDERS } from '../src/relays/multiBuilderBroadcaster.ts';
import { getPlatformStats } from '../server/store.ts';
import {
  SUPPORTED_CHAINS,
  applyCorsHeaders,
  applySecurityHeaders,
  checkRateLimit,
  resolveChainRpcUrls,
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

  if (!checkRateLimit(req, res)) {
    return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  }

  const liveRpcChains = SUPPORTED_CHAINS.filter(
    (chain) => chain !== 'solana' && resolveChainRpcUrls(chain).length > 0
  );
  const stats = getPlatformStats();

  return res.status(200).json({
    status: 'OK',
    service: 'GuardianX Fullstack Security Engine',
    version: '2.2.0',
    mode: liveRpcChains.length > 0 ? 'live-rpc-enabled' : 'deterministic-poe-demo',
    authRequired: Boolean(process.env.GUARDIANX_API_KEY?.trim()),
    liveRpcChains,
    supportedChains: SUPPORTED_CHAINS,
    database: {
      scans: stats.totalScans,
      activeMonitors: stats.activeMonitors,
      savedPolicies: stats.savedPolicies,
      alerts: stats.alertsCount,
    },
    builders: DEFAULT_MEV_BUILDERS.map((b) => ({
      builder: b.builder,
      endpoint: b.endpoint,
      status: 'READY',
    })),
    timestamp: new Date().toISOString(),
  });
}
