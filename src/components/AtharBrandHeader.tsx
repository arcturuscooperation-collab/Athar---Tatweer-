import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, ChevronDown, Globe, MapPin, Moon, Sun } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TOWN_COORDS, UAE_TOWNS } from '../data/dataset';
import { getCopy } from '../i18n/translations';

interface AtharBrandHeaderProps {
  compact?: boolean;
  subtitleMode?: 'tagline' | 'motto';
  showTownPicker?: boolean;
  /** Larger crest on a soft sand glow, for use over a photo (Explore hero). */
  onPhoto?: boolean;
}

export const AtharDuneMark: React.FC<{ className?: string }> = ({ className = 'w-28 h-9' }) => (
  <svg viewBox="0 0 180 46" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="athar-dune-main" x1="10" y1="36" x2="168" y2="30" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#D7A74E" />
        <stop offset="46%" stopColor="#B8832C" />
        <stop offset="76%" stopColor="#D4A147" />
        <stop offset="100%" stopColor="#C18D35" />
      </linearGradient>
      <linearGradient id="athar-dune-sub" x1="56" y1="38" x2="170" y2="36" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#C79642" stopOpacity="0.55" />
        <stop offset="48%" stopColor="#AE7B29" stopOpacity="0.95" />
        <stop offset="100%" stopColor="#CCA04E" stopOpacity="0.6" />
      </linearGradient>
    </defs>
    {/* Primary sculpted golden dune crest tapering to fine calligraphic tips (exact PDF logo) */}
    <path
      d="M8 38 C38 30, 62 7, 86 7 C110 7, 134 29, 172 37 C138 32, 110 13.5, 86 13.5 C63 13.5, 40 31.5, 8 38 Z"
      fill="url(#athar-dune-main)"
    />
    {/* Secondary nested right-offset dune ridge tapering cleanly underneath */}
    <path
      d="M54 39 C78 33, 94 20.5, 112 20.5 C128 20.5, 144 31, 170 37.5 C144 33.5, 127 24.5, 112 24.5 C95 24.5, 79 34, 54 39 Z"
      fill="url(#athar-dune-sub)"
    />
  </svg>
);

export const AtharBrandHeader: React.FC<AtharBrandHeaderProps> = ({
  compact = false,
  subtitleMode = 'motto',
  showTownPicker = true,
  onPhoto = false,
}) => {
  const { lang, toggleLang, isDark, toggleTheme, town, setTown, savedItems, setSavedDrawerOpen } = useApp();
  const copy = getCopy(lang);
  const [townOpen, setTownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  // Close town dropdown when clicking/tapping anywhere outside or pressing Escape
  useEffect(() => {
    if (!townOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setTownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTownOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [townOpen]);

  const currentMeta = TOWN_COORDS[town];
  const currentTownLabel = lang === 'ar' ? currentMeta.label_ar : currentMeta.label_en;

  return (
    <header className="relative z-30 px-4 pt-[max(2.75rem,calc(env(safe-area-inset-top)+1.5rem))] pb-2.5">
      {/* Top utility row lowered cleanly below phone status bar / Dynamic Island */}
      <div className="flex items-center justify-between gap-2 mb-2">
        {showTownPicker ? (
          <div ref={dropdownRef} className="relative">
            <button
              id="town-selector-btn"
              type="button"
              onClick={() => setTownOpen((o) => !o)}
              aria-expanded={townOpen}
              className="glass-tile flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-[#3C3120] transition active:scale-95"
              aria-label="Select UAE town or emirate"
            >
              <MapPin className="w-3.5 h-3.5 text-[#9C6E27]" />
              <span>{currentTownLabel}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#7A684C] transition-transform duration-150 ${
                  townOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            {townOpen && (
              <div
                id="town-dropdown-menu"
                className="absolute start-0 mt-1.5 w-48 max-h-72 overflow-y-auto no-scrollbar glass-panel rounded-2xl p-1.5 z-50 shadow-xl"
              >
                {UAE_TOWNS.map((t) => (
                  <button
                    key={t.id}
                    id={`town-option-${t.id.toLowerCase().replace(/\s+/g, '-')}`}
                    type="button"
                    onClick={() => {
                      setTown(t.id);
                      setTownOpen(false);
                    }}
                    className={`w-full flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition ${
                      town === t.id
                        ? 'gold-pill text-[#352A18]'
                        : 'text-[#4B3E2A] hover:bg-white/45'
                    }`}
                  >
                    <span>{lang === 'ar' ? t.label_ar : t.label_en}</span>
                    {town === t.id && <span className="w-1.5 h-1.5 rounded-full bg-[#495428]" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="w-16" />
        )}

        <div className="flex items-center gap-1.5">
          <button
            id="theme-toggle-btn"
            type="button"
            onClick={toggleTheme}
            className="glass-tile flex items-center justify-center w-9 h-9 rounded-full text-[#443724] transition hover:bg-white/70 active:scale-95"
            aria-label={isDark ? 'Switch to light sand mode' : 'Switch to dark desert dusk mode'}
            aria-pressed={isDark}
          >
            {isDark ? (
              <Sun className="w-4 h-4 text-[#EBC066] stroke-[2]" />
            ) : (
              <Moon className="w-4 h-4 text-[#7D5E26] stroke-[1.9]" />
            )}
          </button>

          <button
            id="lang-toggle-btn"
            type="button"
            onClick={toggleLang}
            className="glass-tile flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-bold text-[#443724] transition hover:bg-white/70 active:scale-95"
            aria-label="Toggle English or Arabic"
          >
            <Globe className="w-3.5 h-3.5 text-[#9C6E27]" />
            <span>{lang === 'en' ? 'عربي' : 'EN'}</span>
          </button>

          <button
            id="open-saved-drawer-btn"
            type="button"
            onClick={() => setSavedDrawerOpen(true)}
            className="relative glass-tile flex items-center justify-center w-9 h-9 rounded-full text-[#443724] transition hover:bg-white/70 active:scale-95"
            aria-label="Open Your Saved"
          >
            <Bookmark className="w-4 h-4 stroke-[1.9]" />
            {savedItems.length > 0 && (
              <span className="absolute -top-0.5 -end-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#C98E2E] text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
                {savedItems.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Centered Athar Crest + Wordmark matching exact PDF typography & olive-charcoal tone */}
      <div
        className={`flex flex-col items-center text-center ${compact ? '-mt-0.5' : 'mt-1'} ${
          onPhoto ? 'athar-crest-halo mx-auto px-10 pt-3 pb-3.5' : ''
        }`}
      >
        <AtharDuneMark className={compact ? 'w-20 h-6' : onPhoto ? 'w-40 h-[3.25rem]' : 'w-28 h-9'} />
        <div
          className={`text-[#363A1F] leading-none mt-1 ${
            lang === 'ar'
              ? compact
                ? 'text-2xl font-bold tracking-normal'
                : onPhoto
                  ? 'text-[38px] font-bold tracking-normal'
                  : 'text-[28px] font-bold tracking-normal'
              : compact
                ? 'text-[23px] font-normal tracking-[0.36em] ps-[0.36em]'
                : onPhoto
                  ? 'text-[36px] font-normal tracking-[0.4em] ps-[0.4em]'
                  : 'text-[28px] font-normal tracking-[0.4em] ps-[0.4em]'
          }`}
        >
          {copy.brand}
        </div>
        {!compact && (
          <p className={`mt-1.5 font-medium text-[#66604A] ${onPhoto ? 'text-[12.5px]' : 'text-[11.5px]'}`}>
            {subtitleMode === 'tagline' ? copy.tagline : copy.motto}
          </p>
        )}
      </div>
    </header>
  );
};
