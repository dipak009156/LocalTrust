/**
 * test_api.js
 * Comprehensive end-to-end API, DB, Auth, Paid-Service Mock, and Workflow audit suite.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const app = require('./app');
const prisma = require('./lib/prisma');
const cloudinary = require('./lib/cloudinary');

let server;
let baseUrl;

function request(method, pathUrl, body = null, headers = {}) {
    return new Promise((resolve, reject) => {
        const url = new URL(pathUrl, baseUrl);
        const options = {
            method,
            hostname: url.hostname,
            port: url.port,
            path: url.pathname + url.search,
            headers: {
                ...(body && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}),
                ...headers,
            },
        };
        const req = http.request(options, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                let json = null;
                try { json = JSON.parse(data); } catch { json = data; }
                resolve({ status: res.statusCode, headers: res.headers, body: json });
            });
        });
        req.on('error', reject);
        if (body) {
            req.write(Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body));
        }
        req.end();
    });
}

function uploadMultipart(pathUrl, fieldName, filename, mimeType, buffer, headers = {}) {
    const boundary = '----LocalTrustTestBoundary' + Date.now();
    const head = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="folder"\r\n\r\ntest_audit\r\n` +
        `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${mimeType}\r\n\r\n`
    );
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    const payload = Buffer.concat([head, buffer, tail]);

    return request('POST', pathUrl, payload, {
        ...headers,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': payload.length,
    });
}

async function runTests() {
    console.log('🧪 Starting LocalTrust Complete End-to-End Audit & Verification Suite...\n');
    let passed = 0;
    let failed = 0;
    const createdPhones = [];
    const createdBookingIds = [];
    const createdUploadFiles = [];
    const createdCloudinaryIds = [];

    const assert = (desc, cond) => {
        if (cond) {
            console.log(`  ✅ PASS: ${desc}`);
            passed++;
        } else {
            console.error(`  ❌ FAIL: ${desc}`);
            failed++;
        }
    };

    try {
        server = http.createServer(app);
        await new Promise(r => server.listen(0, r));
        baseUrl = `http://localhost:${server.address().port}`;
        console.log(`Test server running at ${baseUrl}`);

        // ─── 1. Health & Public Discovery ─────────────────────────────────────
        console.log('\n--- 1. Health & Public Discovery ---');
        const resHealth = await request('GET', '/health');
        assert('/health returns 200 with status ok', resHealth.status === 200 && resHealth.body.status === 'ok');

        const resRecentReviews = await request('GET', '/api/booking/recent-reviews');
        assert('GET /api/booking/recent-reviews returns 200', resRecentReviews.status === 200 && Array.isArray(resRecentReviews.body));

        // ─── 2. Authentication, Arbitrary Numbers & Dev Bypass ──────────────────
        console.log('\n--- 2. Auth, Any-Number Login & Dev Bypass (456789) ---');
        const randSuffix = Math.floor(1000 + Math.random() * 9000);
        const testUserPhone = `9811${randSuffix}01`;
        const testWorkerPhone = `9822${randSuffix}02`;
        const testAdminPhone = `9833${randSuffix}03`;
        const farWorkerPhone = `9844${randSuffix}04`;
        createdPhones.push(testUserPhone, testWorkerPhone, testAdminPhone, farWorkerPhone);

        // Customer OTP send + verify
        const resSendUser = await request('POST', '/api/auth/send-otp', { phone: testUserPhone, role: 'USER' });
        assert('send-otp succeeds for arbitrary customer phone', resSendUser.status === 200 && Boolean(resSendUser.body?.otp));

        const resVerifyUser = await request('POST', '/api/auth/verify-otp', {
            phone: testUserPhone,
            otp: resSendUser.body.otp,
            role: 'USER',
        });
        assert('verify-otp creates arbitrary customer account and issues JWT', resVerifyUser.status === 200 && Boolean(resVerifyUser.body?.token));
        const userToken = resVerifyUser.body.token;
        const userId = resVerifyUser.body.account.id;

        const resMe = await request('GET', '/api/auth/me', null, { Authorization: `Bearer ${userToken}` });
        assert('GET /api/auth/me returns USER identity', resMe.status === 200 && resMe.body.role === 'USER');

        // Worker bypass OTP 456789 (must stay provisional until onboarding + admin approval!)
        const resVerifyWorker = await request('POST', '/api/auth/verify-otp', {
            phone: testWorkerPhone,
            otp: '456789',
            role: 'WORKER',
        });
        assert('verify-otp with 456789 logs in arbitrary WORKER', resVerifyWorker.status === 200 && Boolean(resVerifyWorker.body?.token));
        assert('New bypass worker remains provisional until verified by admin', resVerifyWorker.body.account?.status === 'provisional');
        const workerToken = resVerifyWorker.body.token;
        const workerId = resVerifyWorker.body.account.id;

        // Admin login via bypass
        const resAdminLogin = await request('POST', '/api/auth/admin-login', {
            phone: testAdminPhone,
            otp: '456789',
        });
        assert('admin-login with 456789 issues ADMIN JWT', resAdminLogin.status === 200 && Boolean(resAdminLogin.body?.token));
        const adminToken = resAdminLogin.body.token;

        // Dedicated dev-bypass endpoint checks
        const resBypassGood = await request('POST', '/api/auth/dev-bypass', { role: 'USER', key: '456789', phone: testUserPhone });
        assert('POST /api/auth/dev-bypass succeeds with key 456789', resBypassGood.status === 200 && Boolean(resBypassGood.body?.token));
        const resBypassBad = await request('POST', '/api/auth/dev-bypass', { role: 'USER', key: '000000' });
        assert('POST /api/auth/dev-bypass rejects invalid key with 401', resBypassBad.status === 401);

        // Negative & RBAC checks
        const resBadPhone = await request('POST', '/api/auth/send-otp', { phone: '123', role: 'USER' });
        assert('send-otp rejects short phone with 400', resBadPhone.status === 400);
        const resBadRole = await request('POST', '/api/auth/send-otp', { phone: '9811001100', role: 'SUPER' });
        assert('send-otp rejects invalid role with 400', resBadRole.status === 400);
        const resNoAuth = await request('GET', '/api/admin/stats');
        assert('Unauthenticated admin access rejected with 401', resNoAuth.status === 401);
        const resUserForbidden = await request('GET', '/api/admin/stats', null, { Authorization: `Bearer ${userToken}` });
        assert('USER blocked from /api/admin/stats with 403', resUserForbidden.status === 403);

        // Provisional worker cannot access verified-only job pool
        const resProvPending = await request('GET', '/api/booking/pending', null, { Authorization: `Bearer ${workerToken}` });
        assert('Provisional worker blocked from /api/booking/pending (403)', resProvPending.status === 403);

        // ─── 3. Upload Endpoint (Live Cloudinary + Automatic Local Fallback) ─
        console.log('\n--- 3. Upload Endpoint & Automatic Fallback ---');
        const fakePng = Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
            'base64'
        );
        const resUpload = await uploadMultipart('/api/upload', 'file', 'kyc_front.png', 'image/png', fakePng, {
            Authorization: `Bearer ${workerToken}`,
        });
        assert('POST /api/upload succeeds with configured provider or fallback', resUpload.status === 200 && Boolean(resUpload.body?.url));
        if (resUpload.body?.publicId?.startsWith('local/')) {
            createdUploadFiles.push(path.join(__dirname, 'uploads', resUpload.body.publicId.replace(/^local\//, '')));
        } else if (resUpload.body?.publicId) {
            createdCloudinaryIds.push(resUpload.body.publicId);
        }

        // Also verify automatic local fallback when Cloudinary key is temporarily absent
        const prevCloudName = process.env.CLOUDINARY_CLOUD_NAME;
        process.env.CLOUDINARY_CLOUD_NAME = 'replace-me';
        const resUploadFallback = await uploadMultipart('/api/upload', 'file', 'kyc_fallback.png', 'image/png', fakePng, {
            Authorization: `Bearer ${workerToken}`,
        });
        process.env.CLOUDINARY_CLOUD_NAME = prevCloudName;
        assert('POST /api/upload falls back locally when cloud config is absent', resUploadFallback.status === 200 && resUploadFallback.body?.mocked === true);
        if (resUploadFallback.body?.publicId?.startsWith('local/')) {
            createdUploadFiles.push(path.join(__dirname, 'uploads', resUploadFallback.body.publicId.replace(/^local\//, '')));
        }

        // ─── 4. Worker Onboarding -> Admin KYC Verification ───────────────────
        console.log('\n--- 4. Worker Onboarding & Admin KYC Verification ---');
        const resCats = await request('GET', '/api/booking/categories', null, { Authorization: `Bearer ${userToken}` });
        assert('GET /api/booking/categories returns seeded categories', resCats.status === 200 && resCats.body.length > 0);
        const tapCategory = resCats.body.find(c => c.name === 'Tap Repair') || resCats.body.find(c => c.parentId);

        const resWorkerProfilePatch = await request('PATCH', '/api/worker/profile', {
            name: 'Audit Worker',
            city: 'Mumbai',
            serviceRadius: 10,
            homeLat: 19.0760,
            homeLng: 72.8777,
        }, { Authorization: `Bearer ${workerToken}` });
        assert('PATCH /api/worker/profile saves exact coordinates & radius', resWorkerProfilePatch.status === 200 && resWorkerProfilePatch.body.worker.homeLat === 19.076);

        const resSkills = await request('POST', '/api/worker/skills', {
            skills: [{ categoryId: tapCategory.id, badge: 'skill_tested', testScore: 90 }],
        }, { Authorization: `Bearer ${workerToken}` });
        assert('POST /api/worker/skills saves skill & testScore', resSkills.status === 200);

        const resKyc = await request('POST', '/api/worker/kyc', {
            aadhaarFront: resUpload.body.url,
            aadhaarBack: resUpload.body.url,
            aadhaarSelfie: resUpload.body.url,
        }, { Authorization: `Bearer ${workerToken}` });
        assert('POST /api/worker/kyc submits KYC documents', resKyc.status === 200);

        const resPendingWorkers = await request('GET', '/api/admin/workers?status=pending_kyc', null, {
            Authorization: `Bearer ${adminToken}`,
        });
        assert('Worker appears in Admin pending KYC queue', resPendingWorkers.status === 200 && resPendingWorkers.body.some(w => w.id === workerId));

        const resVerifyApprove = await request('PATCH', `/api/admin/workers/${workerId}/verify`, {}, {
            Authorization: `Bearer ${adminToken}`,
        });
        assert('Admin approves worker KYC -> status verified', resVerifyApprove.status === 200 && resVerifyApprove.body.worker.status === 'verified');

        const resGoOnline = await request('PATCH', '/api/worker/availability', { isAvailable: true }, {
            Authorization: `Bearer ${workerToken}`,
        });
        assert('Verified worker can toggle online', resGoOnline.status === 200 && resGoOnline.body.isAvailable === true);

        // ─── 5. Booking, Haversine Matching, Tracking, Escrow & Payout ────────
        console.log('\n--- 5. Booking Lifecycle, Haversine Matching, Chat & Escrow ---');
        const resBook = await request('POST', '/api/booking', {
            categoryId: tapCategory.id,
            address: 'Dadar West, Mumbai',
            lat: 19.0178,
            lng: 72.8478,
            problemDesc: 'Bathroom tap leaking',
            paymentMethod: 'sim_wallet',
        }, { Authorization: `Bearer ${userToken}` });
        assert('POST /api/booking creates booking & escrow hold', resBook.status === 201 && Boolean(resBook.body?.id) && resBook.body.escrow?.status === 'held');
        const bookingId = resBook.body.id;
        createdBookingIds.push(bookingId);

        const resCatWorkers = await request('GET', `/api/booking/categories/${tapCategory.id}/workers?lat=19.0178&lng=72.8478`, null, {
            Authorization: `Bearer ${userToken}`,
        });
        assert('GET /api/booking/categories/:id/workers filters by customer Haversine radius', resCatWorkers.status === 200 && resCatWorkers.body.some(w => w.id === workerId && typeof w.distanceKm === 'number'));

        // Far worker (Pune) should NOT match Mumbai booking within 10km radius
        const resFarWorker = await request('POST', '/api/auth/verify-otp', { phone: farWorkerPhone, otp: '456789', role: 'WORKER' });
        const farWorkerToken = resFarWorker.body.token;
        const farWorkerId = resFarWorker.body.account.id;
        await request('PATCH', '/api/worker/profile', { name: 'Pune Worker', city: 'Pune', serviceRadius: 10, homeLat: 18.5204, homeLng: 73.8567 }, { Authorization: `Bearer ${farWorkerToken}` });
        await request('POST', '/api/worker/skills', { skills: [{ categoryId: tapCategory.id, badge: 'skill_tested', testScore: 80 }] }, { Authorization: `Bearer ${farWorkerToken}` });
        await request('PATCH', `/api/admin/workers/${farWorkerId}/verify`, {}, { Authorization: `Bearer ${adminToken}` });
        const resFarPending = await request('GET', '/api/booking/pending', null, { Authorization: `Bearer ${farWorkerToken}` });
        assert('Haversine filter excludes far worker outside radius', resFarPending.status === 200 && !resFarPending.body.some(b => b.id === bookingId));

        // Nearby Mumbai worker SHOULD match (and live ?lat=&lng= roaming override works too)
        const resNearPending = await request('GET', '/api/booking/pending', null, { Authorization: `Bearer ${workerToken}` });
        const matchedJob = resNearPending.body.find(b => b.id === bookingId);
        assert('Haversine filter matches nearby worker with distanceKm', resNearPending.status === 200 && Boolean(matchedJob) && typeof matchedJob.distanceKm === 'number');
        const resLiveGeoPending = await request('GET', '/api/booking/pending?lat=19.0178&lng=72.8478', null, { Authorization: `Bearer ${farWorkerToken}` });
        assert('GET /api/booking/pending supports live ?lat=&lng= roaming override', resLiveGeoPending.status === 200 && resLiveGeoPending.body.some(b => b.id === bookingId && b.distanceKm === 0));

        const resAccept = await request('POST', `/api/booking/${bookingId}/accept`, {}, { Authorization: `Bearer ${workerToken}` });
        assert('POST /api/booking/:id/accept assigns worker & sets 4-digit OTP', resAccept.status === 200 && resAccept.body.booking.otpCode?.length === 4);
        const checkinOtp = resAccept.body.booking.otpCode;

        // Verify notification created in DB (tests Notification FK fix!)
        const resUserNotifs = await request('GET', '/api/user/notifications', null, { Authorization: `Bearer ${userToken}` });
        assert('Notification persisted & retrieved cleanly for customer', resUserNotifs.status === 200 && resUserNotifs.body.some(n => n.bookingId === bookingId));

        // Verify GET /api/worker/active-booking works
        const resActiveWorkerBooking = await request('GET', '/api/worker/active-booking', null, { Authorization: `Bearer ${workerToken}` });
        assert('GET /api/worker/active-booking returns accepted booking', resActiveWorkerBooking.status === 200 && resActiveWorkerBooking.body?.id === bookingId);

        // Live Location REST Fallback
        const resPostLoc = await request('POST', `/api/booking/${bookingId}/location`, { lat: 19.05, lng: 72.86 }, { Authorization: `Bearer ${workerToken}` });
        const resGetLoc = await request('GET', `/api/booking/${bookingId}/location`, null, { Authorization: `Bearer ${userToken}` });
        assert('Live GPS REST fallback stores and serves coordinates', resPostLoc.status === 200 && resGetLoc.status === 200 && resGetLoc.body.lat === 19.05);

        // Chat
        const resChatSend = await request('POST', `/api/booking/${bookingId}/chat`, { message: 'Reaching in 5 mins' }, { Authorization: `Bearer ${workerToken}` });
        const resChatGet = await request('GET', `/api/booking/${bookingId}/chat`, null, { Authorization: `Bearer ${userToken}` });
        assert('In-app chat sends and retrieves messages', resChatSend.status === 201 && resChatGet.body.some(m => m.message === 'Reaching in 5 mins'));

        // Check-in OTP
        const resCheckin = await request('POST', `/api/booking/${bookingId}/verify-otp`, { otp: checkinOtp }, { Authorization: `Bearer ${workerToken}` });
        assert('Check-in OTP transitions booking to in_progress', resCheckin.status === 200 && resCheckin.body.booking.status === 'in_progress');

        // Price adjustment
        const resReqPrice = await request('POST', `/api/booking/${bookingId}/request-price`, { amount: 350, reason: 'Extra valve needed' }, { Authorization: `Bearer ${workerToken}` });
        const resRespPrice = await request('POST', `/api/booking/${bookingId}/respond-price`, { action: 'accept' }, { Authorization: `Bearer ${userToken}` });
        assert('Price adjustment request & customer approval updates finalPrice', resReqPrice.status === 200 && resRespPrice.status === 200 && resRespPrice.body.booking.finalPrice === 350);

        // Complete & Confirm
        const resComplete = await request('POST', `/api/booking/${bookingId}/complete`, { proofPhoto: resUpload.body.url }, { Authorization: `Bearer ${workerToken}` });
        assert('Worker completes booking with proofPhoto', resComplete.status === 200 && resComplete.body.booking.status === 'completed');

        const resConfirm = await request('POST', `/api/booking/${bookingId}/confirm`, {}, { Authorization: `Bearer ${userToken}` });
        assert('Customer confirms booking & releases escrow', resConfirm.status === 200 && resConfirm.body.booking.status === 'confirmed');

        // Review
        const resReview = await request('POST', `/api/booking/${bookingId}/review`, { rating: 5, comment: 'Great audit fix!', tags: ['on_time'] }, { Authorization: `Bearer ${userToken}` });
        assert('Customer submits review on confirmed booking', resReview.status === 201);

        // Worker public profile + Favourites
        const resWorkerPub = await request('GET', `/api/booking/workers/${workerId}`, null, { Authorization: `Bearer ${userToken}` });
        assert('GET /api/booking/workers/:id returns worker summary & reviews', resWorkerPub.status === 200 && resWorkerPub.body.reviews.length > 0);

        const resFavAdd = await request('POST', `/api/user/favourites/${workerId}`, {}, { Authorization: `Bearer ${userToken}` });
        const resFavDel = await request('DELETE', `/api/user/favourites/${workerId}`, null, { Authorization: `Bearer ${userToken}` });
        assert('Customer favourites add/remove work', resFavAdd.status === 200 && resFavDel.status === 200);

        // Worker Payout
        const resPayout = await request('POST', '/api/worker/payout', { upiId: 'worker@okicici' }, { Authorization: `Bearer ${workerToken}` });
        assert('POST /api/worker/payout settles unpaid earnings via mock UPI', resPayout.status === 200 && Boolean(resPayout.body?.upiRef));

        // ─── 6. Dispute, Admin Moderation, Settings & Analytics ───────────────
        console.log('\n--- 6. Dispute Lifecycle & Admin Operations ---');
        const resDisputeRaise = await request('POST', '/api/dispute', {
            bookingId,
            reason: 'Test dispute flow',
            userEvidence: [resUpload.body.url],
        }, { Authorization: `Bearer ${userToken}` });
        assert('Customer raises dispute on booking', resDisputeRaise.status === 201);
        const disputeId = resDisputeRaise.body.dispute.id;

        const resDisputeResp = await request('PATCH', `/api/dispute/${bookingId}/respond`, {
            workerResponse: 'Fixed properly with warranty',
            workerEvidence: [resUpload.body.url],
        }, { Authorization: `Bearer ${workerToken}` });
        assert('Worker submits dispute rebuttal', resDisputeResp.status === 200);

        const resDisputeResolve = await request('PATCH', `/api/admin/disputes/${disputeId}/resolve`, {
            outcome: 'split',
            adminNote: 'Split: ₹150 to Customer, ₹200 to Worker',
        }, { Authorization: `Bearer ${adminToken}` });
        assert('Admin resolves dispute with split settlement', resDisputeResolve.status === 200);

        const resDoubleResolve = await request('PATCH', `/api/admin/disputes/${disputeId}/resolve`, {
            outcome: 'refunded_to_user',
        }, { Authorization: `Bearer ${adminToken}` });
        assert('Already-resolved dispute rejects duplicate resolution (409)', resDoubleResolve.status === 409);

        // Admin analytics, settings, search, customer ban/unban
        const [resAnalytics, resSettingsGet, resSettingsPatch, resSearch] = await Promise.all([
            request('GET', '/api/admin/analytics?range=week', null, { Authorization: `Bearer ${adminToken}` }),
            request('GET', '/api/admin/settings', null, { Authorization: `Bearer ${adminToken}` }),
            request('PATCH', '/api/admin/settings', { commissionRate: 15 }, { Authorization: `Bearer ${adminToken}` }),
            request('GET', '/api/admin/search?q=Audit', null, { Authorization: `Bearer ${adminToken}` }),
        ]);
        assert('GET /api/admin/analytics returns live charts & metrics', resAnalytics.status === 200 && Array.isArray(resAnalytics.body.revenue));
        assert('GET/PATCH /api/admin/settings persists PlatformSetting', resSettingsGet.status === 200 && resSettingsPatch.status === 200 && resSettingsPatch.body.settings.commissionRate === 15);
        assert('GET /api/admin/search returns matching workers/bookings', resSearch.status === 200 && resSearch.body.length > 0);

        const resBan = await request('PATCH', `/api/admin/customers/${userId}/status`, { isBanned: true, banReason: 'Test ban' }, { Authorization: `Bearer ${adminToken}` });
        const resBannedAccess = await request('GET', '/api/user/profile', null, { Authorization: `Bearer ${userToken}` });
        const resUnban = await request('PATCH', `/api/admin/customers/${userId}/status`, { isBanned: false }, { Authorization: `Bearer ${adminToken}` });
        assert('Banned customer blocked from API (403) and restored on unban', resBan.status === 200 && resBannedAccess.status === 403 && resUnban.status === 200);

        // ─── 7. Production Safeguard Verification ─────────────────────────────
        console.log('\n--- 7. Production Bypass Rejection Safeguards ---');
        const prevNodeEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'production';
        const resProdDevBypass = await request('POST', '/api/auth/dev-bypass', { role: 'USER', key: '456789' });
        const resProdOtpBypass = await request('POST', '/api/auth/verify-otp', { phone: testUserPhone, otp: '456789', role: 'USER' });
        process.env.NODE_ENV = prevNodeEnv;
        assert('POST /api/auth/dev-bypass returns 403 in NODE_ENV=production', resProdDevBypass.status === 403);
        assert('verify-otp rejects 456789 in NODE_ENV=production', resProdOtpBypass.status === 400);

        console.log(`\n========================================`);
        console.log(`Test Results: ${passed} passed, ${failed} failed`);
        console.log(`========================================\n`);

    } catch (err) {
        console.error('Fatal test error:', err);
        failed++;
    } finally {
        // Clean up ephemeral test records from DB & disk
        try {
            if (createdBookingIds.length > 0) {
                await prisma.notification.deleteMany({ where: { bookingId: { in: createdBookingIds } } });
                await prisma.chatMessage.deleteMany({ where: { bookingId: { in: createdBookingIds } } });
                await prisma.review.deleteMany({ where: { bookingId: { in: createdBookingIds } } });
                await prisma.dispute.deleteMany({ where: { bookingId: { in: createdBookingIds } } });
                await prisma.workerEarning.deleteMany({ where: { bookingId: { in: createdBookingIds } } });
                await prisma.escrowTransaction.deleteMany({ where: { bookingId: { in: createdBookingIds } } });
                await prisma.booking.deleteMany({ where: { id: { in: createdBookingIds } } });
            }
            if (createdPhones.length > 0) {
                await prisma.otpRequest.deleteMany({ where: { phone: { in: createdPhones } } });
                await prisma.workerSkill.deleteMany({ where: { worker: { phone: { in: createdPhones } } } });
                await prisma.worker.deleteMany({ where: { phone: { in: createdPhones } } });
                await prisma.user.deleteMany({ where: { phone: { in: createdPhones } } });
                await prisma.admin.deleteMany({ where: { phone: { in: createdPhones } } });
            }
            for (const f of createdUploadFiles) {
                if (fs.existsSync(f)) fs.unlinkSync(f);
            }
            for (const pid of createdCloudinaryIds) {
                await cloudinary.uploader.destroy(pid).catch(() => {});
            }
        } catch (cleanupErr) {
            console.warn('Test cleanup warning:', cleanupErr.message);
        }

        if (server) server.close();
        await prisma.$disconnect();
        process.exit(failed > 0 ? 1 : 0);
    }
}

runTests();
