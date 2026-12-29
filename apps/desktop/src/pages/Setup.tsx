import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Dog,
  Loader2,
  LockKeyhole,
  Mail,
  MapPin,
  Receipt,
  ShieldCheck,
  Sparkles,
  Store,
  UserRound,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Field, cn } from '../components/ui';

const STEPS = [
  { id: 1, label: 'Business', icon: Building2 },
  { id: 2, label: 'Branch & tax', icon: Store },
  { id: 3, label: 'Owner login', icon: ShieldCheck },
];

export default function SetupPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [states, setStates] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [form, setForm] = useState({
    organizationName: '',
    legalName: '',
    phone: '',
    email: '',
    address: '',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '',
    gstin: '',
    gstInclusive: true,
    branchName: 'Main Branch',
    branchCode: 'MAIN',
    upiId: '',
    invoicePrefix: 'PZ',
    ownerName: '',
    password: '',
    confirm: '',
  });

  useEffect(() => {
    api
      .get<{ states: string[] }>('/setup/status')
      .then((s) => setStates(s.states || []))
      .catch(() => {});
  }, []);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const validateStep = () => {
    setError('');
    if (step === 1) {
      if (!form.organizationName.trim()) return 'Enter your business name.';
      if (!form.phone.trim()) return 'Enter a contact phone number.';
    }
    if (step === 2) {
      if (!form.branchName.trim()) return 'Enter a branch name.';
      if (form.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(form.gstin.trim().toUpperCase()))
        return 'GSTIN should be 15 characters, e.g. 29ABCDE1234F1Z5.';
      if (!form.invoicePrefix.trim()) return 'Choose an invoice prefix.';
    }
    if (step === 3) {
      if (!form.ownerName.trim()) return 'Enter the owner name.';
      if (!form.email.includes('@')) return 'Enter a valid email — this becomes the owner login.';
      if (form.password.length < 8) return 'Password must be at least 8 characters.';
      if (form.password !== form.confirm) return 'Passwords do not match.';
    }
    return '';
  };

  const next = () => {
    const problem = validateStep();
    if (problem) return setError(problem);
    setStep((s) => Math.min(3, s + 1));
  };

  const finish = async () => {
    const problem = validateStep();
    if (problem) return setError(problem);
    setBusy(true);
    setError('');
    try {
      const res = await api.post<{ recoveryCodes?: string[] }>('/setup', {
        ...form,
        gstin: form.gstin ? form.gstin.trim().toUpperCase() : null,
        invoicePrefix: form.invoicePrefix.trim().toUpperCase(),
        fiscalYear: undefined,
      });
      setRecoveryCodes(res?.recoveryCodes || []);
      setDone(true);
      setBusy(false);
    } catch (e: any) {
      setError(e?.message || 'Could not create your workspace');
      setBusy(false);
    }
  };

  const finishSignIn = async () => {
    setBusy(true);
    try {
      await signIn(form.email, form.password);
      navigate('/today', { replace: true });
    } catch (e: any) {
      setError(e?.message || 'Could not sign in');
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="grid min-h-screen place-items-center bg-canvas p-4">
        <div className="card w-full max-w-lg p-8">
          <div className="text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-7 w-7" />
            </span>
            <h1 className="mt-4 text-xl font-extrabold tracking-tight">Workspace ready</h1>
            <p className="mt-1.5 text-sm text-slate-500">
              {form.organizationName} is set up. Save your owner recovery codes before continuing — they are shown only once.
            </p>
          </div>
          {recoveryCodes.length > 0 && (
            <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-800">Offline recovery codes</span>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  onClick={() => {
                    navigator.clipboard?.writeText(recoveryCodes.join('\n'));
                    setCopied(true);
                  }}
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy all'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {recoveryCodes.map((code) => (
                  <code key={code} className="rounded-lg bg-white px-2.5 py-2 text-center font-mono text-xs font-semibold text-slate-800">
                    {code}
                  </code>
                ))}
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-amber-900">
                Store these in a password manager or a sealed offline envelope. Each code resets the owner password once if your email or authenticator is lost.
              </p>
            </div>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={finishSignIn}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            I saved these codes — sign in as {form.ownerName}
          </button>
          {error && <p className="mt-3 text-center text-xs font-semibold text-rose-600">{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[420px_1fr]">
      <aside className="relative hidden overflow-hidden bg-[#0b1220] p-9 text-white lg:flex lg:flex-col">
        <div className="absolute -right-20 top-24 h-72 w-72 rounded-full bg-brand-500/20 blur-3xl" />
        <div className="relative flex items-center gap-2.5">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600">
            <Dog className="h-5 w-5" />
          </span>
          <div>
            <div className="text-[17px] font-extrabold tracking-tight">PetZone ERP</div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">First-time setup</div>
          </div>
        </div>
        <h2 className="relative mt-14 text-[30px] font-extrabold leading-tight tracking-tight">
          Let’s set up your
          <br />
          pet business.
        </h2>
        <p className="relative mt-3 text-sm leading-relaxed text-slate-300">
          Takes about two minutes. You can add more branches, staff, products and services later.
        </p>
        <div className="relative mt-8 space-y-2">
          {STEPS.map((s) => (
            <div
              key={s.id}
              className={cn(
                'flex items-center gap-3 rounded-xl border px-3.5 py-3 transition',
                step === s.id ? 'border-white/20 bg-white/10' : 'border-transparent text-slate-400',
              )}
            >
              <span
                className={cn(
                  'grid h-7 w-7 place-items-center rounded-lg text-[11px] font-bold',
                  step > s.id ? 'bg-emerald-500 text-white' : step === s.id ? 'bg-brand-600 text-white' : 'bg-white/10',
                )}
              >
                {step > s.id ? <Check className="h-3.5 w-3.5" /> : s.id}
              </span>
              <s.icon className="h-4 w-4" />
              <span className="text-sm font-semibold">{s.label}</span>
            </div>
          ))}
        </div>
        <div className="relative mt-auto flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-[11px] leading-relaxed text-slate-400">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
          This wizard runs once. Every record created afterwards belongs to your business.
        </div>
      </aside>

      <div className="flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-[560px]">
          <div className="mb-6 flex items-center gap-2.5 lg:hidden">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-white">
              <Dog className="h-4.5 w-4.5" />
            </span>
            <span className="text-base font-extrabold">PetZone ERP setup</span>
          </div>

          <div className="mb-6 flex items-center gap-2">
            {STEPS.map((s, i) => (
              <React.Fragment key={s.id}>
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'grid h-7 w-7 place-items-center rounded-full text-[11px] font-bold',
                      step > s.id ? 'bg-emerald-500 text-white' : step === s.id ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500',
                    )}
                  >
                    {step > s.id ? <Check className="h-3.5 w-3.5" /> : s.id}
                  </span>
                  <span className={cn('text-xs font-semibold', step === s.id ? 'text-ink' : 'text-slate-400')}>{s.label}</span>
                </div>
                {i < STEPS.length - 1 ? <div className="h-px flex-1 bg-slate-200" /> : null}
              </React.Fragment>
            ))}
          </div>

          <div className="card p-6">
            {step === 1 ? (
              <div className="space-y-4">
                <div>
                  <h1 className="text-xl font-extrabold tracking-tight">Tell us about your business</h1>
                  <p className="mt-1 text-sm text-slate-500">This appears on invoices, prescriptions and reports.</p>
                </div>
                <Field label="Business name" required>
                  <input className="input" value={form.organizationName} onChange={set('organizationName')} placeholder="e.g. Happy Paws Pet Zone" autoFocus />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Legal / GST name" hint="Optional, printed on tax invoices">
                    <input className="input" value={form.legalName} onChange={set('legalName')} placeholder="Registered business name" />
                  </Field>
                  <Field label="Phone" required>
                    <input className="input" value={form.phone} onChange={set('phone')} placeholder="+91 98800 00000" />
                  </Field>
                </div>
                <Field label="Street address">
                  <input className="input" value={form.address} onChange={set('address')} placeholder="Shop no, street, area" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="City">
                    <input className="input" value={form.city} onChange={set('city')} placeholder="Bengaluru" />
                  </Field>
                  <Field label="PIN code">
                    <input className="input" value={form.pincode} onChange={set('pincode')} placeholder="560038" />
                  </Field>
                </div>
              </div>
            ) : null}

            {step === 2 ? (
              <div className="space-y-4">
                <div>
                  <h1 className="text-xl font-extrabold tracking-tight">Branch & GST details</h1>
                  <p className="mt-1 text-sm text-slate-500">Each branch gets its own GSTIN, UPI ID and invoice series.</p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Branch name" required>
                    <input className="input" value={form.branchName} onChange={set('branchName')} placeholder="Main Branch" />
                  </Field>
                  <Field label="Branch code" hint="Short code, e.g. MAIN or IND">
                    <input className="input uppercase" value={form.branchCode} onChange={set('branchCode')} />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="State">
                    <select className="input" value={form.state} onChange={set('state')}>
                      {(states.length ? states : ['Karnataka']).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="GSTIN" hint="Leave blank if not registered">
                    <input className="input uppercase" value={form.gstin} onChange={set('gstin')} placeholder="29ABCDE1234F1Z5" maxLength={15} />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="UPI ID" hint="Printed as a scannable QR on bills">
                    <input className="input" value={form.upiId} onChange={set('upiId')} placeholder="business@upi" />
                  </Field>
                  <Field label="Invoice prefix" required hint="Example: PZ/INV/2026-27/0001">
                    <input className="input uppercase" value={form.invoicePrefix} onChange={set('invoicePrefix')} maxLength={8} />
                  </Field>
                </div>
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3">
                  <input
                    type="checkbox"
                    checked={form.gstInclusive}
                    onChange={(e) => setForm((f) => ({ ...f, gstInclusive: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600"
                  />
                  <div>
                    <div className="text-[13px] font-semibold">Product prices include GST</div>
                    <div className="text-[11px] text-slate-500">Most Indian retail prices are GST-inclusive. You can change this later.</div>
                  </div>
                </label>
              </div>
            ) : null}

            {step === 3 ? (
              <div className="space-y-4">
                <div>
                  <h1 className="text-xl font-extrabold tracking-tight">Create the owner login</h1>
                  <p className="mt-1 text-sm text-slate-500">The owner can add staff, branches and change organization settings.</p>
                </div>
                <Field label="Owner name" required>
                  <div className="relative">
                    <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input className="input pl-9" value={form.ownerName} onChange={set('ownerName')} placeholder="Your full name" autoFocus />
                  </div>
                </Field>
                <Field label="Email (login)" required>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input className="input pl-9" type="email" value={form.email} onChange={set('email')} placeholder="owner@business.in" />
                  </div>
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Password" required hint="At least 8 characters">
                    <div className="relative">
                      <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input className="input pl-9" type="password" value={form.password} onChange={set('password')} placeholder="••••••••" />
                    </div>
                  </Field>
                  <Field label="Confirm password" required>
                    <input className="input" type="password" value={form.confirm} onChange={set('confirm')} placeholder="••••••••" />
                  </Field>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-500">
                  <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700">
                    <Receipt className="h-3.5 w-3.5" /> What gets created
                  </div>
                  Your branch, owner account, default grooming services and WhatsApp reminder templates. No sample
                  customers, bills or medical records are created.
                </div>
              </div>
            ) : null}

            {error ? <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</div> : null}

            <div className="mt-6 flex items-center justify-between gap-3">
              <button className="btn-secondary" onClick={() => setStep((s) => Math.max(1, s - 1))} disabled={step === 1 || busy}>
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              {step < 3 ? (
                <button className="btn-primary" onClick={next}>
                  Continue <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                <button className="btn-primary" onClick={finish} disabled={busy}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Create workspace
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <MapPin className="h-3.5 w-3.5" /> Your data stays in your organization’s own database
          </div>
        </div>
      </div>
    </div>
  );
}
