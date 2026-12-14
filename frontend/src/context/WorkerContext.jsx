import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../utils/api';

const WorkerContext = createContext();

export function WorkerProvider({ children }) {
  const [isOnline, setIsOnline] = useState(false);
  const [activeBooking, setActiveBooking] = useState(null);
  const [workerInfo, setWorkerInfo] = useState({
    name: '',
    role: '',
    rating: 0,
    jobs: 0,
    avatar: null,
    status: 'provisional',
    aadhaarVerified: false,
    kycRejectedReason: null,
  });

  const formatBooking = (b) => ({
    id: b.id,
    service: b.category?.name,
    customer: b.user?.name,
    phone: b.user?.phone,
    address: b.address,
    price: b.finalPrice ?? b.basePrice,
    lat: b.lat,
    lng: b.lng,
    status: b.status,
    note: b.problemDesc ?? '',
  });

  const refreshActiveBooking = useCallback(async () => {
    try {
      const { data } = await api.get('/worker/active-booking');
      if (data && ['accepted', 'in_progress', 'disputed'].includes(data.status)) {
        const payload = formatBooking(data);
        setActiveBooking(payload);
        return payload;
      }
      setActiveBooking(null);
      return null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    api.get('/worker/profile')
      .then(r => {
        if (ignore) return;
        const w = r.data;
        setIsOnline(w.isAvailable ?? false);
        setWorkerInfo({
          name: w.name ?? '',
          role: w.skills?.[0]?.category?.name ?? 'Service Provider',
          rating: w.avgRating ?? 0,
          jobs: w.totalJobs ?? 0,
          avatar: w.profilePhoto ?? null,
          status: w.status ?? 'provisional',
          aadhaarVerified: Boolean(w.aadhaarVerified),
          kycRejectedReason: w.kycRejectedReason ?? null,
        });
      })
      .catch(() => {});

    api.get('/worker/active-booking')
      .then(r => {
        if (ignore) return;
        const active = r.data;
        if (active && ['accepted', 'in_progress', 'disputed'].includes(active.status)) {
          setActiveBooking(formatBooking(active));
        } else {
          setActiveBooking(null);
        }
      })
      .catch(() => {});

    return () => { ignore = true; };
  }, []);

  return (
    <WorkerContext.Provider value={{
      isOnline, setIsOnline,
      activeBooking, setActiveBooking,
      workerInfo, setWorkerInfo,
      refreshActiveBooking,
    }}>
      {children}
    </WorkerContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useWorker() {
  return useContext(WorkerContext);
}
