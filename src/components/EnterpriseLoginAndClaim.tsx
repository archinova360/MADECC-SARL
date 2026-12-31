import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Mail,
  KeyRound,
  ArrowLeft,
  Home,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Building2,
  UserCheck,
  ArrowRight,
  LogOut,
} from 'lucide-react';

export type EnterpriseAuthMode =
  | 'login'
  | 'claim-admin'
  | 'forgot-password'
  | 'reset-password'
  | 'accept-invite';

interface PortalOption {
  slug: string;
  label: string;
  path: string;
  description: string;
}

interface EnterpriseLoginAndClaimProps {
  mode: EnterpriseAuthMode;
  onNavigate: (tab: string) => void;
  onAuthenticated: (user: any, redirectPath: string) => void;
}

interface AuthStatusInfo {
  databaseConfigured: boolean;
  claimingOpen: boolean;
  bootstrapConfigured: boolean;
  smtpConfigured?: boolean;
  domain?: {
    domain: string;
    siteName: string;
    tagline?: string;
    logoUrl?: string;
  };
}

async function readAuthError(res: Response, fallback: string): Promise<string> {
  try {
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (data?.error && typeof data.error === 'string') return data.error;
      if (data?.message && typeof data.message === 'string') return data.message;
    } else {
      await res.text().catch(() => '');
    }
  } catch {
    // Fall through to status-aware fallback
  }
  if (res.status === 405) {
    return `${fallback} (HTTP 405 — This host routed /api to a static page instead of the backend serverless function. Redeploy the latest Vercel/Netlify build and confirm /api/enterprise-auth/status returns JSON.)`;
  }
  if (res.status === 502 || res.status === 504) {
    return `${fallback} (Server timed out — HTTP ${res.status}. Please verify database/SMTP settings and retry.)`;
  }
  if (res.status === 404) {
    return `${fallback} (Endpoint not found — HTTP 404. Redeploy the latest build.)`;
  }
  if (res.status === 503) {
    return `${fallback} (Service unavailable — HTTP 503. Verify Neon PostgreSQL and environment variables.)`;
  }
  return res.ok ? fallback : `${fallback} (HTTP ${res.status}).`;
}

function getQueryToken(): string {
  try {
    return new URLSearchParams(window.location.search).get('token') || '';
  } catch {
    return '';
  }
}

export default function EnterpriseLoginAndClaim({
  mode,
  onNavigate,
  onAuthenticated,
}: EnterpriseLoginAndClaimProps) {
  const [statusInfo, setStatusInfo] = useState<AuthStatusInfo | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [bootstrapToken, setBootstrapToken] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [claimToken, setClaimToken] = useState('');
  const [claimStep, setClaimStep] = useState<1 | 2>(1);
  const [urlToken, setUrlToken] = useState(() => getQueryToken());
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [portalChoices, setPortalChoices] = useState<PortalOption[] | null>(null);
  const [signedInUser, setSignedInUser] = useState<any>(null);

  useEffect(() => {
    setErrorMsg('');
    setSuccessMsg('');
    setUrlToken(getQueryToken());
  }, [mode]);

  const [apiUnreachableMsg, setApiUnreachableMsg] = useState('');

  useEffect(() => {
    let active = true;
    setLoadingStatus(true);
    setApiUnreachableMsg('');
    fetch('/api/enterprise-auth/status', {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
      .then(async (r) => {
        const ct = r.headers.get('content-type') || '';
        if (!ct.includes('application/json')) {
          if (active) {
            setApiUnreachableMsg(
              `Backend API returned non-JSON response (HTTP ${r.status}). Confirm this deployment routes /api/* to the serverless backend function, not static index.html.`
            );
          }
          return null;
        }
        const data = await r.json().catch(() => null);
        if (!r.ok && active) {
          setApiUnreachableMsg(
            data?.error || data?.message || `Backend API status check failed (HTTP ${r.status}).`
          );
          return null;
        }
        return data;
      })
      .then((data) => {
        if (active && data?.success) setStatusInfo(data);
      })
      .catch(() => {
        if (active) {
          setApiUnreachableMsg('Unable to reach the authentication API (/api/enterprise-auth/status).');
        }
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const siteName = statusInfo?.domain?.siteName || 'MADECC GROUP';

  const handlePortalNavigate = (path: string) => {
    const clean = path.replace(/^\/+/, '');
    if (clean === 'enterprise-control') {
      window.history.pushState({}, '', '/enterprise-control');
      onNavigate('enterprise-control');
      return;
    }
    if (clean.startsWith('portal/')) {
      window.history.pushState({}, '', `/${clean}`);
      onNavigate(clean);
      return;
    }
    if (clean === 'client-portal') {
      window.history.pushState({}, '', '/client-portal');
      onNavigate('client-portal');
      return;
    }
    window.history.pushState({}, '', `/${clean}`);
    onNavigate(clean || 'home');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/enterprise-auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      if (!res.ok) {
        setErrorMsg(await readAuthError(res, 'Could not sign in.'));
        return;
      }
      const data = await res.json().catch(() => null);
      if (!data?.success) {
        setErrorMsg(data?.error || 'Could not sign in. Please check your email and password.');
        return;
      }
      setPassword('');
      const targetPath = data.redirectPath || '/portal/staff';
      const portals: PortalOption[] = data.access?.availablePortals || [];
      onAuthenticated(data.user, targetPath);

      if (portals.length > 1) {
        setSignedInUser(data.user);
        setPortalChoices(portals);
        setSuccessMsg('Sign-in successful. Choose the workspace you want to open.');
      } else {
        handlePortalNavigate(targetPath);
      }
    } catch {
      setErrorMsg('Network error while contacting the authentication server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaimRequestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/enterprise-auth/claim/request-code', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify({
          email: email.trim(),
          bootstrapToken: bootstrapToken.trim(),
        }),
      });
      if (!res.ok) {
        setErrorMsg(await readAuthError(res, 'Unable to send verification code.'));
        return;
      }
      const data = await res.json().catch(() => null);
      if (!data?.success) {
        setErrorMsg(data?.error || data?.message || 'Unable to send verification code.');
        return;
      }
      setClaimToken(data.claimToken || '');
      setClaimStep(2);
      setSuccessMsg(data.message || 'Verification code sent to your email.');
    } catch {
      setErrorMsg('Network error while requesting verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaimComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/enterprise-auth/claim/complete', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify({
          email: email.trim(),
          bootstrapToken: bootstrapToken.trim(),
          claimToken,
          code: verificationCode.trim(),
          fullName: fullName.trim() || 'Super Admin',
          password,
        }),
      });
      if (!res.ok) {
        setErrorMsg(await readAuthError(res, 'Failed to complete Super Admin claiming.'));
        return;
      }
      const data = await res.json().catch(() => null);
      if (!data?.success) {
        setErrorMsg(data?.error || 'Failed to complete Super Admin claiming.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setBootstrapToken('');
      setSuccessMsg('Super Admin ownership claimed! Redirecting to the Enterprise Control Center...');
      onAuthenticated(data.user, '/enterprise-control');
      setTimeout(() => handlePortalNavigate('/enterprise-control'), 900);
    } catch {
      setErrorMsg('Network error while completing claiming.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/enterprise-auth/password/forgot', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify({
          email: email.trim(),
          redirectUri: window.location.origin,
        }),
      });
      if (!res.ok) {
        setErrorMsg(await readAuthError(res, 'Unable to send password reset email.'));
        return;
      }
      const data = await res.json().catch(() => null);
      if (!data?.success) {
        setErrorMsg(data?.error || 'Unable to send password reset email.');
        return;
      }
      setSuccessMsg(data.message || 'If an active account exists, a reset link has been emailed.');
    } catch {
      setErrorMsg('Network error while sending reset request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/enterprise-auth/password/reset', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify({ token: urlToken, password }),
      });
      if (!res.ok) {
        setErrorMsg(await readAuthError(res, 'Could not reset password.'));
        return;
      }
      const data = await res.json().catch(() => null);
      if (!data?.success) {
        setErrorMsg(data?.error || 'Could not reset password.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setSuccessMsg('Your password has been updated. You can now sign in.');
    } catch {
      setErrorMsg('Network error while resetting password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/enterprise-auth/invite/accept', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify({ token: urlToken, password }),
      });
      if (!res.ok) {
        setErrorMsg(await readAuthError(res, 'Unable to activate staff account.'));
        return;
      }
      const data = await res.json().catch(() => null);
      if (!data?.success) {
        setErrorMsg(data?.error || 'Unable to activate staff account.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      const target = data.redirectPath || '/portal/staff';
      onAuthenticated(data.user, target);
      setSuccessMsg('Your account is now active! Opening your workspace...');
      setTimeout(() => handlePortalNavigate(target), 800);
    } catch {
      setErrorMsg('Network error while activating account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOutChoice = async () => {
    await fetch('/api/enterprise-auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'fetch' },
    }).catch(() => {});
    setPortalChoices(null);
    setSignedInUser(null);
    setSuccessMsg('');
  };

  const dbMissing = !loadingStatus && statusInfo && !statusInfo.databaseConfigured;

  return (
    <div className="min-h-[80vh] bg-[#0A0A0B] text-slate-100 py-10 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-6">
        {/* Top Utility Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-base font-semibold transition-colors cursor-pointer"
          >
            <Home className="w-5 h-5 text-amber-400" />
            Home
          </button>
          {mode !== 'login' && (
            <button
              type="button"
              onClick={() => {
                window.history.pushState({}, '', '/login');
                onNavigate('login');
              }}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-base font-semibold transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5 text-amber-400" />
              Back to Sign In
            </button>
          )}
        </div>

        <div className="bg-[#111114] border border-amber-500/25 rounded-2xl shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="px-6 sm:px-8 pt-8 pb-6 border-b border-slate-800 bg-gradient-to-b from-amber-500/10 to-transparent">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-7 h-7 text-amber-400" />
              </div>
              <div>
                <p className="text-xs font-mono uppercase tracking-widest text-amber-400 font-bold">
                  {siteName}
                </p>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                  {portalChoices
                    ? 'Choose Your Workspace'
                    : mode === 'login'
                    ? 'Staff & Admin Sign In'
                    : mode === 'claim-admin'
                    ? 'Claim Super Admin Portal'
                    : mode === 'forgot-password'
                    ? 'Reset Your Password'
                    : mode === 'reset-password'
                    ? 'Set a New Password'
                    : 'Activate Your Staff Account'}
                </h1>
              </div>
            </div>
            <p className="text-base text-slate-300 leading-relaxed">
              {portalChoices
                ? `Welcome, ${signedInUser?.name || signedInUser?.email}. Your account has access to multiple portals below.`
                : mode === 'login'
                ? 'Sign in with your verified staff or administrator account stored securely in Neon PostgreSQL.'
                : mode === 'claim-admin'
                ? 'One-time ownership setup for authorized administrators. Requires your allowlisted email, deployment authorization secret, and a 6-digit email verification code.'
                : mode === 'forgot-password'
                ? 'Enter your account email and we will send you a secure, single-use reset link.'
                : mode === 'reset-password'
                ? 'Choose a strong new password (at least 10 characters with uppercase, lowercase, number, and symbol).'
                : 'Welcome! Create your personal password to activate your staff portal.'}
            </p>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            {apiUnreachableMsg && (
              <div
                role="alert"
                className="p-4 rounded-xl bg-amber-950/60 border border-amber-500/50 text-amber-100 flex items-start gap-3 text-sm"
              >
                <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Backend API Connection Issue</p>
                  <p className="text-amber-200/90 mt-1">{apiUnreachableMsg}</p>
                </div>
              </div>
            )}

            {dbMissing && (
              <div
                role="alert"
                className="p-4 rounded-xl bg-amber-950/50 border border-amber-500/50 text-amber-100 flex items-start gap-3 text-base"
              >
                <AlertCircle className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Database Not Connected in This Environment</p>
                  <p className="text-amber-200/90 mt-1">
                    Neon PostgreSQL (<code>DATABASE_URL</code>) is not configured here, so sign-in and account claiming cannot run until connected in production or environment settings.
                  </p>
                </div>
              </div>
            )}

            {mode === 'claim-admin' && !loadingStatus && statusInfo?.databaseConfigured && statusInfo.claimingOpen && (!statusInfo.bootstrapConfigured || statusInfo.smtpConfigured === false) && (
              <div
                role="status"
                className="p-4 rounded-xl bg-amber-950/50 border border-amber-500/40 text-amber-100 flex items-start gap-3 text-sm"
              >
                <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">Setup Required Before Sending Verification Code</p>
                  {!statusInfo.bootstrapConfigured && (
                    <p className="text-amber-200/90">
                      Set <code>SUPER_ADMIN_BOOTSTRAP_TOKEN</code> (at least 16 characters) in your hosting environment variables.
                    </p>
                  )}
                  {statusInfo.smtpConfigured === false && (
                    <p className="text-amber-200/90">
                      Email delivery (SMTP) is not configured yet. Add <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>, and <code>SMTP_PASS</code> (use a Gmail App Password for Gmail) in your hosting environment variables.
                    </p>
                  )}
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="p-4 rounded-xl bg-red-950/60 border border-red-500/50 text-red-100 flex items-start gap-3 text-base"
              >
                <AlertCircle className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-500/50 text-emerald-100 flex items-start gap-3 text-base"
              >
                <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* MULTI-ROLE PORTAL CHOOSER */}
            {portalChoices ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {portalChoices.map((portal) => (
                    <button
                      key={portal.slug}
                      type="button"
                      onClick={() => handlePortalNavigate(portal.path)}
                      className="text-left p-5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-amber-500/60 transition-all min-h-[44px] flex flex-col justify-between gap-3 cursor-pointer"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <Building2 className="w-5 h-5 text-amber-400" />
                          <ArrowRight className="w-5 h-5 text-slate-400" />
                        </div>
                        <h2 className="text-lg font-bold text-white mt-2">{portal.label}</h2>
                        <p className="text-sm text-slate-300 mt-1">{portal.description}</p>
                      </div>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleSignOutChoice}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-red-950/50 border border-slate-700 text-slate-300 hover:text-red-200 text-base font-semibold cursor-pointer"
                >
                  <LogOut className="w-5 h-5" />
                  Sign Out
                </button>
              </div>
            ) : mode === 'login' ? (
              <form onSubmit={handleLogin} className="space-y-5">
                <div>
                  <label htmlFor="ent-email" className="block text-base font-semibold text-slate-200 mb-2">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      id="ent-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@madeccgroup.online"
                      className="w-full min-h-[48px] pl-12 pr-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white placeholder:text-slate-500"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="ent-password" className="block text-base font-semibold text-slate-200 mb-2">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      id="ent-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full min-h-[48px] pl-12 pr-12 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white placeholder:text-slate-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-amber-400 min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[50px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {submitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <UserCheck className="w-5 h-5" />}
                  {submitting ? 'Signing In...' : 'Sign In'}
                </button>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      window.history.pushState({}, '', '/forgot-password');
                      onNavigate('forgot-password');
                    }}
                    className="text-base font-semibold text-amber-400 hover:text-amber-300 underline min-h-[44px] cursor-pointer"
                  >
                    Forgot password?
                  </button>
                  {statusInfo?.claimingOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        window.history.pushState({}, '', '/claim-admin');
                        onNavigate('claim-admin');
                      }}
                      className="text-base font-semibold text-slate-300 hover:text-amber-400 underline min-h-[44px] cursor-pointer"
                    >
                      Claim Super Admin Portal
                    </button>
                  )}
                </div>
              </form>
            ) : mode === 'claim-admin' ? (
              statusInfo && statusInfo.databaseConfigured && !statusInfo.claimingOpen ? (
                <div className="p-5 rounded-xl bg-slate-900 border border-slate-700 space-y-3 text-base">
                  <p className="font-bold text-white">Super Admin Portal Already Claimed</p>
                  <p className="text-slate-300">
                    Public claiming is permanently disabled for security. Please sign in with your claimed Super Admin credentials.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      window.history.pushState({}, '', '/login');
                      onNavigate('login');
                    }}
                    className="min-h-[44px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer"
                  >
                    Go to Sign In
                  </button>
                </div>
              ) : claimStep === 1 ? (
                <form onSubmit={handleClaimRequestCode} className="space-y-5">
                  <div>
                    <label htmlFor="claim-email" className="block text-base font-semibold text-slate-200 mb-2">
                      Authorized Administrator Email
                    </label>
                    <input
                      id="claim-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="authorized-admin@example.com"
                      className="w-full min-h-[48px] px-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="claim-bootstrap" className="block text-base font-semibold text-slate-200 mb-2">
                      Deployment Authorization Secret
                    </label>
                    <div className="relative">
                      <KeyRound className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                      <input
                        id="claim-bootstrap"
                        type="password"
                        required
                        value={bootstrapToken}
                        onChange={(e) => setBootstrapToken(e.target.value)}
                        placeholder="Enter SUPER_ADMIN_BOOTSTRAP_TOKEN"
                        className="w-full min-h-[48px] pl-12 pr-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[50px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-5 h-5 animate-spin" />}
                    Send 6-Digit Verification Code
                  </button>
                </form>
              ) : (
                <form onSubmit={handleClaimComplete} className="space-y-5">
                  <div>
                    <label htmlFor="claim-name" className="block text-base font-semibold text-slate-200 mb-2">
                      Full Name
                    </label>
                    <input
                      id="claim-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your full name"
                      className="w-full min-h-[48px] px-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="claim-code" className="block text-base font-semibold text-slate-200 mb-2">
                      6-Digit Email Verification Code
                    </label>
                    <input
                      id="claim-code"
                      type="text"
                      inputMode="numeric"
                      required
                      value={verificationCode}
                      onChange={(e) => setVerificationCode(e.target.value)}
                      placeholder="123456"
                      className="w-full min-h-[48px] px-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-xl tracking-[0.35em] font-mono text-amber-300"
                    />
                  </div>
                  <div>
                    <label htmlFor="claim-pw" className="block text-base font-semibold text-slate-200 mb-2">
                      Strong New Password
                    </label>
                    <input
                      id="claim-pw"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 10 chars, upper, lower, number, symbol"
                      className="w-full min-h-[48px] px-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="claim-pw2" className="block text-base font-semibold text-slate-200 mb-2">
                      Confirm Password
                    </label>
                    <input
                      id="claim-pw2"
                      type="password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      className="w-full min-h-[48px] px-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[50px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-5 h-5 animate-spin" />}
                    Complete Super Admin Claim
                  </button>
                </form>
              )
            ) : mode === 'forgot-password' ? (
              <form onSubmit={handleForgotPassword} className="space-y-5">
                <div>
                  <label htmlFor="fp-email" className="block text-base font-semibold text-slate-200 mb-2">
                    Account Email Address
                  </label>
                  <input
                    id="fp-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@madeccgroup.online"
                    className="w-full min-h-[48px] px-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[50px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer"
                >
                  {submitting && <Loader2 className="w-5 h-5 animate-spin" />}
                  Send Password Reset Link
                </button>
              </form>
            ) : (
              <form
                onSubmit={mode === 'reset-password' ? handleResetPassword : handleAcceptInvite}
                className="space-y-5"
              >
                {!urlToken && (
                  <div role="alert" className="p-4 rounded-xl bg-red-950/60 border border-red-500/50 text-red-100 text-base">
                    No valid token found in this link. Please open the full link from your email.
                  </div>
                )}
                <div>
                  <label htmlFor="new-pw" className="block text-base font-semibold text-slate-200 mb-2">
                    New Password
                  </label>
                  <input
                    id="new-pw"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 10 chars, upper, lower, number, symbol"
                    className="w-full min-h-[48px] px-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white"
                  />
                </div>
                <div>
                  <label htmlFor="new-pw2" className="block text-base font-semibold text-slate-200 mb-2">
                    Confirm New Password
                  </label>
                  <input
                    id="new-pw2"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    className="w-full min-h-[48px] px-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || !urlToken}
                  className="w-full min-h-[50px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer"
                >
                  {submitting && <Loader2 className="w-5 h-5 animate-spin" />}
                  {mode === 'reset-password' ? 'Update Password' : 'Activate Account & Sign In'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
