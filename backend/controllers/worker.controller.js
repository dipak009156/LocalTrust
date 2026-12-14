const prisma = require('../lib/prisma');
const logger = require('../utils/logger');
const { processUpiPayout } = require('../lib/payment');

/**
 * GET /api/worker/profile
 * Returns the logged-in worker's full profile with skills.
 */
const getProfile = async (req, res) => {
    try {
        const worker = await prisma.worker.findUnique({
            where: { id: req.user.id },
            include: {
                skills: {
                    include: { category: { select: { id: true, name: true, iconUrl: true } } },
                },
                _count: { select: { bookings: true } },
            },
        });
        if (!worker) return res.status(404).json({ message: 'Worker not found' });
        return res.status(200).json(worker);
    } catch (error) {
        logger.error('worker getProfile error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * PATCH /api/worker/profile
 * Updates basic profile fields: name, city, serviceRadius, isAvailable, homeLat, homeLng.
 */
const updateProfile = async (req, res) => {
    try {
        const { name, city, serviceRadius, isAvailable, homeLat, homeLng } = req.body;
        const parsedRadius = serviceRadius !== undefined ? Number(serviceRadius) : undefined;
        const parsedLat = homeLat !== undefined && homeLat !== null ? Number(homeLat) : undefined;
        const parsedLng = homeLng !== undefined && homeLng !== null ? Number(homeLng) : undefined;

        if (parsedRadius !== undefined && (!Number.isFinite(parsedRadius) || parsedRadius < 1 || parsedRadius > 100)) {
            return res.status(400).json({ message: 'serviceRadius must be between 1 and 100 km' });
        }
        if ((parsedLat !== undefined && !Number.isFinite(parsedLat)) || (parsedLng !== undefined && !Number.isFinite(parsedLng))) {
            return res.status(400).json({ message: 'Invalid coordinates' });
        }

        const updated = await prisma.worker.update({
            where: { id: req.user.id },
            data: {
                ...(name !== undefined && { name: String(name).trim() }),
                ...(city !== undefined && { city: String(city).trim() }),
                ...(parsedRadius !== undefined && { serviceRadius: Math.round(parsedRadius) }),
                ...(isAvailable !== undefined && req.user.data.status === 'verified' && { isAvailable: Boolean(isAvailable) }),
                ...(parsedLat !== undefined && { homeLat: parsedLat }),
                ...(parsedLng !== undefined && { homeLng: parsedLng }),
            },
        });
        return res.status(200).json({ message: 'Profile updated', worker: updated });
    } catch (error) {
        logger.error('worker updateProfile error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * PATCH /api/worker/availability
 * Toggles isAvailable on/off — used by the dashboard toggle.
 */
const toggleAvailability = async (req, res) => {
    try {
        const { isAvailable } = req.body;
        if (typeof isAvailable !== 'boolean') {
            return res.status(400).json({ message: 'isAvailable must be a boolean' });
        }
        if (req.user.data.status !== 'verified' && isAvailable) {
            return res.status(403).json({
                message: 'Your account must be verified by an admin before going online.',
                code: 'PENDING_VERIFICATION',
            });
        }
        const updated = await prisma.worker.update({
            where: { id: req.user.id },
            data: { isAvailable },
        });
        return res.status(200).json({
            message: `You are now ${isAvailable ? 'online' : 'offline'}`,
            isAvailable: updated.isAvailable,
        });
    } catch (error) {
        logger.error('toggleAvailability error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/worker/kyc
 * Saves Aadhaar photo URLs after upload.
 * Body: { aadhaarFront, aadhaarBack, aadhaarSelfie }
 */
const submitKyc = async (req, res) => {
    try {
        const { aadhaarFront, aadhaarBack, aadhaarSelfie } = req.body;
        if (!aadhaarFront || !aadhaarBack || !aadhaarSelfie) {
            return res.status(400).json({ message: 'All 3 Aadhaar photos are required' });
        }
        const updated = await prisma.worker.update({
            where: { id: req.user.id },
            data: {
                aadhaarFront,
                aadhaarBack,
                aadhaarSelfie,
                kycRejectedReason: null,
            },
        });
        return res.status(200).json({ message: 'KYC submitted, pending admin review', worker: updated });
    } catch (error) {
        logger.error('submitKyc error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/worker/skills
 * Saves the selected skill categories with badge and optional test score.
 * Body: { skills: [{ categoryId, badge, testScore? }] }
 */
const saveSkills = async (req, res) => {
    try {
        const { skills } = req.body;
        if (!Array.isArray(skills) || skills.length === 0) {
            return res.status(400).json({ message: 'At least one skill is required' });
        }

        await prisma.workerSkill.deleteMany({ where: { workerId: req.user.id } });
        await prisma.workerSkill.createMany({
            data: skills.map(s => ({
                workerId: req.user.id,
                categoryId: s.categoryId,
                badge: s.badge || 'skill_tested',
                testScore: s.testScore ?? null,
            })),
            skipDuplicates: true,
        });

        return res.status(200).json({ message: 'Skills saved successfully' });
    } catch (error) {
        logger.error('saveSkills error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/worker/active-booking
 * Returns the currently active booking assigned to this worker, or null.
 */
const getActiveBooking = async (req, res) => {
    try {
        const booking = await prisma.booking.findFirst({
            where: {
                workerId: req.user.id,
                status: { in: ['accepted', 'in_progress', 'disputed'] },
            },
            include: {
                category: { select: { name: true, iconUrl: true } },
                user: { select: { id: true, name: true, phone: true } },
            },
            orderBy: { updatedAt: 'desc' },
        });
        return res.status(200).json(booking ?? null);
    } catch (error) {
        logger.error('worker getActiveBooking error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/worker/jobs
 * Returns the worker's booking history.
 */
const getJobs = async (req, res) => {
    try {
        const jobs = await prisma.booking.findMany({
            where: { workerId: req.user.id },
            include: {
                category: { select: { name: true, iconUrl: true } },
                user: { select: { id: true, name: true, phone: true } },
                earning: { select: { netAmount: true, commission: true, grossAmount: true, paidAt: true, upiRef: true } },
            },
            orderBy: { createdAt: 'desc' },
        });
        return res.status(200).json(jobs);
    } catch (error) {
        logger.error('getJobs error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/worker/earnings
 * Returns the worker's earnings summary and history.
 */
const getEarnings = async (req, res) => {
    try {
        const earnings = await prisma.workerEarning.findMany({
            where: { workerId: req.user.id },
            include: { booking: { include: { category: { select: { name: true } } } } },
            orderBy: { createdAt: 'desc' },
        });

        const totalNet = earnings.reduce((sum, e) => sum + e.netAmount, 0);
        const totalGross = earnings.reduce((sum, e) => sum + e.grossAmount, 0);
        const unpaidNet = earnings.filter(e => !e.paidAt).reduce((sum, e) => sum + e.netAmount, 0);

        return res.status(200).json({ totalGross, totalNet, unpaidNet, earnings });
    } catch (error) {
        logger.error('getEarnings error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/worker/payout
 * Withdraws unpaid net earnings to a UPI ID (uses RazorpayX or mock payout fallback).
 */
const requestPayout = async (req, res) => {
    try {
        const { upiId } = req.body;
        if (!upiId || !String(upiId).includes('@')) {
            return res.status(400).json({ message: 'Enter a valid UPI ID (e.g. name@bank)' });
        }

        const unpaid = await prisma.workerEarning.findMany({
            where: { workerId: req.user.id, paidAt: null },
        });

        if (unpaid.length === 0) {
            return res.status(400).json({ message: 'No unpaid earnings available to withdraw' });
        }

        const totalUnpaid = unpaid.reduce((s, e) => s + e.netAmount, 0);
        const { upiRef, mocked } = await processUpiPayout({
            workerId: req.user.id,
            upiId: String(upiId).trim(),
            amount: totalUnpaid,
        });

        const paidAt = new Date();
        await prisma.workerEarning.updateMany({
            where: { id: { in: unpaid.map(e => e.id) } },
            data: { upiRef, paidAt },
        });

        return res.status(200).json({
            message: mocked ? 'Payout processed (simulated dev mode)' : 'Payout initiated',
            amount: parseFloat(totalUnpaid.toFixed(2)),
            upiRef,
            paidAt,
            mocked,
        });
    } catch (error) {
        logger.error('requestPayout error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/worker/notifications
 * Returns notifications for the logged-in worker.
 */
const getNotifications = async (req, res) => {
    try {
        const notifications = await prisma.notification.findMany({
            where: { recipientId: req.user.id, recipientType: 'worker' },
            orderBy: { sentAt: 'desc' },
            take: 50,
        });
        return res.status(200).json(notifications);
    } catch (error) {
        logger.error('getNotifications error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * PATCH /api/worker/notifications/:id/read
 */
const markNotificationRead = async (req, res) => {
    try {
        await prisma.notification.updateMany({
            where: { id: req.params.id, recipientId: req.user.id },
            data: { isRead: true },
        });
        return res.status(200).json({ message: 'Notification marked as read' });
    } catch (error) {
        logger.error('worker markNotificationRead error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/worker/bookings/:id
 * Single booking full detail for worker.
 */
const getBookingDetail = async (req, res) => {
    try {
        const booking = await prisma.booking.findFirst({
            where: { id: req.params.id, workerId: req.user.id },
            include: {
                category: true,
                user: { select: { id: true, name: true, phone: true } },
                earning: true,
            },
        });
        if (!booking) return res.status(404).json({ message: 'Booking not found' });
        return res.status(200).json(booking);
    } catch (error) {
        logger.error('worker getBookingDetail error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

module.exports = {
    getProfile,
    updateProfile,
    toggleAvailability,
    submitKyc,
    saveSkills,
    getActiveBooking,
    getJobs,
    getEarnings,
    requestPayout,
    getNotifications,
    markNotificationRead,
    getBookingDetail,
};
