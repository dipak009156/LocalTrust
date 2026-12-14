# LocalTrust (TrustWork) — Hyper-Local Home Services Marketplace

LocalTrust is a full-stack, hyper-local home services marketplace connecting households with verified service professionals (plumbing, electrical, cleaning, carpentry, AC repair, painting) with upfront pricing, Haversine radius matching, arrival OTP check-ins, live GPS tracking, escrow tracking, and two-sided dispute arbitration.

---

## Table of Contents

- [A. Project Overview](#a-project-overview)
- [B. Features & Functionality](#b-features--functionality)
- [C. Technology Stack](#c-technology-stack)
- [D. Project Architecture](#d-project-architecture)
- [E. Installation & Setup](#e-installation--setup)
- [F. Environment Variables & Integrations](#f-environment-variables--integrations)
- [G. Account Creation & Login](#g-account-creation--login)
- [H. Development OTP Bypass (`456789`)](#h-development-otp-bypass-456789)
- [I. API Reference](#i-api-reference)
- [J. Database Schema](#j-database-schema)
- [K. Running Tests & Builds](#k-running-tests--builds)
- [L. Troubleshooting](#l-troubleshooting)
- [M. System Design & Production Architecture](#m-system-design--production-architecture)

---

## A. Project Overview

### What Problem Does It Solve?
- **Upfront Pricing & Price Revision Control:** Leaf service categories carry fixed base prices. On-site adjustments require explicit worker justification and customer approval before updating `finalPrice` and escrow.
- **Physical Check-In Verification:** Workers receive a 4-digit check-in OTP generated at acceptance and must collect it from the customer on arrival before work transitions to `in_progress`.
- **Admin-Gated Aadhaar KYC:** New workers start as `provisional`, complete profile, base location/radius, trade skills, skill test, and 3-part Aadhaar upload, and cannot go online or accept jobs until verified by an admin.
- **Geo-Radius Job Matching:** Pending bookings with coordinates are filtered using Haversine distance against each worker's `homeLat`, `homeLng`, and `serviceRadius`.
- **Two-Sided Disputes & Escrow Arbitration:** Customers and workers can upload evidence; admins can settle disputes via full refund, full worker release, or custom split settlement.

---

## B. Features & Functionality

### 1. Customer Experience (`/login`, `/customer/*`)
- Passwordless 6-digit phone OTP authentication (works with any 10-digit number).
- Live service & sub-service search on `/customer/home` (`Home.jsx`).
- Interactive Leaflet/OpenStreetMap `AddressPicker` with 3-tier location detection (browser Wi-Fi/GPS, IP geolocation fallback, and area search).
- Live worker tracking (`LiveTracking.jsx`) via Firebase RTDB with automatic REST polling fallback (`/api/booking/:id/location`) and automatic status transitions (`in_progress` -> `completed`).
- In-app booking chat (`Chat.jsx`), 4-digit arrival OTP display (`OtpCheckin.jsx`), price adjustment approval modal, work proof inspection (`JobCompleted.jsx`), 5-star review + tags (`Review.jsx`), downloadable invoice (`BookingDetail.jsx`), and favourites (`Favourites.jsx`).

### 2. Worker / Partner Experience (`/join`, `/worker-login`, `/worker/*`)
- Guided 6-step onboarding for new workers (`ProfileStep` -> `LocationStep` -> `SkillsStep` -> `TestStep` -> `AdhaarStep` -> `SubmittedStep`).
- Verification status enforcement on `Dashboard.jsx` (provisional workers see pending status or rejection reason; verified workers can toggle Online/Offline).
- Radius-matched incoming job feed with countdown timer (`Dashboard.jsx`).
- En-route GPS broadcaster (`EnRoute.jsx`) with built-in route simulator (`Simulate 🚗`), price adjustment requests, 4-digit OTP check-in (`OtpEntry.jsx`), completion photo upload (`ProofUpload.jsx`), UPI payout withdrawals (`Earnings.jsx`), and dispute rebuttals (`DisputeResponse.jsx`).

### 3. Admin Portal (`/admin-portal-xk92`, `/admin/*`)
- Real-time KPI overview (`Dashboard.jsx`) and dynamic sidebar badges (`AdminContext.jsx`).
- KYC verification queue (`Verifications.jsx`) with Pending, Approved, and Rejected tabs, real skill test scores, and 3-image Aadhaar + selfie inspection.
- Customer moderation (`Customers.jsx`) with real database ban/unban enforcement.
- Service provider status management (`Workers.jsx`).
- Bookings explorer (`Bookings.jsx`, `BookingDetail.jsx`) with status/date filtering, real timeline timestamps, and CSV export.
- Dispute arbitration (`Disputes.jsx`) with refund, worker release, and split escrow calculation.
- Live database analytics (`Analytics.jsx`) and persistent platform settings (`Settings.jsx`: commission rate, alert toggles, category CRUD, JSON data export).

---

## C. Technology Stack

| Layer | Technologies | Notes |
| :--- | :--- | :--- |
| **Frontend** | React 19, Vite 8, Redux Toolkit, React Router 7 | SPA with `authSlice` / `flowSlice` state management and `useFlow` hook. |
| **Styling & UI** | Tailwind CSS v4, Framer Motion, Lucide React, Recharts | Responsive mobile-first customer/worker layouts and desktop admin console. |
| **3D & Maps** | Three.js (`@react-three/fiber`, `drei`), Leaflet, Nominatim | 3D landing hero and free OpenStreetMap maps/geocoding. |
| **Backend** | Node.js, Express 5, Morgan, Winston, Multer | Modular routes, controllers, and JWT role-scoped middleware. |
| **Database & ORM** | PostgreSQL, Prisma ORM 6 | Relational schema covering users, workers, bookings, escrow, disputes, reviews, notifications, and settings. |
| **External Integrations** | Fast2SMS, Cloudinary, Razorpay, Firebase RTDB | All paid integrations include clean dev/mock fallbacks via environment flags. |

---

## D. Project Architecture

```mermaid
flowchart TD
    Client["React 19 Frontend (Vite :5173)"] -->|Bearer JWT + REST /api/*| API["Express 5 Backend (:4000)"]
    Client <-->|GPS Stream or REST Fallback| RTDB["Firebase RTDB (optional)"]
    API --> Prisma["Prisma ORM Client"]
    Prisma --> PG[("PostgreSQL Database")]
    API -->|"Live when key works; dev fallback on error"| Fast2SMS["Fast2SMS OTP"]
    API -->|"Live Cloudinary; dev /uploads fallback if unset"| Cloudinary["Cloudinary Media CDN"]
    API -->|"Live Razorpay if configured; dev fallback"| Razorpay["Razorpay Orders / Payouts"]
```

### Directory Structure
```text
LocalTrust/
├── backend/
│   ├── controllers/        # admin, auth, booking, dispute, user, worker
│   ├── lib/                # cloudinary, firebase, jwt, payment, prisma, settings
│   ├── middleware/         # JWT auth & role guards (requireAuth, requireUser, requireWorker, requireVerifiedWorker, requireAdmin)
│   ├── prisma/             # schema.prisma, migrations/, seed.js, test-data.js
│   ├── routes/             # adminRoute, authRoute, bookingRoute, disputeRoute, uploadRoute, userRoute, workerRoute
│   ├── utils/              # logger.js
│   ├── app.js              # Express app & middleware wiring
│   ├── server.js           # HTTP server bootstrap
│   └── test_api.js         # Automated 49-check E2E API & workflow test suite
├── frontend/
│   ├── src/
│   │   ├── components/     # admin/, customer/, landing/, layout/, login/, ui/, worker/
│   │   ├── context/        # AdminContext.jsx, WorkerContext.jsx
│   │   ├── data/           # constants.js
│   │   ├── firebase/       # auth.js, config.js, uploadFile.js
│   │   ├── pages/          # AdminLayout, Customer, Landing, LoginPage, Worker
│   │   ├── scene/          # HeroScene.jsx (Three.js)
│   │   ├── store/          # store.js, authSlice.js, flowSlice.js, useFlow.js
│   │   ├── utils/          # api.js (Axios + JWT interceptor)
│   │   ├── App.jsx         # Routes, RoleBootstrap, ProtectedRoute, session rehydration
│   │   └── main.jsx
│   └── package.json
└── README.md
```

---

## E. Installation & Setup

### Prerequisites
- **Node.js** v18+ (tested on Node 24)
- **PostgreSQL** 15+ (local Postgres or Neon Serverless Postgres)

### 1. Backend Setup
```bash
cd backend
npm install
cp .env.example .env
# Edit backend/.env with your PostgreSQL DATABASE_URL and DIRECT_URL
npx prisma generate
npx prisma db push
npm run db:seed
npm run dev
# Backend runs on http://localhost:4000
```

### 2. Frontend Setup
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
# Frontend runs on http://localhost:5173
```

---

## F. Environment Variables & Integrations

All third-party integrations run **live whenever valid credentials are configured**. In non-production (`NODE_ENV !== 'production'`), if a key is omitted (`replace-me`) or an external service call fails, the backend automatically falls back cleanly so local development never stalls:

### Backend (`backend/.env`)
| Variable | Default / Example | Purpose |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | Enables dev helpers; **`production` disables all bypasses and mock fallbacks**. |
| `PORT` | `4000` | Express HTTP port. |
| `FRONTEND_URL` | `http://localhost:5173` | Allowed CORS origin(s). |
| `DATABASE_URL` / `DIRECT_URL` | `postgresql://...` | PostgreSQL connection strings. |
| `JWT_SECRET` | `32+ char secret` | Signing key for JWTs (required in production). |
| `ENABLE_DEV_BYPASS` | `true` | Enables OTP bypass key `DEV_BYPASS_KEY` in non-production. |
| `DEV_BYPASS_KEY` | `456789` | Development OTP bypass code (backend-validated only). |
| `DEMO_AUTH_ENABLED` | `true` | Issues fixed OTP `123456` for seeded demo accounts. |
| `FAST2SMS_API_KEY` | `replace-me` | Live Fast2SMS API key (calls Fast2SMS when set; falls back to dev OTP in non-production if unset or rejected). |
| `CLOUDINARY_CLOUD_NAME` / `API_KEY` / `API_SECRET` | `replace-me` | Live Cloudinary credentials (uploads to Cloudinary when set; falls back to `/uploads/` in non-production if unset or failing). |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | `replace-me` | Live Razorpay credentials (uses Razorpay Orders API when set; falls back cleanly in non-production if unset or failing). |
| `FIREBASE_PROJECT_ID` / `CLIENT_EMAIL` / `PRIVATE_KEY` | `replace-me` | Firebase Admin SDK credentials (optional). |

### Frontend (`frontend/.env`)
| Variable | Default / Example | Purpose |
| :--- | :--- | :--- |
| `VITE_BACKEND_URL` | `http://localhost:4000/api` | Backend API base URL. |
| `VITE_DEMO_MODE` | `true` | Displays the `🔑 Fill Generated OTP` helper button on the OTP screen. |
| `VITE_FIREBASE_API_KEY` / `PROJECT_ID` / `DATABASE_URL` | `replace-me` | Optional Firebase RTDB for live GPS; if omitted, live tracking automatically uses backend REST polling (`/api/booking/:id/location`). |

---

## G. Account Creation & Login

1. **Customer (`/login`)**: Enter any 10-digit mobile number -> click **Continue →** -> enter the generated OTP (via the `🔑 Fill Generated OTP` button) or `456789` -> lands on `/customer/home`.
2. **Partner / Worker (`/join` or `/worker-login`)**:
   - **New worker**: Enter any 10-digit mobile number -> verify OTP -> completes Profile, Map Location + Service Radius, Skills, Skill Test, and 3-photo Aadhaar KYC -> enters `provisional` review queue (`SubmittedStep`).
   - **Verified worker**: Seeded demo worker `9000000002` (or an admin-approved worker) goes directly to `/worker/dashboard`.
3. **Admin (`/admin-portal-xk92`)**: Enter a registered admin phone (seeded: `9000000003` or `9158146565`, or any 10-digit number in dev) -> verify OTP -> lands on `/admin`.
4. **Session Persistence & Logout**: JWT is stored in `localStorage` (`lt_token`). On reload, `App.jsx` calls `GET /api/auth/me` to rehydrate `authSlice` and enforce `ProtectedRoute` role checks.

---

## H. Development OTP Bypass (`456789`)

In non-production environments (`NODE_ENV !== 'production'` and `ENABLE_DEV_BYPASS=true`), entering **`456789`** as the 6-digit OTP on `/api/auth/verify-otp` or `/api/auth/admin-login` (or calling `POST /api/auth/dev-bypass` with `{ "key": "456789", "role": "USER", "phone": "..." }`) authenticates without SMS delivery.

- **Important Onboarding Behavior:** Bypassing OTP for a new `WORKER` still creates the worker with `status: "provisional"` so full onboarding (location, skills, test, KYC) and admin verification are exercised realistically.
- **Production Safeguard:** Whenever `NODE_ENV === 'production'`, `isDevBypassAllowed()` unconditionally returns `false`, `456789` is rejected, and `POST /api/auth/dev-bypass` returns `403 Forbidden`.

---

## I. API Reference

All protected routes require `Authorization: Bearer <JWT>`.

### Auth (`/api/auth`)
- `POST /api/auth/send-otp` — Generate 6-digit OTP (`{ phone, role }`).
- `POST /api/auth/verify-otp` — Verify OTP or dev bypass `456789` (`{ phone, otp, role }`).
- `POST /api/auth/admin-login` — Admin OTP or dev bypass login (`{ phone, otp }`).
- `POST /api/auth/dev-bypass` — Dev-only headless token endpoint (`{ role, key, phone? }`).
- `GET /api/auth/me` — Rehydrate authenticated user (`USER | WORKER | ADMIN`).

### Upload (`/api/upload`)
- `POST /api/upload` — Multipart file upload (`file`, optional `folder`); uses Cloudinary or local `/uploads/` fallback.

### Customer (`/api/user`)
- `GET /api/user/profile`, `PATCH /api/user/profile`
- `GET /api/user/bookings`, `GET /api/user/bookings/active`, `GET /api/user/bookings/:id`
- `GET /api/user/favourites`, `POST /api/user/favourites/:workerId`, `DELETE /api/user/favourites/:workerId`
- `GET /api/user/notifications`, `PATCH /api/user/notifications/:id/read`

### Worker (`/api/worker`)
- `GET /api/worker/profile`, `PATCH /api/worker/profile`, `PATCH /api/worker/availability`
- `POST /api/worker/kyc`, `POST /api/worker/skills`
- `GET /api/worker/active-booking`, `GET /api/worker/jobs`, `GET /api/worker/bookings/:id`
- `GET /api/worker/earnings`, `POST /api/worker/payout`
- `GET /api/worker/notifications`, `PATCH /api/worker/notifications/:id/read`

### Bookings & Tracking (`/api/booking`)
- `GET /api/booking/recent-reviews` (Public)
- `GET /api/booking/categories`, `GET /api/booking/categories/:id/workers`, `GET /api/booking/workers/:id`
- `POST /api/booking` — Create booking + initialize `EscrowTransaction` (`held`).
- `GET /api/booking/pending` — Verified worker job feed filtered by skill & Haversine radius.
- `POST /api/booking/:id/accept`, `POST /api/booking/:id/verify-otp`, `POST /api/booking/:id/complete`, `POST /api/booking/:id/confirm`, `POST /api/booking/:id/cancel`
- `POST /api/booking/:id/request-price`, `POST /api/booking/:id/respond-price`
- `POST /api/booking/:id/review`, `GET /api/booking/:id/chat`, `POST /api/booking/:id/chat`
- `POST /api/booking/:id/location`, `GET /api/booking/:id/location` — Live GPS REST fallback.

### Disputes (`/api/dispute`)
- `POST /api/dispute` — Customer raises dispute.
- `GET /api/dispute/:bookingId` — Customer, worker, or admin views dispute.
- `PATCH /api/dispute/:bookingId/respond` — Worker submits rebuttal + evidence.

### Admin (`/api/admin`)
- `GET /api/admin/stats`, `GET /api/admin/analytics?range=week|month|quarter|all`, `GET /api/admin/search?q=...`
- `GET /api/admin/settings`, `PATCH /api/admin/settings`
- `GET /api/admin/workers?status=pending_kyc|rejected|all`, `PATCH /api/admin/workers/:id/verify`, `PATCH /api/admin/workers/:id/reject`, `PATCH /api/admin/workers/:id/status`
- `GET /api/admin/customers`, `PATCH /api/admin/customers/:id/status`
- `GET /api/admin/bookings`, `GET /api/admin/bookings/:id`
- `GET /api/admin/disputes`, `PATCH /api/admin/disputes/:id/resolve`
- `GET /api/admin/categories`, `POST /api/admin/categories`, `DELETE /api/admin/categories/:id`

---

## J. Database Schema

Defined in [schema.prisma](file:///d:/LocalTrust/backend/prisma/schema.prisma) for PostgreSQL:
- **Core Accounts:** `User` (with `isBanned`, `banReason`), `Worker` (with `homeLat`, `homeLng`, `serviceRadius`, KYC URLs, `kycRejectedReason`, `status`), `Admin`.
- **Catalog & Skills:** `ServiceCategory` (parent/child self-relation with `fixedPrice`), `WorkerSkill` (`badge`, `testScore`).
- **Job Lifecycle:** `Booking` (tracks timestamps `acceptedAt`, `startedAt`, `completedAt`, `confirmedAt`, `cancelledAt`, `otpCode`, `adjustmentPrice`, `finalPrice`), `ChatMessage`, `EscrowTransaction`, `Dispute`, `Review`, `ReviewTag`, `WorkerEarning`, `Favourite`.
- **System:** `Notification` (`recipientId` + `recipientType`), `OtpRequest`, `PlatformSetting`.

---

## K. Running Tests & Builds

```bash
# 1. Run full backend API + DB + auth + workflow E2E suite
npm --prefix backend test

# 2. Lint and build frontend
npm --prefix frontend run lint
npm --prefix frontend run build
```

---

## L. Troubleshooting

1. **Port `4000` or `5173` already in use (`EADDRINUSE`)**: Stop any lingering Node process on the port before restarting `npm run dev`.
2. **Neon PostgreSQL cold-start delay**: Neon serverless databases sleep after inactivity; the first request after idle takes 2–4 seconds while compute wakes up.
3. **Desktop browser geolocation unavailable**: [location.js](file:///d:/LocalTrust/frontend/src/utils/location.js) automatically falls back from browser Wi-Fi/GPS to IP geolocation and supports debounced OpenStreetMap Nominatim search & pin placement.

---

## M. System Design & Production Architecture

### 1. Fake-Money Escrow State Machine
LocalTrust enforces **Pay First → Hold → Both Agree → Release / Refund / Split** without requiring real bank account linking in MVP/demo deployments:

```mermaid
stateDiagram-v2
    [*] --> held: Customer authorizes Simulated Escrow (BookingConfirm)
    held --> refunded: Cancelled before completion
    held --> held: Worker checks in via 4-digit OTP & both agree on optional price adjustment
    held --> released: Customer confirms completion proof (credits WorkerEarning minus commission)
    held --> disputed: Customer raises dispute (freeze payout)
    disputed --> refunded: Admin settles Refund to Customer
    disputed --> released: Admin settles Release to Worker
    disputed --> split: Admin settles Custom Split between Customer & Worker
```

### 2. Two-Sided Geo-Matching & Real-Time Location Pipeline
1. **3-Tier Location Detection (`frontend/src/utils/location.js`):**
   - Tier 1: Browser `navigator.geolocation` (Wi-Fi/GPS).
   - Tier 2: IP geolocation fallback (`bigdatacloud.net`) for desktops without GPS hardware.
   - Tier 3: Manual area/landmark search + interactive draggable Leaflet pin with 400ms debounced & grid-cached Nominatim reverse-geocoding.
2. **Haversine Radius Filtering:**
   - Workers draw and save their `homeLat`, `homeLng`, and `serviceRadius` (`5–30 km`) visually on Leaflet (`LocationStep.jsx`).
   - `GET /api/booking/pending` matches against the worker's live `?lat=&lng=` coordinates (when permitted on Dashboard) or saved `homeLat`/`homeLng`, filtering within `serviceRadius` and sorting nearest-first.
   - `GET /api/booking/categories/:id/workers?lat=&lng=` applies matching customer-side radius filtering.
3. **Hybrid Live Tracking:** En-route workers stream GPS every few seconds to Firebase RTDB (`/locations/:bookingId`) *and* mirror to `POST /api/booking/:id/location`, allowing customer `LiveTracking.jsx` to fall back seamlessly to REST polling if RTDB is unreachable.

### 3. Auth & Zero-Cost SMS `try/catch` Resilience
- `POST /api/auth/send-otp` attempts live SMS delivery via Fast2SMS inside `try/catch`.
- If Fast2SMS is unconfigured or throws (e.g., ₹0 SMS wallet credits), the exception is caught cleanly—creating a single-use, 10-minute `OtpRequest` in PostgreSQL and returning `smsFallback: true` + `otp` so `OtpStep.jsx` displays the one-tap OTP fill helper right under the boxes.
- The hardcoded dev bypass key (`456789` / `/api/auth/dev-bypass`) remains strictly disabled when `NODE_ENV=production`.

### 4. \$0 Free-Tier Deployment Topology
- **Frontend (`frontend/vercel.json`, `frontend/public/_redirects`):** Deploy `frontend/` to **Vercel** or **Cloudflare Pages / Netlify** (`npm run build` → `dist/`) with SPA fallback routing to `index.html`.
- **Backend (`backend/app.js` with `trust proxy`):** Deploy `backend/` to **Render** (`npm install && npx prisma generate` → `npm start`, health check `/health`). Set `NODE_ENV=production`, `JWT_SECRET`, `DATABASE_URL`, `DIRECT_URL`, `FRONTEND_URL`, and `CLOUDINARY_*`.
- **Database, Media & Maps:** **Neon PostgreSQL** (Free), **Cloudinary** (Free tier), **OpenStreetMap/Leaflet** (Free), **Firebase RTDB** (Spark Free tier).
