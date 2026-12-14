const prisma = require('../lib/prisma');
const logger = require('../utils/logger');
const https = require('https');
const crypto = require('crypto');
const { signToken } = require('../lib/jwt');

const DEMO_OTP = '123456';
const DEMO_PHONES = {
    USER: '9000000001',
    WORKER: '9000000002',
    ADMIN: '9000000003',
};

/**
 * Safeguard check: Development authentication bypass is strictly disallowed in production.
 */
const isDevMode = () => process.env.NODE_ENV !== 'production';

const isDevBypassAllowed = () =>
    isDevMode() && process.env.ENABLE_DEV_BYPASS === 'true';

const getDevBypassKey = () => process.env.DEV_BYPASS_KEY || '456789';

const isFast2SmsConfigured = () =>
    Boolean(process.env.FAST2SMS_API_KEY && process.env.FAST2SMS_API_KEY !== 'replace-me');

const demoAuthEnabled = () =>
    isDevMode() && process.env.DEMO_AUTH_ENABLED === 'true';

// ─── Fast2SMS helper ──────────────────────────────────────────────────────────
const sendSms = (phone, otp) => {
    return new Promise((resolve, reject) => {
        if (!process.env.FAST2SMS_API_KEY || process.env.FAST2SMS_API_KEY === 'replace-me') {
            return reject(new Error('FAST2SMS_API_KEY is not configured'));
        }
        const message = `${otp} is your LocalTrust verification code. Valid for 10 minutes. Do not share it with anyone.`;
        const params = new URLSearchParams({
            authorization: process.env.FAST2SMS_API_KEY,
            route: 'q',
            message,
            language: 'english',
            flash: 0,
            numbers: phone,
        });
        const options = {
            hostname: 'www.fast2sms.com',
            path: `/dev/bulkV2?${params.toString()}`,
            method: 'GET',
            headers: { 'cache-control': 'no-cache' },
        };
        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                try {
                    const json = JSON.parse(data);
                    if (json.return === true) resolve(json);
                    else reject(new Error(json.message || 'Fast2SMS error'));
                } catch { reject(new Error('Invalid Fast2SMS response')); }
            });
        });
        req.on('error', reject);
        req.end();
    });
};

const generateOtp = () => String(crypto.randomInt(100000, 1000000));

/**
 * POST /api/auth/send-otp
 * Body: { phone, role }
 */
const sendOtp = async (req, res) => {
    try {
        const { phone, role } = req.body;
        const digits = String(phone).replace(/\D/g, '');
        if (digits.length !== 10) {
            return res.status(400).json({ message: 'Enter a valid 10-digit phone number' });
        }
        if (!['USER', 'WORKER', 'ADMIN'].includes(role)) {
            return res.status(400).json({ message: 'Role must be USER, WORKER or ADMIN' });
        }

        // Limit OTP sends per phone in production. In dev mode, relax limit to prevent locking out devs.
        if (process.env.NODE_ENV === 'production') {
            const recentCount = await prisma.otpRequest.count({
                where: {
                    phone: digits,
                    createdAt: { gt: new Date(Date.now() - 5 * 60 * 1000) },
                },
            });
            if (recentCount >= 5) {
                return res.status(429).json({ message: 'Too many OTP requests. Wait a few minutes.' });
            }
        }

        const isDemoRequest = demoAuthEnabled() && DEMO_PHONES[role] === digits;
        const code = isDemoRequest ? DEMO_OTP : generateOtp();
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

        // Invalidate previous unused OTPs
        await prisma.otpRequest.updateMany({
            where: { phone: digits, used: false },
            data: { used: true },
        });

        const otpRequest = await prisma.otpRequest.create({
            data: { phone: digits, code, role, expiresAt },
        });

        let smsFallback = false;
        let fallbackReason = '';
        try {
            if (!isDemoRequest) {
                if (isFast2SmsConfigured()) {
                    await sendSms(digits, code);
                } else {
                    throw new Error('SMS gateway not configured');
                }
            }
        } catch (smsError) {
            if (process.env.DISABLE_SMS_FALLBACK === 'true' && !isDevMode()) {
                await prisma.otpRequest.update({
                    where: { id: otpRequest.id },
                    data: { used: true },
                });
                logger.warn(`Fast2SMS delivery failed for phone ending ${digits.slice(-4)}: ${smsError.message}`);
                return res.status(502).json({ message: 'Could not deliver the verification code. Please try again.' });
            }

            // Fallback cleanly when SMS provider lacks credits or is unconfigured
            smsFallback = true;
            fallbackReason = smsError.message?.toLowerCase().includes('100 inr')
                ? "didn't have SMS credits to send OTP"
                : 'SMS delivery unavailable';
            logger.info(`[SMS FALLBACK] Fast2SMS failed (${smsError.message}). Returning fallback OTP for phone ending ${digits.slice(-4)}.`);
        }

        if (smsFallback) {
            return res.status(200).json({
                message: 'Fallback OTP generated (SMS unavailable)',
                devMode: isDevMode(),
                smsFallback: true,
                fallbackReason,
                otp: code,
            });
        }

        logger.info(`${isDemoRequest ? 'Demo OTP issued' : 'OTP sent via Fast2SMS'} to phone ending ${digits.slice(-4)}`);
        return res.status(200).json({
            message: isDemoRequest ? 'Demo OTP ready' : 'OTP sent successfully',
            ...(isDevMode() && { devMode: true, otp: code }),
            ...(isDemoRequest && { demoMode: true, demoOtp: DEMO_OTP }),
        });

    } catch (error) {
        logger.error('sendOtp error:', error);
        return res.status(500).json({ message: 'Failed to send OTP. Please try again.' });
    }
};

/**
 * POST /api/auth/verify-otp
 * Body: { phone, otp, role }
 * Returns: { token, account, isNew, isDevBypass? }
 */
const verifyOtp = async (req, res) => {
    try {
        const { phone, otp, role } = req.body;
        const digits = String(phone).replace(/\D/g, '');

        if (digits.length !== 10) {
            return res.status(400).json({ message: 'Invalid phone number' });
        }
        if (!otp || String(otp).length !== 6) {
            return res.status(400).json({ message: 'OTP must be 6 digits' });
        }

        // ─── Development Authentication Bypass Check ─────────────────────────────
        const bypassKey = getDevBypassKey();
        if (isDevBypassAllowed() && String(otp) === String(bypassKey)) {
            logger.warn(`[DEV AUTH] Bypass login invoked for role=${role}, phone=${digits.slice(0, 5)}*****`);
            let account;
            let isNew = false;

            if (role === 'USER') {
                const existing = await prisma.user.findFirst({ where: { phone: digits } });
                if (existing) {
                    if (existing.isBanned) {
                        return res.status(403).json({ message: 'Account banned — please contact support' });
                    }
                    account = existing;
                } else {
                    account = await prisma.user.create({
                        data: { phone: digits, name: 'Dev Customer', city: 'Mumbai' }
                    });
                    isNew = true;
                }
            } else if (role === 'WORKER') {
                const existing = await prisma.worker.findFirst({ where: { phone: digits } });
                if (existing) {
                    account = existing;
                } else {
                    account = await prisma.worker.create({
                        data: {
                            phone: digits,
                            status: 'provisional',
                            aadhaarVerified: false,
                            isAvailable: false,
                        }
                    });
                    isNew = true;
                }
            } else if (role === 'ADMIN') {
                let existing = await prisma.admin.findUnique({ where: { phone: digits } });
                if (!existing) {
                    existing = await prisma.admin.create({
                        data: { phone: digits, name: 'Dev Admin' }
                    });
                    isNew = true;
                }
                account = existing;
            }

            const token = signToken({ id: account.id, role });
            return res.status(200).json({
                message: 'Development bypass authenticated',
                token,
                account,
                isNew,
                isDevBypass: true,
            });
        }

        // ─── Standard OTP Verification ──────────────────────────────────────────
        const otpRecord = await prisma.otpRequest.findFirst({
            where: { phone: digits, used: false, expiresAt: { gt: new Date() } },
            orderBy: { createdAt: 'desc' },
        });

        if (!otpRecord) {
            return res.status(400).json({ message: 'OTP expired or not found. Request a new one.' });
        }
        if (otpRecord.code !== String(otp)) {
            return res.status(400).json({ message: 'Invalid OTP. Please try again.' });
        }
        if (otpRecord.role !== role) {
            return res.status(400).json({ message: 'Role mismatch. Use the correct login page.' });
        }

        const claimedOtp = await prisma.otpRequest.updateMany({
            where: { id: otpRecord.id, used: false, expiresAt: { gt: new Date() } },
            data: { used: true },
        });
        if (claimedOtp.count !== 1) {
            return res.status(400).json({ message: 'OTP expired or already used. Request a new one.' });
        }

        // Find or create account
        let account;
        let isNew = false;

        if (role === 'USER') {
            const existing = await prisma.user.findFirst({ where: { phone: digits } });
            if (existing) {
                if (existing.isBanned) {
                    return res.status(403).json({ message: 'Account banned — please contact support' });
                }
                account = existing;
            } else {
                account = await prisma.user.create({ data: { phone: digits } });
                isNew = true;
            }
        }

        if (role === 'WORKER') {
            const existing = await prisma.worker.findFirst({ where: { phone: digits } });
            if (existing) {
                account = existing;
            } else {
                account = await prisma.worker.create({ data: { phone: digits } });
                isNew = true;
            }
        }

        if (role === 'ADMIN') {
            account = await prisma.admin.findUnique({ where: { phone: digits } });
            if (!account) {
                if (isDevBypassAllowed()) {
                    account = await prisma.admin.create({
                        data: { phone: digits, name: 'Dev Admin' }
                    });
                    isNew = true;
                } else {
                    return res.status(403).json({ message: 'Access denied. Admin account not registered.' });
                }
            }
        }

        if (!account) {
            return res.status(500).json({ message: 'Account creation failed' });
        }

        // Issue JWT
        const token = signToken({ id: account.id, role });

        logger.info(`Login ${isNew ? '(new)' : '(existing)'} — ${role} ${digits.slice(0, 5)}*****`);
        return res.status(200).json({ message: isNew ? 'Account created' : 'Login successful', token, account, isNew });

    } catch (error) {
        logger.error('verifyOtp error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/auth/me
 */
const getMe = async (req, res) => {
    try {
        return res.status(200).json({
            id: req.user.id,
            role: req.user.role,
            data: req.user.data,
        });
    } catch (error) {
        logger.error('getMe error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/auth/admin-login
 * Body: { phone, otp }
 * Returns: { token, account }
 */
const adminLogin = async (req, res) => {
    try {
        const { phone, otp } = req.body;
        const digits = String(phone).replace(/\D/g, '');

        if (digits.length !== 10) {
            return res.status(400).json({ message: 'Invalid phone number' });
        }

        // ─── Development Authentication Bypass for Admin ─────────────────────────
        const bypassKey = getDevBypassKey();
        if (isDevBypassAllowed() && String(otp) === String(bypassKey)) {
            logger.warn(`[DEV AUTH] Admin bypass login invoked for phone=${digits.slice(0, 5)}*****`);
            let adminAccount = await prisma.admin.findUnique({ where: { phone: digits } });
            if (!adminAccount) {
                adminAccount = await prisma.admin.create({
                    data: { phone: digits, name: 'Dev Admin' }
                });
            }
            const token = signToken({ id: adminAccount.id, role: 'ADMIN' });
            return res.status(200).json({
                message: 'Admin dev bypass login successful',
                token,
                account: adminAccount,
                isDevBypass: true,
            });
        }

        // ─── Standard Admin Login ────────────────────────────────────────────────
        let adminAccount = await prisma.admin.findUnique({ where: { phone: digits } });
        if (!adminAccount) {
            if (isDevBypassAllowed()) {
                adminAccount = await prisma.admin.create({
                    data: { phone: digits, name: 'Dev Admin' }
                });
            } else {
                return res.status(403).json({ message: 'Access denied' });
            }
        }

        const otpRecord = await prisma.otpRequest.findFirst({
            where: { phone: digits, used: false, expiresAt: { gt: new Date() } },
            orderBy: { createdAt: 'desc' },
        });

        if (!otpRecord || otpRecord.role !== 'ADMIN' || otpRecord.code !== String(otp)) {
            return res.status(400).json({ message: 'Invalid or expired OTP' });
        }

        const claimedOtp = await prisma.otpRequest.updateMany({
            where: { id: otpRecord.id, role: 'ADMIN', used: false, expiresAt: { gt: new Date() } },
            data: { used: true },
        });
        if (claimedOtp.count !== 1) {
            return res.status(400).json({ message: 'OTP expired or already used. Request a new one.' });
        }

        const token = signToken({ id: adminAccount.id, role: 'ADMIN' });

        logger.info(`Admin login: ${adminAccount.name} (${digits.slice(0, 5)}*****)`);
        return res.status(200).json({ message: 'Admin login successful', token, account: adminAccount });

    } catch (error) {
        logger.error('adminLogin error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/auth/dev-bypass
 * Explicit development-only authentication bypass endpoint.
 * Body: { role: 'USER' | 'WORKER' | 'ADMIN', key: '456789', phone?: '9000000001' }
 */
const devBypass = async (req, res) => {
    try {
        if (!isDevBypassAllowed()) {
            return res.status(403).json({
                message: 'Development authentication bypass is strictly disabled in production.'
            });
        }

        const { role = 'USER', key, phone } = req.body;
        if (!['USER', 'WORKER', 'ADMIN'].includes(role)) {
            return res.status(400).json({ message: 'Role must be USER, WORKER or ADMIN' });
        }

        const expectedKey = getDevBypassKey();
        if (String(key) !== String(expectedKey)) {
            return res.status(401).json({ message: 'Invalid development bypass key' });
        }

        const defaultPhone = DEMO_PHONES[role] || (role === 'USER' ? '9000000001' : role === 'WORKER' ? '9000000002' : '9000000003');
        const digits = phone ? String(phone).replace(/\D/g, '') : defaultPhone;

        let account;
        if (role === 'USER') {
            account = await prisma.user.findFirst({ where: { phone: digits } });
            if (account?.isBanned) {
                return res.status(403).json({ message: 'Account banned — please contact support' });
            }
            if (!account) {
                account = await prisma.user.create({
                    data: { phone: digits, name: 'Dev Customer', city: 'Mumbai' }
                });
            }
        } else if (role === 'WORKER') {
            account = await prisma.worker.findFirst({ where: { phone: digits } });
            if (!account) {
                account = await prisma.worker.create({
                    data: {
                        phone: digits,
                        status: 'provisional',
                        aadhaarVerified: false,
                        isAvailable: false,
                    }
                });
            }
        } else if (role === 'ADMIN') {
            account = await prisma.admin.findUnique({ where: { phone: digits } });
            if (!account) {
                account = await prisma.admin.create({
                    data: { phone: digits, name: 'Dev Admin' }
                });
            }
        }

        const token = signToken({ id: account.id, role });
        logger.warn(`[DEV AUTH] dev-bypass token generated for role=${role}, phone=${account.phone}`);

        return res.status(200).json({
            message: 'Development bypass authenticated',
            token,
            account,
            role,
            isDevBypass: true,
        });

    } catch (error) {
        logger.error('devBypass error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

module.exports = {
    sendOtp,
    verifyOtp,
    getMe,
    adminLogin,
    devBypass,
};
