import React, { useState, useRef, lazy, Suspense } from 'react';
import {
  logoutUser,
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
  Sun,
  Moon,
  Megaphone,
  Building2,
  Sparkles,
  Shield,
  FileText,
  Download,
  FileDown,
  Phone,
  ExternalLink,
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
  const { theme, toggleTheme, textSize, setTextSize, cycleTextSize } = useTheme();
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
  const handleDownloadNavigationGuide = async () => {
    try {
      const { downloadWebsiteNavigationGuidePdf } = await import('../utils/navigationGuidePdf.ts');
      downloadWebsiteNavigationGuidePdf();
    } catch (err) {
      console.error('Failed to generate navigation guide PDF:', err);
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
          <div className="flex items-center gap-3 sm:gap-4 min-w-0 max-w-[calc(100%-158px)] xl:max-w-none">
            <button 
              type="button"
              className="flex items-center gap-2.5 sm:gap-3 cursor-pointer min-w-0 text-left" 
              onClick={() => setCurrentTab('home')}
              id="nav-logo"
              aria-label={`Go to ${resolvedBrandName} home page`}
            >
              <div className={`h-10 w-10 sm:h-12 sm:w-12 rounded-xl flex items-center justify-center overflow-hidden border shadow-inner shrink-0 ${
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
                <span className={`text-[11px] sm:text-xs font-mono tracking-wide block -mt-0.5 truncate ${
                  theme === 'light' ? 'text-slate-600' : 'text-slate-300'
                }`}>
                  {isFlagship ? 'Construction & Engineering' : `${currentTenant.planCode} Workspace`}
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
                    className={`relative min-h-[44px] px-3 py-2 rounded-md font-sans text-[15px] font-medium transition-colors cursor-pointer select-none whitespace-nowrap inline-flex items-center ${
                      isActive 
                        ? theme === 'light'
                          ? 'bg-amber-500/15 text-amber-800 font-bold border border-amber-500/30'
                          : 'bg-slate-800/80 text-amber-400 font-bold border border-amber-500/20'
                        : theme === 'light'
                          ? 'text-slate-700 hover:text-slate-950 hover:bg-slate-100'
                          : 'text-slate-200 hover:text-white'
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
                  className={`relative min-h-[44px] px-3 py-2 rounded-md font-sans text-[15px] font-medium transition-colors flex items-center gap-1 cursor-pointer select-none whitespace-nowrap ${
                    isToolsActive 
                      ? theme === 'light'
                        ? 'bg-amber-500/15 text-amber-800 font-bold border border-amber-500/30'
                        : 'bg-slate-800/80 text-amber-400 font-bold border border-amber-500/20'
                      : theme === 'light'
                        ? 'text-slate-700 hover:text-slate-950 hover:bg-slate-100'
                        : 'text-slate-200 hover:text-white'
                  }`}
                  aria-expanded={toolsDropdownOpen}
                  aria-haspopup="true"
                >
                  <span className="relative z-10 flex items-center gap-1">
                    <span>Tools</span>
                    <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${toolsDropdownOpen ? 'rotate-180 text-amber-500' : theme === 'light' ? 'text-slate-500' : 'text-slate-300'}`} />
                  </span>
                </button>

                {toolsDropdownOpen && (
                    <div
                      id="nav-tools-dropdown"
                      className={`absolute top-full left-0 mt-1 w-80 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-xl shadow-2xl border p-2 z-50 space-y-0.5 ${
                        theme === 'light'
                          ? 'bg-white border-slate-200 text-slate-900 shadow-slate-300/50'
                          : 'bg-slate-900 border-slate-700 text-slate-100 shadow-black/80'
                      }`}
                    >
                      {!isSlugHidden('store') && (
                      <button
                        onClick={() => {
                          setCurrentTab('store');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'store' 
                            ? 'bg-amber-500/15 text-amber-500' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0 mt-0.5">
                          <ShoppingBag className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">KRR Bookstore &amp; Sales</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Textbooks, BOQs &amp; manuals in XAF</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('order-tracking') && (
                      <button
                        onClick={() => {
                          setCurrentTab('order-tracking');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'order-tracking' 
                            ? 'bg-sky-500/15 text-sky-400' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
                          <PackageCheck className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">Track Order &amp; Downloads</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Check payment status &amp; PDF downloads</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('walkthrough-guide') && (
                      <button
                        onClick={() => {
                          setCurrentTab('walkthrough-guide');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'walkthrough-guide' 
                            ? 'bg-amber-500/15 text-amber-500' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0 mt-0.5">
                          <Compass className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">Visitor Walkthrough Guide</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Step-by-step client &amp; visitor tour</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('navigation-manual') && (
                      <button
                        onClick={() => {
                          setCurrentTab('navigation-manual');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'navigation-manual'
                            ? 'bg-amber-500/15 text-amber-500'
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0 mt-0.5">
                          <FileDown className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">Navigation Manual (A4 PDF) — 999 XAF</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Updated platform &amp; Admin A4 guide</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('buyer-handover-manual') && (
                      <button
                        onClick={() => {
                          setCurrentTab('buyer-handover-manual');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'buyer-handover-manual'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-emerald-500/20 text-emerald-500 flex items-center justify-center shrink-0 mt-0.5">
                          <ShieldCheck className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">Buyer Brand Handover Manual — 999 XAF</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Ownership transfer &amp; domain cutover PDF</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('budget-calculator') && (
                      <button
                        onClick={() => {
                          setCurrentTab('budget-calculator');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'budget-calculator' 
                            ? 'bg-amber-500/15 text-amber-500' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0 mt-0.5">
                          <Calculator className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">Budget Calculator</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Estimate residential &amp; commercial builds</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('construction-cost-guide') && (
                      <button
                        onClick={() => {
                          setCurrentTab('construction-cost-guide');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'construction-cost-guide' 
                            ? 'bg-amber-500/15 text-amber-500' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0 mt-0.5">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">Cost Guide 2026</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Material rates &amp; regional benchmarks</div>
                        </div>
                      </button>
                      )}

                      <div className={`my-1.5 border-t ${theme === 'light' ? 'border-slate-200' : 'border-slate-800'}`} />

                      {!isSlugHidden('saas-cloud') && (
                      <button
                        onClick={() => {
                          setCurrentTab('saas-cloud');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'saas-cloud' 
                            ? 'bg-amber-500/15 text-amber-500' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0 mt-0.5">
                          <Sparkles className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">Cloud SaaS Platform</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Multi-tenant construction workspace</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('developers') && (
                      <button
                        onClick={() => {
                          setCurrentTab('developers');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'developers' 
                            ? 'bg-emerald-500/15 text-emerald-500' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-emerald-500/20 text-emerald-500 flex items-center justify-center shrink-0 mt-0.5">
                          <Key className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">Developer APIs</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>REST endpoints &amp; webhooks</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('website-development') && (
                      <button
                        onClick={() => {
                          setCurrentTab('website-development');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'website-development' 
                            ? 'bg-amber-500/15 text-amber-500' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0 mt-0.5">
                          <Globe className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">Website Development</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Corporate sites, portals &amp; MoMo stores</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('client-portal') && (
                      <button
                        onClick={() => {
                          setCurrentTab('client-portal');
                          setToolsDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'client-portal' 
                            ? 'bg-amber-500/15 text-amber-500' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0 mt-0.5">
                          <ShieldCheck className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">Client Portal</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Site progress, photos &amp; invoices</div>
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
                  className={`relative min-h-[44px] px-3 py-2 rounded-md font-sans text-[15px] font-medium transition-colors flex items-center gap-1 cursor-pointer select-none whitespace-nowrap ${
                    isCompanyActive 
                      ? theme === 'light'
                        ? 'bg-amber-500/15 text-amber-800 font-bold border border-amber-500/30'
                        : 'bg-slate-800/80 text-amber-400 font-bold border border-amber-500/20'
                      : theme === 'light'
                        ? 'text-slate-700 hover:text-slate-950 hover:bg-slate-100'
                        : 'text-slate-200 hover:text-white'
                  }`}
                  aria-expanded={companyDropdownOpen}
                  aria-haspopup="true"
                >
                  <span className="relative z-10 flex items-center gap-1">
                    <span>Company</span>
                    <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${companyDropdownOpen ? 'rotate-180 text-amber-500' : theme === 'light' ? 'text-slate-500' : 'text-slate-300'}`} />
                  </span>
                </button>

                {companyDropdownOpen && (
                    <div
                      id="nav-company-dropdown"
                      className={`absolute top-full left-0 mt-1 w-72 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-xl shadow-2xl border p-2 z-50 space-y-0.5 ${
                        theme === 'light'
                          ? 'bg-white border-slate-200 text-slate-900 shadow-slate-300/50'
                          : 'bg-slate-900 border-slate-700 text-slate-100 shadow-black/80'
                      }`}
                    >
                      {!isSlugHidden('about') && (
                      <button
                        onClick={() => {
                          setCurrentTab('about');
                          setCompanyDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'about' 
                            ? 'bg-amber-500/15 text-amber-500' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-blue-500/15 text-blue-500 flex items-center justify-center shrink-0 mt-0.5">
                          <Building2 className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">About Us</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>History, team &amp; offices</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('walkthrough-guide') && (
                      <button
                        onClick={() => {
                          setCurrentTab('walkthrough-guide');
                          setCompanyDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'walkthrough-guide' 
                            ? 'bg-amber-500/15 text-amber-500' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0 mt-0.5">
                          <Compass className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">Visitor Walkthrough Guide</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Step-by-step tour &amp; downloads</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('faq') && (
                      <button
                        onClick={() => {
                          setCurrentTab('faq');
                          setCompanyDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'faq' 
                            ? 'bg-amber-500/15 text-amber-500' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0 mt-0.5">
                          <HelpCircle className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">FAQ &amp; Help</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Contracts, timelines &amp; answers</div>
                        </div>
                      </button>
                      )}

                      {!isSlugHidden('contact') && (
                      <button
                        onClick={() => {
                          setCurrentTab('contact');
                          setCompanyDropdownOpen(false);
                        }}
                        className={`w-full min-h-[52px] text-left p-2.5 rounded-lg flex items-start gap-3 transition-colors cursor-pointer ${
                          currentTab === 'contact' 
                            ? 'bg-amber-500/15 text-amber-500' 
                            : theme === 'light' ? 'hover:bg-slate-100' : 'hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0 mt-0.5">
                          <Phone className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-bold font-sans">Contact Us</div>
                          <div className={`text-[13px] leading-snug ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Yaoundé HQ &amp; phone lines</div>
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

              {/* Text Size Button for Older / Low-Vision Visitors */}
              <button
                type="button"
                onClick={cycleTextSize}
                className={`min-w-[44px] min-h-[44px] px-2 rounded-lg transition-colors text-xs font-bold flex items-center justify-center cursor-pointer select-none shrink-0 border ${
                  textSize !== 'normal'
                    ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                    : theme === 'light'
                      ? 'hover:bg-slate-100 text-slate-700 border-slate-200'
                      : 'hover:bg-slate-800/60 text-slate-200 border-slate-800'
                }`}
                aria-label={`Change text size (currently ${textSize})`}
                title={`Text size: ${textSize === 'normal' ? 'Normal' : textSize === 'large' ? 'Large' : 'Larger'}`}
                id="text-size-toggle-btn"
              >
                {textSize === 'normal' ? 'A' : textSize === 'large' ? 'A+' : 'A++'}
              </button>

              {/* Theme Toggle Button */}
              <button
                onClick={toggleTheme}
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg transition-colors shrink-0 ${
                  theme === 'light' 
                    ? 'hover:bg-slate-100 text-slate-700 hover:text-amber-600' 
                    : 'hover:bg-slate-800/60 text-slate-200 hover:text-amber-400'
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
              ) : null}
            </div>
          </div>

          {/* Mobile Right Controls: Text size, Theme toggle & Hamburger Button */}
          <div className="flex items-center gap-1 sm:gap-2 xl:hidden shrink-0">
            {/* Quick text size toggle */}
            <button
              type="button"
              onClick={cycleTextSize}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-xs font-extrabold border transition-colors cursor-pointer select-none ${
                textSize !== 'normal'
                  ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                  : theme === 'light'
                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-200'
                    : 'bg-slate-800/70 hover:bg-slate-800 text-slate-200 border-slate-700/70'
              }`}
              aria-label={`Change text size (currently ${textSize})`}
              id="mobile-header-text-size-toggle"
            >
              {textSize === 'normal' ? 'A+' : textSize === 'large' ? 'A++' : 'A'}
            </button>

            {/* Quick theme toggle */}
            <button
              onClick={toggleTheme}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors ${
                theme === 'light' 
                  ? 'hover:bg-slate-100 text-slate-700' 
                  : 'hover:bg-slate-800/60 text-slate-200'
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
            textSize={textSize}
            setTextSize={setTextSize}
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
            openFollowModal={openFollowModal}
            handleDownloadNavigationGuide={handleDownloadNavigationGuide}
            triggerRef={hamburgerBtnRef}
          />
        </Suspense>
      )}
    </nav>
  );
}

