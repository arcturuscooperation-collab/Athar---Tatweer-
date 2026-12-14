# Athar | أثر

> **Every town has a story. Trace it.**

A bilingual (Arabic/English), mobile-first Progressive Web App that helps visitors explore UAE towns (launching with **Liwa**), travel safely, and spend directly with local families.

Built for the **Tatweer Hackathon, Track 2: Community**.

---

## Try it

**Live app:** https://arcturuscooperation-collab.github.io/Athar---Tatweer-/

Open it on a phone for the intended layout. It can be installed to the home screen, and SOS works offline.

Every push to `main` rebuilds and republishes it (`.github/workflows/deploy-pages.yml`). The build reads only public values from the repository's Actions variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and the `VITE_*_USE_*` switches. Private keys (Google, Gemini, WhatsApp, the Supabase secret key) stay in Supabase secrets. With no variables set, the site still works on the bundled data.

## The Problem

- Visitors can't tell which desert roads a normal sedan can handle, and signal drops exactly where help is hardest to reach.
- Local farms, artisans and souq sellers lose margin to commission-based platforms.
- Trusted heritage and place information is scattered and often unverified.

## The Solution

One zero-install PWA with no app store and no sign-up wall that combines verified place data, a grounded AI guide, a Google Maps desert layer, an offline-resilient SOS, and zero-commission WhatsApp commerce.

---

## Core Features

| # | Feature | What it does |
|---|---------|--------------|
| 1 | **Explore and Heritage** | Place, food and heritage pages from a live Supabase database, each with a trust badge (Verified / Unconfirmed). |
| 2 | **AI Guide** | Bilingual chat assistant that builds trip plans using only our verified data. |
| 3 | **Google Maps layer** | Nearby places, routing, road-difficulty tiers, fuel stations and hospitals. |
| 4 | **SOS** | One-tap emergency screen with real GPS, nearest help, 999 / 998 / 997 and a WhatsApp location pin, cached for low-signal areas. |
| 5 | **Getting There** | Bus, shuttle and Etihad Rail options so visitors can reach the destination without a 4x4. |
| 6 | **Souq** | Local stores with WhatsApp ordering and live Quiet / Moderate / Busy crowd status. Any visitor can tap a place's crowd chip; reports are shared through the `crowd_pings` table and expire after 3 hours (offline taps stay on the device). |
| 7 | **Live Weather** | Temperature, wind and dust alerts, and best-time-outdoors guidance. |

## Community Impact

- **Local income:** orders go straight to sellers on WhatsApp with no commission.
- **Safety:** road-tier data keeps sedan drivers out of soft sand, and SOS works when the signal doesn't.
- **Trust:** every place carries a provenance badge so visitors know what is verified.

## Tech Stack

| Layer | Choice |
|-------|--------|
| Frontend | Mobile-first bilingual PWA (Arabic/English, RTL support) |
| Backend / DB | Supabase (live database, pre-seeded verified records) |
| Maps | **Google Maps** (map, routing, utility layers) |
| AI | Grounded chat assistant reading the live database |
| Data | Weather API, local cache for SOS |

---

## App Screens

> Mockups use **Al Ain** as the sample town. The data model is town-agnostic and launches with Liwa.

### 1. Onboarding and Access

| Create account | Loading | Sign in |
|:---:|:---:|:---:|
| ![Sign up](screenshots/01-signup.jpg) | ![Loading](screenshots/02-loading.jpg) | ![Sign in](screenshots/03-signin.jpg) |
| Name, email, home country, town and interests, then a verification code. | Pre-loads local places, weather and heritage data. | Town picker, email and 6-digit OTP. |

### 2. Explore and Live Weather

| Home + weather | Discover nearby | Map view |
|:---:|:---:|:---:|
| ![Home weather](screenshots/04-home-weather.jpg) | ![Explore nearby](screenshots/05-explore-nearby.jpg) | ![Explore map](screenshots/07-explore-map.jpg) |
| Today's temperature, feels-like, UV, wind and an hourly strip with "Best time outdoors". | Nearby places with distance and category chips. | Pins for nearby sites with a weather chip and a Recentre button. |

### 3. Place Pages

| Place detail | Food | Happening now |
|:---:|:---:|:---:|
| ![Place detail](screenshots/06-place-detail.jpg) | ![Food](screenshots/08-food.jpg) | ![Happening now](screenshots/09-happening-now.jpg) |
| Hours, best time to visit, ticket price, distance, Get directions and Ask Athar. | "Tables Worth Trying" with cuisine, distance and rating. | Live activities with Quiet / Moderate / Busy status and Plan it. |

### 4. Heritage

| Roots |
|:---:|
| ![Heritage](screenshots/12-heritage.jpg) |
| Story cards such as "The living falaj" that tie each place to its heritage. |

### 5. SOS

| SOS home | Sending location |
|:---:|:---:|
| ![SOS](screenshots/10-sos.jpg) | ![SOS sending](screenshots/11-sos-sending.jpg) |
| Hold-3-seconds button, live coordinates, nearest landmark, 999 / 998 / 997, and nearby hospital, police and civil defence. | Shares location, notifies nearest help and alerts emergency contacts, with a Call 999 button. |

### 6. AI Guide

| Guide home | Trip plan |
|:---:|:---:|
| ![Guide home](screenshots/16-guide-home.jpg) | ![Guide itinerary](screenshots/13-guide-itinerary.jpg) |
| Suggested prompts plus text and voice input. | A one-day itinerary with quick actions: Add food stops, Make it family-friendly, Save to Trips. |

### 7. Souq (WhatsApp Commerce)

| Store list | Store detail |
|:---:|:---:|
| ![Souq](screenshots/14-souq.jpg) | ![Store detail](screenshots/15-store-detail.jpg) |
| Category filters, call and WhatsApp contacts, ratings. | Menu with prices and a one-tap "Chat on WhatsApp to order". |

### 8. Trips and Getting There

| Travel options | Stays | Booking confirmed | Saved |
|:---:|:---:|:---:|:---:|
| ![Trips travel](screenshots/17-trips-travel.jpg) | ![Trips stay](screenshots/18-trips-stay.jpg) | ![Booking confirmed](screenshots/19-booking-confirmed.jpg) | ![Saved](screenshots/20-saved.jpg) |
| Bus, shuttle and taxi with times and prices. | Family-friendly stays with distance to the event. | Confirmation with QR and booking reference. | Saved stores, places and restaurants with WhatsApp shortcuts. |

---

## Build Plan

| Stage | Status | Work |
|-------|--------|------|
| **Completed** | Done | Athar UI concepts and a scoped feature brief. |
| **Next** | In progress | Supabase setup, POI seeding with verified records, Google Maps, weather and AI APIs. |
| **Final** | Planned | Frontend integration, offline SOS testing on real devices, PWA deployment. |

---

## Live Google POI Backend (Real Photos, Menu Photos, Phones & Hours)

Athar never AI-generates POI listings or fakes ratings/phone numbers. Its backend supports **Official Google Places API (New)** (`places.googleapis.com/v1`) and optional **SerpApi Google Maps Photos** (for dedicated Google Maps **Menu** tab photographs & menu links), cached inside Supabase `public.google_places_cache`:

### Option 1 — Keyless Verified Google Snapshot (`npm run snapshot:google`, active out of the box)
All 9 UAE towns ship pre-synced in `src/data/googlePlacesSnapshot.json` (statically bundled for Frame-0 loading) with real Google Places photos (resolved to keyless `googleusercontent.com` URIs), Arabic localized names & addresses, phone numbers, ratings, reviews, structured opening-hour periods (computed live in UAE GST time in the browser), and **SerpApi Google Maps Menu Photos** — with zero API keys in the client bundle. Refresh anytime:
```bash
GOOGLE_MAPS_API_KEY="YOUR_KEY" \
SERPAPI_KEY="YOUR_SERPAPI_KEY" \
npm run snapshot:google
# Or refresh a single town:
npm run snapshot:google -- --town "Al Ain"
```

### Option 2 — Production Supabase Edge Function (`places-proxy`)
```bash
# 1. Run supabase/google_places_backend.sql in your Supabase SQL Editor
# 2. Store API secrets server-side (never exposed to the browser)
supabase secrets set GOOGLE_PLACES_API_KEY="YOUR_GOOGLE_PLACES_API_KEY"
supabase secrets set SERPAPI_API_KEY="YOUR_SERPAPI_KEY"   # enables Google Maps Menu Photos

# 3. Deploy the Edge Function
supabase functions deploy places-proxy --no-verify-jwt

# 4. Enable in frontend .env
VITE_GOOGLE_PLACES_USE_EDGE_FUNCTION=true
```

### Option 3 — Bulk Sync into Supabase (`npm run sync:google`)
Populate all 9 UAE towns directly into `public.google_places_cache` and set `VITE_GOOGLE_PLACES_USE_SUPABASE_CACHE=true`:
```bash
GOOGLE_MAPS_API_KEY="YOUR_KEY" \
SERPAPI_KEY="YOUR_SERPAPI_KEY" \
SUPABASE_SERVICE_ROLE_KEY="YOUR_SUPABASE_SERVICE_ROLE_KEY" \
npm run sync:google
```

### Option 4 — Local Dev Direct Key
Set `VITE_GOOGLE_PLACES_API_KEY` in `.env` for direct client testing across landmarks, restaurants, souqs, stays, and hospitals/ADNOC stations.

---

*Athar: Tatweer Hackathon, Track 2 (Community).*
