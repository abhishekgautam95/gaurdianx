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
            <Link to="/" className="flex items-center space-x-2.5">
              <div className="p-1.5 rounded-lg bg-gradient-to-br from-sky-500/20 to-violet-500/20 border border-sky-500/30">
                <Shield className="h-6 w-6 text-sky-400" />
              </div>
              <span className="text-xl font-bold tracking-tight text-white">
                Guardian<span className="text-sky-400">X</span>
              </span>
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                v2.2
              </span>
            </Link>
          </div>

          {/* Desktop Navigation */}
          <div className="hidden md:flex items-center space-x-6">
            {navItems.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                className={`text-sm transition-colors duration-200 ${
                  location.pathname === item.path
                    ? 'text-sky-400 font-medium'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {item.name}
              </Link>
            ))}
            <Link
              to="/analyze"
              className="inline-flex items-center gap-2 bg-gradient-to-r from-sky-500 to-violet-600 text-white text-sm px-4 py-2 rounded-lg font-medium hover:opacity-95 transition-opacity shadow-lg shadow-sky-500/15"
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
              className="text-slate-300 hover:text-white p-2 rounded-lg"
            >
              {isOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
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
              className="md:hidden overflow-hidden pb-4 space-y-1 border-t border-slate-800/70 pt-3"
            >
              {navItems.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setIsOpen(false)}
                  className={`block px-3 py-2 rounded-lg text-sm ${
                    location.pathname === item.path
                      ? 'bg-sky-500/10 text-sky-400 font-medium'
                      : 'text-slate-300 hover:bg-slate-900'
                  }`}
                >
                  {item.name}
                </Link>
              ))}
              <Link
                to="/analyze"
                onClick={() => setIsOpen(false)}
                className="block mt-2 text-center bg-gradient-to-r from-sky-500 to-violet-600 text-white text-sm px-4 py-2 rounded-lg font-medium"
              >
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
