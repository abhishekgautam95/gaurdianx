import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Plus,
  Trash2,
  Power,
  RefreshCw,
  AlertTriangle,
  Database,
} from 'lucide-react';
import {
  createSavedPolicy,
  deleteMonitorById,
  deletePolicyById,
  fetchHealth,
  fetchMonitors,
  fetchPolicies,
  fetchStats,
  saveMonitor,
  type HealthResponse,
  type MonitorDTO,
  type PolicyDTO,
  type StatsDTO,
} from '../utils/api';
import type { SupportedChain } from '../types/index';

const CHAINS: SupportedChain[] = [
  'ethereum',
  'arbitrum',
  'base',
  'optimism',
  'avalanche',
  'polygon',
  'solana',
];

const Monitors = () => {
  const [online, setOnline] = useState<boolean | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [stats, setStats] = useState<StatsDTO | null>(null);
  const [monitors, setMonitors] = useState<MonitorDTO[]>([]);
  const [policies, setPolicies] = useState<PolicyDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Monitor form state
  const [monName, setMonName] = useState('');
  const [monChain, setMonChain] = useState<SupportedChain>('ethereum');
  const [monAddress, setMonAddress] = useState('');
  const [monMaxDrain, setMonMaxDrain] = useState('15');
  const [savingMonitor, setSavingMonitor] = useState(false);

  // Policy form state
  const [polName, setPolName] = useState('');
  const [polSlippage, setPolSlippage] = useState('100');
  const [polMaxTransferEth, setPolMaxTransferEth] = useState('2');
  const [polBlockedSelectors, setPolBlockedSelectors] = useState('0xf2fde38b, 0x3659cfe6');
  const [polRequireIntent, setPolRequireIntent] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [h, s, m, p] = await Promise.all([
        fetchHealth(),
        fetchStats(),
        fetchMonitors(),
        fetchPolicies(),
      ]);
      setOnline(true);
      setHealth(h);
      setStats(s);
      setMonitors(m.monitors);
      setPolicies(p.policies);
    } catch (err) {
      setOnline(false);
      setError(
        err instanceof Error
          ? `${err.message} — start the fullstack backend with "npm run dev:full" or "npm start".`
          : 'Backend API unavailable.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleAddMonitor = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingMonitor(true);
    try {
      const created = await saveMonitor({
        name: monName.trim(),
        chain: monChain,
        address: monAddress.trim(),
        maxDrainPercentPerBlock: Number(monMaxDrain) || 15,
        enabled: true,
      });
      setMonitors((prev) => [created, ...prev.filter((m) => m.id !== created.id)]);
      setMonName('');
      setMonAddress('');
      setStats(await fetchStats());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save monitor.');
    } finally {
      setSavingMonitor(false);
    }
  };

  const handleToggleMonitor = async (monitor: MonitorDTO) => {
    setError(null);
    try {
      const updated = await saveMonitor({
        id: monitor.id,
        name: monitor.name,
        chain: monitor.chain,
        address: monitor.address,
        maxDrainPercentPerBlock: monitor.maxDrainPercentPerBlock,
        enabled: !monitor.enabled,
      });
      setMonitors((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setStats(await fetchStats());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update monitor.');
    }
  };

  const handleDeleteMonitor = async (id: string) => {
    setError(null);
    try {
      await deleteMonitorById(id);
      setMonitors((prev) => prev.filter((m) => m.id !== id));
      setStats(await fetchStats());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete monitor.');
    }
  };

  const handleAddPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingPolicy(true);
    try {
      const selectors = polBlockedSelectors
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const maxEthNum = Number(polMaxTransferEth);
      const maxSingleTransferWei = Number.isFinite(maxEthNum) && maxEthNum >= 0
        ? (BigInt(Math.round(maxEthNum * 1000)) * 10n ** 15n).toString()
        : undefined;

      const created = await createSavedPolicy({
        name: polName.trim(),
        maxSlippageBps: Number(polSlippage) || undefined,
        maxSingleTransferWei,
        blockedSelectors: selectors.length > 0 ? selectors : undefined,
        requireNaturalLanguageIntent: polRequireIntent,
      });
      setPolicies((prev) => [created, ...prev]);
      setPolName('');
      setStats(await fetchStats());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save policy.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleDeletePolicy = async (id: string) => {
    setError(null);
    try {
      await deletePolicyById(id);
      setPolicies((prev) => prev.filter((p) => p.id !== id));
      setStats(await fetchStats());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete policy.');
    }
  };

  return (
    <div className="min-h-screen py-14">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <motion.div
          initial={{ y: 18, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="flex flex-wrap items-end justify-between gap-4"
        >
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900/80 border border-slate-700/70 text-[11px] font-mono text-sky-300 mb-3">
              <Database className="h-3.5 w-3.5 text-emerald-400" />
              {online === true
                ? `Backend Connected · ${health?.mode ?? 'ready'}`
                : online === false
                  ? 'Backend Offline'
                  : 'Connecting to API...'}
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              Monitoring Console &amp; Policies
            </h1>
            <p className="text-slate-400 mt-1.5 max-w-2xl text-sm">
              Manage persisted smart contract monitors, reusable AI Agent Firewall policies, and live scan telemetry backed by the GuardianX REST API.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="gx-btn-secondary px-4 py-2 text-xs rounded-lg"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </motion.div>

        {error && (
          <div role="alert" className="gx-card border-amber-500/35 bg-amber-950/25 p-4 flex items-start gap-3 text-sm text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Live Telemetry Stat Cards */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="gx-card-interactive p-5">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-sky-400/70 to-transparent" />
            <div className="flex items-center justify-between text-xs font-mono text-slate-400 mb-2">
              <span>PERSISTED SCANS</span>
              <Activity className="h-4 w-4 text-sky-400" />
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums text-white">{stats?.totalScans ?? 0}</div>
          </div>
          <div className="gx-card-interactive p-5">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-rose-400/70 to-transparent" />
            <div className="flex items-center justify-between text-xs font-mono text-slate-400 mb-2">
              <span>TIER-3 BLOCKED</span>
              <ShieldAlert className="h-4 w-4 text-rose-400" />
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums text-rose-400">
              {stats?.tierCounts.tier3 ?? 0}
              <span className="text-xs font-normal text-slate-400 ml-2">{stats?.criticalRatePercent ?? 0}%</span>
            </div>
          </div>
          <div className="gx-card-interactive p-5">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-emerald-400/70 to-transparent" />
            <div className="flex items-center justify-between text-xs font-mono text-slate-400 mb-2">
              <span>ACTIVE MONITORS</span>
              <Shield className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums text-emerald-400">
              {stats?.activeMonitors ?? 0}
              <span className="text-xs font-normal text-slate-400 ml-2">/ {stats?.totalMonitors ?? 0}</span>
            </div>
          </div>
          <div className="gx-card-interactive p-5">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-violet-400/70 to-transparent" />
            <div className="flex items-center justify-between text-xs font-mono text-slate-400 mb-2">
              <span>SAVED POLICIES</span>
              <SlidersHorizontal className="h-4 w-4 text-violet-400" />
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums text-violet-300">{stats?.savedPolicies ?? 0}</div>
          </div>
        </div>

        {/* Monitored Contracts */}
        <section className="gx-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-white">Protected Contract Monitors</h2>
              <p className="text-xs text-slate-400 mt-0.5">Tracked across scans; last risk tier updates automatically on every POST /api/analyze call.</p>
            </div>
          </div>

          <form onSubmit={handleAddMonitor} className="grid sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-3">
              <label htmlFor="mon-name" className="block text-xs text-slate-400 mb-1.5">Contract Label</label>
              <input
                id="mon-name"
                required
                placeholder="Core Vault"
                value={monName}
                onChange={(e) => setMonName(e.target.value)}
                className="gx-input py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="mon-chain" className="block text-xs text-slate-400 mb-1.5">Chain</label>
              <select
                id="mon-chain"
                value={monChain}
                onChange={(e) => setMonChain(e.target.value as SupportedChain)}
                className="gx-input py-2 text-xs"
              >
                {CHAINS.map((c) => (
                  <option key={c} value={c}>{c.toUpperCase()}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-4">
              <label htmlFor="mon-addr" className="block text-xs text-slate-400 mb-1.5">Address</label>
              <input
                id="mon-addr"
                required
                placeholder="0x27182842E098f60e3D576794A5bFFb0777E025d3"
                value={monAddress}
                onChange={(e) => setMonAddress(e.target.value)}
                className="gx-input py-2 text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-1">
              <label htmlFor="mon-drain" className="block text-xs text-slate-400 mb-1.5">Max %</label>
              <input
                id="mon-drain"
                type="number"
                min="0"
                max="100"
                value={monMaxDrain}
                onChange={(e) => setMonMaxDrain(e.target.value)}
                className="gx-input py-2 text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" disabled={savingMonitor || !online} className="gx-btn-primary w-full py-2 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Add Monitor
              </button>
            </div>
          </form>

          {monitors.length === 0 ? (
            <div className="gx-card-sub p-6 text-center text-xs text-slate-400">
              No contract monitors configured yet. Add one above to track automated risk tiers.
            </div>
          ) : (
            <div className="space-y-2">
              {monitors.map((mon) => (
                <div key={mon.id} className="gx-card-sub px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${mon.enabled ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                      <span className="font-semibold text-white">{mon.name}</span>
                      <span className="font-mono uppercase text-[10px] px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                        {mon.chain}
                      </span>
                      <span className="font-mono text-amber-300">max {mon.maxDrainPercentPerBlock}%/blk</span>
                      {mon.lastRiskTier !== null && (
                        <span className={`font-mono px-2 py-0.5 rounded border ${
                          mon.lastRiskTier === 3
                            ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                            : mon.lastRiskTier === 2
                              ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                              : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                        }`}>
                          Last: T{mon.lastRiskTier}
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-slate-400 mt-1 break-all">{mon.address}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleMonitor(mon)}
                      className="gx-btn-secondary px-2.5 py-1.5 text-[11px] rounded-lg"
                    >
                      <Power className={`h-3 w-3 ${mon.enabled ? 'text-emerald-400' : 'text-slate-400'}`} />
                      {mon.enabled ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete monitor ${mon.name}`}
                      onClick={() => void handleDeleteMonitor(mon.id)}
                      className="gx-btn-ghost p-1.5 hover:text-rose-300 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Saved Firewall Policies */}
        <section className="gx-card p-6 space-y-5">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-white">Saved AI Agent Firewall Policies</h2>
            <p className="text-xs text-slate-400 mt-0.5">Reusable policies stored on the backend and selectable with one click inside Attack Sandbox.</p>
          </div>

          <form onSubmit={handleAddPolicy} className="grid sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-3">
              <label htmlFor="pol-name" className="block text-xs text-slate-400 mb-1.5">Policy Name</label>
              <input
                id="pol-name"
                required
                placeholder="Agent Safe Mode"
                value={polName}
                onChange={(e) => setPolName(e.target.value)}
                className="gx-input py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="pol-slip" className="block text-xs text-slate-400 mb-1.5">Max Slippage (bps)</label>
              <input
                id="pol-slip"
                type="number"
                min="0"
                max="10000"
                value={polSlippage}
                onChange={(e) => setPolSlippage(e.target.value)}
                className="gx-input py-2 text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="pol-eth" className="block text-xs text-slate-400 mb-1.5">Max Single Tx (ETH)</label>
              <input
                id="pol-eth"
                type="number"
                min="0"
                step="0.1"
                value={polMaxTransferEth}
                onChange={(e) => setPolMaxTransferEth(e.target.value)}
                className="gx-input py-2 text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="pol-sel" className="block text-xs text-slate-400 mb-1.5">Blocked Selectors</label>
              <input
                id="pol-sel"
                value={polBlockedSelectors}
                onChange={(e) => setPolBlockedSelectors(e.target.value)}
                className="gx-input py-2 text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" disabled={savingPolicy || !online} className="gx-btn-violet w-full py-2 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Save Policy
              </button>
            </div>
            <label className="sm:col-span-12 flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={polRequireIntent}
                onChange={(e) => setPolRequireIntent(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 accent-violet-500"
              />
              Require natural-language objective on every agent transaction
            </label>
          </form>

          <div className="grid sm:grid-cols-2 gap-3">
            {policies.map((pol) => (
              <div key={pol.id} className="gx-card-sub p-4 flex items-start justify-between gap-3 text-xs">
                <div className="space-y-1.5 min-w-0">
                  <div className="font-semibold text-white">{pol.name}</div>
                  <div className="flex flex-wrap gap-2 font-mono text-[11px] text-slate-300">
                    {pol.maxSlippageBps !== undefined && (
                      <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800">
                        slip ≤ {pol.maxSlippageBps} bps
                      </span>
                    )}
                    {pol.requireNaturalLanguageIntent && (
                      <span className="px-2 py-0.5 rounded bg-violet-500/10 border border-violet-500/25 text-violet-300">
                        intent required
                      </span>
                    )}
                    {pol.blockedSelectors && pol.blockedSelectors.length > 0 && (
                      <span className="px-2 py-0.5 rounded bg-rose-500/10 border border-rose-500/25 text-rose-300">
                        {pol.blockedSelectors.length} selectors blocked
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Delete policy ${pol.name}`}
                  onClick={() => void handleDeletePolicy(pol.id)}
                  className="gx-btn-ghost p-1.5 hover:text-rose-300 hover:bg-rose-500/10 shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

export default Monitors;
