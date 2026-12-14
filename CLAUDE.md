# CLAUDE.md — Athar | أثر

Guidance for Claude (and any other contributor) working in this repository. These rules describe how the codebase already works; follow them unless the user explicitly says otherwise. When a rule here conflicts with a direct user instruction, the user wins — but say so.

---

## 1. What this project is

Athar is a **bilingual (English / Arabic), mobile-first PWA** for visitors to UAE towns, built for the Tatweer Hackathon, Track 2: Community. Five tabs: **Explore, Souq, Guide, Trips, SOS**. Nine towns are supported (`Town` type in `src/types/athar.ts`); Liwa is the launch town.

Core promises the code must keep:
- **Works with no backend configured.** Every feature degrades to seed/snapshot data when Supabase or an API key is missing.
- **Works offline / on weak signal**, especially SOS.
- **Every user-facing string exists in both English and Arabic**, and the layout is correct in RTL.
- **Trust is visible**: places carry a provenance badge (`Verified` / `Private Farm Boundary` / `Unconfirmed`); never present unverified data as verified.
- **Zero-commission commerce**: Souq orders go straight to sellers over WhatsApp.

## 2. Stack

| Layer | Choice |
|---|---|
| Build | Vite 6, TypeScript ~5.6 (strict), React 18 |
| Styling | Tailwind CSS 3 + custom classes in `src/index.css` |
| Icons | `lucide-react` only |
| Maps | `maplibre-gl` (Google data is used for places, not for map tiles) |
| Backend | Supabase (Postgres + RLS + Edge Functions in Deno) |
| External data | Google Places (New), SerpAPI (optional), OpenStreetMap / Nominatim, Wikimedia, weather API, Meta WhatsApp Cloud API v21.0 |

Do **not** add new runtime dependencies (state libraries, routers, UI kits, date libraries, i18n libraries, CSS-in-JS) without the user's approval. The app deliberately has only five runtime dependencies.

## 3. Commands

```bash
npm ci                   # install
npm run dev              # dev server on http://127.0.0.1:8080
npm run build            # tsc -b && vite build  — MUST pass before you call work done
npm run preview          # serve the production build on :8080
npm run snapshot:google  # refresh the bundled Google Places snapshot (keyless)
npm run sync:google      # upsert towns into Supabase google_places_cache (needs server keys)
npm run audit:places     # check every bundled place: coordinates, photos, Arabic names, duplicates
```

- There is **no test runner and no linter** configured. `npm run build` (which runs the strict type-check) is the verification gate. Run it after every change and fix all errors.
- The existing "chunks larger than 500 kB" warning is known (MapLibre and the Places snapshot). Don't let a change make it worse; don't silence it by raising `chunkSizeWarningLimit`.
- Don't add a test framework, ESLint or Prettier unless asked. If asked, propose the setup first.

## 4. Repository layout

```
src/
  App.tsx               App shell, error boundary, tab switch (no router)
  main.tsx              Entry; service-worker registration logic
  context/AppContext.tsx  Single global store (useApp())
  views/                One file per tab: ExploreView, SouqView, GuideView, TripsView, SosView
  components/           Shared UI (BottomNav, Badges, ExploreMap, PlaceDetailModal, SavedDrawer, AtharBrandHeader)
  services/             All network / external I/O
  data/                 Seed data, fallbacks, bundled snapshot, image map
  i18n/translations.ts  UI_COPY { en, ar } + getCopy(lang)
  hooks/                Reusable hooks (useVoiceInput)
  lib/supabase.ts       The one Supabase client
  types/athar.ts        Shared domain types
public/                 sw.js, manifest, icons, fallback images
supabase/               setup.sql, google_places_backend.sql, functions/{places-proxy, whatsapp-send}
scripts/                Node CLI scripts for Google Places snapshot/sync
```

Put new code where its kind already lives. A new tab-level screen is a view; anything reused by two or more views is a component; anything that calls `fetch`, Supabase, or a browser API with I/O belongs in `services/` (or `hooks/` if it's a React hook).

## 5. TypeScript rules

- `strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch` are on. Never weaken `tsconfig*.json`.
- **No `any`.** Use `unknown` and narrow, or define a proper type.
- **No `@ts-ignore` / `@ts-expect-error`**, and no non-null `!` except where existing code already does it for DOM roots.
- Shared domain types (`Poi`, `Town`, `PlaceMetadata`, `SouqStore`, `TransitRoute`, `Language`, `TabId`, …) live in `src/types/athar.ts`. Add new shared types there; keep component-local prop types (`interface FooProps`) in the component file.
- Prefer string-literal unions (like `Town`, `CrowdStatus`, `VehicleTier`) over enums. Adding a member to a union means updating every switch/record that uses it.
- Use `import type { … }` for type-only imports.
- Database column names stay `snake_case` in types (`name_en`, `place_slug`, `vehicle_tier`) to match Supabase rows. Don't rename them to camelCase.

## 6. React conventions

- Function components only, written as **named exports**: `export const Foo: React.FC<FooProps> = (…) => { … }`. No default exports for components. (The only class component is `AppErrorBoundary` in `App.tsx`.)
- File name = component name, PascalCase, `.tsx`.
- Global state goes through **`AppContext`** and is read with `useApp()`. Don't introduce another context, Redux, Zustand, etc. Component-local UI state stays in `useState` in the component.
- Navigation is state-driven (`activeTab`, `exploreView`, `selectedPoiSlug` in context). There is **no router**; don't add one.
- Wrap callbacks and derived values passed through context in `useCallback` / `useMemo`, as `AppContext` already does.
- Clean up every effect that subscribes, sets a timer, or starts a request (return a cleanup; abort fetches with `AbortController`).
- `AppContext.tsx` is already large (~700 lines). Before adding to it, check whether the logic belongs in a service or a hook instead; keep the context as wiring, not business logic.
- Keep the app rendering inside `<StrictMode>`; code must tolerate double-invoked effects in development.

## 7. Internationalisation and RTL (non-negotiable)

- **Every visible string ships in both languages.**
  - Static UI copy goes in `src/i18n/translations.ts` under **both** `UI_COPY.en` and `UI_COPY.ar`, with identical key structure. Read it with `const t = getCopy(lang)`.
  - Data that comes from the database uses paired fields: `name_en` / `name_ar`, `desc_en` / `desc_ar`, `slot_en` / `slot_ar`, etc. New data fields that users read must come as `_en` / `_ar` pairs.
  - Inline `lang === 'ar' ? … : …` is acceptable only for short data-driven values; new UI labels belong in `translations.ts`.
- Arabic must be real, natural Modern Standard Arabic as used in the UAE — never left as English, never machine-garbled, never a placeholder. If unsure of a translation, say so to the user rather than guessing silently.
- `AppContext` sets `<html lang>` and `<html dir>` from `lang`. Don't set `dir` on random containers to fake RTL.
- Use **logical** Tailwind utilities so layouts mirror automatically: `ms-*`/`me-*`, `ps-*`/`pe-*`, `start-*`/`end-*`, `text-start`/`text-end`, `rtl:` variants where needed. Avoid `ml-*`, `mr-*`, `left-*`, `right-*`, `text-left`, `text-right` for anything that should flip.
- Directional icons (arrows, chevrons) must flip in RTL (`rtl:rotate-180` or pick the icon by direction).
- Phone numbers, coordinates, prices, times and URLs are wrapped in `dir="ltr"` (see `SosView`, `SouqView`) and use `tabular-nums` where digits should align.
- Locale-specific APIs use `ar-AE` / `en-US` (as in `useVoiceInput`). Times are UAE time (GST, UTC+4) — use the helpers in `weatherService.ts` rather than raw `toLocaleTimeString`.
- Fonts: Plus Jakarta Sans / Cormorant Garamond for Latin, IBM Plex Sans Arabic for Arabic (configured in `tailwind.config.js`). Don't add fonts.

## 8. Styling and design

- Tailwind first. Reuse the theme tokens in `tailwind.config.js`: `sand-*`, `olive-*`, `gold-*`, `sos-*`, shadows `glass`, `glass-sm`, `gold-pill`, `sos-orb`, fonts `sans`, `display`, `arabic`.
- Reuse the existing component classes from `src/index.css` (`glass-panel`, `glass-tile`, `gold-pill`, `athar-shell-bg`, …) instead of re-creating the look inline.
- **Dark mode** is driven by the `dark` class on `<html>` and styled through `html.dark …` overrides in `src/index.css` (Tailwind's `darkMode` is not configured). Any new surface, text colour or class must have a matching `html.dark` rule and be checked for contrast in both themes.
- The app frame is mobile-first: `max-w-[430px]`, `min-h-dvh`. Design for ~360–430 px wide first; it must not overflow horizontally. Respect safe-area insets near the bottom nav.
- Tap targets ≥ 44×44 px. Keep visible `:focus-visible` outlines (defined globally); don't remove them.
- Every interactive element is a real `<button type="button">` or `<a>`, never a clickable `<div>`. Icon-only buttons need a bilingual `aria-label`.
- Images: use `src/assets/images/*.webp` through `src/data/images.ts`; give every `<img>` meaningful `alt` text (bilingual where it's content) and `loading="lazy"` below the fold. Large new images must be WebP.
- Avoid one-off hex colours. Existing code has many arbitrary values (`text-[#6E5F48]`); don't add more when a theme token or existing class fits.
- Icons come only from `lucide-react`.

## 9. Data, services and resilience

- **All external I/O lives in `src/services/`.** Views and components call service functions; they never call `fetch` or `supabase.from(...)` directly.
- Use the single client from `src/lib/supabase.ts`. It can be `null` — always check `supabase` / `isSupabaseConfigured` before using it.
- Follow the established fallback chain: **live source → local cache → bundled seed/snapshot** (`fetchAtharLiveData` → `getCachedBundle()` → `getSeedBundle()`; Google → Supabase cache → `googlePlacesSnapshot.json`; weather → `getFallbackWeather`). A new data source must have a fallback and must never throw into the UI.
- Check `navigator.onLine` before network calls where the existing code does, and fail fast when offline.
- Every `fetch` to a third party gets a timeout via `AbortController` (pattern in `googlePlacesService.ts` / `wikimediaPhotosService.ts`).
- Catch errors at the service boundary and return a typed fallback. Empty `catch {}` is only acceptable around `localStorage` access (which can throw in private mode) — elsewhere, at minimum degrade gracefully and keep a comment explaining why.
- Tag data with its origin using `PoiDataSource` (`google_places`, `serpapi_google_maps`, `osm`, `supabase`, `fallback`) and show it with `DataSourcePill` where relevant.
- **Provenance**: anything not confirmed by a trusted source is `Unconfirmed`. Never upgrade a badge to `Verified` in code just to make the UI look complete.
- **Vehicle tiers** (`VehicleTier` 0–4) are safety information about whether a sedan can reach a place. **0 means "road not surveyed"** and is the default for anything without curated metadata; it shows as a grey "?" pin. Never default unknown roads to Tier 1, and never treat 0 as sedan-safe (check `tier >= 1 && tier <= 2`, not `tier <= 2`).
- Unknown crowd level is `'Unknown'` ("No crowd report"), not `'Quiet'`. Unknown provenance is `'Unconfirmed'`, never `'Verified'`.
- `localStorage` keys are defined as constants in `AppContext.tsx` and versioned (`athar_saved_items_v3`-style). Changing a stored shape means bumping the version and cleaning up the old key, as the existing migration does. Always wrap `localStorage` in `try/catch`.
- `src/data/googlePlacesSnapshot.json` is generated — refresh it with `npm run snapshot:google`, don't hand-edit it. Run `npm run audit:places` afterwards.
- Fix wrong Google data in **`src/data/placeCuration.json`** (exclusions, category fixes, missing Arabic names), not in the snapshot. `src/services/placeCuration.ts` applies it to every source at load time, and drops places that sit in another emirate (Sharjah's East Coast enclaves stay under Fujairah, labelled "Sharjah (East Coast)").
- Data from the snapshot built into the app is never labelled "Live" — it shows "Saved <date>". Only a recent runtime fetch may say "Live".
- Google places use **stale-while-revalidate** (`src/hooks/useLiveGoogleTown.ts`): the bundled snapshot renders instantly; when a live source is configured, fresh data replaces it in the background. Open/closed is recomputed in UAE time every 5 minutes (`useClockTick`). Never block first paint on a network call.
- The **AI Guide must stay grounded**. Online it calls the `guide-agent` Edge Function (Gemini Flash; key in the `GEMINI_API_KEY` secret, model in optional `GEMINI_MODEL`, default `gemini-2.5-flash`; enabled with `VITE_GUIDE_USE_AGENT=true`), sending only `buildGuideContext()` data; the function may only link places whose slugs were sent. Offline or on any failure it falls back to the built-in guide (`buildOfflineIntentReply` for help / emergency / transport, otherwise the itinerary). Never let either invent places, prices, hours or routes, and never call a place verified unless its provenance is `Verified`.
- Live Google data is **merged** with the snapshot, not swapped in: live records update matching places, saved-only places stay (still labelled "Saved").
- **Bookings happen on Google** (`googleMapsPlaceUrl`): Athar books nothing itself, so never show "booking confirmed". Trips are saved as plans.
- **WhatsApp** only for a curated number, an OSM `contact:whatsapp` tag, or a UAE mobile (`isUaeMobile`, +971 5X); landlines get a Call button. WhatsApp-reachable places sort first.

## 10. SOS and safety-critical code

`SosView.tsx` and anything it depends on is safety-critical.
- Emergency numbers are **999 (Police), 998 (Ambulance), 997 (Civil Defence/Fire)**. Never change them without explicit instruction.
- SOS must render and its call links (`tel:`) must work **with no network, no Supabase and no API keys**. Don't add a network dependency to the SOS render path.
- Location sharing must degrade gracefully when geolocation is denied or unavailable, and tell the user plainly.
- Any change touching SOS needs a manual offline check (DevTools → Network → Offline) in both languages before it's called done.

## 11. PWA and service worker

- `public/sw.js` uses a versioned cache (`CACHE_NAME = 'athar-pwa-vN'`). **Bump the version** whenever cached core assets or caching logic change, so old caches are cleared.
- `main.tsx` only registers the service worker in production and outside localhost/iframes, and unregisters old ones in local previews. Keep that behaviour.
- Keep `public/manifest.webmanifest`, the `theme-color` meta updates in `AppContext`, and the icons consistent when branding changes.
- `vite.config.ts` uses `base: './'` and `manualChunks` for maplibre, supabase, vendor and the Places snapshot. Keep heavy new libraries in their own chunk or load them with dynamic `import()`.

## 12. Secrets and security

- **Never commit secrets.** `.env` and `.env.*` are gitignored; only `.env.example` is tracked. When adding a variable, add it to `.env.example` with a placeholder and a comment, and reference it in code via `import.meta.env.VITE_*`.
- Anything prefixed `VITE_` is **shipped to the browser and public**. Only the Supabase URL and anon key are safe there.
  - `VITE_GOOGLE_PLACES_API_KEY`, `VITE_WHATSAPP_ACCESS_TOKEN` and `VITE_WHATSAPP_PHONE_NUMBER_ID` exist for local testing only. Production must use the Edge Functions (`VITE_GOOGLE_PLACES_USE_EDGE_FUNCTION=true`, `VITE_WHATSAPP_USE_EDGE_FUNCTION=true`) with keys stored as Supabase secrets.
  - Never add a new third-party secret as a `VITE_` variable. Put it behind an Edge Function and read it with `Deno.env.get(...)`.
  - Service-role keys (`SUPABASE_SERVICE_ROLE_KEY`) are used only by `scripts/` on a developer machine — never in `src/`.
- **RLS stays on** for every table. New tables need `ENABLE ROW LEVEL SECURITY` plus explicit policies (public read where appropriate; writes only via service role or narrowly-scoped insert policies like `crowd_pings`).
- Treat all external text (Google reviews, OSM names, Wikimedia captions, user input) as untrusted. Render it as text; **never** use `dangerouslySetInnerHTML`.
- Build WhatsApp and maps links with `encodeURIComponent` for every user- or data-supplied part. Open external links with `rel="noopener noreferrer"`.
- Don't log tokens, phone numbers or precise user locations to the console.

## 13. Supabase backend

- Schema lives in `supabase/setup.sql` and `supabase/google_places_backend.sql`. Keep SQL **idempotent** (`CREATE TABLE IF NOT EXISTS`, `DROP POLICY IF EXISTS` before `CREATE POLICY`) so the files can be re-run safely.
- Schema changes must be mirrored in `src/types/athar.ts`, in the seed data (`src/data/atharSeed.json`) and in the offline fallback path, so the app still works with no database.
- Edge Functions (Deno, `supabase/functions/*/index.ts`):
  - Handle `OPTIONS` preflight and return the shared CORS headers.
  - Validate the request body and return JSON errors with a proper status code.
  - Read secrets with `Deno.env.get(...)?.trim()`; return a clear error if one is missing.
  - The server key for database writes comes from `SUPABASE_SECRET_KEYS` (new keys, JSON `{"default":"sb_secret_…"}`), falling back to the deprecated `SUPABASE_SERVICE_ROLE_KEY`. `sb_` keys go in the `apikey` header only, never as a Bearer token.
  - Check every PostgREST response: log failures with `console.error` and return them in the response (e.g. `cacheWrite`), never swallow them.
  - Google photo lookups in `places-proxy` are billed per photo and are **off** unless the secret `GOOGLE_PHOTOS_ENABLED=true` is set; the app keeps bundled photos for live places that arrive without any.
  - Never echo secrets or raw upstream errors containing credentials back to the client.

## 14. Accessibility

- All interactive elements keyboard-reachable with visible focus.
- Status shown by colour (crowd level, provenance, vehicle tier, open/closed) must also be conveyed with text or an icon — the existing pills do this; keep it that way.
- Respect `prefers-reduced-motion` for any new animation.
- Modals and drawers (`PlaceDetailModal`, `SavedDrawer`) must close on Escape and return focus sensibly.

## 15. Performance

- The bundled Places snapshot (~1.4 MB) and MapLibre (~0.8 MB) are already the largest chunks. Don't import either from new code that doesn't need them; lazy-load maps where possible.
- Don't fetch in render. Cache network results per town (as `osmByTown`, `weatherByTown` do) instead of refetching on every tab switch.
- Images: WebP, sized for a ~430 px viewport, lazy below the fold.

## 16. Comments and code style

- 2-space indent, single quotes, semicolons, trailing commas in multi-line literals — match the surrounding file.
- Comment *why*, not *what*. Don't add marketing-style or "exact PDF page" comments to new code.
- Keep functions small; extract helpers into the service or a `lib/` module rather than growing a 1,000-line view further.
- Remove dead code and unused imports (the compiler will fail on unused locals anyway).

## 17. Git and PRs

- Commit messages use Conventional Commits, matching history: `feat:`, `fix:`, `style:`, `refactor:`, `docs:`, `chore:`. Imperative, lower-case summary, ≤ 72 chars.
- One logical change per commit. Don't mix formatting churn with behaviour changes.
- Never commit `.env`, `dist/`, `node_modules/`, or regenerated large data files unless that's the point of the change.
- Don't commit or push unless the user asks. Work on a branch, not directly on `main`.
- PR descriptions state: what changed, why, how it was verified (build + which manual checks), and screenshots in **both EN and AR** and **both light and dark** for UI changes.

## 18. Definition of done

A change is done only when all of these hold:

1. `npm run build` passes with no type errors, and `npm run audit:places` passes if place data changed.
2. Every new or changed string exists in English **and** Arabic.
3. The UI was checked in **EN/LTR and AR/RTL**, **light and dark**, at ~375 px width.
4. The feature still works with **no `.env`** (seed/snapshot fallback) and **offline**.
5. No secrets added to client code; no `VITE_` variable holds a private key.
6. SOS still works offline if anything it touches changed.
7. Docs updated: `.env.example` for new variables, `README.md` for new features or setup steps, SQL files for schema changes.

## 19. How Claude should work here

- Read the relevant view, `AppContext`, the service, and `types/athar.ts` before changing a feature; follow the nearest existing pattern instead of inventing a new one.
- Ask before: adding a dependency, changing the database schema, changing emergency numbers or vehicle-tier logic, deleting data files, or changing the service-worker caching strategy.
- When requirements are ambiguous for the Arabic copy, safety data, or provenance, ask instead of guessing.
- Report honestly what was verified and what wasn't (e.g. "built and type-checked; not tested on a real device").
