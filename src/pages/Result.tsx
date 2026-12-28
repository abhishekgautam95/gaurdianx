import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  Copy,
  Check,
  FileCode2,
  Radio,
  Download,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import type { AnalysisReport, Severity } from '../types/index';

function isValidReport(raw: unknown): raw is AnalysisReport {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.riskScore === 'number'
    && (r.riskTier === 1 || r.riskTier === 2 || r.riskTier === 3)
    && typeof r.verdict === 'string'
    && typeof r.chain === 'string'
    && typeof r.targetContract === 'string'
    && typeof r.explanation === 'string'
    && Array.isArray(r.flags)
    && r.simulation !== null
    && typeof r.simulation === 'object'
    && r.mitigation !== null
    && typeof r.mitigation === 'object'
  );
}

const SEVERITY_BADGE: Record<Severity, string> = {
  critical: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
  high: 'bg-orange-500/15 text-orange-300 border-orange-500/40',
  medium: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  low: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
  info: 'bg-slate-700/50 text-slate-300 border-slate-600',
};

const Result = () => {
  const location = useLocation();
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [copiedPoE, setCopiedPoE] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  useEffect(() => {
    const stateReport = (location.state as { report?: unknown } | null)?.report;
    if (isValidReport(stateReport)) {
      setReport(stateReport);
      return;
    }

    try {
      const saved = localStorage.getItem('guardianx_last_report');
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (isValidReport(parsed)) {
          setReport(parsed);
        } else {
          localStorage.removeItem('guardianx_last_report');
          setReport(null);
        }
      }
    } catch {
      localStorage.removeItem('guardianx_last_report');
      setReport(null);
    }
  }, [location.state]);

  if (!report) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-8 text-center max-w-md w-full">
          <p className="text-white font-semibold mb-2">No analysis report loaded</p>
          <p className="text-sm text-slate-400 mb-6">
            Run a custom simulation or replay an exploit scenario from the Attack Sandbox.
          </p>
          <Link
            to="/analyze"
            className="inline-block bg-gradient-to-r from-sky-500 to-violet-600 text-white px-6 py-2.5 rounded-lg text-sm font-semibold"
          >
            Go to Sandbox
          </Link>
        </div>
      </div>
    );
  }

  const tierStyle = report.riskTier === 3
    ? {
        icon: <ShieldAlert className="h-8 w-8 text-rose-400" />,
        bar: 'from-rose-500 to-orange-500',
        badge: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
      }
    : report.riskTier === 2
      ? {
          icon: <AlertTriangle className="h-8 w-8 text-amber-400" />,
          bar: 'from-amber-400 to-orange-400',
          badge: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
        }
      : {
          icon: <ShieldCheck className="h-8 w-8 text-emerald-400" />,
          bar: 'from-emerald-400 to-sky-400',
          badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
        };

  const handleCopyPoE = async () => {
    if (!report.simulation.proofOfExploit) return;
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(report.simulation.proofOfExploit.soliditySource);
      setCopiedPoE(true);
      setTimeout(() => setCopiedPoE(false), 2000);
    } catch {
      setCopiedPoE(false);
      setCopyError('Clipboard blocked by browser. Use Download instead.');
    }
  };

  const handleDownloadPoE = () => {
    if (!report.simulation.proofOfExploit) return;
    const blob = new Blob([report.simulation.proofOfExploit.soliditySource], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = report.simulation.proofOfExploit.fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `guardianx-report-${report.chain}-tier${report.riskTier}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen py-14">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div>
          <Link to="/analyze" className="inline-flex items-center gap-2 text-sm text-sky-400 hover:text-sky-300 mb-4">
            <ArrowLeft className="h-4 w-4" />
            Back to Attack Sandbox
          </Link>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-bold text-white">Security Telemetry Report</h1>
              <span className={`text-xs font-mono font-semibold px-3 py-1 rounded-full border ${tierStyle.badge}`}>
                TIER {report.riskTier}
              </span>
              <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-slate-800 text-slate-300">
                {report.chain.toUpperCase()}
              </span>
            </div>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 hover:border-sky-500/50 hover:text-white transition-colors"
            >
              <Download className="h-3.5 w-3.5 text-sky-400" />
              Export JSON
            </button>
          </div>
          <p className="text-xs font-mono text-slate-400 mt-2 break-all">
            Target: {report.targetContract}
            {report.txHash ? ` · Tx: ${report.txHash}` : ''}
          </p>
        </div>

        {/* Verdict & Score Card */}
        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="rounded-2xl bg-slate-900/80 border border-slate-800 p-6 sm:p-8"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-4">
              {tierStyle.icon}
              <div>
                <h2 className="text-2xl font-bold text-white">{report.verdict}</h2>
                <p className="text-sm text-slate-400 mt-0.5">{report.explanation}</p>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-4xl font-bold font-mono text-white">{report.riskScore}</div>
              <div className="text-xs font-mono text-slate-400">/ 100 RISK SCORE</div>
            </div>
          </div>

          <div className="w-full h-3 rounded-full bg-slate-800 overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${report.riskScore}%` }}
              transition={{ duration: 0.7 }}
              className={`h-full rounded-full bg-gradient-to-r ${tierStyle.bar}`}
            />
          </div>
          <div className="flex justify-between text-[11px] font-mono text-slate-500 mt-2">
            <span>TIER 1 (0–39)</span>
            <span>TIER 2 (40–84)</span>
            <span>TIER 3 (85–100)</span>
          </div>
        </motion.div>

        {/* Benchmark Reserve Protection Card */}
        {report.benchmark && (
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-5">
              <div className="text-xs font-mono text-slate-400 mb-1">PRE-ATTACK RESERVE</div>
              <div className="text-2xl font-mono font-bold text-white">{report.benchmark.preReserveEth}</div>
            </div>
            <div className="rounded-xl bg-rose-950/30 border border-rose-500/30 p-5">
              <div className="text-xs font-mono text-rose-300 mb-1">UNPROTECTED POST-STATE</div>
              <div className="text-2xl font-mono font-bold text-rose-400">{report.benchmark.unprotectedPostReserveEth}</div>
            </div>
            <div className="rounded-xl bg-emerald-950/30 border border-emerald-500/30 p-5">
              <div className="text-xs font-mono text-emerald-300 mb-1">GUARDIANX PROTECTED</div>
              <div className="text-2xl font-mono font-bold text-emerald-400">{report.benchmark.protectedReserveEth}</div>
            </div>
          </div>
        )}

        {/* Detection Flags */}
        {report.flags.length > 0 && (
          <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-6">
            <h3 className="text-lg font-bold text-white mb-4">Detection Flags</h3>
            <div className="space-y-2.5">
              {report.flags.map((flag, idx) => (
                <div
                  key={`${flag.code}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/80 border border-slate-800 px-4 py-3 text-sm"
                >
                  <span className="text-slate-200">{flag.message}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[11px] font-mono uppercase px-2 py-0.5 rounded-full border ${SEVERITY_BADGE[flag.severity]}`}>
                      {flag.severity}
                    </span>
                    <span className="text-xs font-mono text-slate-400">+{flag.points}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Multi-Builder Relay Telemetry */}
        {report.mitigation.relayTelemetry.length > 0 && (
          <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h3 className="text-lg font-bold text-white inline-flex items-center gap-2">
                <Radio className="h-5 w-5 text-violet-400" />
                Multi-Builder Private Relay Telemetry
              </h3>
              {report.mitigation.bundleHash && (
                <code className="text-xs font-mono text-violet-300 bg-slate-950 px-2.5 py-1 rounded border border-slate-800">
                  {report.mitigation.bundleHash.slice(0, 34)}...
                </code>
              )}
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {report.mitigation.relayTelemetry.map((relay) => (
                <div key={relay.builder} className="rounded-xl bg-slate-950 border border-slate-800 p-4">
                  <div className="text-sm font-semibold text-white mb-1">{relay.builder}</div>
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-400">{relay.latencyMs}ms</span>
                    <span className="text-emerald-400">{relay.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Foundry PoE Viewer */}
        {report.simulation.proofOfExploit && (
          <div className="rounded-2xl bg-slate-900/80 border border-slate-800 overflow-hidden">
            <div className="p-5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-5 w-5 text-amber-400" />
                <h3 className="text-lg font-bold text-white">
                  Auto-Generated Foundry PoE
                </h3>
                <code className="text-xs font-mono text-amber-300 bg-slate-950 px-2 py-0.5 rounded">
                  {report.simulation.proofOfExploit.fileName}
                </code>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadPoE}
                  className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
                >
                  <Download className="h-3.5 w-3.5 text-sky-400" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={handleCopyPoE}
                  className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
                >
                  {copiedPoE ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy `.t.sol`
                    </>
                  )}
                </button>
              </div>
            </div>
            {copyError && (
              <div role="alert" className="px-5 py-2 bg-rose-950/50 border-b border-rose-500/30 text-xs text-rose-300">
                {copyError}
              </div>
            )}
            <pre className="p-5 bg-slate-950 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
              <code>{report.simulation.proofOfExploit.soliditySource}</code>
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};

export default Result;
