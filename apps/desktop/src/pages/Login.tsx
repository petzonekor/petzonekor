import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  Dog,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  Mail,
  PawPrint,
  ShieldCheck,
  Sparkles,
  Store,
  Stethoscope,
  Users,
} from 'lucide-react';
import { sectionsForRole, useAuth } from '../lib/auth';
import { Badge } from '../components/ui';

export default function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const role = await signIn(email, password);
      const sections = sectionsForRole(role);
      navigate(`/${sections[0] || 'customers'}`, { replace: true });
    } catch (err: any) {
      setError(err?.message || 'Unable to sign in');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-[#0b1220] p-10 text-white lg:flex lg:flex-col">
        <div className="absolute -left-24 top-10 h-80 w-80 rounded-full bg-brand-500/20 blur-3xl" />
        <div className="absolute -bottom-24 right-0 h-96 w-96 rounded-full bg-violet-500/10 blur-3xl" />
        <div className="relative flex items-center gap-2.5">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600">
            <Dog className="h-5 w-5" />
          </span>
          <div>
            <div className="text-[17px] font-extrabold tracking-tight">PetZone ERP</div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">Run your pet business</div>
          </div>
        </div>

        <div className="relative mt-16 max-w-lg">
          <Badge tone="blue" className="bg-white/10 text-brand-200 ring-white/10">
            <Sparkles className="h-3 w-3" /> Built for Indian pet businesses
          </Badge>
          <h1 className="mt-5 text-[38px] font-extrabold leading-[1.08] tracking-tight">
            One counter.
            <br />
            Every pet service.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-slate-300">
            GST billing, grooming calendars, boarding kennels, veterinary records, inventory and WhatsApp
            reminders — connected across every branch, online or offline.
          </p>

          <div className="mt-9 grid gap-3 sm:grid-cols-2">
            {[
              { icon: Store, title: 'Multi-branch', text: 'Branch GSTIN, UPI and numbering' },
              { icon: BadgeCheck, title: 'GST-ready', text: 'CGST/SGST/IGST, 80mm, A5 & A4' },
              { icon: Stethoscope, title: 'Clinical records', text: 'Vet-only health passport' },
              { icon: Users, title: 'CRM & loyalty', text: 'Owners, pets, packages, reminders' },
            ].map((f) => (
              <div key={f.title} className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
                <f.icon className="h-4 w-4 text-brand-300" />
                <div className="mt-2 text-[13px] font-semibold">{f.title}</div>
                <div className="mt-0.5 text-[11px] leading-snug text-slate-400">{f.text}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative mt-auto flex items-center gap-2 text-[11px] text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5" />
          Financial and medical history is never overwritten. Every change is audited.
        </div>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600 text-white">
              <Dog className="h-5 w-5" />
            </span>
            <span className="text-lg font-extrabold tracking-tight">PetZone ERP</span>
          </div>

          <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-600">Welcome back</div>
          <h2 className="mt-1.5 text-[28px] font-extrabold tracking-tight text-ink">Sign in to your workspace</h2>
          <p className="mt-1.5 text-sm text-slate-500">Use your staff account. Access follows your role and branch.</p>

          <form onSubmit={submit} className="mt-7 space-y-4">
            <div>
              <label className="label">Email address</label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  className="input pl-9"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@business.in"
                  required
                />
              </div>
            </div>
            <div>
              <label className="label">Password</label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  className="input px-9"
                  type={show ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  onClick={() => setShow((v) => !v)}
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error ? (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</div>
            ) : null}

            <button className="btn-primary w-full py-2.5" disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PawPrint className="h-4 w-4" />}
              {busy ? 'Signing in…' : 'Sign in'}
              {!busy ? <ArrowRight className="h-4 w-4" /> : null}
            </button>
          </form>

          <p className="mt-6 text-center text-[11px] text-slate-400">
            Access follows your assigned role and branch. Contact your owner if you need a permission changed.
          </p>
        </div>
      </div>
    </div>
  );
}
