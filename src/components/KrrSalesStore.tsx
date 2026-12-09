import React, { useState, useEffect } from 'react';
import { 
  BookOpen, 
  Search, 
  Filter, 
  ShoppingCart, 
  Eye, 
  Download, 
  CheckCircle2, 
  AlertCircle, 
  X, 
  ChevronRight, 
  Plus, 
  Minus, 
  Trash2, 
  ShieldCheck, 
  Truck, 
  CreditCard, 
  Smartphone, 
  FileText, 
  Building2, 
  ArrowRight,
  ExternalLink,
  Sparkles,
  Info,
  Layers,
  GraduationCap,
  Copy,
  Check,
  Star,
  Key,
  Tag,
  GitBranch,
  Lock,
  TrendingUp
} from 'lucide-react';
import { useToast } from './Toast.tsx';
import { useTheme } from '../lib/ThemeContext.tsx';
import { useSiteSettings } from '../lib/SiteSettingsContext.tsx';
import { parseSafeJsonResponse } from '../lib/safeApiFetch.ts';
import { getOptimizedImageUrl, reportMediaLoadWarning } from '../lib/mediaUrlResolver.ts';
import { MarketplaceCustomerPortalModal } from './MarketplaceCustomerPortalModal.tsx';

interface Product {
  id: number;
  sku: string;
  title: string;
  slug: string;
  description: string;
  shortDescription?: string;
  category: string;
  yearLevel?: string;
  subject?: string;
  format: 'DIGITAL' | 'PHYSICAL' | 'BUNDLE';
  price: number;
  compareAtPrice?: number;
  coverImage: string;
  previewPdfUrl?: string;
  digitalFileName?: string;
  digitalFileSizeMb?: string;
  stockQuantity?: number;
  trackInventory: boolean;
  isbn?: string;
  author?: string;
  publisher?: string;
  publicationYear?: number;
  pagesCount?: number;
  language?: string;
  status: string;
  featured: boolean;
  tags?: string[];
  displayOrder: number;
  productType?: string;
  version?: string;
  changelog?: string;
  compatibility?: string;
  screenshots?: string[];
  liveDemoUrl?: string;
  licenceRequired?: boolean;
  defaultLicenceType?: string;
  updatePolicy?: string;
  downloadLimit?: number;
  fileSha256?: string;
  salesCount?: number;
  ratingAvg?: number;
  ratingCount?: number;
}

interface PaymentProviderPublic {
  id: string;
  label: string;
  shortLabel: string;
  type: string;
  mode: 'api_configured' | 'manual_proof_verification' | 'not_configured';
  availableAtCheckout: boolean;
  instantVerification: boolean;
  configured: boolean;
  instructions: string;
}

interface CartItem {
  product: Product;
  quantity: number;
  licenceType?: string;
}

interface KrrSalesStoreProps {
  onNavigateToTab?: (tab: string, state?: any) => void;
}

export const KrrSalesStore: React.FC<KrrSalesStoreProps> = ({ onNavigateToTab }) => {
  const { theme } = useTheme();
  const { settings } = useSiteSettings();
  const { showToast } = useToast();

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedYearLevel, setSelectedYearLevel] = useState('ALL');
  const [selectedFormat, setSelectedFormat] = useState('ALL');
  const [selectedSort, setSelectedSort] = useState('featured');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Categories, Discovery & Payment Provider Metadata
  const [categoriesList, setCategoriesList] = useState<string[]>([]);
  const [yearLevelsList, setYearLevelsList] = useState<string[]>([]);
  const [onlyFeatured, setOnlyFeatured] = useState(false);
  const [paymentProviders, setPaymentProviders] = useState<PaymentProviderPublic[]>([]);
  const [storeTaxRate, setStoreTaxRate] = useState<number>(0);
  const [storeTaxLabel, setStoreTaxLabel] = useState<string>('TVA');

  // Modals & Cart State
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'reviews' | 'versions'>('overview');
  const [selectedLicenceTier, setSelectedLicenceTier] = useState<string>('SINGLE_SITE');
  const [productReviews, setProductReviews] = useState<any[]>([]);
  const [productVersions, setProductVersions] = useState<any[]>([]);
  const [loadingDetailExtras, setLoadingDetailExtras] = useState(false);

  const [isPortalOpen, setIsPortalOpen] = useState(false);
  const [portalPrefill, setPortalPrefill] = useState<{ orderRef: string; token: string }>({ orderRef: '', token: '' });

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('krr_cart');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);

  // Coupon State
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number; message: string } | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);

  // Checkout Form State
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerWhatsapp, setCustomerWhatsapp] = useState('');
  const [shippingCity, setShippingCity] = useState('Yaoundé');
  const [shippingAddress, setShippingAddress] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<'DIGITAL_DOWNLOAD' | 'HOME_DELIVERY' | 'AGENCY_PICKUP_YAOUNDE' | 'AGENCY_PICKUP_DOUALA'>('DIGITAL_DOWNLOAD');
  const [paymentMethod, setPaymentMethod] = useState<string>('MTN_MOMO');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [orderSuccessData, setOrderSuccessData] = useState<any | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Save cart to local storage
  useEffect(() => {
    try {
      localStorage.setItem('krr_cart', JSON.stringify(cart));
    } catch (e) {
      console.warn('Could not save cart to storage:', e);
    }
  }, [cart]);

  // Load dynamic marketplace categories, year levels & truthful payment providers
  useEffect(() => {
    Promise.all([
      fetch('/api/sales/marketplace/categories').then(parseSafeJsonResponse).catch(() => null),
      fetch('/api/sales/categories').then(parseSafeJsonResponse).catch(() => null),
      fetch('/api/sales/payment-providers').then(parseSafeJsonResponse).catch(() => null),
    ]).then(([mktCatRes, legacyCatRes, provRes]) => {
      const mergedCats: string[] = [];
      if (mktCatRes?.ok && Array.isArray(mktCatRes.data?.categories)) {
        for (const c of mktCatRes.data.categories) {
          if (c?.name) mergedCats.push(String(c.name));
        }
      }
      if (legacyCatRes?.ok) {
        if (Array.isArray(legacyCatRes.data?.categories)) {
          for (const c of legacyCatRes.data.categories) {
            if (c) mergedCats.push(String(c));
          }
        }
        if (Array.isArray(legacyCatRes.data?.yearLevels)) {
          setYearLevelsList(legacyCatRes.data.yearLevels);
        }
      }
      if (mergedCats.length > 0) {
        setCategoriesList(Array.from(new Set(mergedCats)));
      }
      if (provRes?.ok && provRes.data) {
        if (Array.isArray(provRes.data.providers)) {
          setPaymentProviders(provRes.data.providers);
        }
        setStoreTaxRate(Math.max(0, Number(provRes.data.taxRatePercent || 0)));
        if (provRes.data.taxLabel) setStoreTaxLabel(String(provRes.data.taxLabel));
      }
    });
  }, []);

  // Load verified reviews & changelog when opening a product modal
  useEffect(() => {
    if (!selectedProduct) {
      setProductReviews([]);
      setProductVersions([]);
      setDetailTab('overview');
      return;
    }
    setSelectedLicenceTier(
      selectedProduct.licenceRequired && selectedProduct.defaultLicenceType && selectedProduct.defaultLicenceType !== 'NONE'
        ? selectedProduct.defaultLicenceType
        : 'SINGLE_SITE'
    );
    setDetailTab('overview');
    setLoadingDetailExtras(true);
    Promise.all([
      fetch(`/api/sales/products/${selectedProduct.id}/reviews`).then(parseSafeJsonResponse).catch(() => null),
      fetch(`/api/sales/products/${selectedProduct.id}/versions`).then(parseSafeJsonResponse).catch(() => null),
    ])
      .then(([revRes, verRes]) => {
        setProductReviews(revRes?.ok && Array.isArray(revRes.data?.reviews) ? revRes.data.reviews : []);
        setProductVersions(verRes?.ok && Array.isArray(verRes.data?.versions) ? verRes.data.versions : []);
      })
      .finally(() => setLoadingDetailExtras(false));
  }, [selectedProduct]);

  // Fetch products
  const fetchProducts = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({
        page: String(page),
        limit: '12',
        sort: selectedSort
      });
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      if (selectedCategory !== 'ALL') params.set('category', selectedCategory);
      if (selectedYearLevel !== 'ALL') params.set('yearLevel', selectedYearLevel);
      if (selectedFormat !== 'ALL') params.set('format', selectedFormat);
      if (onlyFeatured) params.set('featured', 'true');

      const res = await fetch(`/api/sales/products?${params.toString()}`);
      const parsed = await parseSafeJsonResponse<any>(res);
      if (parsed.ok && parsed.data) {
        setProducts(parsed.data.products || []);
        setTotalPages(parsed.data.pages || 1);
        setTotalCount(parsed.data.total || 0);
      }
    } catch (err) {
      console.error('Failed to fetch products:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, [page, selectedCategory, selectedYearLevel, selectedFormat, selectedSort, onlyFeatured]);

  // Handle search with debounce
  useEffect(() => {
    const handler = setTimeout(() => {
      setPage(1);
      fetchProducts();
    }, 350);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  // Cart actions
  const addToCart = (product: Product, quantity = 1, licenceType?: string) => {
    const chosenLicence =
      licenceType ||
      (product.licenceRequired && product.defaultLicenceType && product.defaultLicenceType !== 'NONE'
        ? product.defaultLicenceType
        : undefined);
    setCart(prev => {
      const existing = prev.find(item => item.product.id === product.id);
      if (existing) {
        return prev.map(item =>
          item.product.id === product.id
            ? { ...item, quantity: item.quantity + quantity, licenceType: chosenLicence || item.licenceType }
            : item
        );
      }
      return [...prev, { product, quantity, licenceType: chosenLicence }];
    });
    setAppliedCoupon(null);
    showToast(`Added "${product.title}" to your cart.`, 'success');
  };

  const updateQuantity = (productId: number, delta: number) => {
    setCart(prev =>
      prev
        .map(item => {
          if (item.product.id === productId) {
            const newQty = item.quantity + delta;
            return newQty > 0 ? { ...item, quantity: newQty } : null;
          }
          return item;
        })
        .filter(Boolean) as CartItem[]
    );
    setAppliedCoupon(null);
  };

  const removeFromCart = (productId: number) => {
    setCart(prev => prev.filter(item => item.product.id !== productId));
    setAppliedCoupon(null);
    showToast('Item removed from cart.', 'info');
  };

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = cart.reduce((sum, item) => sum + (item.product.price * item.quantity), 0);
  const hasPhysical = cart.some(item => item.product.format === 'PHYSICAL' || item.product.format === 'BUNDLE');

  const discountAmount = appliedCoupon ? Math.min(appliedCoupon.discountAmount, cartSubtotal) : 0;
  const taxableBase = Math.max(0, cartSubtotal - discountAmount);
  const taxAmount = storeTaxRate > 0 ? Math.round((taxableBase * storeTaxRate) / 100) : 0;
  const deliveryFee = hasPhysical
    ? deliveryMethod === 'HOME_DELIVERY' ? 2500 : 1000
    : 0;
  const cartGrandTotal = Math.max(0, taxableBase + taxAmount + deliveryFee);

  const handleApplyCoupon = async () => {
    const clean = couponInput.trim().toUpperCase();
    if (!clean) return;
    setValidatingCoupon(true);
    try {
      const res = await fetch('/api/sales/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: clean,
          subtotal: cartSubtotal,
          categories: cart.map(i => i.product.category).filter(Boolean),
        }),
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok || !parsed.data?.valid) {
        setAppliedCoupon(null);
        showToast(parsed.message || 'Invalid coupon code.', 'error');
        return;
      }
      setAppliedCoupon({
        code: parsed.data.code,
        discountAmount: Number(parsed.data.discountAmount || 0),
        message: parsed.data.message || `Coupon ${parsed.data.code} applied.`,
      });
      showToast(parsed.data.message || 'Coupon applied!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not validate coupon.', 'error');
    } finally {
      setValidatingCoupon(false);
    }
  };

  // Checkout submission
  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName || !customerEmail || !customerPhone) {
      showToast('Please fill in your name, email, and phone number.', 'error');
      return;
    }

    setIsSubmittingOrder(true);
    try {
      const payload = {
        items: cart.map(i => ({
          productId: i.product.id,
          quantity: i.quantity,
          ...(i.licenceType ? { licenceType: i.licenceType } : {}),
        })),
        customerName,
        customerEmail,
        customerPhone,
        customerWhatsapp: customerWhatsapp || customerPhone,
        shippingCity,
        shippingAddress,
        deliveryMethod,
        paymentMethod,
        ...(appliedCoupon ? { couponCode: appliedCoupon.code } : {}),
      };

      const res = await fetch('/api/sales/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok || !parsed.data) {
        throw new Error(parsed.message || 'Checkout failed');
      }

      setOrderSuccessData(parsed.data);
      setCart([]);
      setAppliedCoupon(null);
      setCouponInput('');
      try {
        localStorage.removeItem('krr_cart');
      } catch {}
      showToast('Order created successfully! Please review payment instructions.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Error creating order', 'error');
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(label);
    setTimeout(() => setCopiedText(null), 2500);
    showToast(`Copied ${label} to clipboard!`, 'info');
  };

  return (
    <div className={`min-h-screen py-10 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto ${
      theme === 'light' ? 'text-slate-900' : 'text-slate-100'
    }`} id="krr-sales-store">
      
      {/* Hero Header */}
      <div className="relative rounded-3xl overflow-hidden p-8 sm:p-12 mb-10 border shadow-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950/40 border-amber-500/20">
        <div className="absolute top-0 right-0 -mt-10 -mr-10 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        
        <div className="relative z-10 max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-mono font-bold uppercase tracking-wider mb-4">
            <Sparkles className="w-3.5 h-3.5" />
            KRR Group & MADECC Educational Publications
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white mb-4">
            Civil Engineering, TVET & <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-400 via-amber-200 to-amber-500">Construction Textbooks</span>
          </h1>
          <p className="text-slate-300 text-sm sm:text-base leading-relaxed mb-6">
            Official technical handbooks, MINESEC-aligned TVET curricula, Eurocode 2 structural manuals, and quantity surveying field guides for Cameroonian and Central African engineering professionals. Available in instant digital PDF downloads and hardcover print editions.
          </p>

          <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-slate-300">
            <div className="flex items-center gap-1.5 bg-slate-900/80 px-3 py-1.5 rounded-lg border border-slate-800">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Official KRR Group Catalog</span>
            </div>
            <div className="flex items-center gap-1.5 bg-slate-900/80 px-3 py-1.5 rounded-lg border border-slate-800">
              <Smartphone className="w-4 h-4 text-amber-400" />
              <span>MTN & Orange Money Instant Checkout</span>
            </div>
            <div className="flex items-center gap-1.5 bg-slate-900/80 px-3 py-1.5 rounded-lg border border-slate-800">
              <Download className="w-4 h-4 text-cyan-400" />
              <span>Direct Digital Delivery</span>
            </div>
          </div>
        </div>

        {/* Floating Cart Button */}
        <div className="absolute top-8 right-8 hidden sm:block">
          <button
            onClick={() => setIsCartOpen(true)}
            className="flex items-center gap-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold px-5 py-3 rounded-2xl shadow-xl transition-all transform hover:-translate-y-0.5 active:translate-y-0 cursor-pointer"
          >
            <ShoppingCart className="w-5 h-5" />
            <span>Cart</span>
            {cartCount > 0 && (
              <span className="bg-slate-950 text-amber-400 text-xs px-2 py-0.5 rounded-full font-mono">
                {cartCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className={`p-6 rounded-2xl border mb-8 shadow-sm ${
        theme === 'light' ? 'bg-white border-slate-200' : 'bg-slate-900/90 border-slate-800'
      }`}>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          
          {/* Search Box */}
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search by title, author, subject, or ISBN..."
              className={`w-full pl-10 pr-4 py-2.5 rounded-xl border text-sm font-sans focus:outline-none focus:ring-2 focus:ring-amber-500 transition-all ${
                theme === 'light' ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-800 text-white'
              }`}
            />
            {searchQuery && (
              <button 
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Category Filter */}
          <div className="md:col-span-3">
            <select
              value={selectedCategory}
              onChange={e => { setSelectedCategory(e.target.value); setPage(1); }}
              className={`w-full px-3 py-2.5 rounded-xl border text-xs font-sans focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                theme === 'light' ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-800 text-white'
              }`}
            >
              <option value="ALL">All Categories</option>
              {categoriesList.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          {/* Format Filter */}
          <div className="md:col-span-2">
            <select
              value={selectedFormat}
              onChange={e => { setSelectedFormat(e.target.value); setPage(1); }}
              className={`w-full px-3 py-2.5 rounded-xl border text-xs font-sans focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                theme === 'light' ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-800 text-white'
              }`}
            >
              <option value="ALL">All Formats</option>
              <option value="DIGITAL">Digital PDF</option>
              <option value="PHYSICAL">Physical Book</option>
              <option value="BUNDLE">Print + Digital Bundle</option>
            </select>
          </div>

          {/* Sort Filter */}
          <div className="md:col-span-2">
            <select
              value={selectedSort}
              onChange={e => { setSelectedSort(e.target.value); setPage(1); }}
              className={`w-full px-3 py-2.5 rounded-xl border text-xs font-sans focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                theme === 'light' ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-800 text-white'
              }`}
            >
              <option value="featured">Featured First</option>
              <option value="bestselling">Best Selling (Verified)</option>
              <option value="rating">Top Rated (Verified)</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
              <option value="newest">Newest Releases</option>
              <option value="title">Alphabetical (A-Z)</option>
            </select>
          </div>

        </div>

        {/* Quick Discovery Highlights */}
        <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-slate-800/40">
          {[
            { id: 'all', label: 'All Products', active: !onlyFeatured && selectedSort === 'featured', onClick: () => { setOnlyFeatured(false); setSelectedSort('featured'); setPage(1); } },
            { id: 'featured', label: 'Featured', active: onlyFeatured, onClick: () => { setOnlyFeatured(true); setSelectedSort('featured'); setPage(1); } },
            { id: 'bestselling', label: 'Best Selling', active: !onlyFeatured && selectedSort === 'bestselling', onClick: () => { setOnlyFeatured(false); setSelectedSort('bestselling'); setPage(1); } },
            { id: 'rating', label: 'Top Rated', active: !onlyFeatured && selectedSort === 'rating', onClick: () => { setOnlyFeatured(false); setSelectedSort('rating'); setPage(1); } },
            { id: 'newest', label: 'New Releases', active: !onlyFeatured && selectedSort === 'newest', onClick: () => { setOnlyFeatured(false); setSelectedSort('newest'); setPage(1); } },
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={tab.onClick}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-colors cursor-pointer ${
                tab.active
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800/60 text-slate-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Year Level Chips */}
        {yearLevelsList.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-slate-800/40">
            <span className="text-xs text-slate-400 font-mono flex items-center gap-1 mr-1">
              <GraduationCap className="w-3.5 h-3.5 text-amber-500" /> Year Level:
            </span>
            <button
              onClick={() => { setSelectedYearLevel('ALL'); setPage(1); }}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                selectedYearLevel === 'ALL'
                  ? 'bg-amber-500 text-slate-950 font-bold'
                  : 'bg-slate-800/60 text-slate-400 hover:text-white'
              }`}
            >
              All Levels
            </button>
            {yearLevelsList.map(lvl => (
              <button
                key={lvl}
                onClick={() => { setSelectedYearLevel(lvl); setPage(1); }}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  selectedYearLevel === lvl
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'bg-slate-800/60 text-slate-400 hover:text-white'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Result Count and Mobile Cart Trigger */}
      <div className="flex items-center justify-between mb-6">
        <p className="text-xs font-mono text-slate-400">
          Showing <span className="font-bold text-amber-400">{products.length}</span> of <span className="font-bold text-slate-200">{totalCount}</span> publications
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setPortalPrefill({ orderRef: '', token: '' });
              setIsPortalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-amber-500/50 text-xs font-mono font-bold text-slate-200 hover:text-amber-300 cursor-pointer"
          >
            <Key className="w-3.5 h-3.5 text-amber-400" />
            <span>My Purchases, Licences &amp; Support</span>
          </button>

          <button
            onClick={() => onNavigateToTab ? onNavigateToTab('order-tracking') : null}
            className="text-xs text-amber-400 hover:text-amber-300 font-mono font-bold underline flex items-center gap-1 cursor-pointer"
          >
            Track Existing Order →
          </button>

          <button
            onClick={() => setIsCartOpen(true)}
            className="sm:hidden flex items-center gap-2 bg-amber-500 text-slate-950 font-bold px-3 py-1.5 rounded-lg text-xs"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>Cart ({cartCount})</span>
          </button>
        </div>
      </div>

      {/* Products Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-96 rounded-2xl bg-slate-900/40 border border-slate-800 animate-pulse p-4 flex flex-col justify-between" />
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="text-center py-20 border border-dashed border-slate-800 rounded-3xl bg-slate-950/40">
          <BookOpen className="w-12 h-12 text-slate-600 mx-auto mb-3" />
          <h3 className="text-lg font-bold text-slate-300">No publications matched your search</h3>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Try adjusting your search keywords, clearing categories, or exploring all educational publications.
          </p>
          <button
            onClick={() => {
              setSearchQuery('');
              setSelectedCategory('ALL');
              setSelectedYearLevel('ALL');
              setSelectedFormat('ALL');
            }}
            className="mt-4 px-4 py-2 bg-amber-500 text-slate-950 font-bold rounded-xl text-xs"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {products.map(product => {
            const isDiscounted = product.compareAtPrice && product.compareAtPrice > product.price;

            return (
              <div 
                key={product.id}
                className={`group rounded-2xl border transition-all duration-300 hover:shadow-2xl hover:border-amber-500/40 flex flex-col justify-between overflow-hidden ${
                  theme === 'light' ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
                }`}
              >
                {/* Cover Image Container */}
                <div 
                  className="relative h-56 bg-slate-950 overflow-hidden cursor-pointer"
                  onClick={() => setSelectedProduct(product)}
                >
                  <img
                    src={getOptimizedImageUrl(product.coverImage, 640, 80)}
                    alt={product.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    onError={(e) => {
                      reportMediaLoadWarning('KrrSalesStore:card', product.coverImage);
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-transparent opacity-80" />

                  {/* Format Badge */}
                  <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                    <span className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-extrabold uppercase tracking-wider shadow-md ${
                      product.format === 'DIGITAL'
                        ? 'bg-cyan-500/90 text-slate-950'
                        : product.format === 'PHYSICAL'
                        ? 'bg-amber-500/90 text-slate-950'
                        : 'bg-emerald-500/90 text-slate-950'
                    }`}>
                      {product.format === 'DIGITAL' ? '⚡ Instant PDF' : product.format === 'PHYSICAL' ? '📦 Hardcover Print' : '✨ Print + PDF Bundle'}
                    </span>
                    {product.yearLevel && (
                      <span className="bg-slate-900/90 text-slate-300 border border-slate-700 px-2 py-0.5 rounded text-[10px] font-mono">
                        {product.yearLevel}
                      </span>
                    )}
                  </div>

                  {/* Quick View Button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedProduct(product);
                    }}
                    className="absolute bottom-3 right-3 p-2 rounded-xl bg-slate-900/90 text-slate-300 hover:text-white border border-slate-700/80 hover:bg-slate-800 shadow-md transition-all"
                    title="Quick Preview"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                </div>

                {/* Content */}
                <div className="p-5 flex-grow flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 mb-1.5">
                      <span>{product.category}</span>
                      <span>SKU: {product.sku}</span>
                    </div>

                    <h3 
                      onClick={() => setSelectedProduct(product)}
                      className="text-base font-bold text-white hover:text-amber-400 transition-colors line-clamp-2 cursor-pointer mb-2"
                    >
                      {product.title}
                    </h3>

                    <p className="text-xs text-slate-400 line-clamp-2 mb-3 leading-relaxed">
                      {product.shortDescription || product.description}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 mb-3 text-[10px] font-mono">
                      {product.version && product.format !== 'PHYSICAL' && (
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-cyan-300">
                          v{product.version}
                        </span>
                      )}
                      {product.licenceRequired && (
                        <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 inline-flex items-center gap-1">
                          <Key className="w-2.5 h-2.5" /> Licence Key
                        </span>
                      )}
                      {Number(product.ratingCount || 0) > 0 && (
                        <span className="inline-flex items-center gap-1 text-amber-400">
                          <Star className="w-3 h-3 fill-amber-400" />
                          {Number(product.ratingAvg || 0).toFixed(1)} ({product.ratingCount})
                        </span>
                      )}
                      {Number(product.salesCount || 0) > 0 && (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <TrendingUp className="w-3 h-3" /> {product.salesCount} sold
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Pricing and Cart Button */}
                  <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
                    <div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-lg font-extrabold text-amber-400 font-mono">
                          {product.price.toLocaleString()} <span className="text-xs">XAF</span>
                        </span>
                        {isDiscounted && (
                          <span className="text-xs text-slate-500 line-through font-mono">
                            {product.compareAtPrice?.toLocaleString()} XAF
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-500 block font-mono">
                        {product.format === 'DIGITAL' ? 'No shipping fee' : 'Physical delivery available'}
                      </span>
                    </div>

                    <button
                      onClick={() => addToCart(product)}
                      className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3.5 py-2 rounded-xl text-xs transition-all shadow-md active:scale-95 cursor-pointer"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex justify-center items-center gap-2 mt-12">
          <button
            disabled={page <= 1}
            onClick={() => setPage(p => Math.max(1, p - 1))}
            className="px-4 py-2 rounded-xl border border-slate-800 bg-slate-900 text-xs font-mono disabled:opacity-40 hover:bg-slate-800"
          >
            ← Previous
          </button>
          <span className="text-xs font-mono text-slate-400 px-3">
            Page {page} of {totalPages}
          </span>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            className="px-4 py-2 rounded-xl border border-slate-800 bg-slate-900 text-xs font-mono disabled:opacity-40 hover:bg-slate-800"
          >
            Next →
          </button>
        </div>
      )}

      {/* Product Detail Modal */}
      {selectedProduct && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 sm:p-8 shadow-2xl relative">
            <button
              onClick={() => setSelectedProduct(null)}
              className="absolute top-6 right-6 text-slate-400 hover:text-white p-2 rounded-full bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
              <div className="md:col-span-5">
                <img
                  src={getOptimizedImageUrl(selectedProduct.coverImage, 800, 85)}
                  alt={selectedProduct.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-80 object-cover rounded-2xl shadow-xl border border-slate-800 bg-slate-950"
                  onError={(e) => {
                    reportMediaLoadWarning('KrrSalesStore:detail', selectedProduct.coverImage);
                    e.currentTarget.style.display = 'none';
                  }}
                />
                <div className="mt-4 p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-xs font-mono space-y-1.5 text-slate-400">
                  <div><strong className="text-slate-300">Format:</strong> {selectedProduct.format}</div>
                  {selectedProduct.version && <div><strong className="text-slate-300">Version:</strong> v{selectedProduct.version}</div>}
                  {selectedProduct.compatibility && <div><strong className="text-slate-300">Compatibility:</strong> {selectedProduct.compatibility}</div>}
                  {selectedProduct.pagesCount && <div><strong className="text-slate-300">Pages:</strong> {selectedProduct.pagesCount} pages</div>}
                  <div><strong className="text-slate-300">Language:</strong> {selectedProduct.language || 'English & French'}</div>
                  {selectedProduct.isbn && <div><strong className="text-slate-300">ISBN:</strong> {selectedProduct.isbn}</div>}
                  {selectedProduct.publisher && <div><strong className="text-slate-300">Publisher:</strong> {selectedProduct.publisher}</div>}
                  {selectedProduct.format !== 'PHYSICAL' && (
                    <>
                      <div><strong className="text-slate-300">Updates:</strong> {selectedProduct.updatePolicy || '12 months free updates'}</div>
                      <div><strong className="text-slate-300">Download Limit:</strong> {selectedProduct.downloadLimit ?? 5} downloads / order</div>
                    </>
                  )}
                  {selectedProduct.fileSha256 && (
                    <div className="truncate" title={selectedProduct.fileSha256}>
                      <strong className="text-slate-300">SHA-256:</strong> {selectedProduct.fileSha256.slice(0, 16)}…
                    </div>
                  )}
                </div>

                {selectedProduct.liveDemoUrl && (
                  <a
                    href={selectedProduct.liveDemoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-mono font-bold border border-slate-700"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Live Preview</span>
                  </a>
                )}
              </div>

              <div className="md:col-span-7 flex flex-col justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <span className="px-2.5 py-1 rounded bg-amber-500/10 text-amber-400 text-xs font-mono font-bold">
                      {selectedProduct.category}
                    </span>
                    {Number(selectedProduct.ratingCount || 0) > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-amber-400">
                        <Star className="w-3.5 h-3.5 fill-amber-400" />
                        {Number(selectedProduct.ratingAvg || 0).toFixed(1)} ({selectedProduct.ratingCount} verified)
                      </span>
                    )}
                  </div>
                  <h2 className="text-2xl font-extrabold text-white mb-2">
                    {selectedProduct.title}
                  </h2>
                  <p className="text-xs text-amber-400/90 font-mono mb-4">
                    By {selectedProduct.author || 'KRR Editorial Board'}
                  </p>

                  <div className="flex items-baseline gap-3 mb-4">
                    <span className="text-2xl font-black text-amber-400 font-mono">
                      {selectedProduct.price.toLocaleString()} XAF
                    </span>
                    {selectedProduct.compareAtPrice && (
                      <span className="text-sm text-slate-500 line-through font-mono">
                        {selectedProduct.compareAtPrice.toLocaleString()} XAF
                      </span>
                    )}
                  </div>

                  {/* Detail Tabs */}
                  <div className="flex gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800 mb-4">
                    {[
                      { id: 'overview', label: 'Overview' },
                      { id: 'reviews', label: `Verified Reviews (${productReviews.length})` },
                      { id: 'versions', label: `Changelog (${productVersions.length})` },
                    ].map(tab => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setDetailTab(tab.id as any)}
                        className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-mono font-bold cursor-pointer ${
                          detailTab === tab.id ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {detailTab === 'overview' && (
                    <>
                      <p className="text-sm text-slate-300 leading-relaxed mb-4 whitespace-pre-line">
                        {selectedProduct.description}
                      </p>

                      {selectedProduct.licenceRequired && (
                        <div className="mb-4 p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                          <label className="text-[11px] font-mono text-amber-300 font-bold flex items-center gap-1.5">
                            <Key className="w-3.5 h-3.5" /> Licence Tier (Issued on Verified Payment)
                          </label>
                          <select
                            value={selectedLicenceTier}
                            onChange={e => setSelectedLicenceTier(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-white"
                          >
                            <option value="SINGLE_SITE">Single Site (1 active domain)</option>
                            <option value="MULTI_SITE">Multi-Site (up to 5 domains)</option>
                            <option value="EXTENDED">Extended Commercial</option>
                            <option value="AGENCY">Agency</option>
                            <option value="LIFETIME">Lifetime</option>
                          </select>
                        </div>
                      )}

                      <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 text-xs text-amber-300/90 mb-5 flex items-start gap-2.5">
                        <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <div>
                          {selectedProduct.format === 'DIGITAL'
                            ? 'Secured Digital Delivery: Your private download link and any licence key unlock once payment is verified on the server.'
                            : selectedProduct.format === 'PHYSICAL'
                            ? 'Hardcover Book: Dispatched via express courier in Yaoundé, Douala, and regional agencies across Cameroon.'
                            : 'Bundle Pack: Includes digital download access (once verified) and physical dispatch to your address.'}
                        </div>
                      </div>
                    </>
                  )}

                  {detailTab === 'reviews' && (
                    <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1 mb-5">
                      {loadingDetailExtras ? (
                        <p className="text-xs text-slate-500 font-mono py-6 text-center">Loading verified reviews...</p>
                      ) : productReviews.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center border border-dashed border-slate-800 rounded-xl">
                          No verified buyer reviews yet. Verified customers can submit reviews inside &ldquo;My Purchases, Licences &amp; Support&rdquo;.
                        </p>
                      ) : (
                        productReviews.map((rev: any) => (
                          <div key={rev.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-white">{rev.customerName}</span>
                              <span className="text-amber-400 font-mono inline-flex items-center gap-1">
                                <Star className="w-3 h-3 fill-amber-400" /> {rev.rating}/5
                              </span>
                            </div>
                            {rev.title && <div className="font-semibold text-slate-200">{rev.title}</div>}
                            <p className="text-slate-400 leading-relaxed">{rev.comment}</p>
                            <div className="text-[10px] font-mono text-emerald-400">
                              ✓ Verified Purchase &bull; {new Date(rev.createdAt).toLocaleDateString()}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {detailTab === 'versions' && (
                    <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1 mb-5">
                      {loadingDetailExtras ? (
                        <p className="text-xs text-slate-500 font-mono py-6 text-center">Loading release history...</p>
                      ) : productVersions.length === 0 ? (
                        <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400">
                          <div className="font-mono text-cyan-300 font-bold mb-1">
                            Current Release: v{selectedProduct.version || '1.0.0'}
                          </div>
                          <p className="whitespace-pre-line">
                            {selectedProduct.changelog || 'Initial published edition.'}
                          </p>
                        </div>
                      ) : (
                        productVersions.map((ver: any) => (
                          <div key={ver.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1">
                            <div className="flex items-center justify-between font-mono">
                              <span className="text-cyan-300 font-bold inline-flex items-center gap-1">
                                <GitBranch className="w-3 h-3" /> v{ver.version}
                              </span>
                              <span className="text-[10px] text-slate-500">
                                {new Date(ver.createdAt).toLocaleDateString()}
                              </span>
                            </div>
                            <p className="text-slate-300 whitespace-pre-line">{ver.releaseNotes || 'Update release.'}</p>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => {
                      addToCart(
                        selectedProduct,
                        1,
                        selectedProduct.licenceRequired ? selectedLicenceTier : undefined
                      );
                      setSelectedProduct(null);
                    }}
                    className="flex-grow flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold py-3.5 px-6 rounded-xl shadow-lg transition-all cursor-pointer"
                  >
                    <ShoppingCart className="w-5 h-5" />
                    <span>Add to Cart ({selectedProduct.price.toLocaleString()} XAF)</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Shopping Cart Drawer */}
      {isCartOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-md bg-slate-900 border-l border-slate-800 h-full p-6 flex flex-col justify-between shadow-2xl">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <div className="flex items-center gap-2.5">
                  <ShoppingCart className="w-5 h-5 text-amber-500" />
                  <h3 className="font-extrabold text-lg text-white">Your Cart ({cartCount})</h3>
                </div>
                <button 
                  onClick={() => setIsCartOpen(false)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Items List */}
              <div className="mt-6 space-y-4 max-h-[60vh] overflow-y-auto pr-1">
                {cart.length === 0 ? (
                  <div className="text-center py-16 text-slate-500">
                    <ShoppingCart className="w-12 h-12 mx-auto mb-3 opacity-40" />
                    <p className="text-sm">Your shopping cart is currently empty.</p>
                  </div>
                ) : (
                  cart.map(item => (
                    <div key={item.product.id} className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 flex items-start gap-3">
                      <img 
                        src={item.product.coverImage} 
                        alt={item.product.title} 
                        className="w-14 h-16 object-cover rounded-lg border border-slate-800 shrink-0" 
                      />
                      <div className="flex-grow min-w-0">
                        <h4 className="text-xs font-bold text-white line-clamp-1">{item.product.title}</h4>
                        <div className="text-[10px] font-mono text-amber-400 mt-0.5">
                          {item.product.price.toLocaleString()} XAF &bull; {item.product.format}
                        </div>

                        <div className="flex items-center justify-between mt-2">
                          <div className="flex items-center border border-slate-700 rounded-lg overflow-hidden bg-slate-900">
                            <button
                              onClick={() => updateQuantity(item.product.id, -1)}
                              className="px-2 py-0.5 text-slate-400 hover:text-white"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="px-2 text-xs font-mono font-bold text-white">{item.quantity}</span>
                            <button
                              onClick={() => updateQuantity(item.product.id, 1)}
                              className="px-2 py-0.5 text-slate-400 hover:text-white"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>

                          <button
                            onClick={() => removeFromCart(item.product.id)}
                            className="text-rose-400 hover:text-rose-300 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Footer Summary */}
            {cart.length > 0 && (
              <div className="pt-6 border-t border-slate-800">
                <div className="flex justify-between text-sm text-slate-400 mb-1">
                  <span>Subtotal</span>
                  <span className="font-mono text-white font-bold">{cartSubtotal.toLocaleString()} XAF</span>
                </div>
                <div className="flex justify-between text-xs text-slate-400 mb-4">
                  <span>Estimated Delivery</span>
                  <span className="font-mono text-amber-400">{hasPhysical ? 'Calculated at checkout' : '0 XAF (Digital)'}</span>
                </div>

                <button
                  onClick={() => {
                    setIsCartOpen(false);
                    setIsCheckoutOpen(true);
                  }}
                  className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold py-3.5 rounded-xl shadow-xl transition-all cursor-pointer"
                >
                  <span>Proceed to Checkout</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Checkout Modal */}
      {isCheckoutOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 sm:p-8 shadow-2xl relative">
            <button
              onClick={() => setIsCheckoutOpen(false)}
              className="absolute top-6 right-6 text-slate-400 hover:text-white p-2 rounded-full bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>

            {orderSuccessData ? (
              /* Success confirmation state */
              <div className="text-center py-6">
                <div className="w-16 h-16 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h3 className="text-2xl font-black text-white">Order Created Successfully!</h3>
                <p className="text-xs font-mono text-amber-400 mt-1">
                  Reference: <span className="font-bold underline text-sm">{orderSuccessData.orderReference}</span>
                </p>

                <div className="my-6 p-5 rounded-2xl bg-slate-950 border border-slate-800 text-left text-xs font-mono space-y-3">
                  <div className="flex justify-between pb-2 border-b border-slate-800">
                    <span className="text-slate-400">Total Payable:</span>
                    <span className="font-bold text-amber-400 text-sm">{orderSuccessData.grandTotal?.toLocaleString()} XAF</span>
                  </div>

                  <div>
                    <span className="text-slate-400 block mb-1">Official Mobile Money Transfer Accounts:</span>
                    <div className="space-y-1.5 text-slate-200">
                      <div className="flex items-center justify-between p-2 rounded bg-slate-900 border border-slate-800">
                        <span><strong>MTN MoMo:</strong> {orderSuccessData.mtnNumbers}</span>
                        <button
                          onClick={() => copyToClipboard(orderSuccessData.mtnNumbers, 'MTN numbers')}
                          className="text-amber-400 hover:text-white flex items-center gap-1 text-[10px]"
                        >
                          <Copy className="w-3 h-3" /> Copy
                        </button>
                      </div>
                      <div className="flex items-center justify-between p-2 rounded bg-slate-900 border border-slate-800">
                        <span><strong>Orange Money:</strong> {orderSuccessData.orangeNumbers}</span>
                        <button
                          onClick={() => copyToClipboard(orderSuccessData.orangeNumbers, 'Orange numbers')}
                          className="text-amber-400 hover:text-white flex items-center gap-1 text-[10px]"
                        >
                          <Copy className="w-3 h-3" /> Copy
                        </button>
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-normal pt-2">
                    Please transfer the exact amount and save your transaction reference (TXID). You can record your payment receipt immediately on your order tracking portal.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 justify-center">
                  <button
                    onClick={() => {
                      setIsCheckoutOpen(false);
                      setOrderSuccessData(null);
                      if (onNavigateToTab) {
                        onNavigateToTab('order-tracking', { 
                          orderReference: orderSuccessData.orderReference,
                          accessToken: orderSuccessData.accessToken 
                        });
                      }
                    }}
                    className="flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-6 py-3 rounded-xl text-xs cursor-pointer shadow-lg"
                  >
                    <span>Submit Payment Proof & Track Order →</span>
                  </button>

                  <button
                    onClick={() => {
                      const ref = orderSuccessData.orderReference || '';
                      const tok = orderSuccessData.accessToken || '';
                      setIsCheckoutOpen(false);
                      setOrderSuccessData(null);
                      setPortalPrefill({ orderRef: ref, token: tok });
                      setIsPortalOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono font-bold cursor-pointer"
                  >
                    <Key className="w-3.5 h-3.5 text-amber-400" />
                    <span>Downloads &amp; Licences Portal</span>
                  </button>

                  <button
                    onClick={() => {
                      setIsCheckoutOpen(false);
                      setOrderSuccessData(null);
                    }}
                    className="px-6 py-3 rounded-xl border border-slate-800 text-slate-400 hover:text-white text-xs font-mono cursor-pointer"
                  >
                    Close Window
                  </button>
                </div>
              </div>
            ) : (
              /* Checkout Form */
              <form onSubmit={handleCheckoutSubmit} className="space-y-6">
                <div>
                  <h3 className="text-xl font-extrabold text-white">Order Checkout</h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Provide your contact details. Server calculates and verifies all totals in Central African CFA Francs (XAF).
                  </p>
                </div>

                {/* Customer Information */}
                <div className="space-y-3">
                  <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-amber-400">1. Customer Information</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-mono text-slate-400 block mb-1">Full Name *</label>
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={e => setCustomerName(e.target.value)}
                        placeholder="e.g. Engr. Paul Kamga"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-mono text-slate-400 block mb-1">Email Address *</label>
                      <input
                        type="email"
                        required
                        value={customerEmail}
                        onChange={e => setCustomerEmail(e.target.value)}
                        placeholder="paul.kamga@example.cm"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-mono text-slate-400 block mb-1">Phone Number (MTN/Orange) *</label>
                      <input
                        type="tel"
                        required
                        value={customerPhone}
                        onChange={e => setCustomerPhone(e.target.value)}
                        placeholder="+237 670 000 000"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-mono text-slate-400 block mb-1">WhatsApp Number (Optional)</label>
                      <input
                        type="tel"
                        value={customerWhatsapp}
                        onChange={e => setCustomerWhatsapp(e.target.value)}
                        placeholder="+237 680 000 000"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Delivery & Fulfilment */}
                <div className="space-y-3 pt-4 border-t border-slate-800">
                  <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-amber-400">2. Delivery Location & Method</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-mono text-slate-400 block mb-1">Delivery City</label>
                      <select
                        value={shippingCity}
                        onChange={e => setShippingCity(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                      >
                        <option value="Yaoundé">Yaoundé (Headquarters)</option>
                        <option value="Douala">Douala (Branch Hub)</option>
                        <option value="Bafoussam">Bafoussam</option>
                        <option value="Bamenda">Bamenda</option>
                        <option value="Garoua">Garoua</option>
                        <option value="Kribi">Kribi</option>
                        <option value="Limbe">Limbe / Buea</option>
                        <option value="Other">Other CEMAC Region</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] font-mono text-slate-400 block mb-1">Fulfilment Method</label>
                      <select
                        value={deliveryMethod}
                        onChange={e => setDeliveryMethod(e.target.value as any)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                      >
                        <option value="DIGITAL_DOWNLOAD">Direct Digital Download (0 XAF)</option>
                        {hasPhysical && (
                          <>
                            <option value="HOME_DELIVERY">Express Doorstep Delivery (2,500 XAF)</option>
                            <option value="AGENCY_PICKUP_YAOUNDE">Pickup at KRR Yaoundé Office (1,000 XAF)</option>
                            <option value="AGENCY_PICKUP_DOUALA">Pickup at Douala Akwa Desk (1,000 XAF)</option>
                          </>
                        )}
                      </select>
                    </div>

                    {hasPhysical && deliveryMethod === 'HOME_DELIVERY' && (
                      <div className="sm:col-span-2">
                        <label className="text-[11px] font-mono text-slate-400 block mb-1">Street Address / Landmark</label>
                        <input
                          type="text"
                          required
                          value={shippingAddress}
                          onChange={e => setShippingAddress(e.target.value)}
                          placeholder="e.g. Bastos, near Embassy road / Akwa Boulevard"
                          className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Coupon Code */}
                <div className="space-y-2 pt-4 border-t border-slate-800">
                  <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5" /> 3. Promo / Coupon Code (Optional)
                  </h4>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={e => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="Enter coupon code"
                      className="flex-grow px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white uppercase focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                    {appliedCoupon ? (
                      <button
                        type="button"
                        onClick={() => { setAppliedCoupon(null); setCouponInput(''); }}
                        className="px-4 py-2 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs font-mono font-bold cursor-pointer"
                      >
                        Remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={validatingCoupon || !couponInput.trim()}
                        onClick={() => void handleApplyCoupon()}
                        className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-mono font-bold disabled:opacity-40 cursor-pointer"
                      >
                        {validatingCoupon ? 'Checking...' : 'Apply'}
                      </button>
                    )}
                  </div>
                  {appliedCoupon && (
                    <p className="text-[11px] font-mono text-emerald-400">
                      ✓ {appliedCoupon.message}
                    </p>
                  )}
                </div>

                {/* Truthful Payment Selection */}
                <div className="space-y-3 pt-4 border-t border-slate-800">
                  <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-amber-400">4. Payment Method</h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(paymentProviders.length > 0
                      ? [
                          ...paymentProviders,
                          ...(hasPhysical
                            ? [{
                                id: 'CASH_ON_DELIVERY',
                                label: 'Counter Pickup / Cash on Delivery',
                                shortLabel: 'Counter Pickup',
                                type: 'cash',
                                mode: 'manual_proof_verification' as const,
                                availableAtCheckout: true,
                                instantVerification: false,
                                configured: true,
                                instructions: 'Pay in cash when collecting your printed book at our office.',
                              }]
                            : []),
                        ]
                      : [
                          { id: 'MTN_MOMO', label: 'MTN Mobile Money', shortLabel: 'MTN MoMo', type: 'mobile_money', mode: 'manual_proof_verification' as const, availableAtCheckout: true, instantVerification: false, configured: true, instructions: 'Manual TXID verification.' },
                          { id: 'ORANGE_MONEY', label: 'Orange Money', shortLabel: 'Orange Money', type: 'mobile_money', mode: 'manual_proof_verification' as const, availableAtCheckout: true, instantVerification: false, configured: true, instructions: 'Manual TXID verification.' },
                          { id: 'BANK_TRANSFER', label: 'Bank Wire', shortLabel: 'Bank Transfer', type: 'bank_transfer', mode: 'manual_proof_verification' as const, availableAtCheckout: true, instantVerification: false, configured: true, instructions: 'Manual bank receipt verification.' },
                        ]
                    ).map(m => {
                      const isDisabled = !m.availableAtCheckout || m.mode === 'not_configured';
                      const Icon = m.type === 'mobile_money' ? Smartphone : m.type === 'bank_transfer' ? Building2 : CreditCard;
                      return (
                        <button
                          type="button"
                          key={m.id}
                          disabled={isDisabled}
                          onClick={() => { if (!isDisabled) setPaymentMethod(m.id); }}
                          title={m.instructions}
                          className={`p-2.5 rounded-xl border text-center flex flex-col items-center gap-1 transition-all ${
                            isDisabled
                              ? 'bg-slate-950/40 border-slate-800/60 text-slate-600 cursor-not-allowed opacity-60'
                              : paymentMethod === m.id
                              ? 'bg-amber-500/10 border-amber-500 text-amber-400 font-bold cursor-pointer'
                              : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center gap-1">
                            {isDisabled ? <Lock className="w-3.5 h-3.5" /> : <Icon className="w-4 h-4" />}
                          </div>
                          <span className="text-[11px] leading-tight">{m.shortLabel}</span>
                          <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded ${
                            isDisabled
                              ? 'bg-slate-900 text-slate-500'
                              : m.mode === 'api_configured'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-amber-500/10 text-amber-300/90'
                          }`}>
                            {isDisabled ? 'Not Configured' : m.mode === 'api_configured' ? 'API Ready' : 'Verify Proof'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Final Cost Calculation */}
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono space-y-1">
                  <div className="flex justify-between text-slate-400">
                    <span>Items Subtotal:</span>
                    <span>{cartSubtotal.toLocaleString()} XAF</span>
                  </div>
                  {discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-400">
                      <span>Discount ({appliedCoupon?.code}):</span>
                      <span>-{discountAmount.toLocaleString()} XAF</span>
                    </div>
                  )}
                  {taxAmount > 0 && (
                    <div className="flex justify-between text-slate-400">
                      <span>{storeTaxLabel} ({storeTaxRate}%):</span>
                      <span>{taxAmount.toLocaleString()} XAF</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-400">
                    <span>Delivery Fee:</span>
                    <span>{deliveryFee.toLocaleString()} XAF</span>
                  </div>
                  <div className="flex justify-between text-white font-bold pt-2 border-t border-slate-800 text-sm">
                    <span className="text-amber-400">Total Due (XAF):</span>
                    <span className="text-amber-400 font-extrabold">{cartGrandTotal.toLocaleString()} XAF</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingOrder}
                  className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-4 rounded-xl shadow-xl transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isSubmittingOrder ? (
                    <span>Processing Order...</span>
                  ) : (
                    <>
                      <span>Confirm Order ({cartGrandTotal.toLocaleString()} XAF)</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Scoped Customer Self-Service Purchases, Licences & Support Modal */}
      <MarketplaceCustomerPortalModal
        isOpen={isPortalOpen}
        onClose={() => setIsPortalOpen(false)}
        initialOrderRef={portalPrefill.orderRef}
        initialAccessToken={portalPrefill.token}
      />
    </div>
  );
};

export default KrrSalesStore;
