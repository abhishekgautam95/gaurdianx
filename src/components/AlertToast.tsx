import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BellRing, X, ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { fetchHealth, getEventsUrl } from '../utils/api';

interface LiveAlertPayload {
  id?: string;
  severity?: string;
  chain?: string;
  riskTier?: number;
  title?: string;
}

const AlertToast = () => {
  const navigate = useNavigate();
  const [alert, setAlert] = useState<LiveAlertPayload | null>(null);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return undefined;
    let active = true;
    let es: EventSource | null = null;
    let dismissTimer: number | null = null;

    const connect = async () => {
      try {
        await fetchHealth();
      } catch {
        return; // Backend offline — stay silent in static demo mode
      }
      if (!active) return;

      es = new EventSource(getEventsUrl());
      es.addEventListener('alert.created', (event) => {
        if (!active) return;
        try {
          const parsed = JSON.parse((event as MessageEvent<string>).data) as { data?: LiveAlertPayload };
          const payload = parsed.data;
          if (!payload?.title) return;
          setAlert(payload);
          if (dismissTimer !== null) window.clearTimeout(dismissTimer);
          dismissTimer = window.setTimeout(() => {
            if (active) setAlert(null);
          }, 7000);
        } catch {
          // Ignore malformed event payloads
        }
      });
    };

    void connect();

    return () => {
      active = false;
      if (dismissTimer !== null) window.clearTimeout(dismissTimer);
      es?.close();
    };
  }, []);

  return (
    <div className="fixed bottom-5 right-5 z-50 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none">
      <AnimatePresence>
        {alert && (
          <motion.div
            key={alert.id ?? alert.title}
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.22 }}
            role="status"
            aria-live="polite"
            className="gx-card pointer-events-auto border-rose-500/40 bg-rose-950/45 p-4"
          >
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-rose-400/90 via-orange-400/40 to-transparent" />
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 shrink-0">
                <BellRing className="h-4 w-4 text-rose-400 animate-pulse" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-rose-300 mb-0.5">
                  <span>{alert.severity ?? 'critical'}</span>
                  {alert.chain && <span className="text-slate-400">· {alert.chain}</span>}
                </div>
                <div className="text-sm font-semibold text-white truncate">{alert.title}</div>
                <button
                  type="button"
                  onClick={() => {
                    setAlert(null);
                    navigate('/monitors');
                  }}
                  className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-sky-300 hover:text-sky-200 transition-colors"
                >
                  Open Alert Feed
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
              <button
                type="button"
                aria-label="Dismiss alert notification"
                onClick={() => setAlert(null)}
                className="gx-btn-ghost p-1 -mr-1 -mt-1 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default AlertToast;
