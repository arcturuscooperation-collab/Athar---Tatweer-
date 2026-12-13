import React, { useState } from 'react';
import {
  Bookmark,
  Heart,
  MapPin,
  MessageCircle,
  Navigation,
  RotateCcw,
  ShoppingBag,
  Utensils,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { googleMapsDirectionsUrl, whatsappUrl } from '../data/dataset';
import { resolveImage } from '../data/images';
import { getCopy } from '../i18n/translations';
import { AtharDuneMark } from './AtharBrandHeader';
import type { SavedItem } from '../types/athar';

export const SavedDrawer: React.FC = () => {
  const {
    lang,
    savedDrawerOpen,
    setSavedDrawerOpen,
    savedItems,
    removeSavedItem,
    clearAllSavedItems,
    setSelectedPoi,
    setSelectedStore,
    setActiveTab,
    pois,
    stores,
  } = useApp();
  const copy = getCopy(lang);
  const [tab, setTab] = useState<'store' | 'place' | 'restaurant'>('store');

  if (!savedDrawerOpen) return null;

  const filtered = savedItems.filter((item) => item.kind === tab);

  const openSavedItem = (item: SavedItem) => {
    if (item.kind === 'store') {
      const st = stores.find((s) => s.slug === item.slug);
      if (st) {
        setSelectedStore(st);
        setActiveTab('souq');
        setSavedDrawerOpen(false);
      }
      return;
    }
    const poi = pois.find((p) => p.slug === item.slug);
    if (poi) {
      setSelectedPoi(poi);
      setSavedDrawerOpen(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-center bg-[#2A2013]/45 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={copy.saved.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) setSavedDrawerOpen(false);
      }}
    >
      <div className="relative w-full max-w-[430px] h-dvh overflow-y-auto no-scrollbar athar-shell-bg shadow-2xl border-x border-white/75 flex flex-col">
        {/* Top Athar brand header + close button matching Page 20 with safe-area top clearance */}
        <div className="relative px-4 pt-[max(2.75rem,calc(env(safe-area-inset-top)+1.5rem))] pb-2 flex flex-col items-center">
          <button
            id="saved-drawer-close"
            type="button"
            onClick={() => setSavedDrawerOpen(false)}
            className="absolute top-[max(2.75rem,calc(env(safe-area-inset-top)+1.5rem))] end-4 glass-tile w-9 h-9 rounded-full flex items-center justify-center text-[#3D311E] active:scale-95"
            aria-label="Close Your Saved"
          >
            <X className="w-4 h-4" />
          </button>

          <AtharDuneMark className="w-14 h-5" />
          <div className="text-[19px] tracking-[0.34em] ps-[0.34em] text-[#3B3120] mt-0.5">
            {copy.brand}
          </div>
          <p className="text-[11px] text-[#6B5D47] mt-0.5">{copy.tagline}</p>
        </div>

        <div className="px-4 pt-2 pb-10 space-y-4 flex-1">
          {/* Bookmark Icon + Title + 1-tap Reset button matching Page 20 */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="glass-tile w-12 h-12 rounded-[16px] flex items-center justify-center text-[#4C3E2A] shrink-0">
                <Bookmark className="w-5 h-5 stroke-[1.8]" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[26px] font-extrabold text-[#312615] leading-tight">
                  {copy.saved.title}
                </h2>
                <p className="text-xs text-[#6B5B44] mt-0.5">{copy.saved.subtitle}</p>
              </div>
            </div>

            {savedItems.length > 0 && (
              <button
                id="saved-drawer-reset"
                type="button"
                onClick={clearAllSavedItems}
                className="glass-tile rounded-full px-3 py-1.5 text-[11px] font-bold text-[#8E3C1D] hover:brightness-[1.04] inline-flex items-center gap-1 shrink-0 active:scale-95"
                aria-label="Reset all saved items"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{lang === 'ar' ? 'إعادة ضبط' : 'Reset'}</span>
              </button>
            )}
          </div>

          {/* 3-tab segmented pill bar: Stores | Places | Restaurants (Page 20) */}
          <div className="glass-panel rounded-full p-1 grid grid-cols-3 gap-0.5">
            {[
              { id: 'store' as const, label: copy.saved.stores, icon: ShoppingBag },
              { id: 'place' as const, label: copy.saved.places, icon: MapPin },
              { id: 'restaurant' as const, label: copy.saved.restaurants, icon: Utensils },
            ].map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              const count = savedItems.filter((i) => i.kind === t.id).length;
              return (
                <button
                  key={t.id}
                  id={`saved-tab-${t.id}`}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`rounded-full py-2 px-1.5 text-[11px] font-bold flex items-center justify-center gap-1 whitespace-nowrap transition ${
                    active ? 'gold-pill' : 'text-[#52432D]'
                  }`}
                >
                  <Icon className="w-3 h-3 shrink-0" />
                  <span>{t.label}</span>
                  <span className="text-[10px] opacity-75">({count})</span>
                </button>
              );
            })}
          </div>

          {/* Saved Item Cards matching Page 20 */}
          {filtered.length === 0 ? (
            <div className="glass-panel rounded-[26px] p-8 text-center text-xs text-[#6B5B44] leading-relaxed">
              {copy.saved.empty}
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((item) => {
                const title = lang === 'ar' ? item.title_ar : item.title_en;
                const loc = lang === 'ar' ? item.location_ar : item.location_en;
                const sub = lang === 'ar' ? item.subtitle_ar : item.subtitle_en;
                return (
                  <div
                    key={item.id}
                    className="glass-panel rounded-[24px] p-3 flex items-stretch gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => openSavedItem(item)}
                      className="w-[104px] h-[108px] rounded-[18px] overflow-hidden shrink-0 border border-white/80 shadow-sm"
                    >
                      <img
                        src={resolveImage(item.image_url)}
                        alt={title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>

                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => openSavedItem(item)}
                            className="font-bold text-[15px] text-[#312615] text-start leading-snug line-clamp-1"
                          >
                            {title}
                          </button>
                          <Heart className="w-4 h-4 fill-[#DDA238] text-[#DDA238] shrink-0 mt-0.5" />
                        </div>
                        <div className="flex items-center gap-1 text-[11px] text-[#6E5F47] mt-0.5">
                          <MapPin className="w-3 h-3 text-[#8E6524] shrink-0" />
                          <span className="truncate">{loc}</span>
                        </div>
                        <p className="text-[11px] text-[#5B4D38] line-clamp-2 mt-1 leading-snug">
                          {sub}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 mt-2">
                        {item.whatsapp_number ? (
                          <a
                            href={whatsappUrl(
                              item.whatsapp_number,
                              lang === 'ar'
                                ? `مرحباً ${item.title_ar}، تواصلت معكم عبر تطبيق أثر.`
                                : `Hello ${item.title_en}, reaching out via Athar.`
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="gold-pill flex-1 rounded-full py-1.5 px-2.5 text-[11.5px] font-bold inline-flex items-center justify-center gap-1"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>{copy.saved.whatsapp}</span>
                          </a>
                        ) : item.lat != null && item.lng != null ? (
                          <a
                            href={googleMapsDirectionsUrl(item.lat, item.lng)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="gold-pill flex-1 rounded-full py-1.5 px-2.5 text-[11.5px] font-bold inline-flex items-center justify-center gap-1"
                          >
                            <Navigation className="w-3.5 h-3.5" />
                            <span>{copy.saved.directions}</span>
                          </a>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => removeSavedItem(item.id)}
                          className="glass-tile rounded-full py-1.5 px-3 text-[11.5px] font-semibold text-[#4E402B] hover:brightness-95 active:scale-95"
                        >
                          {copy.saved.remove}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
