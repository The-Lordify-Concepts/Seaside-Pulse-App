import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { 
  ShieldCheck, 
  GraduationCap, 
  UserCheck, 
  Sparkles, 
  Lock, 
  Mail, 
  ArrowRight, 
  School,
  AlertCircle,
  CheckCircle2,
  HelpCircle,
  KeyRound
} from 'lucide-react';
import loginLogos from '../assets/brand/login-logos.png';
import gardenTall from '../assets/brand/garden-tall.webp';
import gardenWide from '../assets/brand/garden-wide.webp';
import { AchievementBadge } from './ui/Visuals';
import { PhoneSignIn } from './PhoneSignIn';
import { Btn, Field, inputCls } from './admin/ui';
import { FormDialog, FormNote } from './ui/Form';

export const LoginPage: React.FC = () => {
  const { login, loginAsDemoUser, requestPasswordReset, serverMode } = useAuth();
  const [liveDemoIds, setLiveDemoIds] = useState<string[]>([]);
  const [waking, setWaking] = useState(false);

  // On a live server, demo sign-in only appears if the school has deliberately switched it on
  useEffect(() => {
    if (!serverMode) return;
    // This first request also wakes the server if it was asleep, while the person is still typing
    const slow = setTimeout(() => setWaking(true), 2500);
    api.demoAccounts().then((r) => setLiveDemoIds(r.accounts.map((a) => a.id))).catch(() => setLiveDemoIds([]))
      .finally(() => { clearTimeout(slow); setWaking(false); });
    return () => clearTimeout(slow);
  }, [serverMode]);
  
  const [phoneAvailable, setPhoneAvailable] = useState(false);
  const [mode, setMode] = useState<'phone' | 'email'>('email');
  useEffect(() => {
    if (!serverMode) return;
    api.authMethods().then((m) => { setPhoneAvailable(m.phone); if (m.phone) setMode('phone'); }).catch(() => setPhoneAvailable(false));
  }, [serverMode]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotFeedback, setForgotFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsSubmitting(true);
    const res = await login(email, password);
    if (!res.success) setErrorMsg(res.error || 'We could not sign you in. Please check your details and try again.');
    setIsSubmitting(false);
  };

  const handleDemo = async (id: string) => {
    setErrorMsg(null);
    const res = await loginAsDemoUser(id);
    if (!res.success) setErrorMsg(res.error || 'That demo account is not available.');
  };

  const handleForgotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = requestPasswordReset(forgotEmail);
    setForgotFeedback(res);
  };

  const demoAccounts = [
    {
      id: 'user-parent-bennett',
      label: 'Parent',
      name: 'Elena & Marcus Bennett',
      email: 'elena.bennett@seasideschools.edu',
      desc: 'Linked to 2 students: Leo (Yr 5) & Sophie (Yr 2)',
      icon: <UserCheck className="w-4 h-4 text-[#0040A0]" />,
      color: 'hover:border-indigo-300 hover:bg-indigo-50/40'
    },
    {
      id: 'user-student-leo',
      label: 'Student',
      name: 'Leo Bennett',
      email: 'leo.bennett@student.seasideschools.edu',
      desc: 'Year 5 · Class 5A (The Bennett Family)',
      icon: <Sparkles className="w-4 h-4 text-amber-600" />,
      color: 'hover:border-amber-300 hover:bg-amber-50/40'
    },
    {
      id: 'user-teacher-reed',
      label: 'Teacher',
      name: 'Mr. Marcus Reed',
      email: 'marcus.reed@seasideschools.edu',
      desc: 'Assigned to Class 5A & 5B · Point awards & reviews',
      icon: <GraduationCap className="w-4 h-4 text-emerald-600" />,
      color: 'hover:border-emerald-300 hover:bg-emerald-50/40'
    },
    {
      id: 'user-admin-shaw',
      label: 'Super Admin',
      name: 'Dr. Katherine Shaw',
      email: 'katherine.shaw@seasideschools.edu',
      desc: 'Runs the whole school in PULSE',
      icon: <ShieldCheck className="w-4 h-4 text-slate-700" />,
      color: 'hover:border-slate-400 hover:bg-slate-100/60'
    }
  ];

  const visibleDemoAccounts = serverMode ? demoAccounts.filter((a) => liveDemoIds.includes(a.id)) : demoAccounts;
  const showDemo = visibleDemoAccounts.length > 0;

  return (
    <div className="relative isolate flex min-h-screen flex-col justify-center overflow-hidden bg-[#bcd6f4] px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
      {/* The garden stays still behind the page. Phones get the tall picture, wide screens the wide one. */}
      <picture aria-hidden="true">
        <source media="(min-aspect-ratio: 1/1)" srcSet={gardenWide} />
        <img src={gardenTall} alt="" className="fixed inset-x-0 top-0 -z-10 h-lvh w-full object-cover object-bottom" />
      </picture>

      {/* The school's logo row, exactly as on its slides. On this screen only. */}
      <div className="mx-auto mb-5 w-full max-w-3xl rounded-2xl bg-white px-3 py-2.5 shadow-lg sm:px-6 sm:py-3">
      <img
        src={loginLogos}
        width={1280}
        height={144}
        alt="Seaside Heights, The Seaside Schools, Association of International School Educators of Nigeria, Association of Private Educators in Nigeria"
        className="block h-auto w-full"
      />
      </div>

      <div className="space-y-5 sm:mx-auto sm:w-full sm:max-w-xl">
        {/* Primary Login Card */}
        <div className="bg-white py-6 sm:py-8 px-5 sm:px-10 shadow-xl border border-slate-200 rounded-2xl space-y-6">
          <div className="text-center">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950">
              Sign in to PULSE
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-700">
              The Seaside Schools · Parents Leaderboard & Communications
            </p>
            <div className="mt-4 grid grid-cols-4 justify-items-center gap-1 sm:flex sm:justify-center sm:gap-3">
              <AchievementBadge kind="champion" size="sm" />
              <AchievementBadge kind="punctuality" size="sm" />
              <AchievementBadge kind="kindness" size="sm" />
              <AchievementBadge kind="parent" size="sm" />
            </div>
          </div>
          {errorMsg && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{errorMsg}</div>
            </div>
          )}

          {waking && (
            <div role="status" className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 leading-relaxed">
              Getting things ready. The first visit after a quiet time can take up to a minute. You can type your details now.
            </div>
          )}

          {phoneAvailable && (
            <div role="tablist" aria-label="How do you want to sign in?" className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
              {([['phone', 'Phone number'], ['email', 'Username and password']] as const).map(([id, label]) => (
                <button key={id} role="tab" aria-selected={mode === id} type="button" onClick={() => { setMode(id); setErrorMsg(null); }}
                  className={`py-2 rounded-lg text-xs font-semibold ${mode === id ? 'bg-white text-[#0040A0] shadow-sm' : 'text-slate-600'}`}>{label}</button>
              ))}
            </div>
          )}

          {phoneAvailable && mode === 'phone' ? (
            <PhoneSignIn onError={setErrorMsg} />
          ) : (
                    <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Username or email
              </label>
              <div className="relative">
                <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                <input
                  type="text"
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ada.okoro or you@example.com"
                  className="w-full pl-11 pr-3 h-[56px] text-base rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0040A0] bg-white"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setForgotFeedback(null);
                    setForgotEmail(email || '');
                    setShowForgotModal(true);
                  }}
                  className="text-xs text-[#0040A0] hover:text-[#003080] font-medium"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full pl-11 pr-3 h-[56px] text-base rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0040A0] bg-white"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-2 h-14 px-4 rounded-full bg-slate-950 hover:bg-[#0040A0] text-white text-base font-bold transition-colors"
            >
              <span>{isSubmitting ? 'Signing in...' : 'Sign in'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
          )}

        </div>

        {showDemo && (
        <div className="bg-white p-5 sm:p-6 border border-slate-200 rounded-2xl shadow-xs space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#0040A0]" />
                <span>Instant Demo Access</span>
              </h2>
              <p className="text-xs text-slate-500">
                Sample accounts for trying PULSE. They use sample data only.
              </p>
            </div>
            <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
              4 Roles
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            {visibleDemoAccounts.map((account) => (
              <button
                key={account.id}
                type="button"
                onClick={() => handleDemo(account.id)}
                className={`text-left p-3 rounded-xl border border-slate-200 bg-slate-50/50 transition-all ${account.color} group`}
              >
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    {account.icon}
                    <span>{account.label}</span>
                  </div>
                  <span className="text-[11px] font-semibold text-[#0040A0] group-hover:translate-x-0.5 transition-transform">
                    Sign In →
                  </span>
                </div>
                <div className="text-xs font-semibold text-slate-800">{account.name}</div>
                <div className="text-xs text-slate-500 mt-0.5 leading-snug">{account.desc}</div>
              </button>
            ))}
          </div>
        </div>
        )}

        {/* Safe School Assurance Note */}
        <div className="mx-auto w-fit space-y-1 rounded-2xl bg-white px-5 py-2.5 text-center text-xs text-slate-700 shadow-lg">
          <p>The Seaside Schools · PULSE</p>
          <p>Family ranks are private to each family and the school</p>
        </div>
      </div>

      {/* Forgot Password Modal */}
      {showForgotModal && (forgotFeedback ? (
        <FormDialog title="Forgotten password" icon={KeyRound} size="sm" onClose={() => setShowForgotModal(false)} footer={<Btn onClick={() => setShowForgotModal(false)}>Back to sign in</Btn>}>
          <FormNote tone={forgotFeedback.success ? 'good' : 'error'} icon={forgotFeedback.success ? CheckCircle2 : AlertCircle}>{forgotFeedback.message}</FormNote>
        </FormDialog>
      ) : (
        <FormDialog title="Forgotten password" subtitle="We will show you how to get back in" icon={KeyRound} size="sm" onClose={() => setShowForgotModal(false)} onSubmit={handleForgotSubmit} footer={<><Btn type="button" tone="quiet" onClick={() => setShowForgotModal(false)}>Cancel</Btn><Btn type="submit">Continue</Btn></>}>
          <Field label="Your email address" hint="The one the school has for you."><input type="email" required autoComplete="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} placeholder="name@example.com" className={inputCls} /></Field>
        </FormDialog>
      ))}
    </div>
  );
};
