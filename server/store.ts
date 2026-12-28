import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { publishEvent } from './events.ts';
import type { AgentPolicy, AnalysisReport, RiskTier, Severity, SupportedChain } from '../src/types/index.ts';

export interface StoredScanRecord {
  id: string;
  createdAt: string;
  chain: SupportedChain;
  targetContract: string;
  txHash: string | null;
  riskScore: number;
  riskTier: RiskTier;
  verdict: string;
  mode: AnalysisReport['mode'];
  report: AnalysisReport;
}

export interface MonitoredContractRecord {
  id: string;
  name: string;
  chain: SupportedChain;
  address: string;
  maxDrainPercentPerBlock: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastCheckedAt: string | null;
  lastRiskTier: RiskTier | null;
}

export interface SavedPolicyRecord {
  id: string;
  name: string;
  maxSlippageBps?: number;
  maxSingleTransferWei?: string;
  maxDailySpendWei?: string;
  allowedContracts?: string[];
  blockedSelectors?: string[];
  requireNaturalLanguageIntent?: boolean;
  createdAt: string;
}

export interface AlertLogRecord {
  id: string;
  severity: Severity;
  title: string;
  summary: string;
  chain: SupportedChain;
  targetContract: string;
  riskScore: number;
  riskTier: RiskTier;
  scanId: string | null;
  bundleHash: string | null;
  channels: string[];
  createdAt: string;
}

export interface DatabaseSnapshot {
  version: 1;
  scans: StoredScanRecord[];
  monitors: MonitoredContractRecord[];
  policies: SavedPolicyRecord[];
  alerts: AlertLogRecord[];
}

export interface PlatformStats {
  totalScans: number;
  tierCounts: {
    tier1: number;
    tier2: number;
    tier3: number;
  };
  criticalRatePercent: number;
  activeMonitors: number;
  totalMonitors: number;
  savedPolicies: number;
  alertsCount: number;
  byChain: Record<string, number>;
  recentScans: Array<{
    id: string;
    chain: SupportedChain;
    targetContract: string;
    riskScore: number;
    riskTier: RiskTier;
    createdAt: string;
  }>;
}

const MAX_SCANS = 200;
const MAX_MONITORS = 100;
const MAX_POLICIES = 50;
const MAX_ALERTS = 200;

const DEFAULT_DB: DatabaseSnapshot = {
  version: 1,
  scans: [],
  monitors: [],
  policies: [
    {
      id: 'pol-default-treasury',
      name: 'Treasury Strict Guard',
      maxSlippageBps: 50,
      maxSingleTransferWei: '5000000000000000000',
      maxDailySpendWei: '25000000000000000000',
      blockedSelectors: ['0x3659cfe6', '0x4f1ef286', '0xf2fde38b', '0x853828b6'],
      requireNaturalLanguageIntent: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  alerts: [],
};

function resolveDefaultDataFile(): string {
  const configured = process.env.GUARDIANX_DATA_FILE?.trim();
  if (configured) return path.resolve(configured);
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return path.join(os.tmpdir(), 'guardianx-db.json');
  }
  return path.resolve(process.cwd(), 'data', 'guardianx-db.json');
}

function cloneDefault(): DatabaseSnapshot {
  return {
    version: 1,
    scans: [],
    monitors: [],
    policies: DEFAULT_DB.policies.map((p) => ({
      ...p,
      allowedContracts: p.allowedContracts ? [...p.allowedContracts] : undefined,
      blockedSelectors: p.blockedSelectors ? [...p.blockedSelectors] : undefined,
    })),
    alerts: [],
  };
}

let cachedFilePath: string | null = null;
let cachedDb: DatabaseSnapshot | null = null;

function ensureLoaded(): { db: DatabaseSnapshot; filePath: string } {
  const filePath = resolveDefaultDataFile();
  if (cachedDb && cachedFilePath === filePath) {
    return { db: cachedDb, filePath };
  }

  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseSnapshot>;
      cachedDb = {
        version: 1,
        scans: Array.isArray(parsed.scans) ? parsed.scans : [],
        monitors: Array.isArray(parsed.monitors) ? parsed.monitors : [],
        policies: Array.isArray(parsed.policies) ? parsed.policies : cloneDefault().policies,
        alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
      };
      cachedFilePath = filePath;
      return { db: cachedDb, filePath };
    }
  } catch {
    // Fall back to clean initialized snapshot if file is unreadable or corrupt
  }

  cachedDb = cloneDefault();
  cachedFilePath = filePath;
  return { db: cachedDb, filePath };
}

function persist(db: DatabaseSnapshot, filePath: string): void {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Keep operating in-memory on read-only environments
  }
}

function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
}

/** Resets in-memory cache so tests switching GUARDIANX_DATA_FILE get clean isolation. */
export function resetStoreCache(): void {
  cachedDb = null;
  cachedFilePath = null;
}

export function saveScan(report: AnalysisReport): StoredScanRecord {
  const { db, filePath } = ensureLoaded();
  const record: StoredScanRecord = {
    id: generateId('scan'),
    createdAt: new Date().toISOString(),
    chain: report.chain,
    targetContract: report.targetContract,
    txHash: report.txHash,
    riskScore: report.riskScore,
    riskTier: report.riskTier,
    verdict: report.verdict,
    mode: report.mode,
    report,
  };

  db.scans = [record, ...db.scans].slice(0, MAX_SCANS);

  // Update matching monitor's lastRiskTier / lastCheckedAt automatically
  const targetLower = report.targetContract.toLowerCase();
  for (const monitor of db.monitors) {
    if (monitor.chain === report.chain && monitor.address.toLowerCase() === targetLower) {
      monitor.lastCheckedAt = record.createdAt;
      monitor.lastRiskTier = report.riskTier;
    }
  }

  persist(db, filePath);
  publishEvent('scan.created', {
    id: record.id,
    chain: record.chain,
    riskTier: record.riskTier,
    riskScore: record.riskScore,
    targetContract: record.targetContract,
  });
  return record;
}

export function listScans(filter?: {
  limit?: number;
  chain?: SupportedChain;
  tier?: RiskTier;
}): StoredScanRecord[] {
  const { db } = ensureLoaded();
  const limit = Math.max(1, Math.min(200, filter?.limit ?? 50));
  return db.scans
    .filter((scan) => (!filter?.chain || scan.chain === filter.chain))
    .filter((scan) => (!filter?.tier || scan.riskTier === filter.tier))
    .slice(0, limit);
}

export function getScan(id: string): StoredScanRecord | null {
  const { db } = ensureLoaded();
  return db.scans.find((s) => s.id === id) ?? null;
}

export function deleteScan(id: string): boolean {
  const { db, filePath } = ensureLoaded();
  const prevLen = db.scans.length;
  db.scans = db.scans.filter((s) => s.id !== id);
  if (db.scans.length === prevLen) return false;
  persist(db, filePath);
  publishEvent('scan.deleted', { id });
  return true;
}

export function clearScans(): number {
  const { db, filePath } = ensureLoaded();
  const count = db.scans.length;
  db.scans = [];
  persist(db, filePath);
  publishEvent('scans.cleared', { cleared: count });
  return count;
}

export function listMonitors(): MonitoredContractRecord[] {
  const { db } = ensureLoaded();
  return [...db.monitors];
}

export function upsertMonitor(input: {
  id?: string;
  name: string;
  chain: SupportedChain;
  address: string;
  maxDrainPercentPerBlock: number;
  enabled?: boolean;
}): MonitoredContractRecord {
  const { db, filePath } = ensureLoaded();
  const now = new Date().toISOString();

  const existing = input.id
    ? db.monitors.find((m) => m.id === input.id)
    : db.monitors.find(
        (m) => m.chain === input.chain && m.address.toLowerCase() === input.address.toLowerCase()
      );

  if (existing) {
    existing.name = input.name;
    existing.chain = input.chain;
    existing.address = input.address;
    existing.maxDrainPercentPerBlock = input.maxDrainPercentPerBlock;
    existing.enabled = input.enabled ?? existing.enabled;
    existing.updatedAt = now;
    persist(db, filePath);
    publishEvent('monitor.updated', { id: existing.id, chain: existing.chain, enabled: existing.enabled });
    return existing;
  }

  if (db.monitors.length >= MAX_MONITORS) {
    throw new Error(`Maximum monitor limit reached (${MAX_MONITORS}).`);
  }

  const record: MonitoredContractRecord = {
    id: generateId('mon'),
    name: input.name,
    chain: input.chain,
    address: input.address,
    maxDrainPercentPerBlock: input.maxDrainPercentPerBlock,
    enabled: input.enabled ?? true,
    createdAt: now,
    updatedAt: now,
    lastCheckedAt: null,
    lastRiskTier: null,
  };

  db.monitors = [record, ...db.monitors];
  persist(db, filePath);
  publishEvent('monitor.updated', { id: record.id, chain: record.chain, enabled: record.enabled });
  return record;
}

export function deleteMonitor(id: string): boolean {
  const { db, filePath } = ensureLoaded();
  const prevLen = db.monitors.length;
  db.monitors = db.monitors.filter((m) => m.id !== id);
  if (db.monitors.length === prevLen) return false;
  persist(db, filePath);
  publishEvent('monitor.deleted', { id });
  return true;
}

export function listPolicies(): SavedPolicyRecord[] {
  const { db } = ensureLoaded();
  return [...db.policies];
}

export function createPolicy(input: {
  name: string;
  policy: AgentPolicy;
}): SavedPolicyRecord {
  const { db, filePath } = ensureLoaded();
  if (db.policies.length >= MAX_POLICIES) {
    throw new Error(`Maximum policy limit reached (${MAX_POLICIES}).`);
  }

  const record: SavedPolicyRecord = {
    id: generateId('pol'),
    name: input.name,
    maxSlippageBps: input.policy.maxSlippageBps,
    maxSingleTransferWei: input.policy.maxSingleTransferWei?.toString(),
    maxDailySpendWei: input.policy.maxDailySpendWei?.toString(),
    allowedContracts: input.policy.allowedContracts ? [...input.policy.allowedContracts] : undefined,
    blockedSelectors: input.policy.blockedSelectors ? [...input.policy.blockedSelectors] : undefined,
    requireNaturalLanguageIntent: input.policy.requireNaturalLanguageIntent,
    createdAt: new Date().toISOString(),
  };

  db.policies = [record, ...db.policies];
  persist(db, filePath);
  publishEvent('policy.created', { id: record.id, name: record.name });
  return record;
}

export function deletePolicy(id: string): boolean {
  const { db, filePath } = ensureLoaded();
  const prevLen = db.policies.length;
  db.policies = db.policies.filter((p) => p.id !== id);
  if (db.policies.length === prevLen) return false;
  persist(db, filePath);
  publishEvent('policy.deleted', { id });
  return true;
}

export function saveAlert(input: Omit<AlertLogRecord, 'id' | 'createdAt'>): AlertLogRecord {
  const { db, filePath } = ensureLoaded();
  const record: AlertLogRecord = {
    ...input,
    id: generateId('alert'),
    createdAt: new Date().toISOString(),
  };
  db.alerts = [record, ...db.alerts].slice(0, MAX_ALERTS);
  persist(db, filePath);
  publishEvent('alert.created', {
    id: record.id,
    severity: record.severity,
    chain: record.chain,
    riskTier: record.riskTier,
    title: record.title,
  });
  return record;
}

export function listAlerts(filter?: {
  limit?: number;
  severity?: Severity;
  chain?: SupportedChain;
}): AlertLogRecord[] {
  const { db } = ensureLoaded();
  const limit = Math.max(1, Math.min(200, filter?.limit ?? 50));
  return db.alerts
    .filter((a) => (!filter?.severity || a.severity === filter.severity))
    .filter((a) => (!filter?.chain || a.chain === filter.chain))
    .slice(0, limit);
}

export function clearAlerts(): number {
  const { db, filePath } = ensureLoaded();
  const count = db.alerts.length;
  db.alerts = [];
  persist(db, filePath);
  publishEvent('alerts.cleared', { cleared: count });
  return count;
}

export function getPlatformStats(): PlatformStats {
  const { db } = ensureLoaded();
  const tierCounts = { tier1: 0, tier2: 0, tier3: 0 };
  const byChain: Record<string, number> = {};

  for (const scan of db.scans) {
    if (scan.riskTier === 1) tierCounts.tier1 += 1;
    else if (scan.riskTier === 2) tierCounts.tier2 += 1;
    else tierCounts.tier3 += 1;
    byChain[scan.chain] = (byChain[scan.chain] ?? 0) + 1;
  }

  const totalScans = db.scans.length;
  const criticalRatePercent = totalScans > 0
    ? Number(((tierCounts.tier3 / totalScans) * 100).toFixed(1))
    : 0;

  return {
    totalScans,
    tierCounts,
    criticalRatePercent,
    activeMonitors: db.monitors.filter((m) => m.enabled).length,
    totalMonitors: db.monitors.length,
    savedPolicies: db.policies.length,
    alertsCount: db.alerts.length,
    byChain,
    recentScans: db.scans.slice(0, 8).map((s) => ({
      id: s.id,
      chain: s.chain,
      targetContract: s.targetContract,
      riskScore: s.riskScore,
      riskTier: s.riskTier,
      createdAt: s.createdAt,
    })),
  };
}
