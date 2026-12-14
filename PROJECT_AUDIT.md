# Project Audit — NLocalTrust

Audit date: 2026-11-19

## 1. Project overview

NLocalTrust is a local-services marketplace with customer and worker onboarding, OTP authentication, KYC, bookings, job lifecycle, disputes, notifications, reviews, admin operations, and a React frontend. The backend is Express with Prisma/PostgreSQL; the frontend uses React/Vite and Firebase client services.

See [DEMO_GUIDE.md](DEMO_GUIDE.md) for the local demo accounts, demo OTP flow, setup, seed contents, and integration configuration.

## 2. Technology stack

- Backend: Node.js/CommonJS, Express 5, Prisma 6, PostgreSQL, JWT, Firebase Admin, Cloudinary, Joi/Zod, Winston.
- Frontend: React 19, Vite, Redux Toolkit, Axios, Firebase, React Three Fiber, Leaflet, Recharts, Tailwind CSS.
- Tests: no configured backend test suite (`npm test` is a placeholder that exits with an error); frontend manifest has build/lint scripts but no test script.

## 3. Architecture and data flow

The SPA calls `/api/*` on the Express server. OTP verification looks up or creates customer/worker records through Prisma and issues a JWT; middleware reloads the account and attaches its role/data. Route modules apply role checks, and controllers perform booking lifecycle and admin operations in PostgreSQL. Firebase Storage handles uploaded media, and Firebase Admin/Cloudinary provide backend integrations. Prisma schema and a single initial SQL migration define persistence.

## 4. Implemented functionality (code inventory)

- Phone OTP flows for users/workers and separate admin login.
- Worker/customer profiles, skills, service categories, booking lifecycle, check-in OTP, chat, reviews, favourites, notifications, disputes, and admin management.
- Worker KYC document URL handling and Firebase/Cloudinary integrations.
- Responsive customer, worker, and admin React experiences.

Payment gateway/escrow is represented in schema and lifecycle code, but no payment provider was verified; project history itself describes payment gateway work as outstanding.

## 5. Identifiable technical contributions

Recent Git commits are attributed to Dipak Chavan (`chavandipak0606@gmail.com`) and include deployability/OTP milestones. **Please confirm this is your identity and that these implementation areas are yours before using them as personal claims.**

## 6. Problems discovered

- **High — OTP values were logged in plaintext**, both on SMS failure and normal send. Logs now omit the OTP.
- **High — OTP codes used `Math.random()` and concurrent verification could consume the same unused record twice.** Generation now uses `crypto.randomInt`; consumption now uses a conditional `updateMany` claim and rejects a record already consumed/expired.
- Booking check-in codes now also use `crypto.randomInt` while retaining the existing four-digit format.
- **Functional — SMS provider failure was reported to the client as a successful send.** The failed OTP is now marked used and the API returns 502 with a safe delivery message.
- The prior frontend demo mode skipped the API and fabricated a local session, preventing the demo user from seeing seeded database records. Demo sign-in now uses the backend OTP flow and fixed demo accounts, gated by `DEMO_AUTH_ENABLED` outside production.
- Demo seed data is now idempotent and includes a customer, verified worker, admin, sample booking states, skill, and a dispute. The seed refuses production and remote database targets unless explicitly allowed.
- Backend/frontend `.env.example` templates and local setup instructions were added. No real `.env` values were copied into documentation.
- **Sentinel/GitHub check:** no Sentinel SDK, telemetry, guard, or GitHub OAuth integration exists in NLocalTrust, so there was no Sentinel code to remove here. The Sentinel implementation is in OneLink and was left in place per your direction.
- OTPs are still stored as plaintext in the database and verification has no failed-attempt counter/lockout. Addressing storage needs a schema/data migration; attempt control needs persistent policy design. Neither was changed in this audit.
- `requireVerifiedWorker` rejects suspended/banned workers but does not require `status === 'verified'`. The code comment says verified workers only, while this could affect the intended provisional-worker workflow; approval is needed before changing that business rule.
- Backend package manifest has no real test script. `npm ci` failed with Windows `EPERM` while creating package directories; the frontend build consequently could not find Vite. No dependencies were successfully verified or installed.
- Environment credentials and database/service availability were not checked; no live API or workflow could be exercised.

## 7. Fixes implemented

- `backend/controllers/auth.controller.js`: use cryptographic OTP generation, remove OTP logging, fail clearly when delivery fails and invalidate that code, and atomically claim an OTP before account/token issuance.

## 8. Tests and checks

- `backend: npm ci` — failed with `EPERM` creating `node_modules` contents.
- `frontend: npm ci` — failed with `EPERM` creating `node_modules` contents.
- `frontend: npm run build` — could not run because Vite was unavailable after install failure.
- `node --check backend/controllers/auth.controller.js` — passed.
- `node --check backend/controllers/auth.controller.js`, `backend/controllers/booking.controller.js`, `backend/prisma/seed.js`, and `frontend/src/store/useFlow.js` — passed.
- No database-backed tests or API workflows were executed.

## 9. Remaining bugs and limitations

- Plaintext OTP persistence and missing failed-attempt lockout remain.
- Provisional-worker access policy needs confirmation.
- Payment gateway integration and actual escrow settlement were not verified.
- There is no executable backend test suite; both dependency trees need a successful install before frontend verification.
- The configured database URL points to a remote Neon database. The seed guard prevented accidental writes; no demo accounts were created in that remote database. Docker Desktop’s database engine was unavailable, so local DB setup and seed execution remain unverified.

## 10. Deployment status

No Dockerfile/Compose deployment configuration is present in the repository inventory. Deployment is not verified. Production requires configured JWT, database, Firebase, SMS, and storage credentials; none were inspected or tested.

## 11. Resume-worthy achievements (evidence-backed; confirm attribution)

- Implemented role-scoped customer, worker, and admin APIs for service booking and dispute workflows.
- Integrated Prisma/PostgreSQL, Firebase-based identity/media services, and an OTP-based account flow.
- Built customer, worker, and admin interfaces with maps, booking dashboards, and marketplace components.

These describe code in the repository; verify attribution and production operation before publishing.
