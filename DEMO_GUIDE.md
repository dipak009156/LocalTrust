# NLocalTrust local demo guide

This guide describes the local demo setup and the demo-only sign-in accounts. These accounts and the fixed OTP are for local exploration only. Do not deploy with demo authentication enabled or expose demo credentials publicly.

## What the app does

NLocalTrust (the frontend brands the service “TrustWork”) is a local services marketplace. Customers request home services; workers maintain a profile and service skills, accept bookings, check in with a booking OTP, and complete work. Customers can confirm work, review providers, and raise disputes. Admins review workers and manage bookings, categories, and disputes.

The React/Vite frontend calls the Express API. Express uses Prisma with PostgreSQL for users, workers, service categories, bookings, notifications, reviews, chat, and disputes. Customer/worker login uses backend-issued JWTs. Media upload uses Cloudinary; Firebase-related configuration is present for the mobile/client integration. SMS OTP delivery uses Fast2SMS when demo auth is off.

## Demo accounts

The seed command creates these local demo identities and representative booking records. All three use the same local demo code.

| Role | Demo phone | OTP | What to explore |
|---|---:|---:|---|
| Customer | `9000000001` | `123456` | Customer home, bookings, favourites, notifications, and the seeded booking list. |
| Verified worker | `9000000002` | `123456` | Worker dashboard, skill/category matching, earnings/history, and the assigned demo jobs. |
| Admin | `9000000003` | `123456` | Admin dashboard, customers, workers, bookings, verifications, and the seeded pending dispute. |

Admin sign-in is at `/admin-portal-xk92`. Customer and worker login begin at `/login` and `/worker-login`. Select the role, use the matching phone, request a code, then enter `123456` or use the demo OTP helper when `VITE_DEMO_MODE=true`.

The backend accepts the fixed OTP only for the three seeded phone numbers and only when `DEMO_AUTH_ENABLED=true` and `NODE_ENV` is not `production`. It writes a normal 10-minute, single-use OTP request and issues the same backend JWT used by the live path. Other phone numbers still use the Fast2SMS integration. In production the demo branch is disabled even if the flag is mistakenly enabled.

## Seeded sample data

`npm run db:seed` upserts the demo identities, categories, review tags, one verified plumbing worker with a skill, four bookings (pending, accepted, completed, and disputed), and one pending dispute. The accepted booking has check-in code `2468`. The seed uses stable demo IDs and is safe to repeat; it does not clear tables. The separate `prisma/test-data.js` script deletes transactional records and user/worker rows, so do not use that script for this demo setup.

Seeded data is in the application database. The demo customer, worker, and admin can inspect records through their normal role-scoped pages. The app’s database schema does not implement cross-role or cross-tenant isolation because all records belong to one marketplace; the UI and APIs restrict private customer/worker data by authenticated identity where implemented.

## Local setup

Requirements: Node.js/npm, PostgreSQL, and network access only if dependencies need downloading. Create a disposable local PostgreSQL database named `localtrust`, then configure the connection values in your shell or a local `.env` using the placeholders in `backend/.env.example`. Do not point this demo seed at a production database. The current ignored `backend/.env` in this workspace points to a remote database; the seed guard will refuse to write to a remote host unless explicitly overridden.

PowerShell example, after replacing the username/password placeholders with credentials for your local PostgreSQL instance:

```powershell
cd backend
$env:NODE_ENV = 'development'
$env:DATABASE_URL = 'postgresql://LOCAL_DB_USER:CHANGE_ME@localhost:5432/localtrust?schema=public'
$env:DIRECT_URL = $env:DATABASE_URL
$env:JWT_SECRET = 'replace-with-a-random-local-development-secret'
$env:DEMO_AUTH_ENABLED = 'true'
npm ci
npm run db:generate
npm run db:deploy
npm run db:seed
npm run dev
```

In a second terminal:

```powershell
cd frontend
$env:VITE_BACKEND_URL = 'http://localhost:4000/api'
$env:VITE_DEMO_MODE = 'true'
npm ci
npm run dev
```

Open the Vite URL printed by the frontend (normally `http://localhost:5173`). The backend listens on port `4000`; `/health` is its health route. The backend migration command applies the checked-in Prisma migration. The seed refuses `NODE_ENV=production`; it also refuses non-local database hosts unless `ALLOW_REMOTE_DEMO_SEED=true` is deliberately supplied after reviewing the target.

## Environment and external credentials

The checked-in example templates contain placeholders, not usable third-party credentials:

- `DATABASE_URL`, `DIRECT_URL`: PostgreSQL connection strings.
- `JWT_SECRET`: replace with a long random value for any non-demo deployment.
- `DEMO_AUTH_ENABLED`: `true` only for local exploration; keep unset/false in production.
- `FAST2SMS_API_KEY`: required to send real OTPs for non-demo phone numbers.
- `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`: Firebase Admin integration settings.
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`: image/video upload settings.
- `FRONTEND_URL`: allowed frontend origin for API CORS.
- `VITE_BACKEND_URL`, `VITE_DEMO_MODE`: frontend API URL and whether demo helper buttons are shown. The helper flag does not authenticate locally; backend demo auth must also be enabled.

No real values from the workspace `.env` files are included here. No external credential is needed to log into the seeded local demo accounts; external integrations such as uploads and live SMS require credentials from their respective service owners.

## Current verification and limitations

- The OTP and seed source files pass Node syntax checks.
- Dependency installation in this workspace failed with Windows `EPERM` while creating `node_modules`, so the frontend production build could not run here.
- The workspace database configuration points to a remote Neon database. I did not seed it. Docker Desktop’s local database engine was unavailable, so a local database, migrations, and actual demo rows still need to be initialized by the setup commands above.
- OTP values are still stored as plaintext in the database, and failed OTP attempts do not have a persistent lockout counter. The demo OTP is not for production use.
- Payment provider settlement is not connected; earnings and escrow-related screens are application workflows/demo state, not verified money movement.
