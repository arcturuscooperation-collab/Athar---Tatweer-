import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageCircle,
  Palmtree,
  Phone,
  Search,
  Shirt,
  Sparkles,
  Star,
  UtensilsCrossed,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { googleMapsDirectionsUrl, whatsappUrl } from '../data/dataset';
import { compareWhatsAppFirst, whatsappNumberFor } from '../lib/whatsapp';
import { IMAGES } from '../data/images';
import { getCopy } from '../i18n/translations';
import {
  dispatchWhatsAppMessage,
  getWhatsAppApiMode,
  isWhatsAppCloudApiLive,
  type WhatsAppDispatchResult,
} from '../services/whatsappApiService';
import { AtharBrandHeader, AtharDuneMark } from '../components/AtharBrandHeader';
import { CrowdPill, DataSourcePill, OpenStatusPill, ProvenancePill } from '../components/Badges';
import type { SouqStore } from '../types/athar';
import { activateProps } from '../lib/activate';

const CATEGORIES: { id: string; en: string; ar: string }[] = [
  { id: 'All', en: 'All', ar: 'الكل' },
  { id: 'Crafts', en: 'Crafts', ar: 'حرف يدوية' },
  { id: 'Dates and Sweets', en: 'Dates and Sweets', ar: 'تمور وحلويات' },
  { id: 'Perfume', en: 'Perfume', ar: 'عطور وعود' },
  { id: 'Clothing', en: 'Clothing', ar: 'ملابس تراثية' },
  { id: 'Food', en: 'Food', ar: 'مأكولات' },
];

function CategoryGlyph({ cat }: { cat: SouqStore['category'] }) {
  switch (cat) {
    case 'Crafts':
      return <Palmtree className="w-4 h-4 text-[#66542B] shrink-0" />;
    case 'Dates and Sweets':
      return <Sparkles className="w-4 h-4 text-[#7A5B22] shrink-0" />;
    case 'Perfume':
      return <Sparkles className="w-4 h-4 text-[#8A6127] shrink-0" />;
    case 'Clothing':
      return <Shirt className="w-4 h-4 text-[#6B5434] shrink-0" />;
    default:
      return <UtensilsCrossed className="w-4 h-4 text-[#735428] shrink-0" />;
  }
}

export const SouqView: React.FC = () => {
  const {
    lang,
    isRtl,
    town,
    selectedStore,
    setSelectedStore,
    isSaved,
    toggleSaveStore,
    setSavedDrawerOpen,
    stores: allStores,
    souqItems,
    cycleStoreCrowdStatus,
  } = useApp();
  const copy = getCopy(lang);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [visibleCount, setVisibleCount] = useState(12);
  const [selectedItemSlugs, setSelectedItemSlugs] = useState<string[]>([]);
  const [orderNote, setOrderNote] = useState('');
  const [waSending, setWaSending] = useState(false);
  const [waResult, setWaResult] = useState<WhatsAppDispatchResult | null>(null);

  const stores = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Show current town stores first, then other UAE town stores so Souq is always rich
    return [...allStores]
      .sort(
        (a, b) =>
          (a.town === town ? -1 : 1) - (b.town === town ? -1 : 1) ||
          // Within a town, shops you can message on WhatsApp come first
          compareWhatsAppFirst(a, b)
      )
      .filter((s) => {
        if (category !== 'All' && s.category !== category) return false;
        if (!q) return true;
        return (
          s.name_en.toLowerCase().includes(q) ||
          s.name_ar.includes(q) ||
          s.description_en.toLowerCase().includes(q) ||
          s.category.toLowerCase().includes(q)
        );
      });
  }, [allStores, town, category, query]);

  const displayedStores = useMemo(
    () => (query.trim() ? stores : stores.slice(0, visibleCount)),
    [stores, query, visibleCount]
  );

  // =========================================================================
  // STORE DETAIL SCREEN (Page 15 — Menu + WhatsApp Cloud API Order Dispatch)
  // =========================================================================
  if (selectedStore) {
    const storeItems = souqItems.filter((i) => i.store_slug === selectedStore.slug);
    const saved = isSaved(`store:${selectedStore.slug}`);

    const toggleItem = (slug: string) => {
      setSelectedItemSlugs((prev) =>
        prev.includes(slug) ? prev.filter((x) => x !== slug) : [...prev, slug]
      );
      setWaResult(null);
    };

    const chosenItems = storeItems.filter((i) => selectedItemSlugs.includes(i.slug));
    const totalAed = chosenItems.reduce((sum, i) => sum + i.price_aed, 0);

    const noteLine = orderNote.trim()
      ? lang === 'ar'
        ? `\nملاحظة العميل: ${orderNote.trim()}`
        : `\nCustomer note: ${orderNote.trim()}`
      : '';

    const orderMessage =
      chosenItems.length > 0
        ? lang === 'ar'
          ? `مرحباً ${selectedStore.name_ar}، أود طلب التالي عبر تطبيق أثر:\n${chosenItems
              .map((i) => `• ${i.name_ar} (${i.price_aed} د.إ)`)
              .join('\n')}\nالمجموع التقديري: ${totalAed} د.إ${noteLine}`
          : `Hello ${selectedStore.name_en}, I found you on Athar and would like to order:\n${chosenItems
              .map((i) => `• ${i.name_en} (AED ${i.price_aed})`)
              .join('\n')}\nEstimated total: AED ${totalAed}${noteLine}`
        : `${lang === 'ar' ? selectedStore.whatsapp_prefill_ar : selectedStore.whatsapp_prefill_en}${noteLine}`;

    // WhatsApp only for a curated WhatsApp number or a UAE mobile; landline-only stores get a Call button
    const contactPhone =
      selectedStore.whatsapp_number || whatsappNumberFor({ phone_number: selectedStore.phone_number }) || '';

    const handleSendOrderViaApi = async () => {
      if (!contactPhone) return;
      setWaSending(true);
      const res = await dispatchWhatsAppMessage({
        recipientPhone: contactPhone,
        bodyText: orderMessage,
        context: 'souq_order',
        recipientLabel: selectedStore.name_en,
      });
      setWaSending(false);
      setWaResult(res);
    };

    const apiLive = isWhatsAppCloudApiLive();
    const apiMode = getWhatsAppApiMode();

    return (
      <div className="pb-28">
        {/* Top Storefront Hero matching Page 15 */}
        <div className="relative h-64">
          <img
            src={selectedStore.image_url}
            alt={lang === 'ar' ? selectedStore.name_ar : selectedStore.name_en}
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.src = IMAGES.crafts;
            }}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-[#EFE3CE]" />

          {/* Top Bar overlay: Back, Athar crest, Bookmark (cleared below phone status bar) */}
          <div className="absolute top-[max(2.5rem,calc(env(safe-area-inset-top)+1.25rem))] inset-x-4 flex items-center justify-between">
            <button
              id="souq-detail-back"
              type="button"
              onClick={() => {
                setSelectedStore(null);
                setSelectedItemSlugs([]);
              }}
              className="w-10 h-10 rounded-full bg-[#FCF8EF]/85 backdrop-blur-md border border-white/80 flex items-center justify-center text-[#352B1D] shadow-sm active:scale-95"
              aria-label="Back to Souq"
            >
              <ArrowLeft className={`w-5 h-5 ${isRtl ? 'rotate-180' : ''}`} />
            </button>

            <div className="flex flex-col items-center">
              <AtharDuneMark className="w-11 h-4" />
              <span className="text-[12px] tracking-[0.34em] ps-[0.34em] text-[#352A18] font-medium">
                {copy.brand}
              </span>
            </div>

            <button
              id="souq-detail-save"
              type="button"
              onClick={() => toggleSaveStore(selectedStore)}
              className="w-10 h-10 rounded-full bg-[#FCF8EF]/85 backdrop-blur-md border border-white/80 flex items-center justify-center shadow-sm active:scale-95"
              aria-label="Save store"
            >
              <Bookmark
                className={`w-4 h-4 ${
                  saved ? 'fill-[#D4972F] text-[#D4972F]' : 'text-[#352B1D]'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Overlapping Frosted Glass Store Header Card (Page 15) */}
        <div className="px-4 -mt-12 relative z-10 space-y-4">
          <div className="glass-panel rounded-[26px] p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h1 className="text-[24px] font-bold text-[#312615] leading-tight">
                  {lang === 'ar' ? selectedStore.name_ar : selectedStore.name_en}
                </h1>
                <p className="text-xs text-[#64553F] mt-1">
                  {lang === 'ar' ? selectedStore.description_ar : selectedStore.description_en}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 mt-3">
              <DataSourcePill source={selectedStore.data_source} lang={lang} fetchedAt={selectedStore.fetched_at} bundled={selectedStore.from_bundled_snapshot} />
              <OpenStatusPill openNow={selectedStore.open_now} lang={lang} />
              {selectedStore.rating != null && (
                <span className="glass-tile rounded-full px-3 py-1 text-xs font-bold text-[#3A2E1B] inline-flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 fill-[#DF9F2C] text-[#DF9F2C]" />
                  {selectedStore.rating.toFixed(1)}
                  {selectedStore.review_count > 0 && (
                    <span className="font-normal text-[#6C5D45]">({selectedStore.review_count})</span>
                  )}
                </span>
              )}
              <span className="glass-tile rounded-full px-3 py-1 text-xs font-semibold text-[#3C5022]">
                {lang === 'ar' ? selectedStore.hours_ar : selectedStore.hours}
              </span>
              <CrowdPill
                status={selectedStore.crowd_status}
                lang={lang}
                onToggle={() => cycleStoreCrowdStatus(selectedStore.slug)}
              />
              <ProvenancePill badge={selectedStore.provenance_badge} lang={lang} />
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#5E6D35]">
              <span>{copy.souq.zeroCommission}</span>
              <a
                href={googleMapsDirectionsUrl(selectedStore.lat, selectedStore.lng)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#8E6524] underline underline-offset-2 shrink-0"
              >
                <span>Google Maps</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            {selectedStore.photos && selectedStore.photos.length > 1 && (
              <div className="flex gap-2 overflow-x-auto no-scrollbar mt-3 pt-2 border-t border-[#5B4728]/10">
                {selectedStore.photos.map((ph, idx) => (
                  <a
                    key={`${ph.url}-${idx}`}
                    href={ph.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 w-20 h-16 rounded-[12px] overflow-hidden border border-white/75 shadow-sm"
                  >
                    <img
                      src={ph.url}
                      alt={`${selectedStore.name_en} photo ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Menu 2x2 Grid matching Page 15 (only shown when real/verified items exist) */}
          {storeItems.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2.5 px-0.5">
                <h2 className="text-[20px] font-bold text-[#312615]">{copy.souq.menu}</h2>
                <span className="text-[11px] text-[#6B5C45]">
                  {chosenItems.length > 0
                    ? `${chosenItems.length} ${copy.souq.selectedItems} · AED ${totalAed}`
                    : copy.souq.tapToSelect}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {storeItems.map((item) => {
                  const isSelected = selectedItemSlugs.includes(item.slug);
                  const itemWaText =
                    lang === 'ar' ? item.whatsapp_order_text_ar : item.whatsapp_order_text_en;
                  return (
                    <div
                      key={item.slug}
                      {...activateProps(() => toggleItem(item.slug))}
                      aria-pressed={isSelected}
                      className={`text-start rounded-[22px] overflow-hidden cursor-pointer transition active:scale-[0.98] ${
                        isSelected ? 'glass-card-highlight ring-2 ring-[#D69B34]/60' : 'glass-panel'
                      }`}
                    >
                      <div className="relative h-28">
                        <img
                          src={item.image_url}
                          alt={lang === 'ar' ? item.name_ar : item.name_en}
                          onError={(e) => {
                            e.currentTarget.src = IMAGES.crafts;
                          }}
                          className="w-full h-full object-cover"
                        />
                        {isSelected && (
                          <span className="absolute top-2 end-2 w-6 h-6 rounded-full bg-[#687939] text-white flex items-center justify-center shadow">
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          </span>
                        )}
                        {contactPhone && (
                          <a
                            href={whatsappUrl(contactPhone, itemWaText)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            title={lang === 'ar' ? 'اطلب هذا الصنف عبر واتساب' : 'Quick-order this item on WhatsApp'}
                            className="absolute bottom-2 end-2 w-7 h-7 rounded-full bg-[#687939]/95 text-white flex items-center justify-center shadow border border-white/70 hover:brightness-110"
                            aria-label={`Order ${item.name_en} on WhatsApp`}
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                      <div className="p-2.5">
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="min-w-0">
                            <h3 className="font-bold text-[12.5px] text-[#312615] leading-snug line-clamp-1">
                              {lang === 'ar' ? item.name_ar : item.name_en}
                            </h3>
                            <p className="text-[10.5px] text-[#6B5C45] line-clamp-1 mt-0.5">
                              {lang === 'ar' ? item.description_ar : item.description_en}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-[#F5DBA0] border border-[#E5BF68] px-2 py-0.5 text-[10.5px] font-extrabold text-[#3E2E11]">
                            AED {item.price_aed}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Meta WhatsApp Cloud API Order Dispatch Card + Direct WhatsApp Handoff (Page 15) */}
          <div className="glass-panel rounded-[24px] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[#3C5022] inline-flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    apiLive ? 'bg-[#4E8A35]' : 'bg-[#C9922F]'
                  }`}
                />
                <span>
                  {apiMode === 'edge_function'
                    ? lang === 'ar'
                      ? 'WhatsApp Cloud API (خادم آمن)'
                      : 'WhatsApp Cloud API · Edge Proxy'
                    : apiMode === 'cloud_api_direct'
                      ? lang === 'ar'
                        ? 'Meta WhatsApp Cloud API مباشر'
                        : 'Meta WhatsApp Cloud API Direct'
                      : lang === 'ar'
                        ? 'WhatsApp Cloud API · ربط مباشر جاهز'
                        : 'WhatsApp Cloud API · Direct Handoff'}
                </span>
              </span>
              {contactPhone && (
                <span className="text-[10px] font-semibold text-[#6E5F48]" dir="ltr">
                  {contactPhone}
                </span>
              )}
            </div>

            {contactPhone ? (
              <>
                <input
                  id="souq-order-note"
                  type="text"
                  value={orderNote}
                  onChange={(e) => setOrderNote(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'أضف ملاحظة للبائع أو وقت الاستلام (اختياري)...'
                      : 'Add pickup time or note for the merchant (optional)...'
                  }
                  className="w-full glass-tile rounded-full px-3.5 py-2 text-xs text-[#352B1D] placeholder:text-[#86765C] focus:outline-none"
                />

                <div className="glass-tile rounded-full p-1">
                  <button
                    id="souq-whatsapp-order-btn"
                    type="button"
                    disabled={waSending}
                    onClick={() => void handleSendOrderViaApi()}
                    className="whatsapp-olive-pill w-full rounded-full py-3.5 px-5 text-[14.5px] font-bold flex items-center justify-center gap-2.5 disabled:opacity-70"
                  >
                    {waSending ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <MessageCircle className="w-5 h-5" />
                    )}
                    <span>
                      {apiLive
                        ? lang === 'ar'
                          ? 'أرسل الطلب عبر WhatsApp API'
                          : 'Send Order via WhatsApp API'
                        : copy.souq.chatWhatsappOrder}
                      {chosenItems.length > 0 ? ` · AED ${totalAed}` : ''}
                    </span>
                  </button>
                </div>

                {waResult && (
                  <div
                    id="souq-whatsapp-result"
                    className="rounded-[18px] glass-tile p-3 space-y-2 athar-fade-up"
                  >
                    <div className="flex items-start gap-2 text-[11.5px] font-semibold text-[#3C5022]">
                      <CheckCircle2 className="w-4 h-4 text-[#4E8A35] shrink-0 mt-0.5" />
                      <span className="leading-snug">
                        {lang === 'ar' ? waResult.statusNote_ar : waResult.statusNote_en}
                      </span>
                    </div>
                    {!waResult.ok && (
                      <a
                        id="souq-whatsapp-direct-link"
                        href={waResult.fallbackUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gold-pill w-full rounded-full py-2 px-4 text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'ar'
                            ? 'افتح الطلب الجاهز في واتساب الآن'
                            : 'Open Pre-Filled Order in WhatsApp'}
                        </span>
                        <ExternalLink className="w-3 h-3 opacity-70" />
                      </a>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
              {selectedStore.phone_number && (
                <a
                  href={`tel:${selectedStore.phone_number}`}
                  className="whatsapp-olive-pill w-full rounded-full py-3 px-4 text-xs font-bold flex items-center justify-center gap-2"
                >
                  <Phone className="w-4 h-4" />
                  <span dir="ltr">
                    {lang === 'ar' ? 'اتصل بالمتجر (لا يوجد واتساب)' : 'Call the shop (no WhatsApp)'} · {selectedStore.phone_number}
                  </span>
                </a>
              )}
              <a
                href={selectedStore.google_maps_url || googleMapsDirectionsUrl(selectedStore.lat, selectedStore.lng)}
                target="_blank"
                rel="noopener noreferrer"
                className="gold-pill w-full rounded-full py-3 px-4 text-xs font-bold flex items-center justify-center gap-2"
              >
                <span>
                  {lang === 'ar'
                    ? 'عرض الرقم والصور على خرائط Google'
                    : 'View Contact & Photos on Google Maps'}
                </span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STORE DIRECTORY SCREEN (Page 14 — Suggested Stores)
  // =========================================================================
  return (
    <div className="pb-28">
      <AtharBrandHeader subtitleMode="tagline" />

      <div className="px-4 space-y-3.5">
        {/* Search + Saved Star button matching Page 14 */}
        <div className="flex items-center gap-2">
          <div className="flex-1 glass-tile rounded-full px-3.5 py-2.5 flex items-center gap-2.5">
            <Search className="w-4 h-4 text-[#7B694D]" />
            <input
              id="souq-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={copy.souq.searchPlaceholder}
              className="w-full bg-transparent text-[13px] text-[#352B1D] placeholder:text-[#86765C] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setSavedDrawerOpen(true)}
            className="glass-tile w-10 h-10 rounded-full flex items-center justify-center text-[#5A4B34] shrink-0 active:scale-95"
            aria-label="Open saved stores"
          >
            <Star className="w-4 h-4" />
          </button>
        </div>

        {/* Heading + Category Pills matching Page 14 */}
        <div>
          <h1 className="text-[22px] font-bold text-[#312615]">{copy.souq.suggestedStores}</h1>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mt-2.5 pb-0.5">
            {CATEGORIES.map((c) => {
              const active = category === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCategory(c.id);
                    setVisibleCount(12);
                  }}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    active ? 'gold-pill font-bold' : 'glass-tile text-[#4D3F2A]'
                  }`}
                >
                  {lang === 'ar' ? c.ar : c.en}
                </button>
              );
            })}
          </div>
        </div>

        {/* Store Cards matching Page 14 — fixed thumbnail dimensions for zero layout shift or flicker */}
        <div className="space-y-3">
          {displayedStores.map((store) => (
            <div
              key={store.slug}
              {...activateProps(() => {
                setSelectedStore(store);
                setSelectedItemSlugs([]);
              })}
              className="glass-panel rounded-[24px] p-3 flex items-center gap-3 cursor-pointer transition-transform active:scale-[0.99]"
            >
              <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                <div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <CategoryGlyph cat={store.category} />
                    <h2 className="font-bold text-[15px] text-[#312615] leading-snug truncate">
                      {lang === 'ar' ? store.name_ar : store.name_en}
                    </h2>
                  </div>
                  <p className="text-[11.5px] text-[#5F503A] line-clamp-2 mt-1 leading-snug">
                    {lang === 'ar' ? store.description_ar : store.description_en}
                  </p>
                </div>

                <div className="space-y-1">
                  {store.phone_number && (
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#4F422D] truncate">
                      <Phone className="w-3.5 h-3.5 text-[#7A6B46] shrink-0" />
                      <span dir="ltr" className="truncate">{store.phone_number}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <DataSourcePill source={store.data_source} lang={lang} fetchedAt={store.fetched_at} bundled={store.from_bundled_snapshot} />
                    {store.rating != null && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#382C19] whitespace-nowrap">
                        <Star className="w-3 h-3 fill-[#DF9F2C] text-[#DF9F2C]" />
                        {store.rating.toFixed(1)}
                        {store.review_count > 0 && (
                          <span className="font-normal text-[#6C5D45]">({store.review_count})</span>
                        )}
                      </span>
                    )}
                    <CrowdPill
                      status={store.crowd_status}
                      lang={lang}
                      onToggle={() => cycleStoreCrowdStatus(store.slug)}
                    />
                  </div>
                </div>
              </div>

              <div className="w-[108px] h-[108px] rounded-[18px] overflow-hidden shrink-0 border border-white/75 shadow-sm relative bg-[#E6DAC2]">
                <img
                  src={store.image_url}
                  alt={lang === 'ar' ? store.name_ar : store.name_en}
                  loading="lazy"
                  onError={(e) => {
                    e.currentTarget.src = IMAGES.crafts;
                  }}
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-1.5 start-1.5 max-w-[96px] truncate rounded-full bg-black/55 text-white text-[9.5px] font-semibold px-2 py-0.5">
                  {lang === 'ar' ? store.town_ar : store.town}
                </span>
              </div>
            </div>
          ))}

          {!query.trim() && displayedStores.length < stores.length && (
            <button
              id="souq-load-more"
              type="button"
              onClick={() => setVisibleCount((prev) => prev + 12)}
              className="glass-panel w-full rounded-full py-2.5 px-4 text-xs font-bold text-[#3B2E1A] flex items-center justify-center gap-1.5 active:scale-95"
            >
              <span>
                {lang === 'ar'
                  ? `عرض المزيد من متاجر السوق (${stores.length - displayedStores.length} متجر)`
                  : `Show more UAE Souq stores (${stores.length - displayedStores.length} more)`}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
