import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Shield,
  Zap,
  Lock,
  Cpu,
  Radio,
  ArrowRight,
  Play,
  FileCode2,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { REPLAY_BENCHMARKS } from '../core/mockAttackEngine';
import { TransactionAnalyzer } from '../core/transactionAnalyzer';
import { fetchStats, postAnalyze, type StatsDTO } from '../utils/api';
import { saveReportToHistory } from '../utils/history';
import type { ReplayScenarioId } from '../types/index';

const sharedAnalyzer = new TransactionAnalyzer();

const Home = () => {
  const navigate = useNavigate();
  const [liveStats, setLiveStats] = useState<StatsDTO | null>(null);

  useEffect(() => {
    let active = true;
    fetchStats()
      .then((s) => {
        if (active) setLiveStats(s);
      })
      .catch(() => {
        // Backend offline in static demo mode
      });
    return () => {
      active = false;
    };
  }, []);

  const pillars = [
    {
      icon: <FileCode2 className="h-5 w-5 text-amber-400" />,
      iconWrap: 'bg-amber-500/10 border-amber-500/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]',
      accentBar: 'from-amber-400/70 via-amber-400/20 to-transparent',
      title: 'Proof-of-Exploit (PoE) Engine',
      description: 'Validates state invariants in ephemeral forks and auto-generates runnable Foundry (.t.sol) exploit tests.',
    },
    {
      icon: <Radio className="h-5 w-5 text-violet-400" />,
      iconWrap: 'bg-violet-500/10 border-violet-500/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]',
      accentBar: 'from-violet-400/70 via-violet-400/20 to-transparent',
      title: '4-Builder Private Circuit Breaker',
      description: 'Prepares Tier-3 pause() & sweepToSafeTreasury() bundles across Flashbots, Titan, Beaverbuild, and MEV-Blocker.',
    },
    {
      icon: <Lock className="h-5 w-5 text-emerald-400" />,
      iconWrap: 'bg-emerald-500/10 border-emerald-500/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]',
      accentBar: 'from-emerald-400/70 via-emerald-400/20 to-transparent',
      title: 'Non-Custodial Safe{Wallet} Module',
      description: 'Solidity 0.8.20 module hardcoding allowlisted selectors and an immutable SAFE_TREASURY sweep target.',
    },
    {
      icon: <Cpu className="h-5 w-5 text-sky-400" />,
      iconWrap: 'bg-sky-500/10 border-sky-500/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]',
      accentBar: 'from-sky-400/70 via-sky-400/20 to-transparent',
      title: 'AI Agent Runtime Firewall',
      description: 'Drop-in middleware for Viem, Ethers, LangChain, AgentKit & ElizaOS blocking prompt injections and policy breaches.',
    },
  ];

  const handleReplay = async (scenarioId: ReplayScenarioId) => {
    try {
      const apiReport = await postAnalyze({ scenario: scenarioId });
      localStorage.setItem('guardianx_last_report', JSON.stringify(apiReport));
      saveReportToHistory(apiReport);
      navigate(apiReport.scanId ? `/result?id=${encodeURIComponent(apiReport.scanId)}` : '/result', {
        state: { report: apiReport, scanId: apiReport.scanId },
      });
      return;
    } catch {
      // Fall back seamlessly to local deterministic engine when backend API is offline
    }

    const report = await sharedAnalyzer.replayExploit(scenarioId);
    localStorage.setItem('guardianx_last_report', JSON.stringify(report));
    saveReportToHistory(report);
    navigate('/result', { state: { report } });
  };

  return (
    <div className="min-h-screen">
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-800/70">
        <div aria-hidden="true" className="gx-grid-bg pointer-events-none absolute inset-0" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 lg:py-24">
          <div className="text-center max-w-4xl mx-auto">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-900/90 border border-slate-700/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] text-xs font-mono text-sky-300 mb-6"
            >
              <Shield className="h-3.5 w-3.5 text-emerald-400" />
              Deterministic PoE Simulator · AI Agent Firewall · Private MEV Relays
            </motion.div>

            <motion.h1
              initial={{ y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ duration: 0.55 }}
              className="text-4xl sm:text-6xl font-bold tracking-tight text-white mb-6"
            >
              Stop Exploits{' '}
              <span className="bg-gradient-to-r from-sky-400 via-violet-400 to-emerald-400 bg-clip-text text-transparent">
                Before They Mine
              </span>
            </motion.h1>

            <motion.p
              initial={{ y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ duration: 0.55, delay: 0.1 }}
              className="text-lg sm:text-xl text-slate-300/95 mb-10 max-w-3xl mx-auto leading-relaxed"
            >
              Autonomous Web3 circuit breaker, ephemeral fork invariant verifier, Foundry Proof-of-Exploit generator, and runtime firewall for AI agent wallets.
            </motion.p>

            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ duration: 0.55, delay: 0.2 }}
              className="flex flex-col sm:flex-row gap-3.5 justify-center"
            >
              <Link
                to="/analyze"
                className="group gx-btn-primary px-7 py-3.5 text-sm sm:text-base"
              >
                <Zap className="h-4 w-4" />
                Open Attack Sandbox
                <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" />
              </Link>

              <button
                type="button"
                onClick={() => handleReplay('euler-2023')}
                className="group gx-btn-secondary px-7 py-3.5 text-sm sm:text-base"
              >
                <Play className="h-4 w-4 text-emerald-400 transition-transform duration-150 group-hover:scale-110" />
                Replay Euler $197M Exploit
              </button>
            </motion.div>

            {liveStats && (
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
                className="mt-10 flex justify-center"
              >
                <Link
                  to="/monitors"
                  className="gx-card-sub inline-flex flex-wrap items-center justify-center gap-x-6 gap-y-2 px-5 py-2.5 text-xs font-mono hover:border-sky-500/40 transition-colors"
                >
                  <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    API LIVE
                  </span>
                  <span className="text-slate-300 tabular-nums">
                    Scans <strong className="text-white">{liveStats.totalScans}</strong>
                  </span>
                  <span className="text-slate-300 tabular-nums">
                    Tier-3 <strong className="text-rose-400">{liveStats.tierCounts.tier3}</strong>
                  </span>
                  <span className="text-slate-300 tabular-nums">
                    Monitors <strong className="text-emerald-400">{liveStats.activeMonitors}</strong>
                  </span>
                  <span className="text-slate-300 tabular-nums">
                    Alerts <strong className="text-amber-300">{liveStats.alertsCount}</strong>
                  </span>
                </Link>
              </motion.div>
            )}
          </div>
        </div>
      </section>

      {/* Architecture Pillars */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-2">Core Defense Pillars</h2>
          <p className="text-slate-400">Active, deterministic, non-custodial protection running in TypeScript &amp; Solidity 0.8.20.</p>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-5">
          {pillars.map((pillar, idx) => (
            <motion.div
              key={pillar.title}
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: idx * 0.08 }}
              className="gx-card-interactive overflow-hidden p-6"
            >
              <div
                aria-hidden="true"
                className={`absolute inset-x-0 top-0 h-px bg-gradient-to-r ${pillar.accentBar}`}
              />
              <div className={`mb-5 inline-flex p-2.5 rounded-xl border ${pillar.iconWrap}`}>
                {pillar.icon}
              </div>
              <h3 className="text-base font-semibold tracking-tight text-white mb-2">{pillar.title}</h3>
              <p className="text-sm text-slate-400 leading-relaxed">{pillar.description}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Historical Exploit Replay Benchmarks */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 pb-20">
        <div className="gx-card overflow-hidden">
          <div className="p-6 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                Historical Exploit Replay Benchmarks
              </h2>
              <p className="text-sm text-slate-400 mt-1">
                Offline deterministic replays generating live Foundry <code className="text-amber-300 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20 text-xs">.t.sol</code> Proof-of-Exploit harnesses.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-mono px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              3 / 3 Scenarios Ready
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-950/70 text-slate-400 uppercase text-[11px] tracking-wider font-mono border-b border-slate-800/80">
                <tr>
                  <th className="px-6 py-3.5">Scenario</th>
                  <th className="px-6 py-3.5">Loss</th>
                  <th className="px-6 py-3.5">Violated Invariant</th>
                  <th className="px-6 py-3.5">Unprotected</th>
                  <th className="px-6 py-3.5">GuardianX</th>
                  <th className="px-6 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {REPLAY_BENCHMARKS.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-800/35 transition-colors">
                    <td className="px-6 py-4">
                      <div className="font-semibold text-white">{item.name}</div>
                      <div className="text-xs text-slate-400 font-mono mt-0.5">{item.date}</div>
                    </td>
                    <td className="px-6 py-4 font-mono tabular-nums font-medium text-rose-400">{item.historicalLossUsd}</td>
                    <td className="px-6 py-4">
                      <code className="text-xs bg-slate-950 border border-slate-800 px-2.5 py-1 rounded-md text-amber-300">
                        {item.violatedInvariant}
                      </code>
                    </td>
                    <td className="px-6 py-4 font-mono tabular-nums text-rose-300">{item.unprotectedPostReserveEth}</td>
                    <td className="px-6 py-4 font-mono tabular-nums text-emerald-400 font-semibold">{item.protectedReserveEth}</td>
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleReplay(item.id)}
                        className="gx-btn-secondary text-xs px-3.5 py-1.5 rounded-lg border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20 hover:border-sky-400/50 hover:text-sky-200"
                      >
                        <Play className="h-3 w-3" />
                        Replay
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};

export default Home;
