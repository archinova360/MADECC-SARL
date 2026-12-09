import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { 
  Play, 
  Pause, 
  Volume2, 
  VolumeX, 
  Eye, 
  ChevronLeft, 
  ChevronRight,
  Building2,
  HardHat,
  Sparkles,
  Layers,
  ShieldCheck,
  Video
} from 'lucide-react';
import { HeroSectionConfig, HeroBanner } from '../types.ts';
import {
  getOptimizedImageUrl,
  resolveMediaUrl,
  resolveVideoUrl,
  reportMediaLoadWarning,
} from '../lib/mediaUrlResolver.ts';

export interface HeroVideoItem {
  id: string | number;
  title: string;
  alt?: string;
  subtitle?: string | null;
  category?: string;
  location?: string;
  videoUrl?: string | null;
  posterUrl: string;
  accent?: string;
}

export const DEFAULT_HERO_VIDEOS: HeroVideoItem[] = [
  {
    id: 'civil-infra',
    title: 'Civil & Infrastructure Engineering',
    subtitle: 'Highways, Bridges, and Heavy Civil Groundworks across Cameroon.',
    category: 'Heavy Infrastructure & Bridges',
    location: 'Yaoundé - Douala Expressway Corridor',
    videoUrl: 'https://vjs.zencdn.net/v/oceans.mp4',
    posterUrl: 'https://images.unsplash.com/photo-1541888946425-d81bb19240f5?auto=format&fit=crop&w=800&q=75&fm=webp',
    accent: '#f59e0b'
  },
  {
    id: 'structural-concrete',
    title: 'Precision Structural Concrete & Framing',
    subtitle: 'Engineered strictly to Eurocode 2 and BAEL 91 structural standards.',
    category: 'Eurocode 2 & BAEL 91 Standards',
    location: 'Yaoundé (Mbankolo & Bastos)',
    videoUrl: 'https://cdn.jsdelivr.net/npm/video-media-samples@1.0.0/big-buck-bunny-480p-30sec.mp4',
    posterUrl: 'https://images.unsplash.com/photo-1503387762-592deb58ef4e?auto=format&fit=crop&w=1200&q=75&fm=webp',
    accent: '#10b981'
  },
  {
    id: 'commercial-complex',
    title: 'Commercial Complexes & Turnkey High-Rises',
    subtitle: 'From foundation excavation to architectural handover.',
    category: 'Modern Architecture in Cameroon',
    location: 'Douala (Akwa & Bonanjo Business Districts)',
    videoUrl: 'https://vjs.zencdn.net/v/oceans.mp4',
    posterUrl: 'https://images.unsplash.com/photo-1590486803833-1c5dc8ddd4c8?auto=format&fit=crop&w=1200&q=75&fm=webp',
    accent: '#3b82f6'
  },
  {
    id: 'highway-roadwork',
    title: 'Highway Corridors & Heavy Crane Operations',
    subtitle: 'Inter-urban expressway and municipal paving infrastructure.',
    category: 'Municipal & Inter-Urban Roadways',
    location: 'National Road Network & Urban Centers',
    videoUrl: 'https://cdn.jsdelivr.net/npm/video-media-samples@1.0.0/big-buck-bunny-480p-30sec.mp4',
    posterUrl: 'https://images.unsplash.com/photo-1578575437130-527eed3abbec?auto=format&fit=crop&w=1200&q=75&fm=webp',
    accent: '#f97316'
  }
];

const SLIDE_INTERVAL_MS = 6000; // 6 seconds auto-slide

interface HeroVideoPlayerProps {
  config?: HeroSectionConfig | null;
  banners?: HeroBanner[] | null;
  defaultTitle?: string;
  defaultSubtitle?: string;
  children?: React.ReactNode;
  isPreview?: boolean;
  disableVideo?: boolean;
}

// Helper to extract YouTube video ID if URL is from YouTube
function getYouTubeId(url?: string | null): string | null {
  if (!url) return null;
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
  const match = url.match(regExp);
  return (match && match[2].length === 11) ? match[2] : null;
}

export default function HeroVideoPlayer({
  config,
  banners,
  children,
  isPreview = false,
  disableVideo = false
}: HeroVideoPlayerProps) {
  // Combine dynamic uploaded banners from Admin / DB with CMS config & default fallbacks
  const slides = useMemo(() => {
    const list: HeroVideoItem[] = [];

    // 1. If admin uploaded banners exist, use active ones sorted by displayOrder
    if (banners && banners.length > 0) {
      const activeBanners = [...banners]
        .filter(b => b.active !== false)
        .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));

      activeBanners.forEach(b => {
        const resolvedVideo = resolveVideoUrl(b.videoUrl);
        const resolvedPoster = resolveMediaUrl(b.imageUrl);
        list.push({
          id: `banner-${b.id}`,
          title: b.title || 'MADECC Construction Project',
          subtitle: b.subtitle || null,
          category: 'Construction & Civil Engineering',
          location: 'Cameroon Operations',
          videoUrl: resolvedVideo || null,
          posterUrl: resolvedPoster || DEFAULT_HERO_VIDEOS[0].posterUrl,
          accent: '#f59e0b'
        });
      });
    }

    // 2. If CMS config has a custom video/poster that's not already in list, include it
    if (config?.videoUrl || config?.imageUrl || config?.posterUrl) {
      const resolvedConfigVideo = resolveVideoUrl(config.videoUrl);
      const resolvedConfigPoster = resolveMediaUrl(config.posterUrl || config.imageUrl);
      const configItem: HeroVideoItem = {
        id: 'cms-hero-config',
        title: config.title || 'MADECC Flagship Video Reel',
        alt: config.imageAlt || config.title || 'MADECC Flagship Hero Banner',
        subtitle: config.subtitle || null,
        category: config.eyebrow || 'Featured Engineering',
        location: 'Yaoundé & Douala, Cameroon',
        videoUrl: resolvedConfigVideo || null,
        posterUrl: resolvedConfigPoster || DEFAULT_HERO_VIDEOS[0].posterUrl,
        accent: '#f59e0b'
      };

      const normalizeBaseUrl = (u?: string | null) => (u || '').split('?')[0].trim().toLowerCase();
      const configBasePoster = normalizeBaseUrl(configItem.posterUrl);
      const isDuplicate = list.some(
        (s) => s.title === configItem.title || (configBasePoster && normalizeBaseUrl(s.posterUrl) === configBasePoster)
      );
      if (!isDuplicate) {
        list.unshift(configItem);
      } else if (config.imageAlt) {
        const idx = list.findIndex(
          (s) => s.title === configItem.title || (configBasePoster && normalizeBaseUrl(s.posterUrl) === configBasePoster)
        );
        if (idx >= 0) list[idx] = { ...list[idx], alt: config.imageAlt };
      }
    }

    // 3. If no banners or config, fallback to default high quality reels
    if (list.length === 0) {
      return DEFAULT_HERO_VIDEOS;
    }

    return list;
  }, [banners, config]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(() => {
    if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return false;
    }
    return true;
  });
  const [isMuted, setIsMuted] = useState(true);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);
  const [videoRequested, setVideoRequested] = useState(Boolean(isPreview));
  const [brokenPosters, setBrokenPosters] = useState<Record<string, boolean>>({});
  const [posterFallbackLevel, setPosterFallbackLevel] = useState<Record<string, number>>({});

  const [isMobileViewport, setIsMobileViewport] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );

  useEffect(() => {
    const onResize = () => setIsMobileViewport(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const videoRefs = useRef<{ [key: number]: HTMLVideoElement | null }>({});

  const effectiveShowVideo =
    config?.showVideo !== false &&
    config?.mediaType !== 'image' &&
    !(disableVideo && isMobileViewport) &&
    !(config?.videoSettings?.disableOnMobile && isMobileViewport);

  const overlayOpacity = config?.videoSettings?.overlayOpacity !== undefined 
    ? config.videoSettings.overlayOpacity 
    : 70;

  // Next & Prev slide handlers
  const handleNext = useCallback(() => {
    setCurrentIndex(prev => (prev + 1) % slides.length);
  }, [slides.length]);

  const handlePrev = useCallback(() => {
    setCurrentIndex(prev => (prev - 1 + slides.length) % slides.length);
  }, [slides.length]);

  const handleGoToSlide = useCallback((index: number) => {
    setCurrentIndex(index);
  }, []);

  // 1. Continuous Auto Sliding Timer (progress bar is GPU-composited via CSS keyframes)
  useEffect(() => {
    if (!isPlaying || slides.length <= 1) return;

    const timer = setInterval(() => {
      handleNext();
    }, SLIDE_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [isPlaying, slides.length, handleNext]);

  // 2. Play active video and pause inactive videos when user has requested video playback
  useEffect(() => {
    if (!videoRequested) return;
    Object.keys(videoRefs.current).forEach((key) => {
      const idx = Number(key);
      const vid = videoRefs.current[idx];
      if (!vid) return;

      if (idx === currentIndex) {
        vid.muted = isMuted;
        if (isPlaying) {
          try {
            const playPromise = vid.play();
            if (playPromise && typeof playPromise.catch === 'function') {
              playPromise.catch((err: any) => {
                if (err && (err.name === 'AbortError' || err.code === 20)) return;
                vid.muted = true;
                const retryPromise = vid.play();
                if (retryPromise && typeof retryPromise.catch === 'function') {
                  retryPromise.catch(() => {});
                }
              });
            }
          } catch {
            // Ignore synchronous play errors
          }
        } else {
          try { vid.pause(); } catch {}
        }
      } else {
        try { vid.pause(); } catch {}
      }
    });
  }, [currentIndex, isPlaying, isMuted, videoRequested]);

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsPlaying(prev => !prev);
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const newMuted = !isMuted;
    setIsMuted(newMuted);
    const currentVideo = videoRefs.current[currentIndex];
    if (currentVideo) {
      currentVideo.muted = newMuted;
    }
  };

  // Touch Swipe Support for mobile
  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStart(e.targetTouches[0].clientX);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const handleTouchEnd = () => {
    if (!touchStart || !touchEnd) return;
    const distance = touchStart - touchEnd;
    if (distance > 50) {
      handleNext();
    } else if (distance < -50) {
      handlePrev();
    }
    setTouchStart(null);
    setTouchEnd(null);
  };

  const currentSlide = slides[currentIndex] || slides[0];
  const hasCurrentVideo = effectiveShowVideo && Boolean(currentSlide?.videoUrl);

  return (
    <div 
      className="relative w-full min-h-[680px] lg:min-h-[740px] overflow-hidden bg-slate-950 flex items-center select-none"
      id="madecc-hero-container"
      role="region"
      aria-roledescription="carousel"
      aria-label="Featured Infrastructure Engineering Projects"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* 1. Hardware Accelerated Right-to-Left Sliding Reel Track */}
      <div 
        className="absolute inset-0 flex h-full transition-transform duration-700 ease-in-out will-change-transform"
        style={{ 
          width: `${slides.length * 100}%`,
          transform: `translateX(-${(currentIndex * 100) / slides.length}%)`
        }}
      >
        {slides.map((item, idx) => {
          const isActive = idx === currentIndex;
          const ytId = getYouTubeId(item.videoUrl);

          return (
            <div 
              key={item.id} 
              className="relative h-full overflow-hidden flex-shrink-0 bg-slate-950"
              style={{ width: `${100 / slides.length}%` }}
              role="group"
              aria-roledescription="slide"
              aria-hidden={!isActive}
              aria-label={`Slide ${idx + 1} of ${slides.length}: ${item.title}`}
            >
              {/* Cinematic Background Poster Image - LCP optimized with multi-step fallback */}
              {!brokenPosters[String(item.id)] && (() => {
                const key = String(item.id);
                const level = posterFallbackLevel[key] || 0;
                const fallbackStaticPoster = DEFAULT_HERO_VIDEOS[idx % DEFAULT_HERO_VIDEOS.length].posterUrl;
                const activePosterSrc =
                  level === 0
                    ? getOptimizedImageUrl(item.posterUrl, 800, 75)
                    : level === 1
                      ? resolveMediaUrl(item.posterUrl)
                      : fallbackStaticPoster;
                const activePosterSrcSet =
                  level === 0
                    ? `${getOptimizedImageUrl(item.posterUrl, 480, 70)} 480w, ${getOptimizedImageUrl(item.posterUrl, 768, 75)} 768w, ${getOptimizedImageUrl(item.posterUrl, 1200, 80)} 1200w`
                    : undefined;

                return (
                  <img
                    src={activePosterSrc || fallbackStaticPoster}
                    srcSet={activePosterSrcSet}
                    sizes="(max-width: 768px) 100vw, 1200px"
                    alt={item.alt || (idx === 0 && config?.imageAlt ? config.imageAlt : item.title)}
                    width={800}
                    height={450}
                    decoding={idx === 0 ? 'sync' : 'async'}
                    loading={idx === 0 ? 'eager' : 'lazy'}
                    referrerPolicy="no-referrer"
                    {...({ fetchPriority: idx === 0 ? 'high' : 'low' } as any)}
                    className="absolute inset-0 w-full h-full object-cover"
                    onError={() => {
                      reportMediaLoadWarning('HeroVideoPlayer:poster', item.posterUrl);
                      if (level < 2) {
                        setPosterFallbackLevel((prev) => ({ ...prev, [key]: level + 1 }));
                      } else {
                        setBrokenPosters((prev) => ({ ...prev, [key]: true }));
                      }
                    }}
                  />
                );
              })()}

              {/* YouTube Video Player Embed - only active slide on explicit user request */}
              {effectiveShowVideo && ytId && isActive && videoRequested && (
                <div className="absolute inset-0 w-full h-full overflow-hidden pointer-events-none opacity-80">
                  <iframe
                    className="w-full h-full object-cover scale-125"
                    src={`https://www.youtube.com/embed/${ytId}?autoplay=1&mute=${isMuted ? 1 : 0}&controls=0&loop=1&playlist=${ytId}&playsinline=1&enablejsapi=1&rel=0`}
                    title={item.title}
                    loading="lazy"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  />
                </div>
              )}

              {/* HTML5 Video Player - mounted only when user opts in to play reel video */}
              {effectiveShowVideo && videoRequested && isActive && item.videoUrl && !ytId && (
                <video
                  ref={el => { videoRefs.current[idx] = el; }}
                  src={item.videoUrl}
                  className="absolute inset-0 w-full h-full object-cover opacity-80 transition-opacity duration-500"
                  poster={brokenPosters[String(item.id)] ? undefined : getOptimizedImageUrl(item.posterUrl, 1280, 80)}
                  playsInline
                  autoPlay
                  muted={isMuted}
                  loop
                  preload="metadata"
                  onError={(e) => {
                    reportMediaLoadWarning('HeroVideoPlayer:video', item.videoUrl);
                    const target = e.currentTarget;
                    target.style.display = 'none';
                  }}
                />
              )}

              {/* Subtle ambient gradient vignette */}
              <div className="absolute inset-0 bg-radial from-transparent via-slate-950/30 to-slate-950 pointer-events-none" />
            </div>
          );
        })}
      </div>

      {/* 2. Global Dark Contrast Gradient Overlay for text legibility */}
      <div
        className="absolute inset-0 bg-gradient-to-r from-slate-950/95 via-slate-950/80 to-slate-950/40 pointer-events-none transition-opacity duration-300 z-10"
        style={{
          backgroundColor: `rgba(2, 6, 23, ${(overlayOpacity / 100).toFixed(2)})`
        }}
      />

      {/* 3. Subtle Technical Engineering Grid Overlay */}
      <div 
        className="absolute inset-0 pointer-events-none opacity-10 z-10"
        style={{
          backgroundImage: 'radial-gradient(circle at 1px 1px, #f59e0b 1px, transparent 0)',
          backgroundSize: '36px 36px'
        }}
      />

      {/* 4. Left Arrow Slide Controller */}
      <button
        type="button"
        onClick={handlePrev}
        className="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 z-30 min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-slate-900/90 hover:bg-amber-500 hover:text-slate-950 text-slate-200 border border-slate-700/80 flex items-center justify-center transition-colors backdrop-blur-md shadow-xl cursor-pointer active:scale-95 group"
        title="Previous Construction Reel (Slide Left)"
        aria-label="Previous Slide"
      >
        <ChevronLeft className="w-6 h-6 group-hover:-translate-x-0.5 transition-transform" />
      </button>

      {/* 5. Right Arrow Slide Controller */}
      <button
        type="button"
        onClick={handleNext}
        className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 z-30 min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-slate-900/90 hover:bg-amber-500 hover:text-slate-950 text-slate-200 border border-slate-700/80 flex items-center justify-center transition-colors backdrop-blur-md shadow-xl cursor-pointer active:scale-95 group"
        title="Next Construction Reel (Slide Right)"
        aria-label="Next Slide"
      >
        <ChevronRight className="w-6 h-6 group-hover:translate-x-0.5 transition-transform" />
      </button>

      {/* 6. Active Reel Identification Badge (Top-Right) */}
      <div className="hidden md:flex absolute top-6 right-6 z-30 items-center gap-2.5 bg-slate-900/90 backdrop-blur-md border border-slate-800 text-slate-200 px-4 py-2 rounded-full text-xs shadow-xl">
        <span className="w-2.5 h-2.5 rounded-full bg-amber-400" aria-hidden="true" />
        <span className="font-mono text-[11px] font-bold tracking-wide text-amber-300">
          SLIDE {currentIndex + 1}/{slides.length}:
        </span>
        <span className="font-semibold text-slate-200 truncate max-w-xs">
          {currentSlide.title}
        </span>
      </div>

      {/* 7. Bottom Navigation Bar with GPU Progress Bar, Play/Pause, Video Opt-In & Mute Controls */}
      <div className="absolute bottom-6 right-4 sm:right-6 z-30 flex flex-wrap items-center gap-2 sm:gap-3 bg-slate-900/95 backdrop-blur-md border border-slate-800 text-slate-200 px-3.5 sm:px-4 py-1.5 rounded-full text-xs shadow-2xl">
        {/* Live Site Status Tag */}
        <div className="flex items-center gap-1.5 pr-2 border-r border-slate-800">
          <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
          <span className="font-mono text-[10px] font-bold tracking-wider text-slate-300 uppercase">
            REEL {currentIndex + 1}/{slides.length}
          </span>
        </div>

        {/* Opt-in Video Playback Toggle (avoids 24MB auto-download on initial load) */}
        {hasCurrentVideo && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setVideoRequested(prev => !prev);
            }}
            className={`min-h-[44px] px-2.5 rounded-full flex items-center gap-1.5 text-[11px] font-mono font-bold transition-colors cursor-pointer ${
              videoRequested
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'hover:bg-slate-800 text-slate-200'
            }`}
            aria-label={videoRequested ? 'Stop background reel video' : 'Play background reel video'}
            title={videoRequested ? 'Stop reel video' : 'Load & Play reel video'}
          >
            <Video className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">{videoRequested ? 'Video On' : 'Play Video'}</span>
          </button>
        )}

        {/* Video Reel Slides Dots / GPU Progress Bars */}
        <div className="flex items-center gap-0.5">
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => handleGoToSlide(i)}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer"
              title={`Jump to slide ${i + 1}`}
              aria-label={`Slide ${i + 1}`}
            >
              <span
                className={`relative block w-7 h-2 rounded-full overflow-hidden origin-center transform-gpu transition-[transform,background-color] duration-300 ${
                  i === currentIndex 
                    ? 'scale-x-100 bg-slate-800 ring-1 ring-amber-500/60' 
                    : 'scale-x-[0.3] bg-slate-600 hover:bg-slate-400'
                }`}
              >
                {i === currentIndex && (
                  <span
                    key={`${currentIndex}-${isPlaying ? 'play' : 'pause'}`}
                    className={`absolute inset-0 bg-amber-500 ${isPlaying ? 'animate-hero-progress' : 'scale-x-0'}`}
                  />
                )}
              </span>
            </button>
          ))}
        </div>

        {/* Play/Pause Auto-Slide Button */}
        <button
          type="button"
          onClick={togglePlay}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-slate-800 rounded-full transition-colors text-slate-300 hover:text-white cursor-pointer"
          title={isPlaying ? 'Pause Auto-Slide' : 'Resume Auto-Slide'}
          aria-label={isPlaying ? 'Pause auto-slide' : 'Resume auto-slide'}
        >
          {isPlaying ? <Pause className="w-4 h-4 text-amber-400" /> : <Play className="w-4 h-4 text-white" />}
        </button>

        {/* Audio Mute/Unmute Button */}
        {effectiveShowVideo && videoRequested && (
          <button
            type="button"
            onClick={toggleMute}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-slate-800 rounded-full transition-colors text-slate-300 hover:text-white cursor-pointer"
            title={isMuted ? 'Unmute Audio' : 'Mute Audio'}
            aria-label={isMuted ? 'Unmute video audio' : 'Mute video audio'}
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-slate-300" /> : <Volume2 className="w-4 h-4 text-amber-400" />}
          </button>
        )}
      </div>

      {/* 8. CMS Preview Tag if enabled */}
      {isPreview && (
        <div className="absolute top-4 left-4 z-40 bg-amber-500 text-slate-950 font-bold font-mono text-xs px-3 py-1.5 rounded-md shadow-lg flex items-center gap-1.5">
          <Eye className="w-3.5 h-3.5" /> CMS REAL-TIME PREVIEW MODE
        </div>
      )}

      {/* 9. Hero Content Projection */}
      <div className="relative z-20 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
        {children}
      </div>
    </div>
  );
}
