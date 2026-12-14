// Shared geolocation, debounced reverse-geocoding (with cache), and place search helpers.

const reverseCache = new Map();
let pendingDebounceTimer = null;

function formatShortAddress(data, lat, lng) {
  const a = data?.address || {};
  const parts = [];
  if (a.road) parts.push(a.road);
  if (a.suburb || a.neighbourhood) parts.push(a.suburb || a.neighbourhood);
  if (a.city || a.town || a.village) parts.push(a.city || a.town || a.village);
  if (a.state) parts.push(a.state);
  return parts.length > 0
    ? parts.join(', ')
    : `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E`;
}

/**
 * Reverse-geocode coordinates via Nominatim with an in-memory rounded-grid cache
 * (~11m precision) to respect Nominatim rate limits.
 */
export async function reverseGeocode(lat, lng, { short = false } = {}) {
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}:${short ? 'short' : 'full'}`;
  if (reverseCache.has(cacheKey)) {
    return reverseCache.get(cacheKey);
  }

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json`,
      { headers: { 'Accept-Language': 'en' } }
    );
    if (res.ok) {
      const data = await res.json();
      const addr = short
        ? formatShortAddress(data, lat, lng)
        : (data.display_name ?? `${lat.toFixed(5)}, ${lng.toFixed(5)}`);
      reverseCache.set(cacheKey, addr);
      return addr;
    }
  } catch {
    // Fallback to formatted coordinate string
  }

  return short
    ? `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E`
    : `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

/**
 * Debounced wrapper (400ms) for interactive map marker drags/clicks.
 */
export function reverseGeocodeDebounced(lat, lng, options = {}) {
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}:${options.short ? 'short' : 'full'}`;
  if (reverseCache.has(cacheKey)) {
    return Promise.resolve(reverseCache.get(cacheKey));
  }
  return new Promise((resolve) => {
    if (pendingDebounceTimer) clearTimeout(pendingDebounceTimer);
    pendingDebounceTimer = setTimeout(async () => {
      const addr = await reverseGeocode(lat, lng, options);
      resolve(addr);
    }, 400);
  });
}

/**
 * Multi-tier current location detector:
 * 1. Browser Geolocation API (Wi-Fi/GPS)
 * 2. IP Geolocation fallback (BigDataCloud client API)
 */
export async function detectCurrentLocation({ timeout = 5500 } = {}) {
  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    try {
      const pos = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout,
          maximumAge: 60000,
        });
      });
      return {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        source: 'gps',
      };
    } catch {
      // Fall through to IP geolocation
    }
  }

  try {
    const res = await fetch('https://api.bigdatacloud.net/data/reverse-geocode-client');
    if (res.ok) {
      const data = await res.json();
      if (data.latitude && data.longitude) {
        return {
          lat: data.latitude,
          lng: data.longitude,
          source: 'ip',
        };
      }
    }
  } catch {
    // Unable to detect location
  }

  return null;
}

/**
 * Forward-geocode a place/landmark query using OpenStreetMap Nominatim.
 */
export async function searchPlace(query) {
  if (!query?.trim()) return null;
  const res = await fetch(
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query.trim())}&format=json&limit=1`,
    { headers: { 'Accept-Language': 'en' } }
  );
  if (!res.ok) throw new Error('Search service unavailable');
  const data = await res.json();
  if (data && data.length > 0) {
    return {
      lat: parseFloat(data[0].lat),
      lng: parseFloat(data[0].lon),
      displayName: data[0].display_name,
    };
  }
  return null;
}
