import React from 'react';
import { Briefcase, Compass, MessageSquareHeart, ShieldPlus, Store } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getCopy } from '../i18n/translations';
import type { TabId } from '../types/athar';

export const BottomNav: React.FC = () => {
  const { lang, activeTab, setActiveTab, setSelectedPoi, setSelectedStore } = useApp();
  const copy = getCopy(lang);

  const items: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'trips', label: copy.tabs.trips, icon: Briefcase },
    { id: 'souq', label: copy.tabs.souq, icon: Store },
    { id: 'explore', label: copy.tabs.explore, icon: Compass },
    { id: 'guide', label: copy.tabs.guide, icon: MessageSquareHeart },
    { id: 'sos', label: copy.tabs.sos, icon: ShieldPlus },
  ];

  const handleSelect = (id: TabId) => {
    setSelectedPoi(null);
    setSelectedStore(null);
    setActiveTab(id);
  };

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-3 inset-x-0 z-40 flex justify-center px-3 pointer-events-none"
    >
      <div className="pointer-events-auto w-full max-w-[404px] bottom-nav-glass rounded-[30px] px-2 py-1.5 grid grid-cols-5 items-center gap-1">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const isSos = item.id === 'sos';

          return (
            <button
              key={item.id}
              id={`nav-tab-${item.id}`}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`relative flex flex-col items-center justify-center rounded-[22px] py-2 transition-all duration-200 ${
                isActive
                  ? isSos
                    ? 'bg-gradient-to-b from-[#C72B23] via-[#A11B15] to-[#7D110C] text-white shadow-[0_6px_18px_-4px_rgba(148,20,14,0.62)] border border-[#EE7A70]/45'
                    : 'bg-gradient-to-b from-[#FAE7B4] via-[#EFC972] to-[#DFA844] text-[#332714] shadow-[0_6px_18px_-4px_rgba(196,138,38,0.5)]'
                  : isSos
                    ? 'sos-accent-text text-[#941A15] hover:bg-white/40'
                    : 'text-[#4D412E] hover:bg-white/40'
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon className={`w-[20px] h-[20px] ${isActive ? 'stroke-[2.2]' : 'stroke-[1.75]'}`} />
              <span className={`text-[10.5px] mt-0.5 leading-tight ${isActive ? 'font-bold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
