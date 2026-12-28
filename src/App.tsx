import { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Navbar from './components/Navbar';
import AlertToast from './components/AlertToast';
import Home from './pages/Home';
import Analyze from './pages/Analyze';
import Monitors from './pages/Monitors';
import Result from './pages/Result';
import { attachLiquidPointerTracking } from './utils/liquidPointer';

function App() {
  useEffect(() => attachLiquidPointerTracking(), []);

  return (
    <Router>
      <div className="relative isolate min-h-screen text-slate-100 overflow-x-clip">
        {/* Ambient morphing liquid orbs refracted behind frosted glass cards & buttons */}
        <div aria-hidden="true" className="gx-liquid-backdrop pointer-events-none fixed inset-0 -z-10 overflow-hidden">
          <div className="gx-liquid-orb gx-liquid-orb-sky" />
          <div className="gx-liquid-orb gx-liquid-orb-violet" />
          <div className="gx-liquid-orb gx-liquid-orb-emerald" />
        </div>

        <Navbar />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/analyze" element={<Analyze />} />
          <Route path="/monitors" element={<Monitors />} />
          <Route path="/result" element={<Result />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <AlertToast />
      </div>
    </Router>
  );
}

export default App;
