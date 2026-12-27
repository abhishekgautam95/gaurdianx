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
import { saveReportToHistory } from '../utils/history';
import type { ReplayScenarioId } from '../types/index';

const Home = () => {
  const navigate = useNavigate();

  const pillars = [
    {
      icon: <FileCode2 className="h-6 w-6 text-amber-400" />,
      title: 'Proof-of-Exploit (PoE) Engine',
      description: 'Validates state invariants in ephemeral forks and auto-generates runnable Foundry (.t.sol) exploit tests.',
    },
    {
      icon: <Radio className="h-6 w-6 text-violet-400" />,
      title: '4-Builder Private Circuit Breaker',
      description: 'Prepares Tier-3 pause() & sweepToSafeTreasury() bundles across Flashbots, Titan, Beaverbuild, and MEV-Blocker.',
    },
    {
      icon: <Lock className="h-6 w-6 text-emerald-400" />,
      title: 'Non-Custodial Safe{Wallet} Module',
      description: 'Solidity 0.8.20 module hardcoding allowlisted selectors and an immutable SAFE_TREASURY sweep target.',
    },
    {
      icon: <Cpu className="h-6 w-6 text-sky-400" />,
      title: 'AI Agent Runtime Firewall',
      description: 'Drop-in middleware for Viem, Ethers, LangChain, AgentKit & ElizaOS blocking prompt injections and policy breaches.',
    },
  ];

  const handleReplay = async (scenarioId: ReplayScenarioId) => {
    const analyzer = new TransactionAnalyzer();
    const report = await analyzer.replayExploit(scenarioId);
    const serializable = {
      ...report,
      benchmark: report.benchmark,
    };
    localStorage.setItem('guardianx_last_report', JSON.stringify(serializable));
    saveReportToHistory(serializable);
    navigate('/result', { state: { report: serializable } });
  };

  return (
    <div className="min-h-screen">
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-800/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 lg:py-24">
          <div className="text-center max-w-4xl mx-auto">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900 border border-slate-700 text-xs font-mono text-sky-300 mb-6"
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
              className="text-lg sm:text-xl text-slate-300 mb-10 max-w-3xl mx-auto leading-relaxed"
            >
              Autonomous Web3 circuit breaker, ephemeral fork invariant verifier, Foundry Proof-of-Exploit generator, and runtime firewall for AI agent wallets.
            </motion.p>

            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ duration: 0.55, delay: 0.2 }}
              className="flex flex-col sm:flex-row gap-4 justify-center"
            >
              <Link
                to="/analyze"
                className="inline-flex items-center justify-center gap-2 bg-gradient-to-r from-sky-500 to-violet-600 text-white px-7 py-3.5 rounded-xl font-semibold hover:opacity-95 transition-opacity shadow-xl shadow-sky-500/20"
              >
                <Zap className="h-5 w-5" />
                Open Attack Sandbox
                <ArrowRight className="h-4 w-4" />
              </Link>

              <button
                type="button"
                onClick={() => handleReplay('euler-2023')}
                className="inline-flex items-center justify-center gap-2 border border-slate-700 bg-slate-900/80 text-slate-100 px-7 py-3.5 rounded-xl font-semibold hover:border-sky-500/60 hover:text-sky-300 transition-colors"
              >
                <Play className="h-4 w-4 text-emerald-400" />
                Replay Euler $197M Exploit
              </button>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Architecture Pillars */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold text-white mb-2">Core Defense Pillars</h2>
          <p className="text-slate-400">Active, deterministic, non-custodial protection running in TypeScript &amp; Solidity 0.8.20.</p>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-5">
          {pillars.map((pillar, idx) => (
            <motion.div
              key={pillar.title}
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: idx * 0.08 }}
              className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 hover:border-slate-700 transition-colors"
            >
              <div className="mb-4 inline-flex p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                {pillar.icon}
              </div>
              <h3 className="text-lg font-semibold text-white mb-2">{pillar.title}</h3>
              <p className="text-sm text-slate-400 leading-relaxed">{pillar.description}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Historical Exploit Replay Benchmarks */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 pb-20">
        <div className="rounded-2xl bg-slate-900/70 border border-slate-800 overflow-hidden">
          <div className="p-6 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-white">
                Historical Exploit Replay Benchmarks
              </h2>
              <p className="text-sm text-slate-400 mt-1">
                Offline deterministic replays generating live Foundry <code className="text-amber-300">.t.sol</code> Proof-of-Exploit harnesses.
              </p>
            </div>
            <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-slate-800 text-slate-300">
              3 / 3 Scenarios Ready
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-950/60 text-slate-400 uppercase text-xs font-mono">
                <tr>
                  <th className="px-6 py-3">Scenario</th>
                  <th className="px-6 py-3">Loss</th>
                  <th className="px-6 py-3">Violated Invariant</th>
                  <th className="px-6 py-3">Unprotected</th>
                  <th className="px-6 py-3">GuardianX</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {REPLAY_BENCHMARKS.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="px-6 py-4">
                      <div className="font-semibold text-white">{item.name}</div>
                      <div className="text-xs text-slate-400 font-mono">{item.date}</div>
                    </td>
                    <td className="px-6 py-4 font-mono text-rose-400">{item.historicalLossUsd}</td>
                    <td className="px-6 py-4">
                      <code className="text-xs bg-slate-950 border border-slate-800 px-2 py-1 rounded text-amber-300">
                        {item.violatedInvariant}
                      </code>
                    </td>
                    <td className="px-6 py-4 font-mono text-rose-300">{item.unprotectedPostReserveEth}</td>
                    <td className="px-6 py-4 font-mono text-emerald-400 font-semibold">{item.protectedReserveEth}</td>
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleReplay(item.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25 transition-colors"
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
