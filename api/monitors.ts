import { deleteMonitor, listMonitors, upsertMonitor } from '../server/store.ts';
import type { SupportedChain } from '../src/types/index.ts';
import {
  SUPPORTED_CHAINS,
  applyCorsHeaders,
  applySecurityHeaders,
  checkRateLimit,
  getQueryParam,
  isValidEvmAddress,
  parseRequestBody,
  verifyApiKey,
  type ApiRequestLike,
  type ApiResponseLike,
} from './_security.ts';

export default function handler(req: ApiRequestLike, res: ApiResponseLike) {
  applySecurityHeaders(res);
  const originAllowed = applyCorsHeaders(req, res, 'GET, POST, DELETE, OPTIONS');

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
    return res.status(200).json({ monitors: listMonitors() });
  }

  if (req.method === 'POST') {
    if (!verifyApiKey(req)) {
      return res.status(401).json({ error: 'Invalid or missing X-API-Key.' });
    }

    const raw = parseRequestBody(req);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const input = raw as Record<string, unknown>;
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const rawChain = typeof input.chain === 'string' ? input.chain.trim().toLowerCase() : 'ethereum';
    const address = typeof input.address === 'string' ? input.address.trim() : '';
    const maxDrain = input.maxDrainPercentPerBlock === undefined ? 15 : Number(input.maxDrainPercentPerBlock);
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;
    const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : undefined;

    if (!name || name.length > 80) {
      return res.status(400).json({ error: 'name is required (max 80 chars).' });
    }
    if (!SUPPORTED_CHAINS.includes(rawChain as SupportedChain)) {
      return res.status(400).json({ error: `Unsupported chain "${rawChain}".` });
    }
    const chain = rawChain as SupportedChain;
    if (chain !== 'solana' && !isValidEvmAddress(address)) {
      return res.status(400).json({ error: 'Invalid EVM address (expected 0x followed by 40 hex chars).' });
    }
    if (chain === 'solana' && !address) {
      return res.status(400).json({ error: 'Contract/program address is required.' });
    }
    if (!Number.isFinite(maxDrain) || maxDrain < 0 || maxDrain > 100) {
      return res.status(400).json({ error: 'maxDrainPercentPerBlock must be between 0 and 100.' });
    }

    try {
      const monitor = upsertMonitor({
        id,
        name,
        chain,
        address,
        maxDrainPercentPerBlock: maxDrain,
        enabled,
      });
      return res.status(id ? 200 : 201).json(monitor);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save monitor.' });
    }
  }

  if (req.method === 'DELETE') {
    if (!verifyApiKey(req)) {
      return res.status(401).json({ error: 'Invalid or missing X-API-Key.' });
    }

    const id = getQueryParam(req, 'id');
    if (!id) {
      return res.status(400).json({ error: 'Monitor id is required.' });
    }
    const deleted = deleteMonitor(id);
    if (!deleted) {
      return res.status(404).json({ error: 'Monitor not found.' });
    }
    return res.status(200).json({ deleted: true, id });
  }

  return res.status(405).json({ error: 'Method not allowed. Use GET, POST, or DELETE.' });
}
