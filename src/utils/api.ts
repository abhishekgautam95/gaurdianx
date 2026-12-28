import type { AnalysisReport, ReplayScenarioId, RiskTier, SupportedChain } from '../types/index.ts';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
const API_KEY_STORAGE = 'guardianx_api_key';

export function getStoredApiKey(): string {
  try {
    return sessionStorage.getItem(API_KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function setStoredApiKey(key: string): void {
  try {
    if (key.trim()) {
      sessionStorage.setItem(API_KEY_STORAGE, key.trim());
    } else {
      sessionStorage.removeItem(API_KEY_STORAGE);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getEventsUrl(): string {
  return `${API_BASE}/api/events`;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  mode: string;
  authRequired: boolean;
  liveRpcChains: SupportedChain[];
  supportedChains: SupportedChain[];
  database?: {
    scans: number;
    activeMonitors: number;
    savedPolicies: number;
  };
}

export interface StoredScanDTO {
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

export interface MonitorDTO {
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

export interface PolicyDTO {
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

export interface StatsDTO {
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

export type AnalyzedReportResponse = AnalysisReport & { scanId?: string };

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const apiKey = getStoredApiKey();
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(apiKey ? { 'X-API-Key': apiKey } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data && typeof data === 'object' && 'error' in data
      ? String((data as { error: unknown }).error)
      : `API returned HTTP ${response.status}`;
    throw new Error(message);
  }
  return data as T;
}

export function getApiBase(): string {
  return API_BASE;
}

export function fetchHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/api/health');
}

export function fetchStats(): Promise<StatsDTO> {
  return apiRequest<StatsDTO>('/api/stats');
}

export function postAnalyze(payload: {
  scenario?: ReplayScenarioId;
  chain?: SupportedChain;
  txHash?: string;
  targetContract?: string;
  txData?: string;
  naturalLanguageObjective?: string;
  slippageBps?: number;
  policy?: {
    maxSlippageBps?: number;
    maxSingleTransferWei?: string;
    maxDailySpendWei?: string;
    allowedContracts?: string[];
    blockedSelectors?: string[];
    requireNaturalLanguageIntent?: boolean;
  };
}): Promise<AnalyzedReportResponse> {
  return apiRequest<AnalyzedReportResponse>('/api/analyze', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchScans(limit = 20): Promise<{ scans: StoredScanDTO[]; stats: StatsDTO }> {
  return apiRequest<{ scans: StoredScanDTO[]; stats: StatsDTO }>(`/api/scans?limit=${limit}`);
}

export function fetchScanById(id: string): Promise<StoredScanDTO> {
  return apiRequest<StoredScanDTO>(`/api/scans/${encodeURIComponent(id)}`);
}

export function deleteScanById(id: string): Promise<{ deleted: boolean; id: string }> {
  return apiRequest<{ deleted: boolean; id: string }>(`/api/scans/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function clearAllScans(): Promise<{ cleared: number }> {
  return apiRequest<{ cleared: number }>('/api/scans', { method: 'DELETE' });
}

export function fetchMonitors(): Promise<{ monitors: MonitorDTO[] }> {
  return apiRequest<{ monitors: MonitorDTO[] }>('/api/monitors');
}

export function saveMonitor(payload: {
  id?: string;
  name: string;
  chain: SupportedChain;
  address: string;
  maxDrainPercentPerBlock: number;
  enabled?: boolean;
}): Promise<MonitorDTO> {
  return apiRequest<MonitorDTO>('/api/monitors', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteMonitorById(id: string): Promise<{ deleted: boolean; id: string }> {
  return apiRequest<{ deleted: boolean; id: string }>(`/api/monitors/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function fetchPolicies(): Promise<{ policies: PolicyDTO[] }> {
  return apiRequest<{ policies: PolicyDTO[] }>('/api/policies');
}

export function createSavedPolicy(payload: {
  name: string;
  maxSlippageBps?: number;
  maxSingleTransferWei?: string;
  maxDailySpendWei?: string;
  allowedContracts?: string[];
  blockedSelectors?: string[];
  requireNaturalLanguageIntent?: boolean;
}): Promise<PolicyDTO> {
  return apiRequest<PolicyDTO>('/api/policies', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface AlertDTO {
  id: string;
  severity: 'info' | 'low' | 'medium' | 'high' | 'critical';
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

export function fetchAlerts(limit = 20): Promise<{ alerts: AlertDTO[] }> {
  return apiRequest<{ alerts: AlertDTO[] }>(`/api/alerts?limit=${limit}`);
}

export function clearAllAlerts(): Promise<{ cleared: number }> {
  return apiRequest<{ cleared: number }>('/api/alerts', { method: 'DELETE' });
}

export function deletePolicyById(id: string): Promise<{ deleted: boolean; id: string }> {
  return apiRequest<{ deleted: boolean; id: string }>(`/api/policies/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
