import { useFlow } from '../../store/useFlow';
import { useEffect, useState, useRef, useCallback } from 'react';
import { detectCurrentLocation, reverseGeocodeDebounced, searchPlace } from '../../utils/location';

const CITY_COORDS = {
  Solapur:    [17.6599, 75.9064],
  Pune:       [18.5204, 73.8567],
  Mumbai:     [19.0760, 72.8777],
  Nashik:     [19.9975, 73.7898],
  Nagpur:     [21.1458, 79.0882],
  Aurangabad: [19.8762, 75.3433],
  Kolhapur:   [16.7050, 74.2433],
  Sangli:     [16.8524, 74.5815],
  Lucknow:    [26.8467, 80.9462],
  Indore:     [22.7196, 75.8577],
  Patna:      [25.5941, 85.1376],
  Surat:      [21.1702, 72.8311],
};

/**
 * LocationStep — Worker onboarding Step 2
 * Worker sets their service base location.
 * Supports:
 * 1. Fast browser Wi-Fi/GPS geolocation
 * 2. Automatic IP geolocation fallback
 * 3. Area/landmark text search via OpenStreetMap
 * 4. Draggable pin & click-to-place on map
 * 5. Automatic city centering based on Step 1 selection
 */
export default function LocationStep() {
  const { profile, radius, setRadius, setStep, setLocation } = useFlow();

  const mapRef      = useRef(null);
  const leafletMap  = useRef(null);
  const markerRef   = useRef(null);
  const circleRef   = useRef(null);

  const [address, setAddress]         = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [locating, setLocating]       = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError]             = useState('');

  const reverseGeocode = useCallback(async (lat, lng) => {
    const addr = await reverseGeocodeDebounced(lat, lng);
    setAddress(addr);
    setLocation({ lat, lng, address: addr });
    return addr;
  }, [setLocation]);

  const defaultCoords = (profile?.city && CITY_COORDS[profile.city]) || [19.0760, 72.8777];

  // ── Init Leaflet map ────────────────────────────────────────────────────────
  useEffect(() => {
    let mounted = true;

    if (!document.getElementById('leaflet-css')) {
      const link = document.createElement('link');
      link.id = 'leaflet-css';
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }

    import('leaflet').then((L) => {
      if (!mounted || !mapRef.current) return;

      if (leafletMap.current) {
        leafletMap.current.remove();
        leafletMap.current = null;
        markerRef.current  = null;
      }

      const map = L.map(mapRef.current, { zoomControl: true }).setView(defaultCoords, 13);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
      }).addTo(map);

      const icon = L.icon({
        iconUrl:    'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
        iconSize:   [25, 41],
        iconAnchor: [12, 41],
        popupAnchor:[1, -34],
        shadowUrl:  'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
        shadowSize: [41, 41],
      });

      const marker = L.marker(defaultCoords, { icon, draggable: true }).addTo(map);
      marker.bindPopup('Drag to set your exact base location').openPopup();

      const circle = L.circle(defaultCoords, {
        radius: (radius || 10) * 1000,
        color: '#2563eb',
        fillColor: '#3b82f6',
        fillOpacity: 0.12,
        weight: 2,
      }).addTo(map);

      marker.on('dragend', async (e) => {
        const { lat, lng } = e.target.getLatLng();
        circle.setLatLng([lat, lng]);
        reverseGeocode(lat, lng);
      });

      map.on('click', (e) => {
        const { lat, lng } = e.latlng;
        marker.setLatLng([lat, lng]);
        circle.setLatLng([lat, lng]);
        reverseGeocode(lat, lng);
      });

      leafletMap.current = map;
      markerRef.current  = marker;
      circleRef.current  = circle;

      // Ensure store has initial coordinates right away
      reverseGeocode(defaultCoords[0], defaultCoords[1]);
    });

    return () => {
      mounted = false;
      if (leafletMap.current) {
        leafletMap.current.remove();
        leafletMap.current = null;
        markerRef.current  = null;
        circleRef.current  = null;
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Update visual service radius circle whenever slider changes
  useEffect(() => {
    circleRef.current?.setRadius((radius || 10) * 1000);
  }, [radius]);

  // ── Helper to pan marker & map to specific coords ──────────────────────────
  const panToCoords = (lat, lng, zoom = 15) => {
    if (leafletMap.current) {
      leafletMap.current.setView([lat, lng], zoom);
      markerRef.current?.setLatLng([lat, lng]);
      circleRef.current?.setLatLng([lat, lng]);
      reverseGeocode(lat, lng);
    }
  };

  // ── Multi-tier Current Location Fetcher ─────────────────────────────────────
  const useMyLocation = async () => {
    setLocating(true);
    setError('');

    const detected = await detectCurrentLocation({ timeout: 6000 });
    if (detected) {
      panToCoords(detected.lat, detected.lng, detected.source === 'gps' ? 16 : 14);
      setLocating(false);
      return;
    }

    // Final Tier: City center fallback
    panToCoords(defaultCoords[0], defaultCoords[1], 13);
    setError(
      profile?.city
        ? `GPS is unavailable on your browser/device. We placed your pin in ${profile.city}. You can drag the pin, click the map, or search your area.`
        : 'GPS is unavailable. Please drag the pin on the map or search your area below.'
    );
    setLocating(false);
  };

  // ── Area / Landmark Search ────────────────────────────────────────────────
  const handleSearch = async (e) => {
    e?.preventDefault();
    if (!searchQuery.trim()) return;
    setIsSearching(true);
    setError('');

    try {
      const queryWithCity =
        profile?.city && !searchQuery.toLowerCase().includes(profile.city.toLowerCase())
          ? `${searchQuery.trim()}, ${profile.city}`
          : searchQuery.trim();

      const result = await searchPlace(queryWithCity);
      if (result) {
        panToCoords(result.lat, result.lng, 15);
      } else {
        setError(`Could not find "${searchQuery}". Please drag the pin on the map or try another area.`);
      }
    } catch {
      setError('Search temporarily unavailable. Please click or drag the pin on the map.');
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <button onClick={() => setStep('profile')} className="text-slate-400 hover:text-slate-700 transition-colors">←</button>
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900 mb-0.5">Service Area</h2>
          <p className="text-slate-500 text-sm">
            {profile?.city ? `Setting base location for ${profile.city}` : 'Drop a pin at your home / base location'}
          </p>
        </div>
      </div>

      {/* Area Search Box */}
      <form onSubmit={handleSearch} className="flex gap-2">
        <input
          type="text"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder={profile?.city ? `Search area in ${profile.city} (e.g. Market, Station)...` : "Search area or landmark..."}
          className="flex-1 px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:border-blue-600 focus:bg-white focus:outline-none font-medium"
        />
        <button
          type="submit"
          disabled={isSearching || !searchQuery.trim()}
          className="px-4 py-2.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl transition-colors disabled:opacity-50"
        >
          {isSearching ? '...' : 'Search'}
        </button>
      </form>

      {/* Map View */}
      <div
        ref={mapRef}
        className="w-full rounded-2xl overflow-hidden border border-slate-200"
        style={{ height: '220px' }}
      />

      {/* GPS button */}
      <button
        type="button"
        onClick={useMyLocation}
        disabled={locating}
        className="w-full flex items-center justify-center gap-2 py-3 border-2 border-blue-600 text-blue-600 font-bold rounded-2xl text-sm hover:bg-blue-50 transition-colors disabled:opacity-50"
      >
        <span>{locating ? '⏳' : '📍'}</span>
        {locating ? 'Detecting location (GPS / Network)...' : 'Use My Current Location'}
      </button>

      {/* Notice / Error message */}
      {error && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs font-semibold text-amber-800 leading-relaxed">
          {error}
        </div>
      )}

      {/* Address preview */}
      {address && (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">Selected Location</p>
          <p className="text-sm font-semibold text-slate-800 leading-snug">{address}</p>
        </div>
      )}

      {/* Radius slider */}
      <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200">
        <div className="flex justify-between items-center mb-2">
          <span className="text-sm font-bold text-slate-700">Service Radius</span>
          <span className="text-sm font-extrabold text-blue-600">{radius} km</span>
        </div>
        <input
          type="range" min="5" max="30"
          value={radius}
          onChange={e => setRadius(Number(e.target.value))}
          className="w-full h-2 accent-blue-600 cursor-pointer"
        />
        <div className="flex justify-between text-xs text-slate-400 mt-1 font-medium">
          <span>5 km</span><span>30 km</span>
        </div>
      </div>

      <button
        onClick={() => setStep('skills')}
        className="w-full py-4 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-bold text-base transition-all active:scale-[0.98] shadow-lg shadow-blue-100"
      >
        Continue
      </button>
    </div>
  );
}