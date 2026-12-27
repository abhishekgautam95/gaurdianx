import type { AnalysisReport } from '../types/index.ts';

const HISTORY_KEY = 'guardianx_scan_history';
const MAX_HISTORY_ITEMS = 15;

export interface ScanHistoryEntry {
  id: string;
  report: AnalysisReport;
}

export function loadScanHistory(): ScanHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ScanHistoryEntry => (
        Boolean(item)
        && typeof item === 'object'
        && typeof (item as ScanHistoryEntry).id === 'string'
        && Boolean((item as ScanHistoryEntry).report)
      )
    );
  } catch {
    return [];
  }
}

export function saveReportToHistory(report: AnalysisReport): ScanHistoryEntry[] {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const next: ScanHistoryEntry[] = [
    { id, report },
    ...loadScanHistory(),
  ].slice(0, MAX_HISTORY_ITEMS);

  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors gracefully
  }

  return next;
}

export function clearScanHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore storage errors
  }
}
