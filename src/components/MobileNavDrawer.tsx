import React, { useEffect, useRef } from 'react';
import { 
  X, 
  Home, 
  Briefcase, 
  FolderKanban, 
  Calendar, 
  BookOpen, 
  Calculator, 
  FileText, 
  Sparkles, 
  Key,
  Building2, 
  HelpCircle, 
  Phone, 
  Radio, 
  ShieldCheck, 
  Megaphone, 
  Moon, 
  Sun, 
  LogOut, 
  Download, 
  ChevronRight,
  Layers,
  Wrench,
  Compass,
  ShoppingBag,
  PackageCheck,
  Globe
} from 'lucide-react';
import { User, Tenant } from '../types.ts';
import { TenantSwitcher } from './TenantSwitcher.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { useSiteSettings } from '../lib/SiteSettingsContext.tsx';
import { useCmsPagesRegistry } from '../lib/useCmsPage.ts';

export interface MobileNavDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  textSize?: 'normal' | 'large' | 'xlarge';
  setTextSize?: (size: 'normal' | 'large' | 'xlarge') => void;
  language: 'en' | 'fr';
  setLanguage: (lang: 'en' | 'fr') => void;
  t: (key: string) => string;
  currentTenant: Tenant;
  onTenantChange?: (tenant: Tenant) => void;
  onOpenBilling?: () => void;
  onOpenOnboarding?: () => void;
  onOpenSuperAdmin?: () => void;
  dbUser: User | null;
  handleLogout: () => void;
  openFollowModal: () => void;
  handleDownloadNavigationGuide: () => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
}

export const MobileNavDrawer: React.FC<MobileNavDrawerProps> = ({
  isOpen,
  onClose,
  currentTab,
  setCurrentTab,
  theme,
  toggleTheme,
  textSize = 'normal',
  setTextSize,
  language,
  setLanguage,
  t,
  currentTenant,
  onTenantChange,
  onOpenBilling,
  onOpenOnboarding,
  onOpenSuperAdmin,
  dbUser,
  handleLogout,
  openFollowModal,
  handleDownloadNavigationGuide,
  triggerRef,
}) => {
  const { settings } = useSiteSettings();
  const { isSlugHidden } = useCmsPagesRegistry();
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  // Focus trap and keyboard management
  useEffect(() => {
    if (!isOpen) return;

    // Lock body scroll
    const originalStyle = window.getComputedStyle(document.body).overflow;
    document.body.style.overflow = 'hidden';

    // Focus close button initially with a slight delay to allow entrance animation
    const timer = setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        triggerRef?.current?.focus();
        return;
      }

      if (e.key === 'Tab' && drawerRef.current) {
        const focusableElements = drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );

        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      clearTimeout(timer);
      document.body.style.overflow = originalStyle;
      document.removeEventListener('keydown', handleKeyDown);
      triggerRef?.current?.focus();
    };
  }, [isOpen, onClose, triggerRef]);

  const handleNavClick = (tabId: string) => {
    setCurrentTab(tabId);
    onClose();
  };

  const isFlagship = currentTenant.isFlagship !== false;
  const resolvedBrandName = (isFlagship && settings?.siteName) ? settings.siteName : currentTenant.name;
  const resolvedLogoUrl = isFlagship
    ? (settings?.logoUrl && settings.logoUrl !== '/logo.png' ? settings.logoUrl : '/logo.webp')
    : (currentTenant.logoUrl && currentTenant.logoUrl !== '/logo.png' ? currentTenant.logoUrl : '/logo.webp');

  const cmsNavMap = new Map(
    (Array.isArray(settings?.navigationLinks) ? settings.navigationLinks : []).map((lnk) => [
      ((lnk.href || lnk.id || 'home').replace(/^\//, '').trim() || 'home').toLowerCase(),
      lnk
    ])
  );

  const primaryLinks = [
    { id: 'home', label: t('nav_home'), icon: Home },
    { id: 'client-portal', label: 'Client Portal (Projects & Invoices)', icon: ShieldCheck },
    { id: 'store', label: 'KRR Bookstore & Sales', icon: ShoppingBag },
    { id: 'order-tracking', label: 'Track My Order', icon: PackageCheck },
    { id: 'services', label: 'Services & Solutions', icon: Briefcase },
    { id: 'projects', label: t('nav_projects'), icon: FolderKanban },
    { id: 'schedule-consultation', label: 'Schedule Consultation', icon: Calendar },
    { id: 'blog', label: 'News & Insights', icon: BookOpen },
  ]
    .filter((l) => {
      const ov = cmsNavMap.get(l.id.toLowerCase());
      if (ov && ov.isEnabled === false) return false;
      return !isSlugHidden(l.id);
    })
    .map((l) => {
      const ov = cmsNavMap.get(l.id.toLowerCase());
      return { ...l, label: ov?.label?.trim() || l.label };
    });

  const toolsLinks = [
    { 
      id: 'budget-calculator', 
      label: 'Budget Calculator', 
      desc: 'Estimate residential & commercial build costs',
      icon: Calculator,
    },
    { 
      id: 'construction-cost-guide', 
      label: 'Cost Guide 2026', 
      desc: 'Cement, steel & regional material rates',
      icon: FileText,
    },
    { 
      id: 'walkthrough-guide', 
      label: 'Visitor Walkthrough Guide', 
      desc: 'Step-by-step tour of the website',
      icon: Compass,
    },
    { 
      id: 'website-development', 
      label: 'Website Development Services', 
      desc: 'Corporate websites, portals & MoMo stores',
      icon: Globe,
    },
    { 
      id: 'saas-cloud', 
      label: 'Cloud SaaS Platform', 
      desc: 'Multi-tenant construction workspace',
      icon: Sparkles,
    },
    { 
      id: 'developers', 
      label: 'Developer APIs', 
      desc: 'REST endpoints & webhooks',
      icon: Key,
    },
  ].filter((l) => !isSlugHidden(l.id));

  const manualLinks = [
    {
      id: 'navigation-manual',
      label: 'Navigation Manual (A4 PDF) — 999 XAF',
      desc: 'Platform routes, accessibility & Admin guide',
      icon: Download,
    },
    {
      id: 'buyer-handover-manual',
      label: 'Buyer Brand Handover Manual — 999 XAF',
      desc: 'Ownership transfer & domain cutover guide',
      icon: ShieldCheck,
    },
  ].filter((l) => !isSlugHidden(l.id));

  const companyLinks = [
    { id: 'about', label: 'About Us', desc: 'Company profile, team & offices', icon: Building2 },
    { id: 'sustainability', label: 'Sustainability & ESG', desc: 'Environmental care & site safety', icon: Layers },
    { id: 'sitemap', label: 'Site Map', desc: 'Complete list of pages on this site', icon: Compass },
    { id: 'faq', label: 'Help & FAQ', desc: 'Common questions & answers', icon: HelpCircle },
    { id: 'contact', label: 'Contact Us & HQ', desc: 'Yaoundé office & phone lines', icon: Phone },
  ].filter((l) => !isSlugHidden(l.id));

  const policyLinks = [
    { id: 'privacy', label: 'Privacy Policy' },
    { id: 'terms', label: 'Terms of Service' },
    { id: 'cookies', label: 'Cookie Policy' },
    { id: 'disclaimer', label: 'Disclaimer' },
    { id: 'data-deletion', label: 'Data Deletion' },
  ];

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex justify-end"
      role="presentation"
    >
      {/* Backdrop Overlay */}
      <div
        className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm transition-opacity duration-200"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-out Drawer Panel */}
      <div
        ref={drawerRef}
        id="mobile-navigation-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-drawer-title"
        className={`relative z-10 w-full sm:w-[420px] max-w-[90vw] h-[100dvh] flex flex-col shadow-2xl border-l transform-gpu transition-transform duration-200 ${
          theme === 'light'
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-slate-950 border-slate-800 text-slate-100'
        }`}
      >
            {/* Drawer Header */}
            <div className={`flex items-center justify-between px-5 py-4 border-b shrink-0 ${
              theme === 'light' ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/90 border-slate-800'
            }`}>
              <div className="flex items-center gap-3 min-w-0" id="mobile-drawer-title">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center overflow-hidden border shrink-0 ${
                  theme === 'light' ? 'bg-white border-slate-200' : 'bg-slate-950 border-slate-800'
                }`}>
                  <img 
                    src={resolvedLogoUrl} 
                    alt="" 
                    width={40}
                    height={40}
                    className="w-full h-full object-contain"
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="min-w-0">
                  <span className="block font-sans font-extrabold text-sm tracking-tight truncate">
                    {resolvedBrandName.toUpperCase()}
                  </span>
                  <span className={`text-[10px] font-mono tracking-wider block ${
                    theme === 'light' ? 'text-slate-600' : 'text-slate-400'
                  }`}>
                    {isFlagship ? 'CONSTRUCTION & ENG' : `${currentTenant.planCode} WORKSPACE`}
                  </span>
                </div>
              </div>

              {/* Close Button with generous 48x48px hit target */}
              <button
                ref={closeButtonRef}
                onClick={onClose}
                className={`min-w-[48px] min-h-[48px] flex items-center justify-center rounded-xl transition-colors ${
                  theme === 'light'
                    ? 'text-slate-600 hover:text-slate-950 hover:bg-slate-200/80 active:bg-slate-300'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800 active:bg-slate-700'
                }`}
                aria-label="Close navigation menu"
                id="mobile-drawer-close-btn"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            {/* Drawer Body (Scrollable with touch-friendly spacing) */}
            <div 
              className="flex-1 overflow-y-auto overscroll-contain px-4 py-5 space-y-6"
              tabIndex={-1}
            >
              {/* Section 1: Main Pages */}
              <div>
                <div className={`px-2 mb-2 flex items-center gap-1.5 text-xs font-mono font-bold uppercase tracking-wider ${
                  theme === 'light' ? 'text-slate-600' : 'text-slate-300'
                }`}>
                  <Compass className="w-3.5 h-3.5 text-amber-500" />
                  <span>Main Menu</span>
                </div>
                <nav className="space-y-1" aria-label="Primary Mobile Navigation">
                  {primaryLinks.map((link) => {
                    const Icon = link.icon;
                    const isActive = currentTab === link.id;
                    return (
                      <button
                        key={link.id}
                        onClick={() => handleNavClick(link.id)}
                        className={`w-full min-h-[50px] px-3.5 py-3 rounded-xl font-sans text-[15px] font-semibold flex items-center justify-between transition-colors select-none text-left cursor-pointer ${
                          isActive
                            ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20 font-bold'
                            : theme === 'light'
                              ? 'text-slate-800 hover:bg-slate-100 active:bg-slate-200'
                              : 'text-slate-100 hover:bg-slate-900 active:bg-slate-800'
                        }`}
                        aria-current={isActive ? 'page' : undefined}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-slate-950' : 'text-amber-500'}`} />
                          <span className="truncate">{link.label}</span>
                        </div>
                        <ChevronRight className={`w-4 h-4 shrink-0 ${isActive ? 'text-slate-950' : theme === 'light' ? 'text-slate-500' : 'text-slate-400'}`} />
                      </button>
                    );
                  })}
                </nav>
              </div>

              {/* Section 2: Tools & Estimators */}
              <div>
                <div className={`px-2 mb-2 flex items-center gap-1.5 text-xs font-mono font-bold uppercase tracking-wider ${
                  theme === 'light' ? 'text-slate-600' : 'text-slate-300'
                }`}>
                  <Wrench className="w-3.5 h-3.5 text-amber-500" />
                  <span>Tools &amp; Services</span>
                </div>
                <div className="space-y-1.5">
                  {toolsLinks.map((item) => {
                    const Icon = item.icon;
                    const isActive = currentTab === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => handleNavClick(item.id)}
                        className={`w-full min-h-[54px] p-3 rounded-xl border text-left transition-colors select-none flex items-center justify-between gap-2.5 cursor-pointer ${
                          isActive
                            ? theme === 'light'
                              ? 'bg-amber-50 border-amber-400 shadow-sm'
                              : 'bg-amber-500/15 border-amber-500/50 shadow-sm'
                            : theme === 'light'
                              ? 'bg-white border-slate-200 hover:bg-slate-50'
                              : 'bg-slate-900/60 border-slate-800 hover:bg-slate-900'
                        }`}
                        aria-current={isActive ? 'page' : undefined}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                            item.id === 'saas-cloud' 
                              ? 'bg-amber-500/20 text-amber-500' 
                              : item.id === 'developers'
                                ? 'bg-emerald-500/20 text-emerald-500'
                                : 'bg-blue-500/20 text-blue-500'
                          }`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <span className={`text-[15px] font-bold font-sans block leading-snug ${
                              isActive ? 'text-amber-500' : theme === 'light' ? 'text-slate-900' : 'text-white'
                            }`}>
                              {item.label}
                            </span>
                            <p className={`text-[13px] leading-snug mt-0.5 ${
                              theme === 'light' ? 'text-slate-600' : 'text-slate-300'
                            }`}>
                              {item.desc}
                            </p>
                          </div>
                        </div>
                        <ChevronRight className={`w-4 h-4 shrink-0 ${theme === 'light' ? 'text-slate-500' : 'text-slate-400'}`} />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Section 3: Official 999 XAF Manuals */}
              {manualLinks.length > 0 && (
                <div>
                  <div className={`px-2 mb-2 flex items-center gap-1.5 text-xs font-mono font-bold uppercase tracking-wider ${
                    theme === 'light' ? 'text-slate-600' : 'text-slate-300'
                  }`}>
                    <FileText className="w-3.5 h-3.5 text-amber-500" />
                    <span>PDF Manuals</span>
                  </div>
                  <div className="space-y-1.5">
                    {manualLinks.map((item) => {
                      const Icon = item.icon;
                      const isActive = currentTab === item.id;
                      return (
                        <button
                          key={item.id}
                          onClick={() => handleNavClick(item.id)}
                          className={`w-full min-h-[54px] p-3 rounded-xl border text-left transition-colors select-none flex items-center justify-between gap-2.5 cursor-pointer ${
                            isActive
                              ? 'bg-amber-500 text-slate-950 border-amber-500'
                              : theme === 'light'
                                ? 'bg-amber-50/70 border-amber-200 hover:bg-amber-50 text-slate-900'
                                : 'bg-slate-900 border-amber-500/30 hover:bg-slate-800 text-white'
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${isActive ? 'text-slate-950' : item.id === 'buyer-handover-manual' ? 'text-emerald-500' : 'text-amber-500'}`} />
                            <div className="min-w-0">
                              <span className="text-[14px] font-bold block leading-snug">{item.label}</span>
                              <span className={`text-[13px] block leading-snug mt-0.5 ${
                                isActive ? 'text-slate-900' : theme === 'light' ? 'text-slate-600' : 'text-slate-300'
                              }`}>
                                {item.desc}
                              </span>
                            </div>
                          </div>
                          <ChevronRight className={`w-4 h-4 shrink-0 ${isActive ? 'text-slate-950' : theme === 'light' ? 'text-slate-500' : 'text-slate-400'}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Section 4: Company & Information */}
              <div>
                <div className={`px-2 mb-2 flex items-center gap-1.5 text-xs font-mono font-bold uppercase tracking-wider ${
                  theme === 'light' ? 'text-slate-600' : 'text-slate-300'
                }`}>
                  <Building2 className="w-3.5 h-3.5 text-amber-500" />
                  <span>Company</span>
                </div>
                <div className="space-y-1">
                  {companyLinks.map((item) => {
                    const Icon = item.icon;
                    const isActive = currentTab === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => handleNavClick(item.id)}
                        className={`w-full min-h-[50px] px-3.5 py-2.5 rounded-xl text-left transition-colors select-none flex items-center justify-between cursor-pointer ${
                          isActive
                            ? 'bg-amber-500 text-slate-950 font-bold shadow-md'
                            : theme === 'light'
                              ? 'text-slate-800 hover:bg-slate-100'
                              : 'text-slate-100 hover:bg-slate-900'
                        }`}
                        aria-current={isActive ? 'page' : undefined}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-slate-950' : 'text-amber-500'}`} />
                          <div className="min-w-0">
                            <span className="text-[15px] font-semibold block">{item.label}</span>
                            <span className={`text-[13px] block ${isActive ? 'text-slate-900/80' : theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>
                              {item.desc}
                            </span>
                          </div>
                        </div>
                        <ChevronRight className={`w-4 h-4 shrink-0 ${isActive ? 'text-slate-950' : theme === 'light' ? 'text-slate-500' : 'text-slate-400'}`} />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Section 4: Studio / Admin Dashboard (if authorized) */}
              {dbUser && (dbUser.role === 'admin' || dbUser.role === 'staff' || dbUser.role === 'social_media_reviewer') && (
                <div>
                  <div className="px-2 mb-2 flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400">
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                    <span>Authorized Studio</span>
                  </div>
                  <button
                    onClick={() => handleNavClick('admin')}
                    className={`w-full min-h-[48px] px-4 py-3 rounded-xl border flex items-center justify-between transition-colors select-none ${
                      currentTab === 'admin'
                        ? 'bg-amber-500 text-slate-950 font-bold border-amber-500 shadow-md'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20'
                    }`}
                    id="mobile-nav-admin-btn"
                  >
                    <div className="flex items-center gap-2.5">
                      {dbUser.role === 'social_media_reviewer' ? (
                        <>
                          <Megaphone className="w-4 h-4 shrink-0" />
                          <span className="text-sm font-bold">Social Media Studio</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span className="text-sm font-bold">Admin Management Hub</span>
                        </>
                      )}
                    </div>
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-black/20 font-bold">
                      {dbUser.role.replace('_', ' ')}
                    </span>
                  </button>
                </div>
              )}

              {/* Section 5: Policies & Transparency */}
              <div>
                <div className={`px-2 mb-2 text-xs font-mono font-bold uppercase tracking-wider ${
                  theme === 'light' ? 'text-slate-600' : 'text-slate-300'
                }`}>
                  Policies &amp; Privacy
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {policyLinks.map((pol) => (
                    <button
                      key={pol.id}
                      type="button"
                      onClick={() => handleNavClick(pol.id)}
                      className={`min-h-[44px] px-3 py-2 rounded-lg text-sm font-medium text-left border transition-colors cursor-pointer ${
                        currentTab === pol.id
                          ? 'bg-amber-500 text-slate-950 border-amber-500 font-bold'
                          : theme === 'light'
                            ? 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                            : 'bg-slate-900/70 border-slate-800 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      {pol.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Section 6: Connect */}
              <div className="space-y-2">
                <div className={`px-2 mb-2 flex items-center gap-1.5 text-xs font-mono font-bold uppercase tracking-wider ${
                  theme === 'light' ? 'text-slate-600' : 'text-slate-300'
                }`}>
                  <Radio className="w-3.5 h-3.5 text-amber-500" />
                  <span>Social Channels</span>
                </div>

                {/* Follow Us Button */}
                <button
                  onClick={() => {
                    onClose();
                    openFollowModal();
                  }}
                  className="w-full min-h-[48px] px-4 py-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 flex items-center justify-between font-sans text-sm font-bold transition-colors select-none cursor-pointer"
                  id="mobile-drawer-follow-btn"
                >
                  <div className="flex items-center gap-2.5">
                    <Radio className="w-4 h-4" />
                    <span>Follow MADECC on Social Media</span>
                  </div>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </button>
              </div>

              {/* Section 7: Workspace Switcher & App Preferences */}
              <div className="space-y-3 pt-2 border-t border-slate-800/60">
                {/* Active Workspace */}
                <div className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                  theme === 'light' ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
                }`}>
                  <div className="min-w-0 flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className={`text-xs font-mono uppercase block tracking-wider ${theme === 'light' ? 'text-slate-600' : 'text-slate-300'}`}>Workspace</span>
                      <span className="text-sm font-bold truncate block">{currentTenant.name}</span>
                    </div>
                  </div>
                  {onTenantChange && (
                    <TenantSwitcher 
                      currentTenant={currentTenant}
                      onTenantChange={(t) => {
                        onTenantChange(t);
                        onClose();
                      }}
                      onOpenBilling={() => {
                        onOpenBilling?.();
                        onClose();
                      }}
                      onOpenOnboarding={() => {
                        onOpenOnboarding?.();
                        onClose();
                      }}
                      onOpenSuperAdmin={() => {
                        onOpenSuperAdmin?.();
                        onClose();
                      }}
                      isSuperAdmin={true}
                    />
                  )}
                </div>

                {/* Reading Text Size Selector for Older Visitors */}
                {setTextSize && (
                  <div className={`p-3 rounded-xl border space-y-2 ${
                    theme === 'light' ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
                  }`}>
                    <div className={`text-xs font-bold uppercase tracking-wider ${theme === 'light' ? 'text-slate-700' : 'text-slate-200'}`}>
                      Reading Text Size
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'normal', label: 'Normal (A)' },
                          { id: 'large', label: 'Large (A+)' },
                          { id: 'xlarge', label: 'Larger (A++)' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTextSize(opt.id)}
                          aria-pressed={textSize === opt.id}
                          className={`min-h-[44px] px-2 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                            textSize === opt.id
                              ? 'bg-amber-500 text-slate-950 border-amber-500'
                              : theme === 'light'
                                ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                                : 'bg-slate-950 border-slate-700 text-slate-200 hover:bg-slate-800'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* In-App PWA Install Trigger */}
                <PWAInstallButton className="w-full justify-center min-h-[44px] mb-2" />

                {/* Theme & Language Dual Controls with min-h-[48px] */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={toggleTheme}
                    className={`min-h-[48px] px-3 py-2.5 rounded-xl border flex items-center justify-center gap-2 text-sm font-bold transition-colors select-none cursor-pointer ${
                      theme === 'light'
                        ? 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
                        : 'bg-slate-900 border-slate-700 text-slate-100 hover:bg-slate-800'
                    }`}
                    aria-label={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} theme`}
                    id="mobile-drawer-theme-toggle"
                  >
                    {theme === 'light' ? (
                      <>
                        <Moon className="w-4 h-4 text-indigo-600" />
                        <span>Dark Mode</span>
                      </>
                    ) : (
                      <>
                        <Sun className="w-4 h-4 text-amber-400" />
                        <span>Light Mode</span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={() => setLanguage(language === 'en' ? 'fr' : 'en')}
                    className={`min-h-[48px] px-3 py-2.5 rounded-xl border flex items-center justify-center gap-2 text-sm font-bold font-mono uppercase transition-colors select-none cursor-pointer ${
                      theme === 'light'
                        ? 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
                        : 'bg-slate-900 border-slate-700 text-slate-100 hover:bg-slate-800'
                    }`}
                    aria-label={`Switch language to ${language === 'en' ? 'French' : 'English'}`}
                    id="mobile-drawer-language-toggle"
                  >
                    <span>🌐</span>
                    <span>{language === 'en' ? 'Français' : 'English'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Drawer Footer: Authenticated Account Controls (HQ Login hidden from public site) */}
            {dbUser && (
              <div className={`p-4 border-t shrink-0 ${
                theme === 'light' ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
              }`}>
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-500 flex items-center justify-center font-bold text-slate-950 text-sm shadow-md shrink-0">
                      {dbUser.name[0]?.toUpperCase() || 'U'}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold truncate leading-tight">{dbUser.name}</span>
                      <span className="block text-xs text-slate-400 truncate mt-0.5">{dbUser.email}</span>
                      <span className="inline-block mt-1 px-1.5 py-0.2 rounded text-[10px] font-mono font-bold uppercase bg-amber-500/20 text-amber-400">
                        {dbUser.role}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      handleLogout();
                      onClose();
                    }}
                    className="w-full min-h-[48px] bg-red-500/10 hover:bg-red-500/20 text-red-400 py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border border-red-500/20 transition-colors select-none"
                    id="mobile-drawer-logout-btn"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{t('nav_logout')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
  );
};
