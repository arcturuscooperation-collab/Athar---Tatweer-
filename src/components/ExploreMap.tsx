import React, { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import {
  Accessibility,
  Check,
  Copy,
  Crosshair,
  Droplets,
  ExternalLink,
  Fuel,
  HeartPulse,
  Info,
  Minus,
  Navigation,
  Plus,
  Shield,
  Star,
  Sun,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { googleMapsDirectionsUrl, haversineKm, TOWN_COORDS } from '../data/dataset';
import { getCopy } from '../i18n/translations';
import {
  CrowdPill,
  OpenStatusPill,
  PodPill,
  ProvenancePill,
  TIER_COLORS,
  UTILITY_COLORS,
  VehicleTierPill,
} from './Badges';
import type { DesertUtility, VehicleTier } from '../types/athar';

interface ExploreMapProps {
  heightClass?: string;
}

type SelectedPin =
  | { kind: 'poi'; slug: string }
  | { kind: 'utility'; data: DesertUtility };

function supportsWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

interface PinBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

// Highest slippy-tile zoom (9–14) at which the bounds fit inside the map card
function fallbackZoomForBounds(b: PinBounds, widthPx = 320, heightPx = 280): number {
  for (let z = 14; z > 9; z--) {
    const w = (lngToTileX(b.maxLng, z) - lngToTileX(b.minLng, z)) * 256;
    const h = (latToTileY(b.minLat, z) - latToTileY(b.maxLat, z)) * 256;
    if (w <= widthPx && h <= heightPx) return z;
  }
  return 9;
}

// Pin text for a tier: unsurveyed roads (0) show '?' rather than a tier number
function tierPinText(tier: VehicleTier): string {
  return tier === 0 ? '?' : `T${tier}`;
}

// Web Mercator projection helpers for pure-HTML slippy tile fallback when WebGL is disabled
function lngToTileX(lng: number, z: number): number {
  return ((lng + 180) / 360) * Math.pow(2, z);
}
function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, z);
}

function getSameOriginTileTemplate(): string {
  if (typeof window === 'undefined') return './map-tiles/{z}/{x}/{y}.jpg';
  return new URL('./map-tiles/{z}/{x}/{y}.jpg', window.location.href)
    .href.replace(/%7B/gi, '{')
    .replace(/%7D/gi, '}');
}

const ESRI_STREET_TILE_URLS = [
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
];

function buildRasterStyle(tiles: string[], attribution: string): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles,
        tileSize: 256,
        attribution,
      },
    },
    layers: [
      {
        id: 'sand-bg',
        type: 'background',
        paint: {
          'background-color': '#EBE0CA',
        },
      },
      {
        id: 'osm-tiles',
        type: 'raster',
        source: 'osm',
        minzoom: 0,
        maxzoom: 19,
        paint: {
          'raster-saturation': -0.1,
          'raster-brightness-min': 0.02,
          'raster-contrast': -0.02,
        },
      },
    ],
  };
}

export const ExploreMap: React.FC<ExploreMapProps> = ({ heightClass = 'h-[320px]' }) => {
  const {
    lang,
    town,
    podOnly,
    setPodOnly,
    setSelectedPoi,
    pois,
    utilities,
    weather,
    cyclePoiCrowdStatus,
  } = useApp();
  const copy = getCopy(lang);
  const center = TOWN_COORDS[town];

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);

  const [tierFilter, setTierFilter] = useState<VehicleTier | 'all'>('all');
  const [showUtilities, setShowUtilities] = useState(true);
  const [activePin, setActivePin] = useState<SelectedPin | null>(null);
  const [useHtmlFallback, setUseHtmlFallback] = useState(() => !supportsWebGL());
  const [fallbackZoom, setFallbackZoom] = useState(() => Math.round(center.zoom));
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStartRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const [copiedRoute, setCopiedRoute] = useState(false);

  const activePoi = useMemo(() => {
    if (!activePin || activePin.kind !== 'poi') return null;
    return pois.find((p) => p.slug === activePin.slug) || null;
  }, [activePin, pois]);

  const townPois = useMemo(() => {
    return pois.filter((p) => {
      if (p.town !== town) return false;
      if (podOnly && !p.step_free) return false;
      if (tierFilter !== 'all' && p.vehicle_tier !== tierFilter) return false;
      return true;
    });
  }, [pois, town, podOnly, tierFilter]);

  const townUtilities = useMemo(() => {
    if (!showUtilities) return [];
    return utilities.filter((u) => u.town === town);
  }, [utilities, town, showUtilities]);

  // Frame every pin of the current town (ignoring filters, so toggling a filter never moves the map).
  // Pins far outside the town's search radius are left out so one remote resort can't zoom out the whole town.
  const pinBounds = useMemo<PinBounds | null>(() => {
    const limitKm = Math.max(25, (center.searchRadiusM / 1000) * 2.5);
    const pts = [
      ...pois.filter((p) => p.town === town),
      ...utilities.filter((u) => u.town === town),
    ].filter(
      (p) =>
        Number.isFinite(p.lat) &&
        Number.isFinite(p.lng) &&
        haversineKm(center.lat, center.lng, p.lat, p.lng) <= limitKm
    );
    if (pts.length < 2) return null;
    return {
      minLat: Math.min(...pts.map((p) => p.lat)),
      maxLat: Math.max(...pts.map((p) => p.lat)),
      minLng: Math.min(...pts.map((p) => p.lng)),
      maxLng: Math.max(...pts.map((p) => p.lng)),
    };
  }, [pois, utilities, town, center.lat, center.lng, center.searchRadiusM]);

  const [mapReady, setMapReady] = useState(false);
  const fittedTownRef = useRef<string | null>(null);
  const [fallbackCenter, setFallbackCenter] = useState<{ lat: number; lng: number }>(() => ({
    lat: center.lat,
    lng: center.lng,
  }));

  const fitToPins = (animate: boolean) => {
    if (useHtmlFallback) {
      if (pinBounds) {
        setFallbackCenter({
          lat: (pinBounds.minLat + pinBounds.maxLat) / 2,
          lng: (pinBounds.minLng + pinBounds.maxLng) / 2,
        });
        setFallbackZoom(fallbackZoomForBounds(pinBounds));
      } else {
        setFallbackCenter({ lat: center.lat, lng: center.lng });
        setFallbackZoom(Math.max(9, Math.min(14, Math.round(center.zoom))));
      }
      return;
    }
    const map = mapRef.current;
    if (!map) return;
    if (pinBounds) {
      map.fitBounds(
        [
          [pinBounds.minLng, pinBounds.minLat],
          [pinBounds.maxLng, pinBounds.maxLat],
        ],
        { padding: { top: 56, bottom: 40, left: 36, right: 36 }, maxZoom: 14, duration: animate ? 650 : 0 }
      );
    } else {
      map.flyTo({ center: [center.lng, center.lat], zoom: center.zoom, duration: animate ? 650 : 0 });
    }
  };

  // Initialize MapLibre GL with same-origin cached/proxied UAE map tiles & smooth Carto/HTML failover
  useEffect(() => {
    if (useHtmlFallback || !containerRef.current || mapRef.current) return;

    let map: maplibregl.Map | null = null;
    let localErrors = 0;
    let switchedToCarto = false;
    let cartoErrors = 0;

    let loaded = false;
    let loadWatchdog: number | null = null;

    try {
      const localTemplate = getSameOriginTileTemplate();
      map = new maplibregl.Map({
        container: containerRef.current,
        style: buildRasterStyle([localTemplate], '© Esri · UAE Street Map'),
        center: [center.lng, center.lat],
        zoom: center.zoom,
        attributionControl: { compact: true },
      });

      map.once('load', () => {
        loaded = true;
        setMapReady(true);
        if (loadWatchdog) window.clearTimeout(loadWatchdog);
        map?.resize();
      });

      loadWatchdog = window.setTimeout(() => {
        if (!loaded) {
          setUseHtmlFallback(true);
        }
      }, 3500);

      map.on('error', (evt) => {
        const msg = String((evt as { error?: { message?: string } })?.error?.message || '');
        if (/webgl|context|worker/i.test(msg)) {
          setUseHtmlFallback(true);
          return;
        }
        if (!switchedToCarto) {
          localErrors += 1;
          if (localErrors >= 3 && map) {
            switchedToCarto = true;
            try {
              map.setStyle(buildRasterStyle(ESRI_STREET_TILE_URLS, '© Esri · UAE Street Map'));
            } catch {
              setUseHtmlFallback(true);
            }
          }
        } else {
          cartoErrors += 1;
          if (cartoErrors >= 4) {
            setUseHtmlFallback(true);
          }
        }
      });

      mapRef.current = map;
    } catch {
      setUseHtmlFallback(true);
      return;
    }

    const ro = new ResizeObserver(() => {
      mapRef.current?.resize();
    });
    if (containerRef.current) ro.observe(containerRef.current);

    return () => {
      if (loadWatchdog) window.clearTimeout(loadWatchdog);
      ro.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map?.remove();
      mapRef.current = null;
      setMapReady(false);
      fittedTownRef.current = null;
    };
  }, [useHtmlFallback]);

  // Fly to selected town when town changes
  useEffect(() => {
    setActivePin(null);
    setPanOffset({ x: 0, y: 0 });
    fittedTownRef.current = null;
    setFallbackCenter({ lat: center.lat, lng: center.lng });
    setFallbackZoom(Math.max(9, Math.min(14, Math.round(center.zoom))));
    // Pins for the new town may still be loading; the fit effect frames them once they arrive
    mapRef.current?.flyTo({
      center: [center.lng, center.lat],
      zoom: center.zoom,
      duration: 650,
    });
  }, [town, center.lat, center.lng, center.zoom]);

  // Declared after the town-change effect on purpose: that effect resets the view, then this one frames the pins.
  // Fit once per town, as soon as the map is ready and that town's pins have loaded
  useEffect(() => {
    if (fittedTownRef.current === town) return;
    if (!useHtmlFallback && !mapReady) return;
    if (!pinBounds) return;
    fittedTownRef.current = town;
    fitToPins(true);
  }, [town, pinBounds, mapReady, useHtmlFallback]);

  // Sync color-coded MapLibre DOM markers for Vehicle Tiers 1-4 and ADNOC / Tyre / SEHA utilities
  useEffect(() => {
    const map = mapRef.current;
    if (!map || useHtmlFallback) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    townPois.forEach((poi) => {
      const color = TIER_COLORS[poi.vehicle_tier].hex;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'group relative flex items-center justify-center cursor-pointer focus:outline-none';
      el.style.width = '30px';
      el.style.height = '30px';
      el.innerHTML = `
        <span style="
          display:flex;align-items:center;justify-content:center;
          width:26px;height:26px;border-radius:9999px;
          background:${color};color:#fff;font-weight:800;font-size:11px;
          border:2.5px solid #FCF8EF;
          box-shadow:0 4px 10px rgba(45,32,12,0.34);
          transition:transform 0.15s ease;
        ">${tierPinText(poi.vehicle_tier)}</span>
        ${
          poi.step_free
            ? `<span style="position:absolute;top:-2px;right:-2px;width:10px;height:10px;border-radius:9999px;background:#1D7A99;border:1.5px solid #fff;"></span>`
            : ''
        }
      `;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        setActivePin({ kind: 'poi', slug: poi.slug });
        map.easeTo({ center: [poi.lng, poi.lat], duration: 400 });
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([poi.lng, poi.lat])
        .addTo(map);
      // Set after construction: MapLibre replaces the element's aria-label with "Map marker"
      el.setAttribute('aria-label', `${lang === 'ar' ? poi.name_ar : poi.name_en} (${copy.tiers[poi.vehicle_tier]})`);
      markersRef.current.push(marker);
    });

    townUtilities.forEach((util) => {
      const meta = UTILITY_COLORS[util.utility_type] || { hex: '#1D5FD6', labelEn: 'Util' };
      const glyph =
        util.utility_type === 'ADNOC Fuel'
          ? '⛽'
          : util.utility_type === 'Tyre Inflation Bay'
            ? '🛞'
            : util.utility_type === 'SEHA Hospital'
              ? '✚'
              : util.utility_type === 'Civil Defence'
                ? '🚒'
                : '★';

      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'cursor-pointer focus:outline-none';
      el.style.width = '26px';
      el.style.height = '26px';
      el.innerHTML = `
        <span style="
          display:flex;align-items:center;justify-content:center;
          width:24px;height:24px;border-radius:8px;
          background:${meta.hex};color:#fff;font-weight:700;font-size:11px;
          border:2px solid #FCF8EF;
          box-shadow:0 4px 10px rgba(25,20,12,0.32);
        ">${glyph}</span>
      `;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        setActivePin({ kind: 'utility', data: util });
        map.easeTo({ center: [util.lng, util.lat], duration: 400 });
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([util.lng, util.lat])
        .addTo(map);
      // Set after construction: MapLibre replaces the element's aria-label with "Map marker"
      el.setAttribute('aria-label', `${lang === 'ar' ? util.name_ar : util.name_en}`);
      markersRef.current.push(marker);
    });
  }, [townPois, townUtilities, useHtmlFallback, lang]);

  const handleRecentre = () => {
    setActivePin(null);
    setPanOffset({ x: 0, y: 0 });
    fitToPins(true);
  };

  const handleZoom = (delta: number) => {
    if (useHtmlFallback) {
      setFallbackZoom((z) => Math.max(9, Math.min(14, z + delta)));
      return;
    }
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ zoom: map.getZoom() + delta, duration: 250 });
  };

  const handleCopyDirections = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // ignore clipboard errors
    }
    setCopiedRoute(true);
    window.setTimeout(() => setCopiedRoute(false), 2000);
  };

  // Precompute HTML slippy-tile 5x5 grid using SAME-ORIGIN real UAE tiles (never blocked by CSP!)
  const slippyFallback = useMemo(() => {
    if (!useHtmlFallback) return null;
    const z = fallbackZoom;
    const cx = lngToTileX(fallbackCenter.lng, z);
    const cy = latToTileY(fallbackCenter.lat, z);
    const baseTx = Math.floor(cx);
    const baseTy = Math.floor(cy);
    const tiles: { tx: number; ty: number; left: number; top: number; url: string }[] = [];

    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        const tx = baseTx + dx;
        const ty = baseTy + dy;
        const left = (tx - cx) * 256;
        const top = (ty - cy) * 256;
        const url = `./map-tiles/${z}/${tx}/${ty}.jpg`;
        tiles.push({ tx, ty, left, top, url });
      }
    }

    const project = (lat: number, lng: number) => ({
      dx: (lngToTileX(lng, z) - cx) * 256,
      dy: (latToTileY(lat, z) - cy) * 256,
    });

    return { tiles, project };
  }, [useHtmlFallback, fallbackZoom, fallbackCenter.lat, fallbackCenter.lng]);

  const activePinTarget = useMemo(() => {
    if (activePin?.kind === 'poi' && activePoi) {
      return { lat: activePoi.lat, lng: activePoi.lng };
    }
    if (activePin?.kind === 'utility') {
      return { lat: activePin.data.lat, lng: activePin.data.lng };
    }
    return null;
  }, [activePin, activePoi]);

  const activeRouteSvg = useMemo(() => {
    if (!slippyFallback || !activePinTarget) return null;
    const target = slippyFallback.project(activePinTarget.lat, activePinTarget.lng);
    return { x1: 0, y1: 0, x2: target.dx, y2: target.dy };
  }, [slippyFallback, activePinTarget]);

  return (
    <div className="space-y-2.5">
      {/* 1-tap PoD Accessibility filter + Vehicle Tiers 1-4 + Utilities filter strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
        <button
          id="map-pod-filter-toggle"
          type="button"
          onClick={() => setPodOnly((prev) => !prev)}
          className={`shrink-0 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-bold transition ${
            podOnly
              ? 'bg-[#1D6A87] text-white shadow-md border border-[#96D0E3]'
              : 'glass-tile text-[#2E4854]'
          }`}
        >
          <Accessibility className="w-3.5 h-3.5" />
          <span>{podOnly ? copy.explore.podFilterActive : copy.explore.podFilter}</span>
        </button>

        <button
          type="button"
          onClick={() => setTierFilter('all')}
          className={`shrink-0 rounded-full px-2.5 py-1.5 text-[11px] font-semibold transition ${
            tierFilter === 'all' ? 'gold-pill' : 'glass-tile text-[#4C3E2A]'
          }`}
        >
          {copy.explore.allTiers}
        </button>

        {([1, 2, 3, 4, 0] as VehicleTier[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTierFilter((prev) => (prev === t ? 'all' : t))}
            className={`shrink-0 flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold border transition ${
              tierFilter === t
                ? `${TIER_COLORS[t].bg} ${TIER_COLORS[t].text} ring-2 ring-[#E5B85B]/60`
                : 'glass-tile text-[#4C3E2A]'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${TIER_COLORS[t].dot}`} />
            <span>{t === 0 ? (lang === 'ar' ? 'غير ممسوح' : 'Not surveyed') : `T${t}`}</span>
          </button>
        ))}

        <button
          type="button"
          onClick={() => setShowUtilities((prev) => !prev)}
          className={`shrink-0 flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold transition ${
            showUtilities ? 'bg-[#2B4F8C] text-white border border-[#9EC0F7]' : 'glass-tile text-[#4C3E2A]'
          }`}
        >
          <Fuel className="w-3 h-3" />
          <span>{copy.explore.utilities}</span>
        </button>
      </div>

      {/* Rounded glass-framed Map container matching Page 7 */}
      <div
        className={`relative w-full ${heightClass} rounded-[26px] overflow-hidden border-[1.5px] border-white/80 shadow-glass bg-[#E9DEC8]`}
      >
        {!useHtmlFallback ? (
          <div ref={containerRef} className="w-full h-full" />
        ) : (
          /* Pure HTML/CSS Same-Origin UAE Street & Desert Map (works in every browser/iframe without WebGL!) */
          <div
            className="relative w-full h-full overflow-hidden bg-[#EAE0CC] touch-none cursor-grab active:cursor-grabbing select-none"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('button, a')) return;
              dragStartRef.current = { x: e.clientX, y: e.clientY, px: panOffset.x, py: panOffset.y };
            }}
            onPointerMove={(e) => {
              if (!dragStartRef.current) return;
              const dx = e.clientX - dragStartRef.current.x;
              const dy = e.clientY - dragStartRef.current.y;
              setPanOffset({
                x: Math.max(-220, Math.min(220, dragStartRef.current.px + dx)),
                y: Math.max(-220, Math.min(220, dragStartRef.current.py + dy)),
              });
            }}
            onPointerUp={() => {
              dragStartRef.current = null;
            }}
            onPointerLeave={() => {
              dragStartRef.current = null;
            }}
          >
            {/* Warm sand topographic backing behind tiles */}
            <div
              className="absolute inset-0 opacity-30"
              style={{
                backgroundImage:
                  'radial-gradient(#B59560 1px, transparent 1px), linear-gradient(135deg, #F3E9D4 0%, #E3D2B2 100%)',
                backgroundSize: '20px 20px, 100% 100%',
              }}
            />

            {/* Rendered 5x5 same-origin Carto Voyager UAE raster tiles */}
            <div
              className="absolute left-1/2 top-1/2"
              style={{ transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0)` }}
            >
              {slippyFallback?.tiles.map((tile) => (
                <img
                  key={`${fallbackZoom}-${tile.tx}-${tile.ty}`}
                  src={tile.url}
                  alt=""
                  draggable={false}
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (!img.dataset.esriFallback) {
                      img.dataset.esriFallback = '1';
                      img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${fallbackZoom}/${tile.ty}/${tile.tx}`;
                      return;
                    }
                    img.style.visibility = 'hidden';
                  }}
                  style={{
                    position: 'absolute',
                    left: `${tile.left}px`,
                    top: `${tile.top}px`,
                    width: '256px',
                    height: '256px',
                    maxWidth: 'none',
                    filter: 'saturate(0.88) contrast(0.97)',
                  }}
                />
              ))}

              {/* In-app Route Line when a pin is selected */}
              {activeRouteSvg && (
                <svg
                  className="pointer-events-none overflow-visible"
                  style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, zIndex: 9 }}
                >
                  <line
                    x1={activeRouteSvg.x1}
                    y1={activeRouteSvg.y1}
                    x2={activeRouteSvg.x2}
                    y2={activeRouteSvg.y2}
                    stroke="#2B1E0D"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeOpacity="0.35"
                  />
                  <line
                    x1={activeRouteSvg.x1}
                    y1={activeRouteSvg.y1}
                    x2={activeRouteSvg.x2}
                    y2={activeRouteSvg.y2}
                    stroke="#E2A434"
                    strokeWidth="3.5"
                    strokeDasharray="6 5"
                    strokeLinecap="round"
                  />
                </svg>
              )}

              {/* Town Center / Origin Marker */}
              <div
                style={{ position: 'absolute', left: '-7px', top: '-7px', zIndex: 9 }}
                className="w-3.5 h-3.5 rounded-full bg-[#1D5FD6] border-2 border-white shadow-md"
                title={center.label_en}
              />

              {/* Projected Color-Coded Vehicle Tier 1-4 Pins */}
              {townPois.map((poi) => {
                const pos = slippyFallback?.project(poi.lat, poi.lng);
                if (!pos || Math.abs(pos.dx) > 360 || Math.abs(pos.dy) > 360) return null;
                return (
                  <button
                    key={poi.slug}
                    type="button"
                    onClick={() => setActivePin({ kind: 'poi', slug: poi.slug })}
                    style={{
                      position: 'absolute',
                      left: `${pos.dx - 13}px`,
                      top: `${pos.dy - 13}px`,
                      background: TIER_COLORS[poi.vehicle_tier].hex,
                    }}
                    className="w-[26px] h-[26px] rounded-full text-white font-extrabold text-[11px] border-2 border-[#FCF8EF] shadow-md flex items-center justify-center z-10 hover:scale-110 transition"
                    aria-label={`${lang === 'ar' ? poi.name_ar : poi.name_en} (${copy.tiers[poi.vehicle_tier]})`}
                  >
                    {tierPinText(poi.vehicle_tier)}
                  </button>
                );
              })}

              {/* Projected Utility Pins (ADNOC / Tyre / SEHA) */}
              {townUtilities.map((util) => {
                const pos = slippyFallback?.project(util.lat, util.lng);
                if (!pos || Math.abs(pos.dx) > 360 || Math.abs(pos.dy) > 360) return null;
                const meta = UTILITY_COLORS[util.utility_type] || { hex: '#1D5FD6' };
                const glyph =
                  util.utility_type === 'ADNOC Fuel'
                    ? '⛽'
                    : util.utility_type === 'Tyre Inflation Bay'
                      ? '🛞'
                      : util.utility_type === 'SEHA Hospital'
                        ? '✚'
                        : '★';
                return (
                  <button
                    key={util.slug}
                    type="button"
                    onClick={() => setActivePin({ kind: 'utility', data: util })}
                    style={{
                      position: 'absolute',
                      left: `${pos.dx - 12}px`,
                      top: `${pos.dy - 12}px`,
                      background: meta.hex,
                    }}
                    className="w-[24px] h-[24px] rounded-lg text-white font-bold text-[10px] border-2 border-[#FCF8EF] shadow-md flex items-center justify-center z-10 hover:scale-110 transition"
                    aria-label={util.name_en}
                  >
                    {glyph}
                  </button>
                );
              })}
            </div>

            <div className="pointer-events-none absolute bottom-1.5 end-2 z-10 rounded-full bg-[#FCF8EF]/85 px-2 py-0.5 text-[9px] font-medium text-[#5C4B32]">
              © Esri · UAE Street Map
            </div>
          </div>
        )}

        {/* Subtle warm sand vignette edge */}
        <div className="pointer-events-none absolute inset-0 rounded-[26px] ring-1 ring-inset ring-white/55" />

        {/* Floating Weather Chip (Page 7 top-right) */}
        <div className="pointer-events-none absolute top-3 end-3 z-10 glass-panel rounded-[20px] px-3 py-2 text-[#352B1D] max-w-[168px]">
          <div className="flex items-center gap-2">
            <Sun className="w-6 h-6 text-[#DF9F28] shrink-0" />
            <div>
              <div className="text-lg font-bold leading-none">{weather.tempC}°</div>
              <div className="text-[10.5px] text-[#6A5A42] font-medium">
                {lang === 'ar' ? weather.condition_ar : weather.condition_en}
              </div>
            </div>
          </div>
          <div className="mt-1.5 pt-1 border-t border-[#3C2F1C]/10 flex items-center gap-2 text-[9.5px] font-semibold text-[#5A4B34]">
            <span className="inline-flex items-center gap-0.5">
              <Droplets className="w-2.5 h-2.5 text-[#8A7149]" />
              {weather.humidityPct}%
            </span>
            <span className="inline-flex items-center gap-0.5">
              <Wind className="w-2.5 h-2.5 text-[#8A7149]" />
              {weather.windKmh}
            </span>
            <span>UV {weather.uvIndex}</span>
          </div>
        </div>

        {/* Pin Counter Chip (top-start) */}
        <div className="pointer-events-none absolute top-3 start-3 z-10 glass-tile rounded-full px-2.5 py-1 text-[10.5px] font-bold text-[#3D311E]">
          {townPois.length} {lang === 'ar' ? 'معلم' : 'spots'} · {townUtilities.length}{' '}
          {lang === 'ar' ? 'خدمة' : 'utilities'}
        </div>

        {/* Compact Zoom +/- Controls (bottom-start) */}
        <div className="absolute bottom-9 start-3 z-10 flex flex-col gap-1">
          <button
            type="button"
            onClick={() => handleZoom(1)}
            className="glass-panel w-8 h-8 rounded-full flex items-center justify-center text-[#3C311F] active:scale-95"
            aria-label="Zoom in"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(-1)}
            className="glass-panel w-8 h-8 rounded-full flex items-center justify-center text-[#3C311F] active:scale-95"
            aria-label="Zoom out"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>

        {/* Floating Recentre Button (Page 7 bottom-right, clear of OSM attribution) */}
        <button
          id="map-recentre-btn"
          type="button"
          onClick={handleRecentre}
          className="absolute bottom-9 end-3 z-10 glass-panel rounded-full px-3.5 py-1.5 text-xs font-semibold text-[#3C311F] flex items-center gap-1.5 transition hover:brightness-[1.04] active:scale-95"
        >
          <Crosshair className="w-3.5 h-3.5 text-[#8E6524]" />
          <span>{copy.explore.recentre}</span>
        </button>

        {/* Active Pin Glass Card Drawer (bottom overlay with real Google photo & direct Google Maps Place link!) */}
        {activePin && (
          <div className="absolute bottom-3 inset-x-3 z-20 glass-panel rounded-[22px] p-3 animate-in fade-in">
            <button
              type="button"
              onClick={() => setActivePin(null)}
              className="absolute top-2.5 end-2.5 w-6 h-6 rounded-full bg-white/70 flex items-center justify-center text-[#5A4B34]"
              aria-label="Close pin details"
            >
              <X className="w-3.5 h-3.5" />
            </button>

            {activePin.kind === 'poi' && activePoi ? (
              <div className="pe-6">
                <div className="flex items-start gap-2.5">
                  <img
                    src={activePoi.image_url}
                    alt={lang === 'ar' ? activePoi.name_ar : activePoi.name_en}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-[14px] object-cover shrink-0 border border-white/80 shadow-sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1 mb-1">
                      <OpenStatusPill openNow={activePoi.open_now} lang={lang} />
                      <VehicleTierPill tier={activePoi.vehicle_tier} lang={lang} />
                      {activePoi.rating != null && (
                        <span className="inline-flex items-center gap-0.5 text-[10.5px] font-bold text-[#382C19]">
                          <Star className="w-3 h-3 fill-[#DF9F2C] text-[#DF9F2C]" />
                          {activePoi.rating.toFixed(1)}
                        </span>
                      )}
                      {activePoi.step_free && <PodPill lang={lang} />}
                    </div>
                    <h4 className="font-bold text-sm text-[#322718] truncate">
                      {lang === 'ar' ? activePoi.name_ar : activePoi.name_en}
                    </h4>
                    <p className="text-[11px] text-[#64553F] line-clamp-1 mt-0.5">
                      {lang === 'ar' ? activePoi.address_ar || activePoi.short_description_ar : activePoi.address_en || activePoi.short_description_en}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 mt-2">
                  <ProvenancePill badge={activePoi.provenance_badge} lang={lang} />
                  <CrowdPill
                    status={activePoi.crowd_status}
                    lang={lang}
                    onToggle={() => cyclePoiCrowdStatus(activePoi.slug)}
                  />
                </div>
                <div className="flex items-center gap-1.5 mt-2.5">
                  <a
                    href={googleMapsDirectionsUrl(activePoi.lat, activePoi.lng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="gold-pill flex-1 rounded-full py-2 px-3 text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>{copy.explore.getDirections}</span>
                    <ExternalLink className="w-3 h-3 opacity-70" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyDirections(googleMapsDirectionsUrl(activePoi.lat, activePoi.lng))}
                    className="glass-tile rounded-full py-2 px-2.5 text-xs font-semibold text-[#3C311F] flex items-center gap-1"
                    title={lang === 'ar' ? 'نسخ رابط خرائط Google' : 'Copy Google Maps route link'}
                    aria-label="Copy Google Maps link"
                  >
                    {copiedRoute ? <Check className="w-3.5 h-3.5 text-[#4A6421]" /> : <Copy className="w-3.5 h-3.5 text-[#9C6E27]" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPoi(activePoi)}
                    className="glass-tile rounded-full py-2 px-3 text-xs font-semibold text-[#3C311F] flex items-center gap-1"
                  >
                    <Info className="w-3.5 h-3.5 text-[#9C6E27]" />
                    <span>{lang === 'ar' ? 'التفاصيل' : 'Details'}</span>
                  </button>
                </div>
              </div>
            ) : activePin.kind === 'utility' ? (
              <div className="pe-6">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#274B87] mb-0.5">
                  {activePin.data.utility_type === 'ADNOC Fuel' && <Fuel className="w-3.5 h-3.5" />}
                  {activePin.data.utility_type === 'Tyre Inflation Bay' && <Wrench className="w-3.5 h-3.5" />}
                  {activePin.data.utility_type === 'SEHA Hospital' && (
                    <HeartPulse className="w-3.5 h-3.5 text-[#C62828]" />
                  )}
                  {(activePin.data.utility_type === 'Police Station' ||
                    activePin.data.utility_type === 'Civil Defence') && <Shield className="w-3.5 h-3.5" />}
                  <span>
                    {lang === 'ar' ? activePin.data.utility_type_ar : activePin.data.utility_type}
                  </span>
                  {activePin.data.open_24h && (
                    <span className="rounded-full bg-[#EDF3E4] text-[#3B5220] px-2 py-0.5 text-[10px]">
                      24/7
                    </span>
                  )}
                </div>
                <h4 className="font-bold text-sm text-[#322718]">
                  {lang === 'ar' ? activePin.data.name_ar : activePin.data.name_en}
                </h4>
                <p className="text-[11px] text-[#64553F] mt-0.5">
                  {lang === 'ar' ? activePin.data.address_ar : activePin.data.address_en} ·{' '}
                  {haversineKm(center.lat, center.lng, activePin.data.lat, activePin.data.lng).toFixed(1)} km
                </p>
                <div className="flex items-center gap-1.5 mt-2.5">
                  <a
                    href={googleMapsDirectionsUrl(activePin.data.lat, activePin.data.lng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="gold-pill flex-1 rounded-full py-2 px-3 text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>{copy.explore.getDirections}</span>
                    <ExternalLink className="w-3 h-3 opacity-70" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyDirections(googleMapsDirectionsUrl(activePin.data.lat, activePin.data.lng))}
                    className="glass-tile rounded-full py-2 px-2.5 text-xs font-semibold text-[#3C311F] flex items-center"
                    aria-label="Copy Google Maps link"
                  >
                    {copiedRoute ? <Check className="w-3.5 h-3.5 text-[#4A6421]" /> : <Copy className="w-3.5 h-3.5 text-[#9C6E27]" />}
                  </button>
                  <a
                    href={`tel:${activePin.data.phone_number}`}
                    className="glass-tile rounded-full py-2 px-3 text-xs font-semibold text-[#3C311F]"
                  >
                    {lang === 'ar' ? 'اتصال' : 'Call'}
                  </a>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Compact color-coded legend strip */}
      <div className="glass-tile rounded-2xl px-3 py-2 flex flex-wrap items-center justify-between gap-y-1.5 gap-x-2 text-[10.5px] font-medium text-[#5B4C35]">
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#2E7D32]" />
          {lang === 'ar' ? 'T1 صالون' : 'T1 Sedan'}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#D48A18]" />
          {lang === 'ar' ? 'T2 كروس أوفر' : 'T2 Graded'}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#D35400]" />
          {lang === 'ar' ? 'T3 دفع رباعي' : 'T3 4×4'}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#B71C1C]" />
          {lang === 'ar' ? 'T4 قافلة' : 'T4 Convoy'}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#8A857C]" />
          {lang === 'ar' ? '؟ طريق غير ممسوح' : '? Road not surveyed'}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#1D5FD6]" />
          {lang === 'ar' ? 'أدنوك/إطارات/مستشفى' : 'ADNOC/Tyre/Hospital'}
        </span>
      </div>
    </div>
  );
};
