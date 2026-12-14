import { initializeApp } from 'firebase/app';
import { getDatabase } from 'firebase/database';

const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
const databaseURL = import.meta.env.VITE_FIREBASE_DATABASE_URL;

const hasFirebaseConfig = Boolean(
    apiKey && apiKey !== 'replace-me' &&
    databaseURL && databaseURL !== 'replace-me'
);

let db = null;
if (hasFirebaseConfig) {
    try {
        const app = initializeApp({ apiKey, projectId, databaseURL });
        db = getDatabase(app);
    } catch (err) {
        console.warn('Firebase RTDB init skipped:', err.message);
        db = null;
    }
}

export { db, hasFirebaseConfig };
