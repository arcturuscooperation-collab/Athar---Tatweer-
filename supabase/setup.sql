-- =============================================================================
-- ATHAR (أثر) — Supabase PostgreSQL Schema, RLS Policies & Real UAE Seed Data
-- Tatweer Community Track (Track 2: Community)
-- =============================================================================
-- Active Sprint Scope (Guest-Mode Bilingual PWA):
--   1. public.place_metadata : Public-read enrichment layer keyed by osm_id or
--      place_slug storing provenance_badge, 4-tier vehicle_tier, live
--      crowd_status, and People of Determination (PoD) accessibility passport.
--   2. public.crowd_pings    : Public-read + guest-insert live crowd status
--      updates ('Quiet' | 'Moderate' | 'Busy') with trigger syncing latest
--      status back to place_metadata.
--   3. public.transit_routes : Public-read multimodal UAE transit & desert
--      feeder routes (DARB Bus 652, 660, 664, X90; RTA E100, E101; Etihad Rail
--      Al Dhafra & Al Ain corridors).
--
-- Excluded by sprint scope:
--   - Feature 7 (Voice-to-Listing Merchant Onboarding)
--   - Feature 10 (Community Road & Hazard Reporting)
--   - User authentication / OTP / profile tables (guest-mode PWA)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- Shared updated_at trigger helper
-- -----------------------------------------------------------------------------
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

-- =============================================================================
-- 1. PLACE_METADATA TABLE
--    Keyed by osm_id (e.g. 'node/123456', 'way/789012') or place_slug.
--    Layered directly on top of live OpenStreetMap Overpass & Nominatim data.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.place_metadata (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    osm_id                  TEXT UNIQUE,
    place_slug              TEXT NOT NULL UNIQUE,

    -- Bilingual identity & emirate/town scope
    name_en                 TEXT NOT NULL,
    name_ar                 TEXT NOT NULL,
    town                    TEXT NOT NULL CHECK (
                                town IN (
                                    'Liwa', 'Al Ain', 'Abu Dhabi', 'Dubai',
                                    'Sharjah', 'Fujairah', 'Ras Al Khaimah',
                                    'Ajman', 'Umm Al Quwain'
                                )
                            ),
    town_ar                 TEXT NOT NULL,
    category                TEXT NOT NULL DEFAULT 'Heritage',

    -- Trust & provenance badge (Feature 1)
    provenance_badge        TEXT NOT NULL DEFAULT 'Verified' CHECK (
                                provenance_badge IN (
                                    'Verified',
                                    'Private Farm Boundary',
                                    'Unconfirmed'
                                )
                            ),
    provenance_note_en      TEXT,
    provenance_note_ar      TEXT,

    -- 4-Tier vehicle road-difficulty rating (Feature 3)
    -- 1 = Normal Sedan, 2 = Crossover / Graded Track,
    -- 3 = Standard 4x4, 4 = Convoy 4x4 / Deep Sand
    vehicle_tier            SMALLINT NOT NULL DEFAULT 1 CHECK (vehicle_tier BETWEEN 1 AND 4),

    -- Live crowd status (Feature 6 & Happening Now)
    crowd_status            TEXT NOT NULL DEFAULT 'Quiet' CHECK (
                                crowd_status IN ('Quiet', 'Moderate', 'Busy')
                            ),
    crowd_updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Universal Accessibility / People of Determination (PoD) Passport (Feature 8)
    step_free               BOOLEAN NOT NULL DEFAULT false,
    ramp_slope              TEXT NOT NULL DEFAULT 'Not assessed',
    ramp_slope_ar           TEXT NOT NULL DEFAULT 'غير مقيّم',
    terrain_type            TEXT NOT NULL DEFAULT 'Paved' CHECK (
                                terrain_type IN (
                                    'Paved',
                                    'Boardwalk',
                                    'Compacted Gravel',
                                    'Mixed Paved & Sand',
                                    'Soft Sand'
                                )
                            ),
    terrain_type_ar         TEXT NOT NULL DEFAULT 'مرصوف',
    shaded_retreat          BOOLEAN NOT NULL DEFAULT false,
    accessibility_notes_en  TEXT,
    accessibility_notes_ar  TEXT,

    -- Coordinates for proximity matching with live OSM elements
    lat                     DOUBLE PRECISION CHECK (lat BETWEEN 22.0 AND 26.5),
    lng                     DOUBLE PRECISION CHECK (lng BETWEEN 51.0 AND 56.5),

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_place_metadata_town ON public.place_metadata (town);
CREATE INDEX IF NOT EXISTS idx_place_metadata_osm_id ON public.place_metadata (osm_id) WHERE osm_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_place_metadata_tier ON public.place_metadata (vehicle_tier);
CREATE INDEX IF NOT EXISTS idx_place_metadata_pod ON public.place_metadata (step_free) WHERE step_free = true;

DROP TRIGGER IF EXISTS trg_place_metadata_updated_at ON public.place_metadata;
CREATE TRIGGER trg_place_metadata_updated_at
    BEFORE UPDATE ON public.place_metadata
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- 2. CROWD_PINGS TABLE
--    Allows guest users (anon) to submit live Quiet / Moderate / Busy updates.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.crowd_pings (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    place_slug          TEXT NOT NULL,
    osm_id              TEXT,
    town                TEXT,
    crowd_status        TEXT NOT NULL CHECK (crowd_status IN ('Quiet', 'Moderate', 'Busy')),
    reporter_role       TEXT NOT NULL DEFAULT 'guest' CHECK (reporter_role IN ('guest', 'merchant', 'verified_guide')),
    note                TEXT CHECK (note IS NULL OR char_length(note) <= 240),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crowd_pings_slug_time ON public.crowd_pings (place_slug, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crowd_pings_osm_time ON public.crowd_pings (osm_id, created_at DESC) WHERE osm_id IS NOT NULL;

-- Trigger: propagate each validated guest crowd ping to place_metadata
CREATE OR REPLACE FUNCTION public.sync_crowd_ping_to_metadata()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.place_metadata
    SET crowd_status = NEW.crowd_status,
        crowd_updated_at = NEW.created_at
    WHERE place_slug = NEW.place_slug
       OR (NEW.osm_id IS NOT NULL AND osm_id = NEW.osm_id);

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crowd_pings_sync ON public.crowd_pings;
CREATE TRIGGER trg_crowd_pings_sync
    AFTER INSERT ON public.crowd_pings
    FOR EACH ROW EXECUTE FUNCTION public.sync_crowd_ping_to_metadata();

-- =============================================================================
-- 3. TRANSIT_ROUTES TABLE
--    Real UAE Intercity Buses, Desert Feeder Buses & Etihad Rail Corridors
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.transit_routes (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug                    TEXT NOT NULL UNIQUE,

    town                    TEXT NOT NULL CHECK (
                                town IN (
                                    'Liwa', 'Al Ain', 'Abu Dhabi', 'Dubai',
                                    'Sharjah', 'Fujairah', 'Ras Al Khaimah',
                                    'Ajman', 'Umm Al Quwain'
                                )
                            ),
    town_ar                 TEXT NOT NULL,
    route_type              TEXT NOT NULL CHECK (
                                route_type IN (
                                    'Etihad Rail',
                                    'Intercity Bus',
                                    'Feeder Bus',
                                    'Shuttle',
                                    'Taxi',
                                    'Stay'
                                )
                            ),
    route_type_ar           TEXT NOT NULL,
    route_code              TEXT,
    title_en                TEXT NOT NULL,
    title_ar                TEXT NOT NULL,
    operator_en             TEXT NOT NULL,
    operator_ar             TEXT NOT NULL,

    origin_en               TEXT,
    origin_ar               TEXT,
    destination_en          TEXT NOT NULL,
    destination_ar          TEXT NOT NULL,
    departure_time          TEXT,
    arrival_time            TEXT,
    duration_en             TEXT,
    duration_ar             TEXT,
    frequency_en            TEXT,
    frequency_ar            TEXT,
    connections_en          TEXT,
    connections_ar          TEXT,

    price_aed               NUMERIC(10,2) NOT NULL CHECK (price_aed >= 0),
    price_unit_en           TEXT NOT NULL DEFAULT 'per trip',
    price_unit_ar           TEXT NOT NULL DEFAULT 'للرحلة',

    wheelchair_accessible   BOOLEAN NOT NULL DEFAULT true,
    no_4x4_required         BOOLEAN NOT NULL DEFAULT true,

    -- Optional stay fields (when route_type = 'Stay')
    stay_category_en        TEXT,
    stay_category_ar        TEXT,
    rating                  NUMERIC(2,1) CHECK (rating BETWEEN 0.0 AND 5.0),
    review_count            INTEGER DEFAULT 0 CHECK (review_count >= 0),
    family_friendly         BOOLEAN NOT NULL DEFAULT true,
    distance_to_landmark_en TEXT,
    distance_to_landmark_ar TEXT,
    lat                     DOUBLE PRECISION CHECK (lat BETWEEN 22.0 AND 26.5),
    lng                     DOUBLE PRECISION CHECK (lng BETWEEN 51.0 AND 56.5),
    whatsapp_number         TEXT,
    booking_notes_en        TEXT,
    booking_notes_ar        TEXT,
    image_url               TEXT,

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transit_routes_town ON public.transit_routes (town);
CREATE INDEX IF NOT EXISTS idx_transit_routes_type ON public.transit_routes (route_type);
CREATE INDEX IF NOT EXISTS idx_transit_routes_code ON public.transit_routes (route_code) WHERE route_code IS NOT NULL;

DROP TRIGGER IF EXISTS trg_transit_routes_updated_at ON public.transit_routes;
CREATE TRIGGER trg_transit_routes_updated_at
    BEFORE UPDATE ON public.transit_routes
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- ROW LEVEL SECURITY (RLS) — Guest-Mode Public Read + Crowd Pings Insert
-- =============================================================================
ALTER TABLE public.place_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crowd_pings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transit_routes ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.place_metadata TO anon, authenticated;
GRANT SELECT, INSERT ON public.crowd_pings TO anon, authenticated;
GRANT SELECT ON public.transit_routes TO anon, authenticated;

DROP POLICY IF EXISTS "Public read access on place_metadata" ON public.place_metadata;
CREATE POLICY "Public read access on place_metadata"
    ON public.place_metadata
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "Public read access on crowd_pings" ON public.crowd_pings;
CREATE POLICY "Public read access on crowd_pings"
    ON public.crowd_pings
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "Guest insert access on crowd_pings" ON public.crowd_pings;
CREATE POLICY "Guest insert access on crowd_pings"
    ON public.crowd_pings
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (
        char_length(trim(place_slug)) > 0
        AND crowd_status IN ('Quiet', 'Moderate', 'Busy')
        AND reporter_role = 'guest'
    );

DROP POLICY IF EXISTS "Public read access on transit_routes" ON public.transit_routes;
CREATE POLICY "Public read access on transit_routes"
    ON public.transit_routes
    FOR SELECT
    TO anon, authenticated
    USING (true);

-- =============================================================================
-- SEED DATA 1: PLACE_METADATA (Verified UAE Provenance, 4-Tier Vehicle & PoD)
-- =============================================================================
INSERT INTO public.place_metadata (
    osm_id, place_slug, name_en, name_ar, town, town_ar, category,
    provenance_badge, provenance_note_en, provenance_note_ar,
    vehicle_tier, crowd_status,
    step_free, ramp_slope, ramp_slope_ar, terrain_type, terrain_type_ar,
    shaded_retreat, accessibility_notes_en, accessibility_notes_ar,
    lat, lng
) VALUES
(
    'way/132450101', 'al-jahili-fort', 'Al Jahili Fort', 'قلعة الجاهلي', 'Al Ain', 'العين', 'Fort',
    'Verified', 'Verified against DCT Abu Dhabi heritage registry.', 'موثّق عبر سجل دائرة الثقافة والسياحة – أبوظبي.',
    1, 'Moderate',
    true, '1:12 ADA Compliant', 'منحدر 1:12 مطابق للمعايير', 'Paved', 'مرصوف بالكامل',
    true, 'Wide paved courtyard, step-free gallery ramps, and air-conditioned exhibition rooms.',
    'ساحة مرصوفة واسعة ومنحدرات خالية من الدرج وغرف عرض مكيفة.',
    24.2075, 55.7447
),
(
    'relation/4129802', 'al-ain-oasis', 'Al Ain Oasis', 'واحة العين', 'Al Ain', 'العين', 'Oasis',
    'Verified', 'UNESCO World Heritage Site verified via DCT Abu Dhabi.', 'موقع تراث عالمي موثّق لدى دائرة الثقافة والسياحة.',
    1, 'Quiet',
    true, '1:12 ADA Compliant', 'منحدر 1:12 مطابق للمعايير', 'Paved', 'مرصوف بالكامل',
    true, 'Dense palm canopy provides natural shade throughout; flat stone paths and accessible Eco-Centre.',
    'ظل طبيعي كثيف من النخيل وممرات حجرية مستوية ومدخل مهيأ لمركز البيئة.',
    24.2194, 55.7647
),
(
    'node/312945011', 'jebel-hafeet-viewpoint', 'Jebel Hafeet Viewpoint', 'مطل جبل حفيت', 'Al Ain', 'العين', 'Viewpoint',
    'Verified', 'Paved mountain highway maintained by Abu Dhabi Mobility.', 'طريق جبلي مرصوف تحت إشراف أبوظبي للتنقل.',
    1, 'Busy',
    true, '1:14 Gentle Paved Grade', 'منحدر مرصوف لطيف 1:14', 'Paved', 'مرصوف بالكامل',
    false, 'Paved summit parking and viewing deck accessible by wheelchair; limited midday shade.',
    'مواقف مرصوفة ومنصة مشاهدة مهيأة للكراسي المتحركة.',
    24.0581, 55.7782
),
(
    'way/298410225', 'mezairaa-fort', 'Mezairaa Fort', 'حصن مزيرعة', 'Liwa', 'ليوا', 'Fort',
    'Verified', 'Verified Liwa heritage fort maintained by DCT Abu Dhabi.', 'حصن تراثي موثّق في ليوا بإشراف دائرة الثقافة والسياحة.',
    1, 'Quiet',
    true, '1:12 Paved Ramp', 'منحدر مرصوف 1:12', 'Paved', 'مرصوف بالكامل',
    true, 'Step-free outer walkway and shaded perimeter majlis benches.',
    'ممر خارجي خالٍ من الدرج ومقاعد مجلس مظللة.',
    23.1365, 53.7848
),
(
    'node/520194811', 'moreeb-dune', 'Moreeb Dune (Tal Moreeb)', 'تل مرعب', 'Liwa', 'ليوا', 'Desert',
    'Verified', 'Official Liwa International Festival landmark; paved approach road to base viewing deck.',
    'معلم رسمي لمهرجان ليوا الدولي مع طريق مرصوف حتى منصة المشاهدة.',
    1, 'Busy',
    true, '1:12 Timber Boardwalk', 'ممشى خشبي بمنحدر 1:12', 'Boardwalk', 'ممشى خشبي مهيأ',
    true, 'Paved highway ends at step-free timber boardwalk and shaded festival viewing deck. Soft sand beyond deck requires 4x4.',
    'ينتهي الطريق المرصوف عند ممشى خشبي خالٍ من الدرج ومنصة مظللة؛ الرمال الناعمة خلفه تتطلب دفعاً رباعياً.',
    22.9895, 53.7880
),
(
    'node/619204118', 'liwa-date-palm-farm-trail', 'Shah Family Date Farm & Oasis Groves', 'مزرعة النخيل العائلية في شاه', 'Liwa', 'ليوا', 'Farm',
    'Private Farm Boundary', 'Working Emirati family palm farm — stay on marked public perimeter track unless invited.',
    'مزرعة نخيل عائلية إماراتية عاملة — يُرجى البقاء على المسار العام المحدد.',
    2, 'Quiet',
    false, 'Uneven compacted track', 'مسار ترابي مرصوص غير مستوٍ', 'Compacted Gravel', 'حصى مرصوص',
    true, 'Shaded palm pergola seating; graded gravel track suitable for crossovers.',
    'جلسات مظللة تحت النخيل ومسار حصوي ممهد مناسب لسيارات الكروس أوفر.',
    23.1490, 53.8320
),
(
    'node/702841920', 'empty-quarter-deep-dunes', 'Rub Al Khali Deep Star Dunes', 'كثبان الربع الخالي العميقة', 'Liwa', 'ليوا', 'Desert',
    'Unconfirmed', 'Shifting soft-sand tracks beyond E90 — convoy of 2+ 4x4 vehicles, tyre deflator, and offline SOS required.',
    'مسارات رملية متحركة خارج طريق E90 — تتطلب قافلة من سيارتي دفع رباعي فأكثر.',
    4, 'Quiet',
    false, 'Not accessible (Soft Sand)', 'غير مهيأ (رمال ناعمة)', 'Soft Sand', 'رمال ناعمة عميقة',
    false, 'Deep shifting desert sand; not wheelchair accessible.',
    'رمال صحراوية ناعمة عميقة غير مناسبة للكراسي المتحركة.',
    22.8450, 53.7420
),
(
    'way/144820911', 'qasr-al-hosn-abu-dhabi', 'Qasr Al Hosn', 'قصر الحصن', 'Abu Dhabi', 'أبوظبي', 'Fort',
    'Verified', 'Oldest stone building in Abu Dhabi, verified by DCT Abu Dhabi.', 'أقدم مبنى حجري في أبوظبي وموثّق لدى دائرة الثقافة والسياحة.',
    1, 'Moderate',
    true, '1:12 ADA Compliant', 'منحدر 1:12 مطابق للمعايير', 'Paved', 'مرصوف بالكامل',
    true, 'Fully step-free plaza, elevators, tactile guides, and shaded House of Artisans courtyard.',
    'ساحة خالية من الدرج ومصاعد وممرات مظللة في بيت الحرفيين.',
    24.4823, 54.3549
),
(
    'way/98412055', 'al-fahidi-historical-neighbourhood', 'Al Fahidi Historical Neighbourhood', 'حي الفهيدي التاريخي', 'Dubai', 'دبي', 'Heritage',
    'Verified', 'Verified by Dubai Culture & Arts Authority.', 'موثّق من هيئة الثقافة والفنون في دبي.',
    1, 'Moderate',
    true, '1:12 Paved Alleys', 'أزقة مرصوفة 1:12', 'Paved', 'مرصوف بالكامل',
    true, 'Flat paved heritage courtyards, shaded wind-tower sikkas, and accessible museums.',
    'ساحات تراثية مستوية وأزقة مظللة بالبراجيل ومتاحف مهيأة.',
    25.2636, 55.2972
),
(
    'way/205918430', 'heart-of-sharjah', 'Heart of Sharjah & Souq Al Arsah', 'قلب الشارقة وسوق العرصة', 'Sharjah', 'الشارقة', 'Heritage',
    'Verified', 'Verified heritage district by Sharjah Investment and Development Authority (Shurooq).',
    'منطقة تراثية موثّقة بإشراف هيئة الشارقة للاستثمار والتطوير (شروق).',
    1, 'Quiet',
    true, '1:12 Paved Promenade', 'ممشى مرصوف 1:12', 'Paved', 'مرصوف بالكامل',
    true, 'Air-conditioned covered souq alleys and step-free heritage museum entrances.',
    'ممرات سوق مغطاة ومكيفة ومداخل متاحف خالية من الدرج.',
    25.3575, 55.3834
),
(
    'way/184520912', 'fujairah-fort', 'Fujairah Fort', 'قلعة الفجيرة', 'Fujairah', 'الفجيرة', 'Fort',
    'Verified', 'Verified 16th-century mud-brick fort by Fujairah Tourism & Antiquities Authority.',
    'قلعة تاريخية موثّقة من القرن السادس عشر لدى هيئة الفجيرة للسياحة والآثار.',
    1, 'Quiet',
    false, 'Stepped hill approach', 'ممر مرتفع بدرج', 'Mixed Paved & Sand', 'مرصوف ورمل مدمج',
    true, 'Lower heritage village courtyard is step-free with shaded seating; upper fort ramparts have steps.',
    'الساحة السفلية لقرية التراث خالية من الدرج مع جلسات مظللة؛ أما أسوار القلعة العلوية فتضم درجات.',
    25.1387, 56.3372
),
(
    'way/274810392', 'dhayah-fort-rak', 'Dhayah Fort', 'قلعة ضاية', 'Ras Al Khaimah', 'رأس الخيمة', 'Fort',
    'Verified', 'UAE UNESCO tentative heritage hilltop fort verified by RAK Department of Antiquities.',
    'قلعة جبلية مدرجة على القائمة التمهيدية لليونسكو وموثّقة من دائرة آثار رأس الخيمة.',
    1, 'Quiet',
    false, '239 zigzag stone steps', '239 درجة حجرية متعرجة', 'Compacted Gravel', 'حصى مرصوص',
    true, 'Base visitor pavilion and oasis viewpoint are paved and shaded; hilltop ascent requires stairs.',
    'جناح الزوار السفلي ومطل الواحة مرصوفان ومظللان؛ الصعود للقمة عبر الدرج.',
    25.8842, 56.0604
),
(
    'way/312094812', 'ajman-museum-fort', 'Ajman Museum (Al Hisn Fort)', 'متحف عجمان', 'Ajman', 'عجمان', 'Museum',
    'Verified', '18th-century fort verified by Ajman Department of Tourism Development.',
    'حصن من القرن الثامن عشر موثّق لدى دائرة التنمية السياحية في عجمان.',
    1, 'Quiet',
    true, '1:12 Courtyard Ramps', 'منحدرات ساحة 1:12', 'Paved', 'مرصوف بالكامل',
    true, 'Step-free ground-floor galleries, air-conditioned halls, and shaded central courtyard.',
    'صالات عرض أرضية خالية من الدرج وقاعات مكيفة وساحة مركزية مظللة.',
    25.4136, 55.4454
),
(
    'way/355910244', 'uaq-fort-museum', 'Umm Al Quwain Fort & National Museum', 'حصن ومتحف أم القيوين الوطني', 'Umm Al Quwain', 'أم القيوين', 'Museum',
    'Verified', 'Verified historic fort by UAQ Department of Tourism and Archaeology.',
    'حصن تاريخي موثّق لدى دائرة السياحة والآثار بأم القيوين.',
    1, 'Quiet',
    true, '1:12 Entry Ramp', 'منحدر مدخل 1:12', 'Paved', 'مرصوف بالكامل',
    true, 'Paved courtyard with gentle entrance ramp and indoor cooled galleries.',
    'ساحة مرصوفة مع منحدر دخول لطيف وصالات عرض مكيفة.',
    25.5844, 55.5707
)
ON CONFLICT (place_slug) DO UPDATE SET
    osm_id = EXCLUDED.osm_id,
    provenance_badge = EXCLUDED.provenance_badge,
    vehicle_tier = EXCLUDED.vehicle_tier,
    step_free = EXCLUDED.step_free,
    ramp_slope = EXCLUDED.ramp_slope,
    terrain_type = EXCLUDED.terrain_type,
    shaded_retreat = EXCLUDED.shaded_retreat,
    updated_at = NOW();

-- =============================================================================
-- SEED DATA 2: INITIAL CROWD PINGS (Live Community Activity Baseline)
-- =============================================================================
INSERT INTO public.crowd_pings (place_slug, osm_id, town, crowd_status, reporter_role, note) VALUES
('mezairaa-fort', 'way/298410225', 'Liwa', 'Quiet', 'guest', 'Calm morning breeze and open parking.'),
('moreeb-dune', 'node/520194811', 'Liwa', 'Busy', 'guest', 'Festival boardwalk filling up ahead of sunset.'),
('al-ain-oasis', 'relation/4129802', 'Al Ain', 'Quiet', 'guest', 'Shaded falaj paths are peaceful and cool.'),
('al-jahili-fort', 'way/132450101', 'Al Ain', 'Moderate', 'guest', 'Steady family visitors at the Thesiger gallery.');

-- =============================================================================
-- SEED DATA 3: TRANSIT_ROUTES (Real UAE Intercity Buses, Desert Feeders & Rail)
-- =============================================================================
INSERT INTO public.transit_routes (
    slug, town, town_ar, route_type, route_type_ar, route_code,
    title_en, title_ar, operator_en, operator_ar,
    origin_en, origin_ar, destination_en, destination_ar,
    departure_time, arrival_time, duration_en, duration_ar,
    frequency_en, frequency_ar, connections_en, connections_ar,
    price_aed, price_unit_en, price_unit_ar,
    wheelchair_accessible, no_4x4_required,
    stay_category_en, stay_category_ar, rating, review_count, family_friendly,
    distance_to_landmark_en, distance_to_landmark_ar,
    lat, lng, whatsapp_number, booking_notes_en, booking_notes_ar, image_url
) VALUES

-- 1. Abu Dhabi DARB Bus 652: Mezaira'a – Al Mariyah (Liwa Oasis Desert Feeder)
(
    'darb-bus-652-mezairaa-al-mariyah',
    'Liwa', 'ليوا', 'Feeder Bus', 'حافلة مغذية', '652',
    'Abu Dhabi DARB Bus 652 — Mezaira''a to Al Mariyah',
    'حافلة درب 652 — مزيرعة إلى المارية',
    'Abu Dhabi Mobility (DARB / ITC)', 'أبوظبي للتنقل (درب)',
    'Mezaira''a Bus Station, Liwa', 'محطة حافلات مزيرعة، ليوا',
    'Al Mariyah & Eastern Liwa Crescent', 'المارية والهلال الشرقي لليوا',
    '07:00', '07:40', '40m', '40 دقيقة',
    'Every 60–90 minutes (06:00 – 22:00)', 'كل 60–90 دقيقة (06:00 – 22:00)',
    'Connects at Mezaira''a Hub with DARB Bus 660 (from Madinat Zayed), Bus 664 (to Al Dhafra Festival), and Etihad Rail Al Dhafra corridor.',
    'ترتبط في مركز مزيرعة مع حافلة درب 660 (من مدينة زايد) وحافلة 664 (إلى مهرجان الظفرة) وممر قطار الاتحاد.',
    5.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 23.1365, 53.7848,
    NULL,
    'Hafilat card accepted; air-conditioned low-floor desert feeder with wheelchair ramp.',
    'تُقبل بطاقة حافلات؛ حافلة مكيفة منخفضة الأرضية مزودة بمنحدر لأصحاب الهمم.',
    '/images/bus.jpg'
),

-- 2. Abu Dhabi DARB Bus 660: Madinat Zayed – Liwa (Mezaira'a)
(
    'darb-bus-660-madinat-zayed-liwa',
    'Liwa', 'ليوا', 'Intercity Bus', 'حافلة إقليمية', '660',
    'Abu Dhabi DARB Bus 660 — Madinat Zayed to Liwa (Mezaira''a)',
    'حافلة درب 660 — مدينة زايد إلى ليوا (مزيرعة)',
    'Abu Dhabi Mobility (DARB / ITC)', 'أبوظبي للتنقل (درب)',
    'Madinat Zayed Central Bus Station', 'محطة حافلات مدينة زايد المركزية',
    'Mezaira''a Bus Station, Liwa', 'محطة حافلات مزيرعة، ليوا',
    '08:00', '08:50', '50m', '50 دقيقة',
    'Every 60 minutes (06:00 – 22:30)', 'كل 60 دقيقة (06:00 – 22:30)',
    'Primary Al Dhafra link connecting Abu Dhabi X60 coaches & Etihad Rail Al Dhafra station into Liwa Oasis and Bus 652.',
    'الخط الرئيسي في الظفرة لربط حافلات أبوظبي وقطار الاتحاد بواحة ليوا والحافلة 652.',
    10.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 23.6522, 53.7052,
    NULL,
    'Pay with Hafilat card; zero 4x4 required to reach Mezaira''a forts and Liwa date farms.',
    'الدفع ببطاقة حافلات؛ لا حاجة لسيارة دفع رباعي للوصول إلى حصون مزيرعة ومزارع ليوا.',
    '/images/bus.jpg'
),

-- 3. Abu Dhabi DARB Bus 664: Madinat Zayed – Al Dhafra Festival / Liwa Village
(
    'darb-bus-664-madinat-zayed-al-dhafra-festival',
    'Liwa', 'ليوا', 'Feeder Bus', 'حافلة مهرجان مغذية', '664',
    'Abu Dhabi DARB Bus 664 — Madinat Zayed to Al Dhafra Festival',
    'حافلة درب 664 — مدينة زايد إلى مهرجان الظفرة',
    'Abu Dhabi Mobility (DARB / ITC)', 'أبوظبي للتنقل (درب)',
    'Madinat Zayed Bus Station', 'محطة حافلات مدينة زايد',
    'Al Dhafra Festival Grounds & Liwa Heritage Souq', 'موقع مهرجان الظفرة وسوق ليوا التراثي',
    '08:30', '09:05', '35m', '35 دقيقة',
    'Every 30–45 minutes during festival season (08:00 – 23:00)', 'كل 30–45 دقيقة خلال موسم المهرجان (08:00 – 23:00)',
    'Direct transfer from Madinat Zayed & Bus 660 straight to Al Dhafra Festival gates and Camel Mazayna Arena.',
    'نقل مباشر من مدينة زايد والحافلة 660 إلى بوابات مهرجان الظفرة وميدان مزاينة الإبل.',
    5.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 23.6210, 53.6815,
    NULL,
    'Low-floor wheelchair-accessible DARB coach; drops passengers at the paved festival boardwalk.',
    'حافلة درب منخفضة الأرضية مهيأة للكراسي المتحركة وتصل مباشرة إلى الممشى المرصوف.',
    '/images/bus.jpg'
),

-- 4. Abu Dhabi DARB Bus X90: Abu Dhabi – Al Ain Express
(
    'darb-bus-x90-abu-dhabi-al-ain',
    'Al Ain', 'العين', 'Intercity Bus', 'حافلة إكسبرس بين المدن', 'X90',
    'Abu Dhabi DARB Express Bus X90 — Abu Dhabi to Al Ain',
    'حافلة درب السريعة X90 — أبوظبي إلى العين',
    'Abu Dhabi Mobility (DARB / ITC)', 'أبوظبي للتنقل (درب)',
    'Abu Dhabi Central Bus Station (Al Wahda)', 'محطة حافلات أبوظبي المركزية (الوحدة)',
    'Al Ain Central Bus Station', 'محطة حافلات العين المركزية',
    '07:00', '08:45', '1h 45m', 'ساعة و45 دقيقة',
    'Every 30–60 minutes (05:30 – 23:30)', 'كل 30–60 دقيقة (05:30 – 23:30)',
    'Links directly to RTA E100/E101 in Abu Dhabi and arrives walking distance from Al Ain Oasis & local bus 900.',
    'ترتبط مباشرة بحافلات E100/E101 في أبوظبي وتصل قرب واحة العين وحافلة العين 900.',
    25.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 24.2210, 55.7688,
    NULL,
    'Accepts Hafilat card; luggage hold, AC coach, and wheelchair lift available.',
    'تقبل بطاقة حافلات؛ مزودة بمساحة للأمتعة ومكيف ورافعة للكراسي المتحركة.',
    '/images/bus.jpg'
),

-- 5. Dubai RTA Intercity Bus E100: Dubai (Al Ghubaiba) – Abu Dhabi
(
    'rta-bus-e100-dubai-abu-dhabi',
    'Abu Dhabi', 'أبوظبي', 'Intercity Bus', 'حافلة بين الإمارات', 'E100',
    'Dubai RTA Bus E100 — Al Ghubaiba (Dubai) to Abu Dhabi',
    'حافلة هيئة الطرق E100 — الغبيبة (دبي) إلى أبوظبي',
    'RTA Dubai', 'هيئة الطرق والمواصلات – دبي',
    'Al Ghubaiba Bus Station, Dubai', 'محطة حافلات الغبيبة، دبي',
    'Abu Dhabi Central Bus Station', 'محطة حافلات أبوظبي المركزية',
    '06:30', '08:30', '2h 00m', 'ساعتان',
    'Every 20 minutes (04:30 – 00:00)', 'كل 20 دقيقة (04:30 – 00:00)',
    'Connects Dubai Metro Green Line straight to Abu Dhabi Central for onward X90 (Al Ain) and Al Dhafra / Liwa buses.',
    'تربط مترو دبي (الخط الأخضر) مباشرة بمحطة أبوظبي المركزية للانطلاق نحو العين وليوا.',
    25.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 24.4706, 54.3773,
    NULL,
    'Pay with Dubai Nol card; comfortable highway coach with USB power and priority PoD seating.',
    'الدفع ببطاقة نول؛ حافلة طرق سريعة مريحة بمقاعد مخصصة لأصحاب الهمم.',
    '/images/bus.jpg'
),

-- 6. Dubai RTA Intercity Bus E101: Dubai (Ibn Battuta) – Abu Dhabi
(
    'rta-bus-e101-ibn-battuta-abu-dhabi',
    'Dubai', 'دبي', 'Intercity Bus', 'حافلة بين الإمارات', 'E101',
    'Dubai RTA Bus E101 — Ibn Battuta (Dubai) to Abu Dhabi',
    'حافلة هيئة الطرق E101 — ابن بطوطة (دبي) إلى أبوظبي',
    'RTA Dubai', 'هيئة الطرق والمواصلات – دبي',
    'Ibn Battuta Bus Station (Red Line Metro), Dubai', 'محطة حافلات ابن بطوطة (الخط الأحمر)، دبي',
    'Abu Dhabi Central Bus Station', 'محطة حافلات أبوظبي المركزية',
    '07:00', '08:25', '1h 25m', 'ساعة و25 دقيقة',
    'Every 20–30 minutes (04:45 – 23:15)', 'كل 20–30 دقيقة (04:45 – 23:15)',
    'Fastest bus link from Dubai Marina / Ibn Battuta Metro to Abu Dhabi Central (transfer to X90 Al Ain or Bus 660 Liwa).',
    'أسرع ربط بالحافلات من ابن بطوطة ودبي مارينا إلى أبوظبي المركزية ومنها إلى العين وليوا.',
    25.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 25.0419, 55.1173,
    NULL,
    'Nol card accepted; wheelchair ramp and dedicated space onboard.',
    'تُقبل بطاقة نول؛ مزودة بمنحدر ومساحة مخصصة للكراسي المتحركة.',
    '/images/bus.jpg'
),

-- 7. Etihad Rail — Al Dhafra / Liwa Corridor
(
    'etihad-rail-al-dhafra-corridor',
    'Liwa', 'ليوا', 'Etihad Rail', 'قطار الاتحاد', 'ER-DHF',
    'Etihad Rail — Al Dhafra Corridor (Abu Dhabi to Al Dhafra / Liwa Gateway)',
    'قطار الاتحاد — ممر الظفرة (أبوظبي إلى بوابة الظفرة وليوا)',
    'Etihad Rail Passenger Services', 'قطار الاتحاد لخدمات الركاب',
    'Abu Dhabi (Mohamed Bin Zayed City Station)', 'محطة أبوظبي (مدينة محمد بن زايد)',
    'Al Dhafra / Liwa Gateway Station', 'محطة بوابة الظفرة / ليوا',
    '07:30', '08:45', '1h 15m', 'ساعة و15 دقيقة',
    'Scheduled corridor departures · synced with DARB 652 / 660 / 664', 'رحلات مجدولة متزامنة مع حافلات درب 652 و660 و664',
    'Direct last-mile connections to DARB Bus 660 (Madinat Zayed–Liwa), Bus 652 (Mezaira''a–Al Mariyah), and Bus 664 (Al Dhafra Festival).',
    'ربط مباشر بالميل الأخير مع حافلة درب 660 وحافلة 652 (مزيرعة–المارية) وحافلة 664 (مهرجان الظفرة).',
    45.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 23.6215, 53.7040,
    NULL,
    'Step-free level boarding, 200 km/h climate-controlled desert rail corridor — zero 4x4 required.',
    'صعود مستوٍ خالٍ من الدرج بسرعة 200 كم/س عبر الصحراء بدون الحاجة لدفع رباعي.',
    '/images/rail.jpg'
),

-- 8. Etihad Rail — Al Ain Corridor
(
    'etihad-rail-al-ain-corridor',
    'Al Ain', 'العين', 'Etihad Rail', 'قطار الاتحاد', 'ER-ALN',
    'Etihad Rail — Al Ain Corridor (Abu Dhabi to Al Ain)',
    'قطار الاتحاد — ممر العين (أبوظبي إلى العين)',
    'Etihad Rail Passenger Services', 'قطار الاتحاد لخدمات الركاب',
    'Abu Dhabi (Mohamed Bin Zayed City Station)', 'محطة أبوظبي (مدينة محمد بن زايد)',
    'Al Ain Station', 'محطة العين',
    '08:00', '08:55', '55m', '55 دقيقة',
    'Scheduled corridor departures · connects to Al Ain Oasis buses', 'رحلات مجدولة مرتبطة بحافلات واحة العين',
    'Direct transfer to Al Ain Oasis, Al Jahili Fort, Jebel Hafeet taxis, and DARB X90 regional hub.',
    'توصيل مباشر إلى واحة العين وقلعة الجاهلي وسيارات أجرة جبل حفيت.',
    35.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 24.2175, 55.7695,
    NULL,
    'Step-free PoD boarding, spacious family seating, and direct station feeder buses.',
    'صعود خالٍ من الدرج ومقاعد عائلية واسعة وحافلات مغذية من المحطة.',
    '/images/rail.jpg'
),

-- 9. Dubai RTA E201 & Northern Emirates Intercity Links (Complete 7-Emirate Reach)
(
    'rta-bus-e201-dubai-al-ain',
    'Al Ain', 'العين', 'Intercity Bus', 'حافلة بين الإمارات', 'E201',
    'Dubai RTA Bus E201 — Al Ghubaiba (Dubai) to Al Ain',
    'حافلة هيئة الطرق E201 — الغبيبة (دبي) إلى العين',
    'RTA Dubai', 'هيئة الطرق والمواصلات – دبي',
    'Al Ghubaiba Bus Station, Dubai', 'محطة حافلات الغبيبة، دبي',
    'Al Ain Central Bus Station', 'محطة حافلات العين المركزية',
    '08:00', '10:00', '2h 00m', 'ساعتان',
    'Every 45 minutes (06:20 – 23:00)', 'كل 45 دقيقة (06:20 – 23:00)',
    'Direct Dubai–Al Ain corridor; walking distance to Al Ain Oasis and Al Jahili Fort.',
    'مسار مباشر بين دبي والعين على مسافة قريبة من واحة العين وقلعة الجاهلي.',
    25.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 24.2210, 55.7688,
    NULL,
    'Nol card accepted at Al Ghubaiba station.',
    'يُقبل الدفع ببطاقة نول في محطة الغبيبة.',
    '/images/bus.jpg'
),
(
    'rta-bus-e303-dubai-sharjah',
    'Sharjah', 'الشارقة', 'Intercity Bus', 'حافلة بين الإمارات', 'E303',
    'RTA Intercity Bus E303 — Union (Dubai) to Al Jubail (Sharjah)',
    'حافلة هيئة الطرق E303 — الاتحاد (دبي) إلى الجبيل (الشارقة)',
    'RTA Dubai / SRTA', 'هيئة الطرق والمواصلات / مواصلات الشارقة',
    'Union Square Bus Station, Dubai', 'محطة حافلات ميدان الاتحاد، دبي',
    'Al Jubail Bus Station, Sharjah', 'محطة حافلات الجبيل، الشارقة',
    '07:15', '08:00', '45m', '45 دقيقة',
    'Every 15–20 minutes (05:30 – 00:00)', 'كل 15–20 دقيقة (05:30 – 00:00)',
    'Walking distance from Heart of Sharjah, Souq Al Arsah, and Sharjah Museum of Islamic Civilization.',
    'على مسافة مشي من قلب الشارقة وسوق العرصة ومتحف الشارقة للحضارة الإسلامية.',
    12.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 25.3510, 55.3802,
    NULL,
    'Nol card accepted; frequent step-free intercity service.',
    'تُقبل بطاقة نول؛ خدمة متكررة ومهيأة لأصحاب الهمم.',
    '/images/bus.jpg'
),
(
    'rta-bus-e700-dubai-fujairah',
    'Fujairah', 'الفجيرة', 'Intercity Bus', 'حافلة بين الإمارات', 'E700',
    'RTA Intercity Bus E700 — Union (Dubai) to Fujairah',
    'حافلة هيئة الطرق E700 — الاتحاد (دبي) إلى الفجيرة',
    'RTA Dubai', 'هيئة الطرق والمواصلات – دبي',
    'Union Square Bus Station, Dubai', 'محطة حافلات ميدان الاتحاد، دبي',
    'Fujairah Central Bus Station', 'محطة حافلات الفجيرة المركزية',
    '07:30', '09:30', '2h 00m', 'ساعتان',
    'Every 60 minutes (06:30 – 22:30)', 'كل 60 دقيقة (06:30 – 22:30)',
    'Scenic Hajar Mountain crossing into Fujairah Fort, Corniche, and East Coast beaches.',
    'رحلة جبلية عبر جبال الحجر وصولاً إلى قلعة الفجيرة والكورنيش.',
    25.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 25.1288, 56.3265,
    NULL,
    'Nol card accepted; air-conditioned intercity coach.',
    'تُقبل بطاقة نول؛ حافلة مكيفة بين الإمارات.',
    '/images/bus.jpg'
),
(
    'rakta-bus-dubai-ras-al-khaimah',
    'Ras Al Khaimah', 'رأس الخيمة', 'Intercity Bus', 'حافلة بين الإمارات', 'RAK-DXB',
    'RAKTA Intercity Coach — Union (Dubai) to Al Hamra / RAK',
    'حافلة هيئة رأس الخيمة للمواصلات — دبي إلى رأس الخيمة',
    'RAK Transport Authority (RAKTA)', 'هيئة رأس الخيمة للمواصلات',
    'Union Bus Station, Dubai', 'محطة حافلات الاتحاد، دبي',
    'Al Hamra Bus Station, Ras Al Khaimah', 'محطة حافلات الحمراء، رأس الخيمة',
    '08:00', '09:30', '1h 30m', 'ساعة و30 دقيقة',
    'Every 60 minutes (06:00 – 23:00)', 'كل 60 دقيقة (06:00 – 23:00)',
    'Connects to local RAKTA buses toward Dhayah Fort, Al Jazirah Al Hamra, and Jebel Jais shuttle.',
    'ترتبط بحافلات رأس الخيمة نحو قلعة ضاية والجزيرة الحمراء وحافلة جبل جيس.',
    27.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 25.7953, 55.9432,
    NULL,
    'Tickets available via RAKTA Sayr app or onboard card payment.',
    'التذاكر عبر تطبيق سَير أو الدفع بالبطاقة داخل الحافلة.',
    '/images/bus.jpg'
),
(
    'rta-bus-e400-dubai-ajman',
    'Ajman', 'عجمان', 'Intercity Bus', 'حافلة بين الإمارات', 'E400',
    'RTA Intercity Bus E400 — Union (Dubai) to Al Musalla (Ajman)',
    'حافلة هيئة الطرق E400 — الاتحاد (دبي) إلى المصلى (عجمان)',
    'RTA Dubai / Ajman Transport', 'هيئة الطرق والمواصلات / مواصلات عجمان',
    'Union Square Bus Station, Dubai', 'محطة حافلات ميدان الاتحاد، دبي',
    'Al Musalla Bus Station, Ajman', 'محطة حافلات المصلى، عجمان',
    '07:30', '08:20', '50m', '50 دقيقة',
    'Every 20–30 minutes (05:30 – 23:30)', 'كل 20–30 دقيقة (05:30 – 23:30)',
    'Direct arrival minutes from Ajman Museum (Al Hisn Fort) and Ajman Corniche.',
    'وصول مباشر على بُعد دقائق من متحف عجمان وكورنيش عجمان.',
    12.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 25.4052, 55.4469,
    NULL,
    'Nol card accepted; step-free boarding.',
    'تُقبل بطاقة نول؛ صعود خالٍ من الدرج.',
    '/images/bus.jpg'
),
(
    'srta-bus-e601-sharjah-umm-al-quwain',
    'Umm Al Quwain', 'أم القيوين', 'Intercity Bus', 'حافلة بين الإمارات', '115',
    'Intercity Bus 115 — Al Jubail (Sharjah) to Umm Al Quwain',
    'الحافلة الإقليمية 115 — الجبيل (الشارقة) إلى أم القيوين',
    'Sharjah Roads & Transport Authority (SRTA)', 'هيئة الطرق والمواصلات بالشارقة',
    'Al Jubail Bus Station, Sharjah', 'محطة حافلات الجبيل، الشارقة',
    'Umm Al Quwain Central Station', 'محطة أم القيوين المركزية',
    '08:00', '08:50', '50m', '50 دقيقة',
    'Every 60 minutes (06:30 – 22:00)', 'كل 60 دقيقة (06:30 – 22:00)',
    'Links directly from Dubai E303 into Umm Al Quwain Fort, Old Town, and Khor Al Beidah mangroves.',
    'ترتبط مباشرة بحافلة E303 وصولاً إلى حصن أم القيوين وأشجار القرم في خور البيضاء.',
    15.00, 'per trip', 'للرحلة',
    true, true,
    NULL, NULL, NULL, 0, true,
    NULL, NULL, 25.5647, 55.5552,
    NULL,
    'Sayer card or cash accepted at Al Jubail terminal.',
    'تُقبل بطاقة ساير أو الدفع النقدي في محطة الجبيل.',
    '/images/bus.jpg'
)
ON CONFLICT (slug) DO UPDATE SET
    title_en = EXCLUDED.title_en,
    title_ar = EXCLUDED.title_ar,
    origin_en = EXCLUDED.origin_en,
    destination_en = EXCLUDED.destination_en,
    connections_en = EXCLUDED.connections_en,
    price_aed = EXCLUDED.price_aed,
    updated_at = NOW();

-- =============================================================================
-- 4. GOOGLE_PLACES_CACHE TABLE
--    Persists authentic Google Places API (New) & SerpApi Google Maps records
--    (real venue photos, menu photos, phone numbers, hours, ratings, reviews).
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.google_places_cache (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    google_place_id             TEXT NOT NULL UNIQUE,
    serpapi_data_id             TEXT,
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
    name_en                     TEXT NOT NULL,
    name_ar                     TEXT NOT NULL,
    formatted_address           TEXT,
    lat                         DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN 22.0 AND 26.5),
    lng                         DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN 51.0 AND 56.5),
    phone_number                TEXT,
    website_url                 TEXT,
    google_maps_url             TEXT,
    menu_url                    TEXT,
    rating                      NUMERIC(2,1) CHECK (rating IS NULL OR (rating BETWEEN 0.0 AND 5.0)),
    review_count                INTEGER NOT NULL DEFAULT 0 CHECK (review_count >= 0),
    price_level                 TEXT,
    open_now                    BOOLEAN,
    opening_hours_text          TEXT,
    weekday_descriptions_json   JSONB NOT NULL DEFAULT '[]'::jsonb,
    photos_json                 JSONB NOT NULL DEFAULT '[]'::jsonb,
    menu_photos_json            JSONB NOT NULL DEFAULT '[]'::jsonb,
    reviews_json                JSONB NOT NULL DEFAULT '[]'::jsonb,
    editorial_summary           TEXT,
    wheelchair_accessible       BOOLEAN,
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

DROP TRIGGER IF EXISTS trg_google_places_cache_updated_at ON public.google_places_cache;
CREATE TRIGGER trg_google_places_cache_updated_at
    BEFORE UPDATE ON public.google_places_cache
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.google_places_cache ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.google_places_cache TO anon, authenticated;
-- The places-proxy Edge Function writes the cache with the server (secret) key, which runs as service_role
GRANT SELECT, INSERT, UPDATE ON public.google_places_cache TO service_role;

DROP POLICY IF EXISTS "Public read access on google_places_cache" ON public.google_places_cache;
CREATE POLICY "Public read access on google_places_cache"
    ON public.google_places_cache
    FOR SELECT
    TO anon, authenticated
    USING (true);

