import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../utils/api';

const AdminContext = createContext();

export function AdminProvider({ children }) {
  const [activeDisputes, setActiveDisputes] = useState(0);
  const [pendingVerifications, setPendingVerifications] = useState(0);

  const refreshAdminCounts = useCallback(async () => {
    try {
      const { data } = await api.get('/admin/stats');
      setActiveDisputes(data.activeDisputes ?? 0);
      setPendingVerifications(data.pendingKyc ?? 0);
    } catch {
      // Ignore if unauthenticated
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    api.get('/admin/stats')
      .then(({ data }) => {
        if (ignore) return;
        setActiveDisputes(data.activeDisputes ?? 0);
        setPendingVerifications(data.pendingKyc ?? 0);
      })
      .catch(() => {});
    return () => { ignore = true; };
  }, []);

  return (
    <AdminContext.Provider value={{
      activeDisputes, setActiveDisputes,
      pendingVerifications, setPendingVerifications,
      refreshAdminCounts,
    }}>
      {children}
    </AdminContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAdmin() {
  return useContext(AdminContext);
}
