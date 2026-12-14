/**
 * Bookings happen on Google, not in Athar: a place's Google Maps page shows Google's own
 * "Reserve a table", "Book online" or hotel-price options wherever the venue supports them.
 */
export function googleMapsPlaceUrl(place: {
  name_en?: string;
  title_en?: string;
  town?: string;
  lat?: number | null;
  lng?: number | null;
  google_place_id?: string | null;
  google_maps_url?: string | null;
}): string {
  if (place.google_maps_url && /^https:\/\/(www\.)?(google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl)/.test(place.google_maps_url)) {
    return place.google_maps_url;
  }
  const name = place.name_en || place.title_en || '';
  const query = [name, place.town].filter(Boolean).join(', ');
  const params = new URLSearchParams({ api: '1', query: query || `${place.lat},${place.lng}` });
  if (place.google_place_id) params.set('query_place_id', place.google_place_id);
  return `https://www.google.com/maps/search/?${params.toString()}`;
}
