-- =============================================================================
-- ATHAR (أثر) — Live Google Places / SerpApi Real-Data Backend Cache Table
-- Run this script in your Supabase SQL Editor to enable server-side caching of
-- real Google photos, menu photos, phone numbers, hours, reviews & coordinates
-- across all 9 UAE towns/emirates (zero AI-generated POI information).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS public.google_places_cache (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    google_place_id             TEXT NOT NULL UNIQUE,
    serpapi_data_id             TEXT,

    -- Town & entity routing across Explore, Souq, Trips, Guide & SOS
    town                        TEXT NOT NULL CHECK (
                                    town IN (
                                        'Liwa', 'Al Ain', 'Abu Dhabi', 'Dubai',
                                        'Sharjah', 'Fujairah', 'Ras Al Khaimah',
                                        'Ajman', 'Umm Al Quwain'
                                    )
                                ),
    town_ar                     TEXT NOT NULL,
    entity_kind                 TEXT NOT NULL DEFAULT 'poi' CHECK (
                                    entity_kind IN ('poi', 'store', 'stay', 'utility')
                                ),
    category                    TEXT NOT NULL,
    category_ar                 TEXT NOT NULL,

    -- Authentic Google Business Profile fields (never AI-invented)
    name_en                     TEXT NOT NULL,
    name_ar                     TEXT NOT NULL,
    formatted_address           TEXT,
    lat                         DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN 22.0 AND 26.5),
    lng                         DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN 51.0 AND 56.5),
    phone_number                TEXT,
    website_url                 TEXT,
    google_maps_url             TEXT,
    menu_url                    TEXT,

    -- Live ratings, pricing & real-time open/closed status from Google
    rating                      NUMERIC(2,1) CHECK (rating IS NULL OR (rating BETWEEN 0.0 AND 5.0)),
    review_count                INTEGER NOT NULL DEFAULT 0 CHECK (review_count >= 0),
    price_level                 TEXT,
    open_now                    BOOLEAN,
    opening_hours_text          TEXT,
    weekday_descriptions_json   JSONB NOT NULL DEFAULT '[]'::jsonb,

    -- Real Google venue photographs, menu photographs & user reviews
    photos_json                 JSONB NOT NULL DEFAULT '[]'::jsonb,
    menu_photos_json            JSONB NOT NULL DEFAULT '[]'::jsonb,
    reviews_json                JSONB NOT NULL DEFAULT '[]'::jsonb,
    editorial_summary           TEXT,
    wheelchair_accessible       BOOLEAN,

    -- Provenance of backend Google provider
    provider                    TEXT NOT NULL DEFAULT 'google_places_api' CHECK (
                                    provider IN ('google_places_api', 'serpapi_google_maps', 'hybrid_google')
                                ),
    fetched_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at                  TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '6 hours'),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gplaces_cache_town_kind
    ON public.google_places_cache (town, entity_kind);

CREATE INDEX IF NOT EXISTS idx_gplaces_cache_expires
    ON public.google_places_cache (expires_at);

CREATE INDEX IF NOT EXISTS idx_gplaces_cache_serpapi
    ON public.google_places_cache (serpapi_data_id)
    WHERE serpapi_data_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_google_places_cache_updated_at ON public.google_places_cache;
CREATE TRIGGER trg_google_places_cache_updated_at
    BEFORE UPDATE ON public.google_places_cache
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Row Level Security: public read for the PWA, service_role writes via Edge Function / sync CLI
ALTER TABLE public.google_places_cache ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.google_places_cache TO anon, authenticated;
-- The places-proxy Edge Function writes the cache with the server (secret) key, which runs as service_role
GRANT SELECT, INSERT, UPDATE ON public.google_places_cache TO service_role;

DROP POLICY IF EXISTS "Public read access on google_places_cache" ON public.google_places_cache;
CREATE POLICY "Public read access on google_places_cache"
    ON public.google_places_cache
    FOR SELECT
    TO anon, authenticated
    USING (true);
