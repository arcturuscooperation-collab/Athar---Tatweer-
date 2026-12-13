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
      className="fixed bottom-3 inset-x-0 z-40 flex justify-center px-3.5 pointer-events-none"
    >
      <div className="pointer-events-auto w-full max-w-[402px] bottom-nav-glass rounded-full px-2 py-1.5 grid grid-cols-5 items-center gap-1">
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
              className={`relative flex flex-col items-center justify-center rounded-full py-2 px-1 transition-all duration-200 ${
                isActive
                  ? isSos
                    ? 'bg-[radial-gradient(circle_at_50%_36%,#D03028_0%,#9E1812_58%,#730C08_100%)] text-white shadow-[0_6px_18px_-3px_rgba(148,20,14,0.65),inset_0_1.5px_2px_rgba(255,212,206,0.45)] border border-[#F08880]/45'
                    : 'bg-[radial-gradient(circle_at_50%_36%,#FDF4D4_0%,#F3D27E_56%,#E3AC44_100%)] text-[#2E3219] shadow-[0_6px_18px_-3px_rgba(218,166,62,0.58),inset_0_1.5px_2px_rgba(255,255,255,0.92)] border border-white/85'
                  : isSos
                    ? 'sos-accent-text text-[#941A15] hover:bg-white/35'
                    : 'text-[#3D4026] hover:bg-white/35'
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon className={`w-[20px] h-[20px] ${isActive ? 'stroke-[2]' : 'stroke-[1.6]'}`} />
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
