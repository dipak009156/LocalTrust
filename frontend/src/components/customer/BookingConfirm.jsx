import { useNavigate, useLocation } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { ArrowLeft, MapPin, ShieldCheck } from 'lucide-react';
import api from '../../utils/api';
import { detectCurrentLocation, reverseGeocode } from '../../utils/location';

export default function BookingConfirm() {
  const navigate  = useNavigate();
  const location  = useLocation();

  // Passed from Category.jsx via Link state
  const {
    categoryId,
    categoryName = 'Service',
    price        = 0,
  } = location.state ?? {};

  const [address, setAddress]   = useState(location.state?.address || '');
  const [lat, setLat]           = useState(location.state?.lat || null);
  const [lng, setLng]           = useState(location.state?.lng || null);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');
  const [note, setNote]         = useState(location.state?.note || '');
  const [locating, setLocating] = useState(!location.state?.address);
  const [geoError, setGeoError] = useState('');
  const [showEscrowPay, setShowEscrowPay] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('sim_wallet');

  // Auto-detect location on mount (fast browser geolocation -> IP geolocation fallback)
  useEffect(() => {
    if (address) return;
    let active = true;

    const detect = async () => {
      const detected = await detectCurrentLocation({ timeout: 5000 });
      if (!active) return;
      if (detected) {
        setLat(detected.lat);
        setLng(detected.lng);
        const addr = await reverseGeocode(detected.lat, detected.lng);
        if (active) {
          setAddress(addr);
          setLocating(false);
        }
        return;
      }
      setLocating(false);
      setGeoError("Could not auto-detect location. Tap 'Edit' to pick your address on the map.");
    };

    detect();
    return () => { active = false; };
  }, [address]);

  if (!categoryId) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-gray-50 p-6 text-center gap-4">
        <span className="text-4xl">🛠️</span>
        <h2 className="text-xl font-extrabold text-gray-900">No service selected</h2>
        <p className="text-sm text-gray-500 max-w-xs">Choose a service category first to continue with booking.</p>
        <button
          onClick={() => navigate('/customer/home')}
          className="bg-blue-700 text-white font-bold px-6 py-3 rounded-2xl shadow-md hover:bg-blue-800"
        >
          Browse Services
        </button>
      </div>
    );
  }

  const handleConfirm = async () => {
    if (!categoryId) { setError('No service selected. Go back and try again.'); return; }
    if (!address)    { setError('Please provide a service address.'); return; }

    setLoading(true);
    setError('');

    try {
      const { data } = await api.post('/booking', {
        categoryId,
        address,
        lat:           lat   ?? null,
        lng:           lng   ?? null,
        problemDesc:   note  || null,
        paymentMethod,
      });

      // Navigate to Waiting screen with bookingId + simulated escrow record
      navigate('/customer/waiting', { state: { bookingId: data.id, escrow: data.escrow } });
    } catch (err) {
      setError(err.response?.data?.message || 'Booking failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-gray-50 relative">
      <div className="bg-white px-6 py-5 sticky top-0 z-10 border-b border-gray-100 flex items-center gap-4">
        <button onClick={() => navigate(-1)} className="w-10 h-10 flex items-center justify-center rounded-full bg-gray-50 text-gray-900 hover:bg-gray-100 transition-colors">
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-xl font-extrabold text-gray-900">Confirm Booking</h1>
      </div>

      <div className="p-6 flex flex-col gap-6 overflow-y-auto pb-32 max-w-2xl mx-auto w-full">
        <div className="text-center py-4">
          <h2 className="text-3xl font-extrabold text-gray-900">{categoryName}</h2>
          <p className="text-blue-700 font-bold text-2xl mt-1">₹{price}</p>
        </div>

        {/* Address */}
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold text-gray-900 text-lg">Service Address</h3>
            <button
              onClick={() => navigate('/customer/address-picker', {
                state: { returnTo: '/customer/book', categoryId, categoryName, price, note },
              })}
              className="text-blue-700 text-sm font-bold hover:underline"
            >
              Edit
            </button>
          </div>
          {locating ? (
            <div className="flex gap-4 items-start bg-blue-50 p-4 rounded-xl border border-blue-100">
              <div className="w-12 h-12 bg-blue-100 rounded-xl shrink-0 flex items-center justify-center">
                <svg className="animate-spin w-6 h-6 text-blue-700" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
              </div>
              <p className="text-sm font-semibold text-blue-700 leading-relaxed pt-1">Detecting your location…</p>
            </div>
          ) : address ? (
            <div className="flex gap-4 items-start bg-gray-50 p-4 rounded-xl border border-gray-200">
              <div className="w-12 h-12 bg-blue-100 rounded-xl shrink-0 flex items-center justify-center text-blue-700">
                <MapPin size={24} />
              </div>
              <p className="text-sm font-semibold text-gray-900 leading-relaxed">{address}</p>
            </div>
          ) : geoError ? (
            <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-sm font-semibold text-amber-800">
              ⚠️ {geoError}
            </div>
          ) : (
            <div className="bg-gray-50 border-2 border-dashed border-gray-200 rounded-xl p-4 text-center text-gray-400 text-sm">
              Tap 'Edit' to set your address
            </div>
          )}
        </div>

        {/* Optional note */}
        <div>
          <label className="text-sm font-bold text-gray-900 mb-2 block">Problem Description (optional)</label>
          <textarea
            value={note}
            onChange={e => setNote(e.target.value)}
            rows={3}
            className="w-full bg-white border border-gray-200 rounded-2xl p-4 text-sm font-medium text-gray-900 outline-none focus:border-blue-700 resize-none"
            placeholder="Describe the problem e.g. 'kitchen tap leaking badly'"
          />
        </div>

        {/* Bill */}
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col gap-4">
          <div className="flex justify-between text-sm font-bold text-gray-600">
            <span>Service fee</span>
            <span>₹{price}</span>
          </div>
          <div className="flex justify-between text-sm font-bold text-gray-600">
            <span>Platform fee</span>
            <span className="text-green-600">Free</span>
          </div>
          <div className="h-px w-full bg-gray-100 my-1" />
          <div className="flex justify-between text-xl font-black text-gray-900">
            <span>Total to pay</span>
            <span className="text-blue-700">₹{price}</span>
          </div>
        </div>

        <div className="bg-blue-50 border border-blue-100 rounded-2xl p-5 flex gap-4 text-sm font-bold text-blue-900">
          <ShieldCheck size={24} className="shrink-0 text-blue-700" />
          <div className="leading-relaxed">
            <p>Pay into Simulated Escrow first — no real bank linking needed.</p>
            <p className="text-xs font-semibold text-blue-700 mt-1">
              1. Held in Escrow → 2. Both Agree (OTP &amp; Proof) → 3. Released to Worker or Refunded/Split.
            </p>
          </div>
        </div>

        {error && <p className="text-red-500 text-sm font-semibold text-center">{error}</p>}
      </div>

      <div className="absolute bottom-0 left-0 right-0 p-6 bg-white border-t border-gray-100">
        <div className="max-w-2xl mx-auto w-full">
          <button
            onClick={() => setShowEscrowPay(true)}
            disabled={loading || !address}
            className={`w-full font-black py-4 rounded-2xl shadow-xl transition-all active:scale-[0.98] text-lg flex items-center justify-center gap-2
              ${loading || !address
                ? 'bg-gray-200 text-gray-400 cursor-not-allowed shadow-none'
                : 'bg-blue-700 text-white shadow-blue-200 hover:bg-blue-800'}`}
          >
            {`Pay & Hold in Escrow — ₹${price}`}
          </button>
        </div>
      </div>

      {/* Simulated Escrow Payment Sheet (no account linking needed) */}
      {showEscrowPay && (
        <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-0 sm:p-6">
          <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 bg-blue-50 text-blue-700 rounded-xl flex items-center justify-center">
                  <ShieldCheck size={22} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-gray-900">Simulated Escrow Payment</h3>
                  <p className="text-xs font-semibold text-gray-500">Demo funds only · No bank linking required</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEscrowPay(false)}
                className="text-gray-400 hover:text-gray-700 font-bold text-sm px-2 py-1"
              >
                ✕
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs font-semibold text-slate-700 space-y-1">
              <p className="font-extrabold text-slate-900">How LocalTrust Escrow Works:</p>
              <p>1. Your demo payment of <span className="font-black text-blue-700">₹{price}</span> is locked in platform escrow.</p>
              <p>2. Worker shares arrival OTP &amp; both approve any price changes.</p>
              <p>3. Funds release only after you confirm completion (or dispute refund/split).</p>
            </div>

            <div className="space-y-2.5">
              {[
                { id: 'sim_wallet', label: 'Simulated Escrow Wallet', sub: 'Demo Balance: ₹10,000 · Instant Hold', icon: '👛' },
                { id: 'sim_upi', label: 'Fake UPI Sandbox', sub: 'No real UPI app or PIN required', icon: '📱' },
                { id: 'sim_card', label: 'Demo Escrow Card', sub: 'Test authorization · Zero real charge', icon: '💳' },
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaymentMethod(opt.id)}
                  className={`w-full p-3.5 rounded-2xl border-2 text-left flex items-center gap-3 transition-all ${
                    paymentMethod === opt.id
                      ? 'border-blue-700 bg-blue-50/70'
                      : 'border-gray-200 bg-white hover:border-gray-300'
                  }`}
                >
                  <span className="text-2xl">{opt.icon}</span>
                  <div className="flex-1">
                    <p className="text-sm font-extrabold text-gray-900">{opt.label}</p>
                    <p className="text-xs font-medium text-gray-500">{opt.sub}</p>
                  </div>
                  <span className={`w-4 h-4 rounded-full border-2 ${paymentMethod === opt.id ? 'border-blue-700 bg-blue-700' : 'border-gray-300'}`} />
                </button>
              ))}
            </div>

            {error && <p className="text-red-500 text-xs font-semibold text-center">{error}</p>}

            <button
              type="button"
              onClick={handleConfirm}
              disabled={loading}
              className="w-full bg-blue-700 text-white font-black py-4 rounded-2xl shadow-lg shadow-blue-200 hover:bg-blue-800 transition-all disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
                  </svg>
                  Locking Escrow Hold…
                </>
              ) : `Authorize Fake Escrow Hold — ₹${price}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
