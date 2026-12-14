import axios from 'axios';

const rawBaseUrl = import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000/api';
// Defensive protocol sanitization (e.g. cleans accidental http://http:// or remote broken IP)
const sanitizedBaseUrl = rawBaseUrl
    .replace(/^https?:\/\/https?:\/\//, 'http://')
    .trim();

const api = axios.create({
    baseURL: sanitizedBaseUrl || 'http://localhost:4000/api',
    headers: { 'Content-Type': 'application/json' },
});

// ── Attach JWT from localStorage on every request ────────────────────────────
api.interceptors.request.use((config) => {
    const token = localStorage.getItem('lt_token');
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

// ── Handle 401 — clear token and redirect to login ───────────────────────────
api.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.response?.status === 401) {
            localStorage.removeItem('lt_token');
            const authPaths = ['/login', '/join', '/worker-login', '/admin-portal-xk92'];
            if (!authPaths.includes(window.location.pathname)) {
                window.location.href = '/';
            }
        }
        return Promise.reject(error);
    }
);

export default api;