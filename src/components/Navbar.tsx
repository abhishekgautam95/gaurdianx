import { useState } from 'react';
import { Shield, Menu, X, Terminal } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link, useLocation } from 'react-router-dom';

const Navbar = () => {
  const [isOpen, setIsOpen] = useState(false);
  const location = useLocation();

  const navItems = [
    { name: 'Command Center', path: '/' },
    { name: 'Attack Sandbox', path: '/analyze' },
    { name: 'Monitors', path: '/monitors' },
  ];

  return (
    <motion.nav
      initial={{ y: -24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.4 }}
      className="bg-slate-950/80 backdrop-blur-xl border-b border-slate-800/80 sticky top-0 z-50"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between h-16">
          <div className="flex items-center gap-3">
            <Link to="/" className="group flex items-center space-x-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 rounded-lg">
              <div className="p-1.5 rounded-xl bg-gradient-to-br from-sky-500/20 to-violet-500/20 border border-sky-400/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] group-hover:border-sky-400/50 transition-colors">
                <Shield className="h-5 w-5 text-sky-400" />
              </div>
              <span className="text-xl font-bold tracking-tight text-white">
                Guardian<span className="text-sky-400">X</span>
              </span>
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/10 text-emerald-300 border border-emerald-500/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                v2.3
              </span>
            </Link>
          </div>

          {/* Desktop Navigation */}
          <div className="hidden md:flex items-center gap-2">
            {navItems.map((item) => {
              const active = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/50 ${
                    active
                      ? 'bg-slate-800/80 text-white border border-slate-700/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                      : 'text-slate-400 border border-transparent hover:text-white hover:bg-slate-900/80'
                  }`}
                >
                  {item.name}
                </Link>
              );
            })}
            <Link
              to="/analyze"
              className="gx-btn-primary ml-2 text-sm px-4 py-2 rounded-lg"
            >
              <Terminal className="h-4 w-4" />
              Launch Sandbox
            </Link>
          </div>

          {/* Mobile menu button */}
          <div className="md:hidden flex items-center">
            <button
              type="button"
              onClick={() => setIsOpen((prev) => !prev)}
              aria-label={isOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={isOpen}
              className="gx-btn-ghost p-2"
            >
              {isOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Navigation */}
        <AnimatePresence>
          {isOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="md:hidden overflow-hidden pb-4 space-y-1.5 border-t border-slate-800/70 pt-3"
            >
              {navItems.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setIsOpen(false)}
                  className={`block px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    location.pathname === item.path
                      ? 'bg-slate-800/80 text-white border border-slate-700/80'
                      : 'text-slate-300 hover:bg-slate-900 border border-transparent'
                  }`}
                >
                  {item.name}
                </Link>
              ))}
              <Link
                to="/analyze"
                onClick={() => setIsOpen(false)}
                className="gx-btn-primary w-full mt-2 text-sm px-4 py-2.5"
              >
                <Terminal className="h-4 w-4" />
                Launch Sandbox
              </Link>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.nav>
  );
};

export default Navbar;
