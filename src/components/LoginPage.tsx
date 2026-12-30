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
import { AchievementBadge } from './ui/Visuals';
import { PhoneSignIn } from './PhoneSignIn';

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
      label: 'School Admin',
      name: 'Dr. Katherine Shaw',
      email: 'katherine.shaw@seasideschools.edu',
      desc: 'Headteacher · School-wide governance & weight rules',
      icon: <ShieldCheck className="w-4 h-4 text-slate-700" />,
      color: 'hover:border-slate-400 hover:bg-slate-100/60'
    }
  ];

  const visibleDemoAccounts = serverMode ? demoAccounts.filter((a) => liveDemoIds.includes(a.id)) : demoAccounts;
  const showDemo = visibleDemoAccounts.length > 0;

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-blue-50/40 to-red-50/30 flex flex-col justify-center py-8 sm:py-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
      {/* School colour ribbons */}
      <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-[#0040A0] via-[#0040A0] to-[#D02010]" />
      <div className="absolute bottom-0 left-0 right-0 h-2 bg-gradient-to-r from-[#D02010] via-[#0040A0] to-[#0040A0]" />

      {/* The school's logo row, exactly as on its slides. On this screen only. */}
      <img
        src={loginLogos}
        width={1280}
        height={144}
        alt="Seaside Heights, The Seaside Schools, Association of International School Educators of Nigeria, Association of Private Educators in Nigeria"
        className="relative block mx-auto w-full max-w-3xl h-auto mb-6 mix-blend-multiply"
      />

      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0040A0]">
          Sign in to PULSE
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-slate-600">
          The Seaside Schools · Parents Leaderboard & Communications
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <AchievementBadge kind="champion" size="sm" />
          <AchievementBadge kind="punctuality" size="sm" />
          <AchievementBadge kind="kindness" size="sm" />
          <AchievementBadge kind="parent" size="sm" />
        </div>
      </div>

      <div className="mt-6 sm:mt-8 sm:mx-auto sm:w-full sm:max-w-xl space-y-6">
        {/* Primary Login Card */}
        <div className="bg-white py-6 sm:py-8 px-5 sm:px-10 shadow-sm border border-slate-200 rounded-2xl space-y-6">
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
                <Mail className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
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
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0040A0] bg-white"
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
                <Lock className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0040A0] bg-white"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#0040A0] hover:bg-[#003080] text-white text-xs sm:text-sm font-semibold transition-colors shadow-md"
            >
              <span>{isSubmitting ? 'Verifying Credentials...' : 'Sign In'}</span>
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
              <p className="text-[11px] sm:text-xs text-slate-500">
                Sample accounts for trying PULSE. They use sample data only.
              </p>
            </div>
            <span className="text-[10px] sm:text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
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
                  <span className="text-[10px] font-semibold text-[#0040A0] group-hover:translate-x-0.5 transition-transform">
                    Sign In →
                  </span>
                </div>
                <div className="text-xs font-semibold text-slate-800">{account.name}</div>
                <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">{account.desc}</div>
              </button>
            ))}
          </div>
        </div>
        )}

        {/* Safe School Assurance Note */}
        <div className="text-center text-[11px] text-slate-400 space-y-1">
          <p>The Seaside Schools PULSE · Secure Student & Family Information System</p>
          <p>Family rankings are private to each family and the school · Zero public rank shaming policy</p>
        </div>
      </div>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Reset Account Password
              </h3>
              <button
                onClick={() => setShowForgotModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 text-lg"
              >
                ✕
              </button>
            </div>

            {forgotFeedback ? (
              <div className="space-y-4 py-2">
                <div className={`p-3.5 rounded-xl text-xs flex items-start gap-2 ${
                  forgotFeedback.success
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}>
                  {forgotFeedback.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <span className="leading-relaxed">{forgotFeedback.message}</span>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700"
                  >
                    Return to Login
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleForgotSubmit} className="space-y-4">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Enter your registered school or parent email address and we will show you how to get back in.
                </p>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Registered Email
                  </label>
                  <input
                    type="email"
                    required
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="name@seasideschools.edu"
                    className="w-full p-2.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0040A0]"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700"
                  >
                    Continue
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
