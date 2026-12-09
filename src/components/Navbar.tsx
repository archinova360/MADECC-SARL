import React, { useState, useRef, lazy, Suspense } from 'react';
import {
  setStoredAuthToken,
  signInWithGoogleAdmin,
  signInWithEmailAdmin,
  logoutUser
} from '../lib/firebase.ts';
import { useTheme } from '../lib/ThemeContext.tsx';
import { useLanguage } from '../lib/LanguageContext.tsx';
import { resolveMediaUrl } from '../lib/mediaUrlResolver.ts';
import { 
  HardHat, 
  Menu, 
  X, 
  User as UserIcon, 
  LogOut, 
  Key, 
  ChevronDown, 
  ShieldCheck,
  AlertCircle,
  Sun,
  Moon,
  Mail,
  Lock,
  Megaphone,
  Building2,
  Sparkles,
  Shield,
  FileText,
  Send,
  CheckCircle2,
  MessageSquare,
  Download,
  Phone,
  ExternalLink,
  FileDown,
  Users,
  Radio,
  Calculator,
  HelpCircle,
  Info,
  Compass,
  ShoppingBag,
  PackageCheck,
  Globe
} from 'lucide-react';
import { User, Tenant } from '../types.ts';
import { TenantSwitcher } from './TenantSwitcher.tsx';
import { TenantService } from '../services/tenantService.ts';
import { useSiteSettings } from '../lib/SiteSettingsContext.tsx';
import { useCmsPagesRegistry } from '../lib/useCmsPage.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

const MobileNavDrawer = lazy(() =>
  import('./MobileNavDrawer.tsx').then((m) => ({ default: m.MobileNavDrawer }))
);

interface NavbarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  dbUser: User | null;
  setDbUser: (user: User | null) => void;
  loadingAuth: boolean;
  currentTenant?: Tenant;
  onTenantChange?: (tenant: Tenant) => void;
  onOpenBilling?: () => void;
  onOpenOnboarding?: () => void;
  onOpenSuperAdmin?: () => void;
}

export default function Navbar({ 
  currentTab, 
  setCurrentTab, 
  dbUser, 
  setDbUser, 
  loadingAuth,
  currentTenant = TenantService.getActiveTenant(),
  onTenantChange = () => {},
  onOpenBilling = () => {},
  onOpenOnboarding = () => {},
  onOpenSuperAdmin = () => {}
}: NavbarProps) {
  const { theme, toggleTheme } = useTheme();
  const { language, setLanguage, t } = useLanguage();
  const { settings, openFollowModal } = useSiteSettings();
  const { isSlugHidden } = useCmsPagesRegistry();
  const [menuOpen, setMenuOpen] = useState(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [toolsDropdownOpen, setToolsDropdownOpen] = useState(false);
  const [companyDropdownOpen, setCompanyDropdownOpen] = useState(false);
  const hamburgerBtnRef = useRef<HTMLButtonElement>(null);

  // Close dropdowns on outside click or escape key
  React.useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('#nav-tools-container')) {
        setToolsDropdownOpen(false);
      }
      if (!target.closest('#nav-company-container')) {
        setCompanyDropdownOpen(false);
      }
      if (!target.closest('#user-menu-btn') && !target.closest('#user-menu-dropdown')) {
        setUserDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setToolsDropdownOpen(false);
        setCompanyDropdownOpen(false);
        setUserDropdownOpen(false);
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleGlobalClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleGlobalClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginTab, setLoginTab] = useState<'admin_key' | 'email_login'>('email_login');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [popupFallbackAvailable, setPopupFallbackAvailable] = useState(false);
  const [adminSecretKey, setAdminSecretKey] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');

  // Anti-Hacker Reviewer Request State
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [reqName, setReqName] = useState('');
  const [reqOrg, setReqOrg] = useState('');
  const [reqEmail, setReqEmail] = useState('');
  const [reqPhone, setReqPhone] = useState('');
  const [reqMsg, setReqMsg] = useState('');
  const [reqLoading, setReqLoading] = useState(false);
  const [reqSuccess, setReqSuccess] = useState<string | null>(null);

  const handleDownloadNavigationGuide = async () => {
    try {
      const { downloadWebsiteNavigationGuidePdf } = await import('../utils/navigationGuidePdf.ts');
      downloadWebsiteNavigationGuidePdf();
    } catch (err) {
      console.error('Failed to generate navigation guide PDF:', err);
    }
  };

  const handleSendAccessRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setReqLoading(true);
    setReqSuccess(null);
    setLoginError(null);
    try {
      const res = await fetch('/api/auth/request-reviewer-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: reqName,
          organization: reqOrg || 'Meta App Review Team',
          email: reqEmail,
          phone: reqPhone,
          message: reqMsg
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setReqSuccess(data.message || 'Access request dispatched! Please also message WhatsApp +237 671 063 511 for instant dispatch.');
        setReqName('');
        setReqOrg('');
        setReqEmail('');
        setReqPhone('');
        setReqMsg('');
      } else {
        throw new Error(data.error || 'Failed to dispatch access request');
      }
    } catch (err: any) {
      setLoginError(err.message || 'Could not send request. Please contact the administrator via WhatsApp.');
    } finally {
      setReqLoading(false);
    }
  };


  const handleGoogleAdminLogin = async (useRedirect = false) => {
    setSigningIn(true);
    setLoginError(null);
    setPopupFallbackAvailable(false);
    try {
      const result = await signInWithGoogleAdmin({ useRedirect });
      setDbUser(result.user);
      setLoginModalOpen(false);
      setEmailInput('');
      setPasswordInput('');
      setAdminSecretKey('');
      if (
        result.user?.role === 'admin' ||
        result.user?.role === 'staff' ||
        result.user?.role === 'social_media_reviewer'
      ) {
        setCurrentTab('admin');
      }
    } catch (error: any) {
      setPopupFallbackAvailable(Boolean(error?.canFallbackRedirect));
      setLoginError(
        error?.message || 'Google sign-in failed. Please verify your authorized Google account and try again.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleAdminSecretLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = adminSecretKey.trim();
    if (!key) {
      setLoginError('Please enter your server-configured Admin Access Key.');
      return;
    }

    setSigningIn(true);
    setLoginError(null);
    try {
      const response = await fetch('/api/auth/admin-login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ secretKey: key })
      });
      const rawText = await response.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }
      if (!data) {
        if (response.status === 503 || response.status === 502 || response.status === 504) {
          throw new Error('Authentication service is temporarily unavailable or ADMIN_ACCESS_KEY is not configured on the server. Please sign in with your verified account or try again shortly.');
        }
        throw new Error(`Unexpected server response (HTTP ${response.status}). Please refresh the page or sign in with your verified account.`);
      }
      if (response.ok && data.success && data.user) {
        if (data.token) setStoredAuthToken(data.token);
        setDbUser(data.user);
        setLoginModalOpen(false);
        setAdminSecretKey('');
        setCurrentTab('admin');
      } else {
        throw new Error(data?.error || 'Invalid credentials. Access denied.');
      }
    } catch (error: any) {
      setLoginError(error?.message || 'Access Denied. Please verify your server-configured Admin Access Key.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = emailInput.trim();
    const password = passwordInput;
    if (!email || !password) {
      setLoginError('Please enter your email and password.');
      return;
    }

    setSigningIn(true);
    setLoginError(null);

    // 1. Direct Reviewer / Universal Backend Login Check
    try {
      const response = await fetch('/api/auth/reviewer-login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await response.json();
      if (response.ok && data.success) {
        if (data.token) setStoredAuthToken(data.token);
        setDbUser(data.user);
        setLoginModalOpen(false);
        setEmailInput('');
        setPasswordInput('');
        setCurrentTab('admin');
        return;
      }
    } catch (revErr: any) {
      console.warn('Reviewer endpoint pre-check notice:', revErr);
    }

    // 2. Firebase Email & Password authentication with server-side ID token verification + Neon DB cookie issuance
    try {
      const result = await signInWithEmailAdmin(email, password);
      setDbUser(result.user);
      setLoginModalOpen(false);
      setEmailInput('');
      setPasswordInput('');
      if (
        result.user?.role === 'admin' ||
        result.user?.role === 'staff' ||
        result.user?.role === 'social_media_reviewer'
      ) {
        setCurrentTab('admin');
      }
    } catch (error: any) {
      console.error('Email password login failed:', error);

      // Preserve explicit server authorization denials rather than overwriting with fallback generic messages
      if (error?.status === 403 || error?.code === 'ADMIN_ACCESS_DENIED' || error?.code === 'auth/unauthorized-domain') {
        setLoginError(error.message);
        return;
      }

      // Fallback: If Firebase credential check did not succeed, try backend database-verified login endpoint
      try {
        const uniRes = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const uniData = await uniRes.json();
        if (uniRes.ok && uniData.success) {
          if (uniData.token) setStoredAuthToken(uniData.token);
          setDbUser(uniData.user);
          setLoginModalOpen(false);
          setEmailInput('');
          setPasswordInput('');
          setCurrentTab('admin');
          return;
        }
      } catch (_) {}

      setLoginError(error?.message || 'Authentication failed. Please verify your credentials.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logoutUser(dbUser?.email, dbUser?.uid);
    } catch (error) {
      console.warn('Logout notice:', error);
    } finally {
      setDbUser(null);
      setUserDropdownOpen(false);
      setCurrentTab('home');
    }
  };

  const menuItems = [
    { id: 'home', label: t('nav_home') },
    { id: 'store', label: 'KRR Bookstore & Sales' },
    { id: 'order-tracking', label: 'Track My Order' },
    { id: 'services', label: 'Services' },
    { id: 'schedule-consultation', label: 'Consultation' },
    { id: 'projects', label: t('nav_projects') },
    { id: 'blog', label: 'Insights & Guides' },
    { id: 'budget-calculator', label: 'Budget Calculator' },
    { id: 'construction-cost-guide', label: 'Cost Guide' },
    { id: 'faq', label: 'FAQ' },
    { id: 'about', label: t('nav_about') },
    { id: 'contact', label: t('nav_contact') },
  ];

  const defaultDesktopNav = [
    { id: 'home', label: t('nav_home') },
    { id: 'store', label: 'Bookstore' },
    { id: 'services', label: 'Services' },
    { id: 'projects', label: t('nav_projects') },
    { id: 'schedule-consultation', label: 'Consultation' },
    { id: 'blog', label: 'Insights' },
  ];

  // Merge CMS navigationLinks (allow renaming, toggling visibility, reordering, and adding custom routes)
  const cmsNavLinks = Array.isArray(settings?.navigationLinks) ? settings.navigationLinks : [];
  const cmsNavBySlug = new Map(
    cmsNavLinks.map((lnk) => {
      const slug = (lnk.href || lnk.id || 'home').replace(/^\//, '').trim() || 'home';
      return [slug.toLowerCase(), lnk] as const;
    })
  );
  const dropdownOwnedIds = new Set([
    'budget-calculator', 'construction-cost-guide', 'walkthrough-guide', 'navigation-manual',
    'buyer-handover-manual', 'saas-cloud', 'developers', 'client-portal', 'website-development',
    'about', 'faq', 'contact', 'order-tracking'
  ]);
  const builtInMerged = defaultDesktopNav
    .map((item) => {
      const cmsOverride = cmsNavBySlug.get(item.id.toLowerCase());
      if (cmsOverride && cmsOverride.isEnabled === false) return null;
      if (isSlugHidden(item.id)) return null;
      return {
        id: item.id,
        label: cmsOverride?.label?.trim() || item.label
      };
    })
    .filter((x): x is { id: string; label: string } => Boolean(x));

  const builtInIds = new Set(defaultDesktopNav.map((d) => d.id.toLowerCase()));
  const extraCmsDesktopNav = cmsNavLinks
    .filter((lnk) => lnk.isEnabled !== false)
    .map((lnk) => {
      const slug = ((lnk.href || lnk.id || '').replace(/^\//, '').trim() || 'home').toLowerCase();
      return { id: slug, label: lnk.label, order: lnk.order ?? 99 };
    })
    .filter(
      (item) =>
        !builtInIds.has(item.id) &&
        !dropdownOwnedIds.has(item.id) &&
        !isSlugHidden(item.id)
    )
    .sort((a, b) => a.order - b.order);

  const primaryDesktopNav = [...builtInMerged, ...extraCmsDesktopNav];

  const isFlagship = currentTenant.isFlagship !== false;
  const resolvedBrandName = (isFlagship && settings?.siteName) ? settings.siteName : currentTenant.name;
  const resolvedLogoUrl = resolveMediaUrl(
    isFlagship
      ? (settings?.logoUrl && settings.logoUrl !== '/logo.png' ? settings.logoUrl : '/logo.webp')
      : (currentTenant.logoUrl && currentTenant.logoUrl !== '/logo.png' ? currentTenant.logoUrl : '/logo.webp')
  ) || '/logo.webp';

  const headerStyle = settings?.themeSettings?.headerStyle || 'sticky';
  const navPositionClass = headerStyle === 'static' ? 'relative' : 'sticky top-0';
  const navHeightClass = headerStyle === 'compact' ? 'h-16' : 'h-20';

  const isToolsActive = ['budget-calculator', 'construction-cost-guide', 'walkthrough-guide', 'navigation-manual', 'buyer-handover-manual', 'saas-cloud', 'developers', 'client-portal', 'website-development'].includes(currentTab);
  const isCompanyActive = ['about', 'faq', 'contact', 'walkthrough-guide'].includes(currentTab);

  return (
    <nav className={`${navPositionClass} z-50 border-b transition-colors duration-300 w-full max-w-full overflow-x-clip ${
      theme === 'light'
        ? 'bg-white border-slate-200 text-slate-800 shadow-sm'
        : 'bg-slate-900 border-slate-800 text-white'
    }`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className={`flex items-center justify-between ${navHeightClass}`}>
          
          {/* Logo & Tenant Brand */}
          <div className="flex items-center gap-3 sm:gap-4 min-w-0 max-w-[calc(100%-110px)] xl:max-w-none">
            <button 
              type="button"
              className="flex items-center gap-2.5 sm:gap-3 cursor-pointer min-w-0 text-left" 
              onClick={() => setCurrentTab('home')}
              id="nav-logo"
              aria-label={`Go to ${resolvedBrandName} home page`}
            >
              <div className={`h-11 w-11 sm:h-12 sm:w-12 rounded-xl flex items-center justify-center overflow-hidden border shadow-inner shrink-0 ${
                theme === 'light' ? 'bg-slate-100 border-slate-200' : 'bg-slate-950 border-slate-800/80'
              }`}>
                <img 
                  src={resolvedLogoUrl} 
                  onError={(e) => {
                    const target = e.target as HTMLImageElement;
                    if (!target.src.endsWith('/logo.webp')) {
                      target.src = '/logo.webp';
                    }
                  }}
                  alt={`${resolvedBrandName} Logo`} 
                  width={48}
                  height={48}
                  className="h-full w-full object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div className="min-w-0">
                <span className={`font-sans font-extrabold text-base sm:text-lg lg:text-xl tracking-tight block truncate ${
                  theme === 'light' ? 'text-slate-900' : 'text-white'
                }`}>
                  {resolvedBrandName.toUpperCase()}
                </span>
                <span className={`text-[9px] sm:text-[10px] font-mono tracking-widest block -mt-1 truncate ${
                  theme === 'light' ? 'text-slate-700' : 'text-slate-400'
                }`}>
                  {isFlagship ? 'CONSTRUCTION & ENG' : `${currentTenant.planCode} WORKSPACE`}
                </span>
              </div>
            </button>

            {/* Tenant Switcher Dropdown (Large desktop only to prevent squeeze) */}
            <div className="hidden 2xl:block border-l border-slate-800 pl-3">
              <TenantSwitcher 
                currentTenant={currentTenant}
                onTenantChange={onTenantChange}
                onOpenBilling={onOpenBilling}
                onOpenOnboarding={onOpenOnboarding}
                onOpenSuperAdmin={onOpenSuperAdmin}
                isSuperAdmin={true}
              />
            </div>
          </div>

          {/* Desktop Navigation (xl: >= 1280px) */}
          <div className="hidden xl:flex items-center gap-2.5 2xl:gap-5">
            <div className="flex items-center gap-1">
              {primaryDesktopNav.map((item) => {
                const isActive = currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setCurrentTab(item.id);
                      setMenuOpen(false);
                      setToolsDropdownOpen(false);
                      setCompanyDropdownOpen(false);
                    }}
                    className={`relative px-3 py-2 rounded-md font-sans text-sm font-medium transition-colors cursor-pointer select-none whitespace-nowrap ${
                      isActive 
                        ? theme === 'light'
                          ? 'bg-amber-500/15 text-amber-800 font-bold border border-amber-500/30'
                          : 'bg-slate-800/80 text-amber-400 font-bold border border-amber-500/20'
                        : theme === 'light'
                          ? 'text-slate-700 hover:text-slate-950 hover:bg-slate-100'
                          : 'text-slate-300 hover:text-white'
                    }`}
                    id={`nav-link-${item.id}`}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}

              {/* Tools Dropdown */}
              <div 
                id="nav-tools-container" 
                className="relative"
                onMouseEnter={() => setToolsDropdownOpen(true)}
                onMouseLeave={() => setToolsDropdownOpen(false)}
              >
                <button
                  id="nav-tools-menu"
                  onClick={() => setToolsDropdownOpen(!toolsDropdownOpen)}
                  className={`relative min-h-[44px] px-3 py-2 rounded-md font-sans text-sm font-medium transition-colors flex items-center gap-1 cursor-pointer select-none whitespace-nowrap ${
                    isToolsActive 
                      ? theme === 'light'
                        ? 'bg-amber-500/15 text-amber-800 font-bold border border-amber-500/30'
                        : 'bg-slate-800/80 text-amber-400 font-bold border border-amber-500/20'
                      : theme === 'light'
                        ? 'text-slate-700 hover:text-slate-950 hover:bg-slate-100'
                        : 'text-slate-300 hover:text-white'
                  }`}
                  aria-expanded={toolsDropdownOpen}
                  aria-haspopup="true"
                >
                  <span className="relative z-10 flex items-center gap-1">
                    <span>Tools</span>
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${toolsDropdownOpen ? 'rotate-180 text-amber-400' : 'text-slate-400'}`} />
                  </span>
                </button>

                {toolsDropdownOpen && (
                    <div
                      id="nav-tools-dropdown"
                      className={`absolute top-full left-0 mt-1 w-64 rounded-xl shadow-2xl border p-2 z-50 transition-opacity duration-150 ${
                        theme === 'light'
                          ? 'bg-white border-slate-200 text-slate-800 shadow-slate-200/50'
                          : 'bg-slate-900 border-slate-800 text-slate-100 shadow-black/80'
                      }`}
                    >
                      {!isSlugHidden('store') && (
                      <button
                        onClick={() => {
                          setCurrentTab('store');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'store' 
                            ? 'bg-amber-500/10 text-amber-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                          <ShoppingBag className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans flex items-center gap-1.5">
                            <span>KRR Bookstore & Sales</span>
                            <span className="text-[9px] font-mono px-1.5 py-0.2 bg-amber-500/20 text-amber-300 rounded font-bold">XAF</span>
                          </div>
                          <div className="text-[11px] text-slate-400 leading-tight">Engineering textbooks, BOQs & manuals with MTN/Orange MoMo</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('order-tracking') && (
                      <button
                        onClick={() => {
                          setCurrentTab('order-tracking');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'order-tracking' 
                            ? 'bg-sky-500/10 text-sky-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
                          <PackageCheck className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans">Track Order & Download</div>
                          <div className="text-[11px] text-slate-400 leading-tight">Check payment status & download unlocked PDFs</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('walkthrough-guide') && (
                      <button
                        onClick={() => {
                          setCurrentTab('walkthrough-guide');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'walkthrough-guide' 
                            ? 'bg-amber-500/10 text-amber-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Compass className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans flex items-center gap-1.5">
                            <span>Visitor Walkthrough Guide</span>
                            <span className="text-[9px] font-mono px-1.5 py-0.2 bg-emerald-500/20 text-emerald-300 rounded font-bold">NEW</span>
                          </div>
                          <div className="text-[11px] text-slate-400 leading-tight">Complete step-by-step client &amp; visitor manual</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('navigation-manual') && (
                      <button
                        onClick={() => {
                          setCurrentTab('navigation-manual');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'navigation-manual'
                            ? 'bg-amber-500/10 text-amber-400'
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                          <FileDown className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans flex items-center gap-1.5">
                            <span>Navigation Manual (A4 PDF)</span>
                            <span className="text-[9px] font-mono px-1.5 py-0.2 bg-amber-500/20 text-amber-300 rounded font-bold">999 XAF</span>
                          </div>
                          <div className="text-[11px] text-slate-400 leading-tight">Full platform &amp; 11-category Admin A4 guide</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('buyer-handover-manual') && (
                      <button
                        onClick={() => {
                          setCurrentTab('buyer-handover-manual');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'buyer-handover-manual'
                            ? 'bg-emerald-500/10 text-emerald-400'
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                          <ShieldCheck className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans flex items-center gap-1.5">
                            <span>Buyer Brand Handover Manual</span>
                            <span className="text-[9px] font-mono px-1.5 py-0.2 bg-emerald-500/20 text-emerald-300 rounded font-bold">999 XAF</span>
                          </div>
                          <div className="text-[11px] text-slate-400 leading-tight">Ownership transfer certificate &amp; domain cutover PDF</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('budget-calculator') && (
                      <button
                        onClick={() => {
                          setCurrentTab('budget-calculator');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'budget-calculator' 
                            ? 'bg-amber-500/10 text-amber-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Calculator className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans">Budget Calculator</div>
                          <div className="text-[11px] text-slate-400 leading-tight">Instant estimate for residential & commercial builds</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('construction-cost-guide') && (
                      <button
                        onClick={() => {
                          setCurrentTab('construction-cost-guide');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'construction-cost-guide' 
                            ? 'bg-amber-500/10 text-amber-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans">Cost Guide 2026</div>
                          <div className="text-[11px] text-slate-400 leading-tight">Material rates & regional benchmarks</div>
                        </div>
                      </button>
                      )}

                      <div className="my-1 border-t border-slate-800/60" />

                      {!isSlugHidden('saas-cloud') && (
                      <button
                        onClick={() => {
                          setCurrentTab('saas-cloud');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'saas-cloud' 
                            ? 'bg-amber-500/10 text-amber-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Sparkles className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans flex items-center gap-1.5">
                            <span>Cloud SaaS Platform</span>
                            <span className="text-[9px] font-mono px-1.5 py-0.2 bg-amber-500/20 text-amber-300 rounded font-bold">PRO</span>
                          </div>
                          <div className="text-[11px] text-slate-400 leading-tight">Multi-tenant construction workspace suite</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('developers') && (
                      <button
                        onClick={() => {
                          setCurrentTab('developers');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'developers' 
                            ? 'bg-emerald-500/10 text-emerald-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Key className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans flex items-center gap-1.5">
                            <span>Developer APIs</span>
                            <span className="text-[9px] font-mono px-1.5 py-0.2 bg-emerald-500/20 text-emerald-300 rounded font-bold">REST</span>
                          </div>
                          <div className="text-[11px] text-slate-400 leading-tight">Endpoints, BOQ calculators & webhooks</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('website-development') && (
                      <button
                        onClick={() => {
                          setCurrentTab('website-development');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'website-development' 
                            ? 'bg-amber-500/10 text-amber-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Globe className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans flex items-center gap-1.5">
                            <span>Website Development</span>
                            <span className="text-[9px] font-mono px-1.5 py-0.2 bg-emerald-500/20 text-emerald-300 rounded font-bold">WEB</span>
                          </div>
                          <div className="text-[11px] text-slate-400 leading-tight">Corporate sites, portals, MoMo stores &amp; technical SEO</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('client-portal') && (
                      <button
                        onClick={() => {
                          setCurrentTab('client-portal');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'client-portal' 
                            ? 'bg-amber-500/10 text-amber-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                          <ShieldCheck className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans flex items-center gap-1.5">
                            <span>Client Portal</span>
                            <span className="text-[9px] font-mono px-1.5 py-0.2 bg-amber-500/20 text-amber-300 rounded font-bold">CLIENT</span>
                          </div>
                          <div className="text-[11px] text-slate-400 leading-tight">Site progress, photos & invoices</div>
                        </div>
                      </button>
                      )}
                    </div>
                  )}
              </div>

              {/* Company Dropdown */}
              <div 
                id="nav-company-container" 
                className="relative"
                onMouseEnter={() => setCompanyDropdownOpen(true)}
                onMouseLeave={() => setCompanyDropdownOpen(false)}
              >
                <button
                  id="nav-company-menu"
                  onClick={() => setCompanyDropdownOpen(!companyDropdownOpen)}
                  className={`relative min-h-[44px] px-3 py-2 rounded-md font-sans text-sm font-medium transition-colors flex items-center gap-1 cursor-pointer select-none whitespace-nowrap ${
                    isCompanyActive 
                      ? theme === 'light'
                        ? 'bg-amber-500/15 text-amber-800 font-bold border border-amber-500/30'
                        : 'bg-slate-800/80 text-amber-400 font-bold border border-amber-500/20'
                      : theme === 'light'
                        ? 'text-slate-700 hover:text-slate-950 hover:bg-slate-100'
                        : 'text-slate-300 hover:text-white'
                  }`}
                  aria-expanded={companyDropdownOpen}
                  aria-haspopup="true"
                >
                  <span className="relative z-10 flex items-center gap-1">
                    <span>Company</span>
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${companyDropdownOpen ? 'rotate-180 text-amber-400' : 'text-slate-400'}`} />
                  </span>
                </button>

                {companyDropdownOpen && (
                    <div
                      id="nav-company-dropdown"
                      className={`absolute top-full left-0 mt-1 w-56 rounded-xl shadow-2xl border p-2 z-50 transition-opacity duration-150 ${
                        theme === 'light'
                          ? 'bg-white border-slate-200 text-slate-800 shadow-slate-200/50'
                          : 'bg-slate-900 border-slate-800 text-slate-100 shadow-black/80'
                      }`}
                    >
                      {!isSlugHidden('about') && (
                      <button
                        onClick={() => {
                          setCurrentTab('about');
                          setCompanyDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'about' 
                            ? 'bg-amber-500/10 text-amber-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Building2 className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans">About Us</div>
                          <div className="text-[11px] text-slate-400 leading-tight">History, certifications & leadership</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('walkthrough-guide') && (
                      <button
                        onClick={() => {
                          setCurrentTab('walkthrough-guide');
                          setCompanyDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'walkthrough-guide' 
                            ? 'bg-amber-500/10 text-amber-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Compass className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans">Visitor Walkthrough Guide</div>
                          <div className="text-[11px] text-slate-400 leading-tight">Step-by-step tour &amp; 2,199 XAF unlock guide</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('faq') && (
                      <button
                        onClick={() => {
                          setCurrentTab('faq');
                          setCompanyDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'faq' 
                            ? 'bg-amber-500/10 text-amber-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                          <HelpCircle className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans">FAQ</div>
                          <div className="text-[11px] text-slate-400 leading-tight">Contracts, timelines & warranties</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('contact') && (
                      <button
                        onClick={() => {
                          setCurrentTab('contact');
                          setCompanyDropdownOpen(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors ${
                          currentTab === 'contact' 
                            ? 'bg-amber-500/10 text-amber-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Phone className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold font-sans">Contact Us</div>
                          <div className="text-[11px] text-slate-400 leading-tight">Yaoundé HQ & 24/7 hotline</div>
                        </div>
                      </button>
                      )}
                    </div>
                  )}
              </div>

              {/* Direct Top-Level Client Portal Button */}
              <button
                onClick={() => {
                  setCurrentTab('client-portal');
                  setMenuOpen(false);
                  setToolsDropdownOpen(false);
                  setCompanyDropdownOpen(false);
                }}
                className={`min-h-[44px] px-3 py-2 rounded-lg font-sans text-xs font-bold transition-colors flex items-center gap-1.5 border whitespace-nowrap cursor-pointer select-none ${
                  currentTab === 'client-portal' || currentTab === 'portal'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-md shadow-emerald-500/20'
                    : 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border-emerald-500/30 hover:border-emerald-400'
                }`}
                id="nav-link-client-portal"
                title="Construction Client Login: Track project progress, photos, milestones & invoices"
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Client Portal</span>
              </button>

              {/* Admin or Reviewer Studio Button */}
              {dbUser && (dbUser.role === 'admin' || dbUser.role === 'staff' || dbUser.role === 'social_media_reviewer') && (
                <button
                  onClick={() => setCurrentTab('admin')}
                  className={`min-h-[44px] px-3 py-2 rounded-md font-sans text-xs font-bold transition-colors flex items-center gap-1.5 border whitespace-nowrap ${
                    currentTab === 'admin'
                      ? 'text-amber-400 bg-amber-500/20 border-amber-500/40 shadow-sm'
                      : 'text-slate-300 hover:text-white border-slate-800 hover:bg-slate-800/60'
                  }`}
                  id="nav-link-admin"
                >
                  {dbUser.role === 'social_media_reviewer' ? (
                    <>
                      <Megaphone className="w-3.5 h-3.5 text-amber-500" />
                      <span>Studio</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                      <span>Admin</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Auth and Utility section */}
            <div className={`border-l pl-3 2xl:pl-5 flex items-center gap-2 shrink-0 ${theme === 'light' ? 'border-slate-200' : 'border-slate-800'}`}>
              
              {/* PWA / Android Play Store In-App Install Prompt */}
              <PWAInstallButton variant="navbar" />

              {/* Follow Us on Social Media Button */}
              <button
                onClick={openFollowModal}
                className="relative min-h-[44px] px-2.5 py-2 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 border border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 hover:border-amber-500/50 shadow-sm cursor-pointer shrink-0 select-none whitespace-nowrap"
                title="Follow MADECC GROUP on Social Media (LinkedIn, Facebook, YouTube, X, Instagram, TikTok, WhatsApp)"
                id="nav-btn-follow-us"
              >
                <span className="inline-flex rounded-full h-2 w-2 bg-amber-500" aria-hidden="true" />
                <Radio className="w-3.5 h-3.5" />
                <span>Follow</span>
              </button>

              {/* Theme Toggle Button */}
              <button
                onClick={toggleTheme}
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg transition-colors shrink-0 ${
                  theme === 'light' 
                    ? 'hover:bg-slate-100 text-slate-700 hover:text-amber-600' 
                    : 'hover:bg-slate-800/60 text-slate-300 hover:text-amber-400'
                }`}
                aria-label="Toggle visual theme"
                id="theme-toggle-btn"
              >
                {theme === 'light' ? (
                  <Moon className="w-4 h-4 text-indigo-600" />
                ) : (
                  <Sun className="w-4 h-4 text-amber-400" />
                )}
              </button>

              {/* Language Switcher Button */}
              <button
                onClick={() => setLanguage(language === 'en' ? 'fr' : 'en')}
                className={`min-w-[44px] min-h-[44px] px-2 rounded-lg transition-colors text-xs font-bold font-mono uppercase tracking-wider flex items-center justify-center gap-1 cursor-pointer select-none shrink-0 ${
                  theme === 'light' 
                    ? 'hover:bg-slate-100 text-slate-700 hover:text-amber-600 border border-slate-200' 
                    : 'hover:bg-slate-800/60 text-slate-300 hover:text-amber-400 border border-slate-800'
                }`}
                aria-label="Toggle Language"
                id="language-toggle-btn"
              >
                <span className="text-[13px]" aria-hidden="true">🌐</span>
                <span>{language === 'en' ? 'FR' : 'EN'}</span>
              </button>

              {loadingAuth ? (
                <div className="w-8 h-8 rounded-full border-2 border-slate-700 border-t-amber-500 animate-spin shrink-0" />
              ) : dbUser ? (
                <div className="relative shrink-0">
                  <button
                    onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                    className="flex items-center gap-2 bg-slate-800/80 hover:bg-slate-800 px-3 py-1.5 rounded-lg text-sm border border-slate-700 transition-colors"
                    id="user-menu-btn"
                  >
                    <div className="w-6 h-6 rounded-full bg-amber-500 flex items-center justify-center font-bold text-slate-900 text-xs">
                      {dbUser.name[0]?.toUpperCase() || 'U'}
                    </div>
                    <span className="font-medium max-w-[100px] truncate">{dbUser.name}</span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  </button>

                  {userDropdownOpen && (
                    <div className="absolute right-0 mt-2 w-64 bg-slate-800 border border-slate-700 rounded-lg shadow-xl overflow-hidden z-50 transition-opacity duration-150 font-sans">
                      <div className="px-4 py-3 bg-slate-900 border-b border-slate-700">
                        <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400">Signed in as</span>
                        <span className="block font-medium text-sm text-white truncate">{dbUser.email}</span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wide bg-amber-500/10 text-amber-400 mt-1">
                          Role: {dbUser.role}
                        </span>
                      </div>
                      
                      <div className="py-1 border-b border-slate-700/50">
                        <button
                          onClick={handleDownloadNavigationGuide}
                          className="w-full flex items-center gap-2 px-4 py-2 text-sm text-slate-200 hover:bg-slate-700 hover:text-white text-left transition-colors"
                        >
                          <Download className="w-4 h-4 text-emerald-400" />
                          Download Guide PDF
                        </button>

                        {(dbUser.role === 'admin' || dbUser.role === 'staff' || dbUser.role === 'social_media_reviewer') && (
                          <button
                            onClick={() => {
                              setCurrentTab('admin');
                              setUserDropdownOpen(false);
                            }}
                            className="w-full flex items-center gap-2 px-4 py-2 text-sm text-slate-200 hover:bg-slate-700 hover:text-white text-left transition-colors"
                          >
                            {dbUser.role === 'social_media_reviewer' ? (
                              <>
                                <Megaphone className="w-4 h-4 text-amber-400" />
                                Open Social Media Studio
                              </>
                            ) : (
                              <>
                                <ShieldCheck className="w-4 h-4 text-amber-400" />
                                Admin Dashboard
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      <div className="py-1">
                        <button
                          onClick={handleLogout}
                          className="w-full flex items-center gap-2 px-4 py-2 text-sm text-red-400 hover:bg-slate-700 hover:text-white text-left transition-colors"
                        >
                          <LogOut className="w-4 h-4" />
                          {t('nav_logout')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  onClick={() => {
                    setLoginError(null);
                    setLoginModalOpen(true);
                  }}
                  className="min-h-[44px] bg-amber-500 hover:bg-amber-400 text-slate-950 font-sans font-bold text-xs sm:text-sm px-3.5 py-2 rounded-lg flex items-center gap-1.5 transition-colors shadow-lg shadow-amber-500/15 whitespace-nowrap shrink-0"
                  id="login-btn"
                >
                  <Key className="w-3.5 h-3.5" />
                  <span>{t('nav_login')}</span>
                </button>
              )}
            </div>
          </div>

          {/* Mobile Right Controls: Quick theme toggle & Hamburger Button */}
          <div className="flex items-center gap-1.5 sm:gap-2 xl:hidden shrink-0">
            {/* Quick theme toggle */}
            <button
              onClick={toggleTheme}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors ${
                theme === 'light' 
                  ? 'hover:bg-slate-100 text-slate-600' 
                  : 'hover:bg-slate-800/60 text-slate-300'
              }`}
              aria-label={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} theme`}
              id="mobile-header-theme-toggle"
            >
              {theme === 'light' ? (
                <Moon className="w-5 h-5 text-indigo-600" />
              ) : (
                <Sun className="w-5 h-5 text-amber-400" />
              )}
            </button>

            {/* Mobile Hamburger Button with ARIA & Hit Target */}
            <button
              ref={hamburgerBtnRef}
              onClick={() => setMenuOpen(!menuOpen)}
              className={`min-w-[48px] min-h-[48px] flex items-center justify-center rounded-xl transition-colors border cursor-pointer select-none ${
                menuOpen
                  ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-md'
                  : theme === 'light'
                    ? 'text-slate-700 bg-slate-100 hover:bg-slate-200 border-slate-200'
                    : 'text-slate-200 bg-slate-800/80 hover:bg-slate-800 border-slate-700/80'
              }`}
              id="mobile-menu-btn"
              aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={menuOpen}
              aria-controls="mobile-navigation-drawer"
              aria-haspopup="dialog"
            >
              {menuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>

        </div>
      </div>

      {/* Mobile Slide-Out Navigation Drawer (Lazy-loaded on open to shrink initial homepage bundle) */}
      {menuOpen && (
        <Suspense fallback={null}>
          <MobileNavDrawer
            isOpen={menuOpen}
            onClose={() => setMenuOpen(false)}
            currentTab={currentTab}
            setCurrentTab={setCurrentTab}
            theme={theme}
            toggleTheme={toggleTheme}
            language={language}
            setLanguage={setLanguage}
            t={t}
            currentTenant={currentTenant}
            onTenantChange={onTenantChange}
            onOpenBilling={onOpenBilling}
            onOpenOnboarding={onOpenOnboarding}
            onOpenSuperAdmin={onOpenSuperAdmin}
            dbUser={dbUser}
            handleLogout={handleLogout}
            openLoginModal={() => {
              setLoginError(null);
              setLoginModalOpen(true);
            }}
            openFollowModal={openFollowModal}
            handleDownloadNavigationGuide={handleDownloadNavigationGuide}
            triggerRef={hamburgerBtnRef}
          />
        </Suspense>
      )}

      {/* Sign In Dialog */}
      {loginModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl relative" id="signin-modal">
            {/* Close Button */}
            <button 
              onClick={() => setLoginModalOpen(false)}
              className="absolute top-3 right-3 text-slate-400 hover:text-white min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-slate-800 transition-colors"
              aria-label="Close dialog"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Header */}
            <div className="text-center space-y-2 mb-4">
              <div className="bg-amber-500/10 text-amber-500 p-3 rounded-full w-12 h-12 flex items-center justify-center mx-auto shadow-inner">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-extrabold tracking-tight text-white font-sans">MADECC GROUP Portal</h3>
              <p className="text-xs text-slate-400">Authenticate for Admin, Staff, or Meta App Review access</p>
            </div>

            {/* Direct Construction Client Portal Switch Banner */}
            <button
              type="button"
              onClick={() => {
                setLoginModalOpen(false);
                setCurrentTab('client-portal');
              }}
              className="w-full min-h-[44px] mb-4 p-3 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer group"
              id="signin-modal-client-portal-btn"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-xs font-bold text-emerald-300 block">Are you a Construction Client?</span>
                  <span className="text-[11px] text-slate-300 block">Open Client Portal for project progress, photos &amp; invoices</span>
                </div>
              </div>
              <span className="text-xs font-bold text-emerald-400 group-hover:translate-x-0.5 transition-transform shrink-0">Open →</span>
            </button>

            {/* Login Tab Switcher */}
            <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 mb-4">
              <button
                type="button"
                onClick={() => {
                  setLoginTab('email_login');
                  setLoginError(null);
                }}
                className={`flex-1 min-h-[44px] py-2 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                  loginTab === 'email_login'
                    ? 'bg-amber-500 text-slate-950 shadow-md'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                Account Sign-In
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginTab('admin_key');
                  setLoginError(null);
                }}
                className={`flex-1 min-h-[44px] py-2 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                  loginTab === 'admin_key'
                    ? 'bg-amber-500 text-slate-950 shadow-md'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Key className="w-3.5 h-3.5" />
                Admin Secret Key
              </button>
            </div>

            {/* Error Message */}
            {loginError && (
              <div className="mb-4 p-3.5 bg-red-500/10 border border-red-500/20 text-red-200 rounded-xl text-xs space-y-1 flex gap-2.5 items-start" id="signin-error-banner">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold uppercase tracking-wider text-[10px] text-red-400">Authentication Error</p>
                  <p className="leading-relaxed">{loginError}</p>
                </div>
              </div>
            )}

            {/* Tab 1: Verified Google Admin & Email/Password (Staff / Meta Reviewer) */}
            {loginTab === 'email_login' && (
              <div className="space-y-3.5 text-left">
                {/* Verified Google OAuth Admin Sign-In */}
                <div className="space-y-1.5">
                  <button
                    type="button"
                    id="modal-google-signin-btn"
                    disabled={signingIn}
                    onClick={() => handleGoogleAdminLogin(false)}
                    className="w-full min-h-[44px] bg-white hover:bg-slate-100 active:bg-slate-200 text-slate-900 font-bold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-2.5 transition-all shadow-md border border-slate-200 disabled:opacity-50 cursor-pointer"
                  >
                    {signingIn ? (
                      <div className="w-4 h-4 border-2 border-slate-700 border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                        />
                      </svg>
                    )}
                    <span>{signingIn ? 'Verifying with Google...' : 'Continue with Google'}</span>
                  </button>
                  <button
                    type="button"
                    id="modal-google-redirect-btn"
                    disabled={signingIn}
                    onClick={() => handleGoogleAdminLogin(true)}
                    className={`w-full py-2 px-3 rounded-xl text-[11px] font-semibold transition-all border disabled:opacity-50 cursor-pointer ${
                      popupFallbackAvailable
                        ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border-amber-400/50 animate-pulse'
                        : 'bg-slate-900/80 hover:bg-slate-900 text-slate-300 border-slate-800'
                    }`}
                  >
                    Try Redirect Sign-In (Mobile / Popup-Blocked)
                  </button>
                  <p className="text-[10px] text-center text-slate-400">
                    Authorized for primary administrator &amp; admin-assigned staff accounts
                  </p>
                </div>

                <div className="relative flex py-0.5 items-center">
                  <div className="flex-grow border-t border-slate-800" />
                  <span className="flex-shrink mx-3 text-slate-500 text-[10px] font-bold uppercase tracking-wider">or email &amp; password</span>
                  <div className="flex-grow border-t border-slate-800" />
                </div>

                {/* Meta Reviewer & Security Protection Card */}
                <div className="p-3.5 bg-gradient-to-br from-blue-950/60 via-slate-900 to-slate-950 border border-blue-500/40 rounded-xl space-y-3 shadow-lg">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <span className="text-[11px] font-black text-blue-300 flex items-center gap-1.5 uppercase tracking-wide">
                        <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" /> Meta App Review & Auditor Gateway
                      </span>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        To prevent unauthorized access, reviewer credentials are not publicly exposed. Please contact Administrator Eric directly to obtain temporary test credentials.
                      </p>
                    </div>
                  </div>

                  {/* Direct Contact Buttons */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <a
                      href="https://wa.me/237671063511?text=Hello%20MADECC%20Administrator,%20I%20am%20an%20authorized%20Meta%20/%20Facebook%20App%20Reviewer%20requesting%20login%20credentials%20for%20Social%20Media%20Studio%20testing."
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[11px] py-2 px-3 rounded-lg shadow transition-all"
                    >
                      <MessageSquare className="w-3.5 h-3.5" /> WhatsApp Support
                    </a>

                    <button
                      type="button"
                      onClick={() => setShowRequestForm(true)}
                      className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-[11px] py-2 px-3 rounded-lg shadow transition-all cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5" /> Request Access
                    </button>
                  </div>

                  {/* Secondary Action Row: Request Form & Download PDF Guide */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setShowRequestForm(!showRequestForm)}
                      className="text-blue-400 hover:text-blue-300 font-bold underline flex items-center gap-1"
                    >
                      <Send className="w-3 h-3" /> {showRequestForm ? 'Hide Request Form' : 'Request Credentials in App'}
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadNavigationGuide}
                      className="text-amber-400 hover:text-amber-300 font-bold flex items-center gap-1 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 px-2.5 py-1 rounded-lg transition-all"
                      title="Download the complete A4 format Website Navigation Manual"
                    >
                      <FileDown className="w-3.5 h-3.5 text-amber-400" /> A4 Navigation Guide (PDF)
                    </button>
                  </div>

                  {/* In-App Request Form */}
                  {showRequestForm && (
                    <form onSubmit={handleSendAccessRequest} className="mt-2 pt-2 border-t border-slate-800 space-y-2 bg-slate-950/80 p-3 rounded-lg">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Reviewer Verification Request</p>
                      
                      {reqSuccess && (
                        <div className="p-2 bg-emerald-500/20 border border-emerald-500/40 rounded text-[11px] text-emerald-300 flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                          <span>{reqSuccess}</span>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          value={reqName}
                          onChange={(e) => setReqName(e.target.value)}
                          placeholder="Your Name / Reviewer ID *"
                          aria-label="Your Name or Reviewer ID"
                          className="bg-slate-900 border border-slate-800 rounded p-1.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-blue-500"
                        />
                        <input
                          type="text"
                          value={reqOrg}
                          onChange={(e) => setReqOrg(e.target.value)}
                          placeholder="Meta / Organization"
                          aria-label="Organization or Review Agency"
                          className="bg-slate-900 border border-slate-800 rounded p-1.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="email"
                          required
                          value={reqEmail}
                          onChange={(e) => setReqEmail(e.target.value)}
                          placeholder="Official Work Email *"
                          aria-label="Official Work Email"
                          className="bg-slate-900 border border-slate-800 rounded p-1.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-blue-500"
                        />
                        <input
                          type="text"
                          value={reqPhone}
                          onChange={(e) => setReqPhone(e.target.value)}
                          placeholder="WhatsApp Phone Number"
                          aria-label="WhatsApp Phone Number"
                          className="bg-slate-900 border border-slate-800 rounded p-1.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <textarea
                        rows={2}
                        value={reqMsg}
                        onChange={(e) => setReqMsg(e.target.value)}
                        placeholder="Additional details (e.g., App Review Case Number)..."
                        aria-label="Additional verification details or App Review Case Number"
                        className="w-full bg-slate-900 border border-slate-800 rounded p-1.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-blue-500"
                      />

                      <button
                        type="submit"
                        disabled={reqLoading}
                        className="w-full bg-blue-600 hover:bg-blue-500 text-white font-extrabold py-1.5 rounded text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
                      >
                        {reqLoading ? 'Dispatching Request...' : 'Send Credential Dispatch Request'}
                      </button>
                    </form>
                  )}
                </div>

                {/* Secure Login Form with received credentials */}
                <form onSubmit={handleEmailPasswordLogin} className="space-y-3 text-left pt-1">
                  <div className="space-y-1">
                    <label htmlFor="navbar-reviewer-email" className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Email Address
                    </label>
                    <div className="relative">
                      <input
                        id="navbar-reviewer-email"
                        type="email"
                        required
                        value={emailInput}
                        onChange={(e) => setEmailInput(e.target.value)}
                        placeholder="e.g. meta-reviewer@madeccgroup.online"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-amber-500 transition-colors"
                      />
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="navbar-reviewer-password" className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="navbar-reviewer-password"
                        type="password"
                        required
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder="Enter password provided by admin"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-amber-500 transition-colors"
                      />
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold py-3 px-4 rounded-xl text-sm flex items-center justify-center gap-2.5 transition-all shadow-lg shadow-amber-500/15 disabled:opacity-50 mt-2"
                    id="modal-email-signin-btn"
                  >
                    {signingIn ? (
                      <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Key className="w-4 h-4" />
                    )}
                    Sign In with Authorized Credentials
                  </button>
                </form>
              </div>
            )}

            {/* Tab 2: Admin Master Secret Key */}
            {loginTab === 'admin_key' && (
              <form onSubmit={handleAdminSecretLogin} className="space-y-3.5 text-left">
                <div className="space-y-1">
                  <label htmlFor="navbar-admin-secret-key" className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Admin Master Key
                  </label>
                  <div className="relative">
                    <input
                      id="navbar-admin-secret-key"
                      type="password"
                      required
                      value={adminSecretKey}
                      onChange={(e) => setAdminSecretKey(e.target.value)}
                      placeholder="Enter Admin Secret Key"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-amber-500 transition-colors"
                    />
                    <Key className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold py-3 px-4 rounded-xl text-sm flex items-center justify-center gap-2.5 transition-all shadow-lg shadow-amber-500/15 disabled:opacity-50 mt-2"
                  id="modal-admin-signin-btn"
                >
                  {signingIn ? (
                    <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  Authenticate Admin
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}

