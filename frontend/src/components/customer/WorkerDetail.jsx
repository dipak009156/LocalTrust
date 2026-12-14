import { useNavigate, useLocation } from 'react-router-dom';
import { useState, useEffect } from 'react';
import api from '../../utils/api';

export default function WorkerDetail() {
  const navigate = useNavigate();
  const location = useLocation();
  const workerId = location.state?.workerId;
  const { categoryId, categoryName, price } = location.state ?? {};

  const [worker, setWorker] = useState(null);
  const [isFav, setIsFav] = useState(false);
  const [loading, setLoading] = useState(Boolean(workerId));

  useEffect(() => {
    if (!workerId) return;
    let active = true;
    Promise.all([
      api.get(`/booking/workers/${workerId}`),
      api.get('/user/favourites').catch(() => ({ data: [] })),
    ])
      .then(([wRes, fRes]) => {
        if (!active) return;
        setWorker(wRes.data);
        setIsFav(Array.isArray(fRes.data) && fRes.data.some(f => f.id === workerId));
      })
      .catch(console.error)
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [workerId]);

  const toggleFavourite = async () => {
    if (!workerId) return;
    try {
      if (isFav) {
        await api.delete(`/user/favourites/${workerId}`);
        setIsFav(false);
      } else {
        await api.post(`/user/favourites/${workerId}`);
        setIsFav(true);
      }
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col h-full bg-gray-50 items-center justify-center">
        <div className="w-10 h-10 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!worker) {
    return (
      <div className="flex flex-col h-full bg-gray-50 items-center justify-center p-6 text-center gap-4">
        <p className="text-gray-600 font-bold">Worker profile unavailable.</p>
        <button onClick={() => navigate('/customer/home')} className="bg-blue-700 text-white font-bold px-6 py-3 rounded-2xl">
          Back to Home
        </button>
      </div>
    );
  }

  const primarySkill = worker.skills?.[0]?.category?.name || categoryName || 'Verified Partner';
  const yearsExp = Math.max(1, new Date().getFullYear() - new Date(worker.createdAt).getFullYear() + 1);

  return (
    <div className="flex flex-col h-full bg-gray-50 relative">
      <div className="bg-white px-6 py-5 sticky top-0 z-10 border-b border-gray-100 flex items-center justify-between">
        <button onClick={() => navigate(-1)} className="w-10 h-10 flex items-center justify-center rounded-full bg-gray-50 text-gray-900">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
        </button>
        <button
          onClick={toggleFavourite}
          className={`w-10 h-10 flex items-center justify-center rounded-full transition-colors ${isFav ? 'bg-red-500 text-white' : 'bg-red-50 text-red-500'}`}
          title={isFav ? 'Remove from favourites' : 'Save worker'}
        >
          <svg className="w-5 h-5 fill-current" viewBox="0 0 20 20"><path fillRule="evenodd" d="M3.172 5.172a4 4 0 015.656 0L10 6.343l1.172-1.171a4 4 0 115.656 5.656L10 17.657l-6.828-6.829a4 4 0 010-5.656z" clipRule="evenodd" /></svg>
        </button>
      </div>

      <div className="p-6 flex flex-col gap-6 overflow-y-auto pb-32 max-w-2xl mx-auto w-full">
        <div className="flex flex-col items-center text-center">
          <div className="w-24 h-24 rounded-full bg-blue-100 text-blue-700 font-black text-3xl flex items-center justify-center border-4 border-white shadow-md mb-4">
            {(worker.name || 'W').charAt(0).toUpperCase()}
          </div>
          <h2 className="text-2xl font-extrabold text-gray-900">{worker.name || 'Service Partner'}</h2>
          <p className="text-blue-700 font-bold text-sm mt-1">
            {primarySkill}{worker.city ? ` • ${worker.city}` : ''}
          </p>

          <div className="flex gap-4 mt-4">
            <div className="bg-white px-4 py-2 rounded-xl shadow-sm border border-gray-100 flex flex-col items-center">
              <span className="text-orange-500 font-bold flex items-center gap-1">
                {(worker.avgRating || 0).toFixed(1)} ★
              </span>
              <span className="text-[10px] text-gray-500 font-semibold uppercase">Rating</span>
            </div>
            <div className="bg-white px-4 py-2 rounded-xl shadow-sm border border-gray-100 flex flex-col items-center">
              <span className="text-gray-900 font-bold">{worker.totalJobs || 0}</span>
              <span className="text-[10px] text-gray-500 font-semibold uppercase">Jobs</span>
            </div>
            <div className="bg-white px-4 py-2 rounded-xl shadow-sm border border-gray-100 flex flex-col items-center">
              <span className="text-gray-900 font-bold">{yearsExp} Yr{yearsExp > 1 ? 's' : ''}</span>
              <span className="text-[10px] text-gray-500 font-semibold uppercase">On App</span>
            </div>
          </div>
        </div>

        <div>
          <h3 className="font-extrabold text-gray-900 mb-3 text-lg">Skills & Verification</h3>
          <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 flex flex-wrap gap-2">
            {worker.aadhaarVerified && (
              <span className="bg-green-50 text-green-700 border border-green-100 px-3 py-1 rounded-full text-xs font-bold">
                ✓ Aadhaar Verified
              </span>
            )}
            {worker.skills?.map(s => (
              <span key={s.id} className="bg-blue-50 text-blue-700 border border-blue-100 px-3 py-1 rounded-full text-xs font-bold">
                {s.category?.name}
              </span>
            ))}
          </div>
        </div>

        <div>
          <h3 className="font-extrabold text-gray-900 mb-3 text-lg">Recent Reviews</h3>
          {worker.reviews?.length > 0 ? (
            <div className="flex flex-col gap-3">
              {worker.reviews.map(r => (
                <div key={r.id} className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100">
                  <div className="flex justify-between mb-2">
                    <span className="text-sm font-bold text-gray-900">{r.user?.name || 'Customer'}</span>
                    <span className="text-orange-500 text-xs font-bold">★ {r.rating}</span>
                  </div>
                  <p className="text-xs text-gray-600 font-medium">{r.comment || 'Verified service completed.'}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 text-xs text-gray-400 font-semibold">
              No written reviews yet.
            </div>
          )}
        </div>
      </div>

      <div className="absolute bottom-0 left-0 right-0 p-6 bg-white border-t border-gray-100">
        <div className="max-w-2xl mx-auto">
          <button
            onClick={() => categoryId
              ? navigate('/customer/book', { state: { categoryId, categoryName, price } })
              : navigate('/customer/home')}
            className="w-full bg-blue-700 text-white font-bold py-4 rounded-2xl shadow-lg shadow-blue-200 hover:bg-blue-800 transition-colors"
          >
            Book Service
          </button>
        </div>
      </div>
    </div>
  );
}
