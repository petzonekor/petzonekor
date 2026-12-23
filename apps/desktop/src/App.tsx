import React, { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Dog } from 'lucide-react';
import { AuthProvider, useAuth, sectionsForRole, type SectionKey } from './lib/auth';
import { ToastProvider, Spinner } from './components/ui';
import Shell from './components/Shell';
import LoginPage from './pages/Login';
import SetupPage from './pages/Setup';
import TodayPage from './pages/Today';
import BillingPage from './pages/QuickBill';
import CustomersPage from './pages/Customers';
import ServicesPage from './pages/Services';
import StockPage from './pages/StockReports';
import SettingsPage from './pages/Settings';
import { api } from './lib/api';

function BootSplash({ label }: { label: string }) {
  return (
    <div className="grid min-h-screen place-items-center bg-canvas">
      <div className="flex flex-col items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-600 text-white shadow-sm">
          <Dog className="h-6 w-6" />
        </span>
        <div className="text-lg font-extrabold tracking-tight">PetZone ERP</div>
        <Spinner label={label} className="py-2" />
      </div>
    </div>
  );
}

function Gate() {
  const { loading, user } = useAuth();
  const location = useLocation();
  const [setup, setSetup] = useState<{ initialized: boolean } | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    api
      .get<{ initialized: boolean }>('/setup/status')
      .then(setSetup)
      .catch(() => setSetup({ initialized: true }))
      .finally(() => setChecking(false));
  }, []);

  if (loading || checking) return <BootSplash label="Checking your workspace…" />;

  if (setup && !setup.initialized) {
    if (location.pathname !== '/setup') return <Navigate to="/setup" replace />;
    return (
      <Routes>
        <Route path="/setup" element={<SetupPage />} />
        <Route path="*" element={<Navigate to="/setup" replace />} />
      </Routes>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/setup" element={<SetupPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  const allowed = sectionsForRole(user.role);
  const current = location.pathname.replace(/^\//, '');
  if (current !== 'setup' && !allowed.includes(current as SectionKey)) {
    return <Navigate to={allowed[0] ? `/${allowed[0]}` : '/customers'} replace />;
  }

  return (
    <Shell>
      <Routes>
        <Route path="/today" element={<TodayPage />} />
        <Route path="/billing" element={<BillingPage />} />
        <Route path="/customers" element={<CustomersPage />} />
        <Route path="/services" element={<ServicesPage />} />
        <Route path="/stock" element={<StockPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/setup" element={<SetupPage />} />
        <Route path="*" element={<Navigate to="/today" replace />} />
      </Routes>
    </Shell>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </ToastProvider>
  );
}
