import { useNavigate, useLocation } from 'react-router-dom';
import { useState, useEffect } from 'react';
import api from '../../utils/api';

const STATUS_BADGE = {
  pending:     'bg-amber-100 text-amber-700',
  accepted:    'bg-blue-100 text-blue-700',
  in_progress: 'bg-indigo-100 text-indigo-700',
  completed:   'bg-purple-100 text-purple-700',
  confirmed:   'bg-green-100 text-green-700',
  disputed:    'bg-red-100 text-red-700',
  cancelled:   'bg-gray-100 text-gray-500',
};

export default function BookingDetail() {
  const navigate = useNavigate();
  const location = useLocation();
  const bookingId = location.state?.bookingId;

  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = bookingId
          ? await api.get(`/user/bookings/${bookingId}`)
          : await api.get('/user/bookings/active');
        if (active) setBooking(res.data);
      } catch (err) {
        if (active) setError(err.response?.data?.message || 'Booking not found.');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [bookingId]);

  const handleDownloadInvoice = () => {
    if (!booking) return;
    const total = booking.finalPrice ?? booking.basePrice ?? 0;
    const text = [
      'LocalTrust / TrustWork Invoice',
      '================================',
      `Booking ID : ${booking.id}`,
      `Service    : ${booking.category?.name || 'Service'}`,
      `Status     : ${booking.status}`,
      `Date       : ${new Date(booking.createdAt).toLocaleString('en-IN')}`,
      `Address    : ${booking.address}`,
      `Worker     : ${booking.worker?.name || 'Unassigned'}`,
      `Base Price : ₹${booking.basePrice}`,
      `Total Paid : ₹${total}`,
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `LocalTrust_Invoice_${booking.id.slice(0, 8)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="flex flex-col h-full bg-gray-50 items-center justify-center">
        <div className="w-10 h-10 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="flex flex-col h-full bg-gray-50 items-center justify-center p-6 text-center gap-4">
        <p className="text-gray-600 font-bold">{error || 'No booking selected.'}</p>
        <button onClick={() => navigate('/customer/bookings')} className="bg-blue-700 text-white font-bold px-6 py-3 rounded-2xl">
          Go to My Bookings
        </button>
      </div>
    );
  }

  const totalAmount = booking.finalPrice ?? booking.basePrice ?? 0;
  const workerName = booking.worker?.name || 'Pending Assignment';

  return (
    <div className="flex flex-col h-full bg-gray-50 relative">
      <div className="bg-white px-6 py-5 sticky top-0 z-10 border-b border-gray-100 flex items-center gap-4">
        <button onClick={() => navigate(-1)} className="w-10 h-10 flex items-center justify-center rounded-full bg-gray-50 text-gray-900">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
        </button>
        <h1 className="text-xl font-extrabold text-gray-900">Booking Details</h1>
      </div>

      <div className="p-6 flex flex-col gap-6 overflow-y-auto pb-32 max-w-2xl mx-auto w-full">
        <div className="flex justify-between items-center bg-white p-4 rounded-2xl shadow-sm border border-gray-100">
          <div>
            <h2 className="text-lg font-extrabold text-gray-900">{booking.category?.name || 'Service'}</h2>
            <p className="text-sm font-semibold text-gray-500">
              {new Date(booking.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
            </p>
          </div>
          <span className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wide ${STATUS_BADGE[booking.status] || 'bg-gray-100 text-gray-600'}`}>
            {booking.status.replace('_', ' ')}
          </span>
        </div>

        {booking.worker && (
          <div>
            <h3 className="font-extrabold text-gray-900 mb-3 text-sm">Professional</h3>
            <button
              onClick={() => navigate('/customer/worker-detail', { state: { workerId: booking.worker.id, categoryId: booking.categoryId, categoryName: booking.category?.name, price: booking.basePrice } })}
              className="w-full text-left bg-white p-4 rounded-2xl shadow-sm border border-gray-100 flex items-center gap-4 hover:border-blue-300 transition-colors"
            >
              <div className="w-14 h-14 rounded-full bg-blue-100 text-blue-700 font-black text-xl flex items-center justify-center border border-blue-200">
                {workerName.charAt(0).toUpperCase()}
              </div>
              <div>
                <p className="text-base font-bold text-gray-900">{workerName}</p>
                <div className="flex items-center gap-1 mt-1 text-sm font-semibold">
                  <span className="text-orange-500">★ {(booking.worker.avgRating || 0).toFixed(1)}</span>
                  <span className="text-gray-400 text-xs">({booking.worker.totalJobs || 0} jobs)</span>
                </div>
              </div>
            </button>
          </div>
        )}

        <div>
          <h3 className="font-extrabold text-gray-900 mb-3 text-sm">Service Address</h3>
          <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 text-sm font-semibold text-gray-700">
            📍 {booking.address}
          </div>
        </div>

        <div>
          <h3 className="font-extrabold text-gray-900 mb-3 text-sm">Payment Details</h3>
          <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 flex flex-col gap-3">
            <div className="flex justify-between text-sm font-semibold text-gray-600">
              <span>Service Fee</span>
              <span>₹{booking.basePrice}</span>
            </div>
            {booking.finalPrice && booking.finalPrice !== booking.basePrice && (
              <div className="flex justify-between text-sm font-semibold text-gray-600">
                <span>Approved Adjustment</span>
                <span>₹{booking.finalPrice}</span>
              </div>
            )}
            <div className="h-px w-full bg-gray-100 my-1"></div>
            <div className="flex justify-between text-base font-extrabold text-gray-900">
              <span>Total</span>
              <span className="text-blue-700">₹{totalAmount}</span>
            </div>
            {booking.escrow && (
              <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 flex items-center justify-between text-xs font-bold text-blue-900">
                <span>🛡️ Escrow Status: <span className="uppercase">{booking.escrow.status}</span></span>
                {booking.escrow.razorpayOrderId && (
                  <code className="font-mono text-[11px] text-blue-700">{booking.escrow.razorpayOrderId}</code>
                )}
              </div>
            )}
            <button onClick={handleDownloadInvoice} className="text-blue-700 text-xs font-bold text-left mt-1 underline">
              Download Invoice
            </button>
          </div>
        </div>

        {['in_progress', 'completed', 'confirmed'].includes(booking.status) && !booking.dispute && (
          <div>
            <h3 className="font-extrabold text-gray-900 mb-3 text-sm">Need Help?</h3>
            <button
              onClick={() => navigate('/customer/dispute', { state: { bookingId: booking.id } })}
              className="w-full bg-white p-4 rounded-2xl shadow-sm border border-gray-100 text-sm font-bold text-gray-900 flex justify-between items-center hover:bg-gray-50 transition-colors"
            >
              Report an issue with this booking
              <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" /></svg>
            </button>
          </div>
        )}
      </div>

      <div className="absolute bottom-0 left-0 right-0 p-6 bg-white border-t border-gray-100">
        <div className="max-w-2xl mx-auto">
          <button
            onClick={() => navigate('/customer/book', { state: { categoryId: booking.categoryId, categoryName: booking.category?.name, price: booking.basePrice } })}
            className="w-full bg-blue-700 text-white font-bold py-4 rounded-2xl shadow-lg shadow-blue-200 hover:bg-blue-800 transition-colors"
          >
            Book Again
          </button>
        </div>
      </div>
    </div>
  );
}
