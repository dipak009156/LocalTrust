import { useNavigate, useLocation } from 'react-router-dom';
import { useState, useEffect, useRef, useCallback } from 'react';
import { detectCurrentLocation, reverseGeocodeDebounced, searchPlace } from '../../utils/location';

/**
 * AddressPicker — Customer selects service location
 * Uses Leaflet + OpenStreetMap + Nominatim.
 * Supports:
 * 1. Fast browser Wi-Fi/GPS geolocation
 * 2. Automatic IP geolocation fallback for desktop PCs
 * 3. Area / landmark search input
 * 4. Click & drag pin on map
 * On confirm → navigates to returnTo route with { lat, lng, address } in state.
 */
export default function AddressPicker() {
  const navigate    = useNavigate();
  const location    = useLocation();

  const { returnTo = '/customer/book', ...callerState } = location.state ?? {};

  const mapRef     = useRef(null);
  const leafletMap = useRef(null);
  const markerRef  = useRef(null);

  const [coords,      setCoords]      = useState(null);
  const [address,     setAddress]     = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [locating,    setLocating]    = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [geoError,    setGeoError]    = useState('');

  // ── Reverse-geocode helper (debounced + cached) ──────────────────────────
  const updateLocation = useCallback(async (lat, lng, zoom = null) => {
    setCoords({ lat, lng });
    if (zoom && leafletMap.current) {
      leafletMap.current.setView([lat, lng], zoom);
    }
    markerRef.current?.setLatLng([lat, lng]);
    const addr = await reverseGeocodeDebounced(lat, lng);
    setAddress(addr);
    return addr;
  }, []);

  // ── Multi-tier Location Detection ──────────────────────────────────────────
  const detectLocationSilently = useCallback(async () => {
    const detected = await detectCurrentLocation({ timeout: 5000 });
    if (detected) {
      await updateLocation(detected.lat, detected.lng, detected.source === 'gps' ? 16 : 14);
    }
  }, [updateLocation]);

  // ── Init Leaflet map ──────────────────────────────────────────────────────
  useEffect(() => {
    if (leafletMap.current) return;

    if (!document.getElementById('leaflet-css')) {
      const link   = document.createElement('link');
      link.id      = 'leaflet-css';
      link.rel     = 'stylesheet';
      link.href    = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }

    import('leaflet').then((L) => {
      if (!mapRef.current || leafletMap.current) return;
      const initialLat = 19.0760;
      const initialLng = 72.8777;

      const map = L.map(mapRef.current, { zoomControl: false }).setView([initialLat, initialLng], 12);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
      }).addTo(map);

      L.control.zoom({ position: 'bottomright' }).addTo(map);

      const icon = L.icon({
        iconUrl:    'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
        iconSize:   [25, 41],
        iconAnchor: [12, 41],
        shadowUrl:  'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
        shadowSize: [41, 41],
      });

      const marker = L.marker([initialLat, initialLng], { icon, draggable: true }).addTo(map);

      marker.on('dragend', (e) => {
        const { lat, lng } = e.target.getLatLng();
        updateLocation(lat, lng);
      });

      map.on('click', (e) => {
        const { lat, lng } = e.latlng;
        marker.setLatLng([lat, lng]);
        updateLocation(lat, lng);
      });

      leafletMap.current = map;
      markerRef.current  = marker;

      updateLocation(initialLat, initialLng);
      detectLocationSilently();
    });

    return () => {
      leafletMap.current?.remove();
      leafletMap.current = null;
    };
  }, [updateLocation, detectLocationSilently]);

  const useGPS = async () => {
    setLocating(true);
    setGeoError('');

    const detected = await detectCurrentLocation({ timeout: 6000 });
    if (detected) {
      await updateLocation(detected.lat, detected.lng, detected.source === 'gps' ? 16 : 14);
      setLocating(false);
      return;
    }

    setGeoError('GPS signal is unavailable on this device. You can type your area in the search bar or drag the pin on the map.');
    setLocating(false);
  };

  // ── Area / Landmark Search ────────────────────────────────────────────────
  const handleSearch = async (e) => {
    e?.preventDefault();
    if (!searchQuery.trim()) return;
    setIsSearching(true);
    setGeoError('');

    try {
      const result = await searchPlace(searchQuery);
      if (result) {
        await updateLocation(result.lat, result.lng, 15);
      } else {
        setGeoError(`Could not find "${searchQuery}". Please drag the pin on the map or try another search.`);
      }
    } catch {
      setGeoError('Search service temporarily unavailable. Please drag the pin on the map.');
    } finally {
      setIsSearching(false);
    }
  };

  const handleConfirm = () => {
    if (!address) return;
    navigate(returnTo, {
      replace: true,
      state: {
        ...callerState,
        lat:     coords?.lat ?? null,
        lng:     coords?.lng ?? null,
        address,
      },
    });
  };

  return (
    <div className="flex flex-col h-full bg-gray-50 relative">
      {/* Header */}
      <div className="bg-white px-6 py-4 sticky top-0 z-10 border-b border-gray-100 flex items-center gap-3 shadow-sm">
        <button onClick={() => navigate(-1)} className="w-10 h-10 flex items-center justify-center rounded-full bg-gray-50 text-gray-900 hover:bg-gray-100 transition-colors">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
        </button>
        <h1 className="text-xl font-extrabold text-gray-900">Select Service Location</h1>
        <button
          type="button"
          onClick={useGPS}
          disabled={locating}
          className="ml-auto flex items-center gap-1.5 text-xs font-bold text-blue-700 bg-blue-50 px-3.5 py-2 rounded-full border border-blue-200 hover:bg-blue-100 transition-colors disabled:opacity-60"
        >
          {locating ? (
            <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
            </svg>
          ) : '📍'}
          {locating ? 'Locating…' : 'Use My Location'}
        </button>
      </div>

      {/* Search Bar */}
      <div className="bg-white px-6 py-2.5 border-b border-gray-100">
        <form onSubmit={handleSearch} className="flex gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search locality, street, landmark, or city..."
            className="flex-1 bg-gray-50 border border-gray-300 rounded-xl px-4 py-2 text-sm font-medium focus:border-blue-600 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={isSearching || !searchQuery.trim()}
            className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            {isSearching ? '...' : 'Search'}
          </button>
        </form>
      </div>

      {/* Map View */}
      <div ref={mapRef} className="flex-1" style={{ minHeight: '300px' }} />

      {/* Bottom Sheet */}
      <div className="bg-white rounded-t-3xl p-6 shadow-[0_-10px_40px_rgba(0,0,0,0.1)] relative z-10 -mt-6">
        <div className="w-12 h-1.5 bg-gray-200 rounded-full mx-auto mb-4" />
        <h2 className="text-base font-extrabold text-gray-900 mb-1">Service Address</h2>

        {geoError && (
          <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl p-3 mb-3 text-xs font-semibold text-amber-800">
            <span className="text-base shrink-0">⚠️</span>
            <span>{geoError}</span>
          </div>
        )}

        <textarea
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          rows={3}
          className="w-full bg-gray-50 border border-gray-200 rounded-2xl p-3.5 text-sm font-semibold text-gray-900 outline-none focus:border-blue-700 resize-none mb-4"
          placeholder="Drop a pin on the map, tap 'Use My Location', or type your address…"
        />

        <button
          onClick={handleConfirm}
          disabled={!address}
          className={`w-full font-bold py-3.5 rounded-2xl shadow-lg transition-colors
            ${address ? 'bg-blue-700 text-white shadow-blue-200 hover:bg-blue-800' : 'bg-gray-200 text-gray-400 cursor-not-allowed'}`}
        >
          Confirm Location
        </button>
      </div>
    </div>
  );
}