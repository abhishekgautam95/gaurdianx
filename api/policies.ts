import { createPolicy, deletePolicy, listPolicies } from '../server/store.ts';
import {
  applyCorsHeaders,
  applySecurityHeaders,
  checkRateLimit,
  getQueryParam,
  parseRequestBody,
  validatePolicyObject,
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
    return res.status(200).json({ policies: listPolicies() });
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
    if (!name || name.length > 80) {
      return res.status(400).json({ error: 'Policy name is required (max 80 chars).' });
    }

    const candidate = input.policy ?? {
      maxSlippageBps: input.maxSlippageBps,
      maxSingleTransferWei: input.maxSingleTransferWei,
      maxDailySpendWei: input.maxDailySpendWei,
      allowedContracts: input.allowedContracts,
      blockedSelectors: input.blockedSelectors,
      requireNaturalLanguageIntent: input.requireNaturalLanguageIntent,
    };

    const validated = validatePolicyObject(candidate);
    if (validated.error || !validated.value) {
      return res.status(400).json({ error: validated.error ?? 'Invalid policy payload.' });
    }

    try {
      const saved = createPolicy({ name, policy: validated.value });
      return res.status(201).json(saved);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save policy.' });
    }
  }

  if (req.method === 'DELETE') {
    if (!verifyApiKey(req)) {
      return res.status(401).json({ error: 'Invalid or missing X-API-Key.' });
    }

    const id = getQueryParam(req, 'id');
    if (!id) {
      return res.status(400).json({ error: 'Policy id is required.' });
    }
    const deleted = deletePolicy(id);
    if (!deleted) {
      return res.status(404).json({ error: 'Policy not found.' });
    }
    return res.status(200).json({ deleted: true, id });
  }

  return res.status(405).json({ error: 'Method not allowed. Use GET, POST, or DELETE.' });
}
