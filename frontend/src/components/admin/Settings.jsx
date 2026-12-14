import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import api from '../../utils/api';
import { logout } from '../../store/authSlice';
import { resetFlow } from '../../store/flowSlice';
import { clearToken } from '../../firebase/auth';

export default function Settings() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const auth = useSelector(s => s.auth);

  const [commission, setCommission] = useState(15);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingRate, setSavingRate] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const [showAddCategory, setShowAddCategory] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatEmoji, setNewCatEmoji] = useState('');
  const [newCatParent, setNewCatParent] = useState('');
  const [newCatPrice, setNewCatPrice] = useState('');

  const [toggles, setToggles] = useState({
    disputes: true,
    verifications: true,
    largeEscrow: false,
  });

  const fetchCategories = async () => {
    try {
      const res = await api.get('/admin/categories');
      setCategories(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    let ignore = false;
    Promise.all([
      api.get('/admin/categories'),
      api.get('/admin/settings'),
    ])
      .then(([catRes, setRes]) => {
        if (ignore) return;
        setCategories(catRes.data);
        if (setRes.data) {
          setCommission(setRes.data.commissionRate ?? 15);
          setToggles({
            disputes: Boolean(setRes.data.notifyDisputes),
            verifications: Boolean(setRes.data.notifyVerifications),
            largeEscrow: Boolean(setRes.data.notifyLargeEscrow),
          });
        }
      })
      .catch(console.error)
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => { ignore = true; };
  }, []);

  const handleSaveCommission = async () => {
    setSavingRate(true);
    setStatusMsg('');
    try {
      const { data } = await api.patch('/admin/settings', { commissionRate: Number(commission) });
      setCommission(data.settings.commissionRate);
      setStatusMsg(`Commission rate updated to ${data.settings.commissionRate}%`);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to save commission rate');
    } finally {
      setSavingRate(false);
    }
  };

  const handleAddCategory = async () => {
    if (!newCatName) return;
    try {
      await api.post('/admin/categories', {
        name: newCatName,
        iconUrl: newCatEmoji || null,
        parentId: newCatParent || null,
        fixedPrice: newCatPrice ? parseFloat(newCatPrice) : null,
      });
      await fetchCategories();
      setShowAddCategory(false);
      setNewCatName('');
      setNewCatEmoji('');
      setNewCatParent('');
      setNewCatPrice('');
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to add category');
    }
  };

  const handleRemoveCategory = async (id) => {
    if (!window.confirm('Are you sure you want to delete this category?')) return;
    try {
      await api.delete(`/admin/categories/${id}`);
      await fetchCategories();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete category');
    }
  };

  const handleToggle = async (key) => {
    const next = { ...toggles, [key]: !toggles[key] };
    setToggles(next);
    try {
      await api.patch('/admin/settings', {
        notifyDisputes: next.disputes,
        notifyVerifications: next.verifications,
        notifyLargeEscrow: next.largeEscrow,
      });
    } catch (err) {
      console.error(err);
    }
  };

  const handleExportAllData = async () => {
    try {
      const [stats, bookings, workers, customers] = await Promise.all([
        api.get('/admin/stats'),
        api.get('/admin/bookings'),
        api.get('/admin/workers?status=all'),
        api.get('/admin/customers'),
      ]);
      const dump = {
        exportedAt: new Date().toISOString(),
        stats: stats.data,
        bookings: bookings.data,
        workers: workers.data,
        customers: customers.data,
      };
      const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `localtrust_export_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      alert('Failed to export data');
    }
  };

  const handleLogout = () => {
    clearToken();
    dispatch(logout());
    dispatch(resetFlow());
    navigate('/admin-portal-xk92');
  };

  const adminName = auth.name || auth.user?.name || 'Admin';
  const adminPhone = auth.phone || auth.user?.phone || '—';

  return (
    <div className="flex flex-col gap-6 relative h-full">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">Platform Settings</h1>
        <p className="text-slate-500 font-medium mt-1">Configure core platform variables and preferences.</p>
      </div>

      <div className="grid grid-cols-2 gap-8 items-start">
        <div className="flex flex-col gap-8">
          {/* Platform Commission */}
          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-6">
            <h3 className="font-extrabold text-slate-900 mb-2 text-lg">Platform Commission</h3>
            <p className="text-sm text-slate-500 font-medium mb-4">The percentage deducted from every confirmed booking.</p>
            <div className="flex gap-4 items-center">
              <div className="relative w-32">
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={commission}
                  onChange={(e) => setCommission(e.target.value)}
                  className="w-full pl-4 pr-8 py-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 outline-none focus:border-indigo-600"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-slate-400">%</span>
              </div>
              <button
                onClick={handleSaveCommission}
                disabled={savingRate}
                className="bg-indigo-600 text-white font-bold px-6 py-3 rounded-xl shadow-md hover:bg-indigo-700 transition-colors disabled:opacity-50"
              >
                {savingRate ? 'Saving…' : 'Save'}
              </button>
            </div>
            {statusMsg && <p className="text-xs font-bold text-green-600 mt-3">✅ {statusMsg}</p>}
          </div>

          {/* Service Categories */}
          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-6 flex flex-col">
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-extrabold text-slate-900 text-lg">Service Categories</h3>
              <button onClick={() => setShowAddCategory(true)} className="text-indigo-600 font-bold text-sm hover:underline">+ Add New</button>
            </div>

            <div className="flex flex-col gap-3 max-h-[400px] overflow-y-auto pr-2">
              {loading ? <p className="text-slate-400 text-sm">Loading...</p> : categories.map(c => (
                <div key={c.id} className="flex flex-col gap-2">
                  <div className="bg-slate-50 border border-slate-100 rounded-xl p-3 flex justify-between items-center">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-lg shadow-sm">{c.iconUrl || '📁'}</div>
                      <span className="font-bold text-slate-900">{c.name}</span>
                    </div>
                    <button onClick={() => handleRemoveCategory(c.id)} className="text-red-500 hover:text-red-700 font-bold text-xs bg-red-50 px-2 py-1 rounded-md">Remove</button>
                  </div>
                  <div className="ml-8 flex flex-col gap-2">
                    {c.children?.map(sub => (
                      <div key={sub.id} className="bg-white border border-slate-100 rounded-xl p-2.5 flex justify-between items-center text-sm">
                        <span className="font-semibold text-slate-700">{sub.name} <span className="text-xs text-slate-400 font-medium ml-2">₹{sub.fixedPrice}</span></span>
                        <button onClick={() => handleRemoveCategory(sub.id)} className="text-slate-400 hover:text-red-500 font-bold text-[10px] uppercase">Remove</button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-8">
          {/* Admin Account */}
          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-6">
            <h3 className="font-extrabold text-slate-900 mb-4 text-lg">Admin Session</h3>
            <div className="flex items-center gap-4 mb-6">
              <div className="w-16 h-16 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-700 font-bold text-xl">
                {adminName.charAt(0).toUpperCase()}
              </div>
              <div>
                <p className="font-bold text-slate-900">{adminName}</p>
                <p className="text-sm font-semibold text-slate-500">+91 {adminPhone}</p>
              </div>
            </div>
            <button onClick={handleLogout} className="w-full bg-red-50 border border-red-200 text-red-600 font-bold py-3 rounded-xl hover:bg-red-100 transition-colors">
              Sign Out of Admin Portal
            </button>
          </div>

          {/* Notifications */}
          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-6">
            <h3 className="font-extrabold text-slate-900 mb-4 text-lg">Notification Preferences</h3>
            <div className="flex flex-col gap-1">
              {[
                { id: 'disputes', label: 'New Dispute Alerts', desc: 'Notify when a customer raises an issue' },
                { id: 'verifications', label: 'New Verifications', desc: 'Notify when a worker submits KYC' },
                { id: 'largeEscrow', label: 'Large Escrow Release', desc: 'Notify on payouts over ₹10k' }
              ].map(n => (
                <div key={n.id} className="py-3 border-b border-slate-100 last:border-0 flex justify-between items-center">
                  <div>
                    <p className="font-bold text-slate-900 text-sm">{n.label}</p>
                    <p className="text-xs font-semibold text-slate-500 mt-0.5">{n.desc}</p>
                  </div>
                  <button
                    onClick={() => handleToggle(n.id)}
                    className={`w-11 h-6 rounded-full p-1 transition-colors ${toggles[n.id] ? 'bg-indigo-600' : 'bg-slate-300'}`}
                  >
                    <div className={`w-4 h-4 bg-white rounded-full transition-transform ${toggles[n.id] ? 'translate-x-5' : 'translate-x-0'}`}></div>
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Data Export */}
          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-6">
            <h3 className="font-extrabold text-slate-900 mb-2 text-lg">Platform Data Export</h3>
            <p className="text-xs text-slate-500 font-medium mb-4">Download a full JSON snapshot of stats, bookings, workers, and customers.</p>
            <button onClick={handleExportAllData} className="w-full bg-slate-900 text-white font-bold py-3 rounded-xl hover:bg-black text-sm transition-colors">
              Export Platform JSON
            </button>
          </div>
        </div>
      </div>

      {/* Add Category Modal */}
      {showAddCategory && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm shadow-2xl animate-in zoom-in-95">
            <h3 className="text-xl font-extrabold text-slate-900 mb-4">Add Category</h3>

            <div className="flex flex-col gap-4 mb-6">
              <div className="flex gap-3">
                <div className="w-20">
                  <label className="text-xs font-bold text-slate-900 mb-2 block">Emoji/Icon</label>
                  <input
                    type="text"
                    value={newCatEmoji}
                    onChange={(e) => setNewCatEmoji(e.target.value)}
                    placeholder="💧"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-center text-lg outline-none focus:border-indigo-600"
                  />
                </div>
                <div className="flex-1">
                  <label className="text-xs font-bold text-slate-900 mb-2 block">Name</label>
                  <input
                    type="text"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="e.g. Plumbing"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 font-bold text-slate-900 outline-none focus:border-indigo-600"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-900 mb-2 block">Parent Category (Optional)</label>
                <select
                  value={newCatParent}
                  onChange={(e) => setNewCatParent(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 font-bold text-slate-900 outline-none focus:border-indigo-600"
                >
                  <option value="">None (Make it a Parent)</option>
                  {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>

              {newCatParent && (
                <div>
                  <label className="text-xs font-bold text-slate-900 mb-2 block">Fixed Price (for Sub-category)</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-slate-400">₹</span>
                    <input
                      type="number"
                      value={newCatPrice}
                      onChange={(e) => setNewCatPrice(e.target.value)}
                      placeholder="299"
                      className="w-full pl-8 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 outline-none focus:border-indigo-600"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-3">
              <button onClick={() => setShowAddCategory(false)} className="flex-1 bg-white border border-slate-200 text-slate-700 font-bold py-3 rounded-xl hover:bg-slate-50">Cancel</button>
              <button onClick={handleAddCategory} className="flex-1 bg-indigo-600 text-white font-bold py-3 rounded-xl hover:bg-indigo-700 shadow-md">Add</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
