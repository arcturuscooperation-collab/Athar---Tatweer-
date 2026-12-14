import React from 'react';
import { Accessibility, AlertTriangle, Car, CheckCircle2, Fence, MessageCircle } from 'lucide-react';
import { getCopy } from '../i18n/translations';
import { isFreshFetch, savedDateLabel } from '../lib/freshness';
import type { CrowdStatus, Language, ProvenanceBadge, VehicleTier } from '../types/athar';

export const TIER_COLORS: Record<VehicleTier, { bg: string; dot: string; text: string; hex: string }> = {
  // 0 = road access not surveyed yet: neutral grey, never green
  0: { bg: 'bg-[#ECEAE6]/90 border-[#BDB8AF]', dot: 'bg-[#8A857C]', text: 'text-[#4A463F]', hex: '#8A857C' },
  1: { bg: 'bg-[#E3F1E5]/90 border-[#9AC7A1]', dot: 'bg-[#2E7D32]', text: 'text-[#1F5623]', hex: '#2E7D32' },
  2: { bg: 'bg-[#FBF0D9]/90 border-[#E2BA67]', dot: 'bg-[#C88616]', text: 'text-[#7A4F07]', hex: '#D48A18' },
  3: { bg: 'bg-[#FDE6D8]/90 border-[#E59866]', dot: 'bg-[#D35400]', text: 'text-[#873600]', hex: '#D35400' },
  4: { bg: 'bg-[#FBDCD9]/90 border-[#DE7B73]', dot: 'bg-[#B71C1C]', text: 'text-[#7F1D1D]', hex: '#B71C1C' },
};

export const UTILITY_COLORS: Record<string, { hex: string; labelEn: string; labelAr: string }> = {
  'ADNOC Fuel': { hex: '#1D5FD6', labelEn: 'ADNOC', labelAr: 'أدنوك' },
  'Tyre Inflation Bay': { hex: '#6D4C41', labelEn: 'Tyre Air', labelAr: 'هواء الإطارات' },
  'SEHA Hospital': { hex: '#D32F2F', labelEn: 'Hospital / Clinic', labelAr: 'مستشفى / عيادة' },
  'Civil Defence': { hex: '#E65100', labelEn: 'Civil Def.', labelAr: 'الدفاع المدني' },
  'Police Station': { hex: '#1E3A8A', labelEn: 'Police', labelAr: 'الشرطة' },
};

export const ProvenancePill: React.FC<{ badge: ProvenanceBadge; lang: Language }> = ({ badge, lang }) => {
  const copy = getCopy(lang);
  if (badge === 'Verified') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#EDF3E4]/95 border border-[#C3D2A5] px-2 py-0.5 text-[10.5px] font-semibold text-[#3C5022]">
        <CheckCircle2 className="w-3 h-3 text-[#55702D]" />
        {copy.badges.Verified}
      </span>
    );
  }
  if (badge === 'Private Farm Boundary') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#FBF0D9]/95 border border-[#E2C27A] px-2 py-0.5 text-[10.5px] font-semibold text-[#7A5212]">
        <Fence className="w-3 h-3 text-[#B67B1D]" />
        {copy.badges['Private Farm Boundary']}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#F7E7DF]/95 border border-[#DFB29F] px-2 py-0.5 text-[10.5px] font-semibold text-[#8A3B22]">
      <AlertTriangle className="w-3 h-3 text-[#C25432]" />
      {copy.badges.Unconfirmed}
    </span>
  );
};

export const CrowdPill: React.FC<{
  status: CrowdStatus;
  lang: Language;
  onToggle?: (e: React.MouseEvent) => void;
}> = ({ status, lang, onToggle }) => {
  const copy = getCopy(lang);
  const styles: Record<CrowdStatus, { wrap: string; dot: string }> = {
    Unknown: { wrap: 'bg-[#ECEAE6]/90 border-[#CFCAC2] text-[#5A554D]', dot: 'bg-[#A39E95]' },
    Quiet: { wrap: 'bg-[#EFF4E7]/90 border-[#C8D6B2] text-[#3B4E20]', dot: 'bg-[#6F8F3D]' },
    Moderate: { wrap: 'bg-[#FAF0DB]/90 border-[#E5C98B] text-[#7D5514]', dot: 'bg-[#D69628]' },
    Busy: { wrap: 'bg-[#F9E3DD]/90 border-[#E2ABA0] text-[#8E3522]', dot: 'bg-[#C44D34]' },
  };
  const s = styles[status];
  if (onToggle) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggle(e);
        }}
        title={lang === 'ar' ? 'اضغط لتحديث حالة الازدحام' : 'Tap to update live crowd status'}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition active:scale-95 hover:brightness-95 cursor-pointer ${s.wrap}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
        <span>{copy.badges[status]}</span>
      </button>
    );
  }
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${s.wrap}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {copy.badges[status]}
    </span>
  );
};

export const VehicleTierPill: React.FC<{ tier: VehicleTier; lang: Language }> = ({ tier, lang }) => {
  const copy = getCopy(lang);
  const c = TIER_COLORS[tier];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${c.bg} ${c.text}`}>
      <Car className="w-3 h-3" />
      {copy.tiers[tier]}
    </span>
  );
};

export const PodPill: React.FC<{ lang: Language }> = ({ lang }) => (
  <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F1F5]/95 border border-[#A5CBD9] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D546B]">
    <Accessibility className="w-3 h-3" />
    {lang === 'ar' ? 'مهيأ لأصحاب الهمم' : 'PoD Step-free'}
  </span>
);

export const DataSourcePill: React.FC<{
  source?: 'google_places' | 'serpapi_google_maps' | 'osm' | 'supabase' | 'fallback';
  lang: Language;
  /** When this record was fetched from Google. Without a recent timestamp it is labelled as saved, not live. */
  fetchedAt?: string | null;
  /** Data from the snapshot built into the app is always shown as saved. */
  bundled?: boolean;
}> = ({ source, lang, fetchedAt, bundled }) => {
  if ((source === 'google_places' || source === 'serpapi_google_maps') && (bundled || !isFreshFetch(fetchedAt))) {
    const date = savedDateLabel(fetchedAt, lang);
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#F3EEE4]/95 border border-[#CFC3AA] px-2 py-0.5 text-[10px] font-bold text-[#5E513C]">
        <span className="w-1.5 h-1.5 rounded-full bg-[#A3967D]" />
        {lang === 'ar'
          ? `Google · محفوظ${date ? ` ${date}` : ''}`
          : `Google · saved${date ? ` ${date}` : ''}`}
      </span>
    );
  }
  if (source === 'google_places' || source === 'serpapi_google_maps') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F2EC]/95 border border-[#9CCAB3] px-2 py-0.5 text-[10px] font-bold text-[#1D593A]">
        <span className="w-1.5 h-1.5 rounded-full bg-[#2A8A56]" />
        {lang === 'ar' ? 'مباشر · Google' : 'Live · Google'}
      </span>
    );
  }
  if (source === 'osm') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F1F6]/95 border border-[#A8C8DA] px-2 py-0.5 text-[10px] font-semibold text-[#1F4E66]">
        <span className="w-1.5 h-1.5 rounded-full bg-[#2E7BA1]" />
        {lang === 'ar' ? 'مباشر · OSM' : 'Live · OSM'}
      </span>
    );
  }
  if (source === 'fallback') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#F5EFE2]/95 border border-[#D8C9AA] px-2 py-0.5 text-[10px] font-semibold text-[#6B5B44]">
        {lang === 'ar' ? 'مرجع محلي' : 'Reference'}
      </span>
    );
  }
  return null;
};

export const OpenStatusPill: React.FC<{ openNow?: boolean | null; lang: Language }> = ({
  openNow,
  lang,
}) => {
  if (openNow !== true && openNow !== false) return null;
  return openNow ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#4A6421]/95 text-white px-2 py-0.5 text-[10px] font-bold shadow-sm">
      <span className="w-1.5 h-1.5 rounded-full bg-[#D9F99D]" />
      {lang === 'ar' ? 'مفتوح الآن' : 'Open now'}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#7A221B]/95 text-white px-2 py-0.5 text-[10px] font-bold shadow-sm">
      <span className="w-1.5 h-1.5 rounded-full bg-[#FCA5A5]" />
      {lang === 'ar' ? 'مغلق الآن' : 'Closed'}
    </span>
  );
};

/** Marks places reachable on WhatsApp (a curated WhatsApp number or a UAE mobile). */
export const WhatsAppPill: React.FC<{ lang: Language }> = ({ lang }) => (
  <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F2DF]/95 border border-[#A9CF95] px-2 py-0.5 text-[10px] font-bold text-[#2F5A1E]">
    <MessageCircle className="w-3 h-3" aria-hidden="true" />
    {lang === 'ar' ? 'واتساب' : 'WhatsApp'}
  </span>
);
