const prisma = require('../lib/prisma');
const logger = require('../utils/logger');
const crypto = require('crypto');
const { createEscrowOrder } = require('../lib/payment');
const { getCommissionRateDecimal } = require('../lib/settings');

// In-memory live worker GPS store (fallback / mirror alongside Firebase RTDB)
const liveLocations = new Map();

// ─── Helper: Haversine distance in km ────────────────────────────────────────
const haversineKm = (lat1, lng1, lat2, lng2) => {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

// ─── Helper: create a notification row ──────────────────────────────────────
const notify = async ({ recipientId, recipientType, bookingId, type, title, body }) => {
    try {
        await prisma.notification.create({
            data: { recipientId, recipientType, bookingId, type, title, body },
        });
    } catch (err) {
        logger.warn('Failed to create notification:', err.message);
    }
};

// ─── Helper: generate a 4-digit OTP code ────────────────────────────────────
const generateOtp = () => String(crypto.randomInt(1000, 10000));

// ─── Helper: recalculate worker avg rating ──────────────────────────────────
const refreshWorkerRating = async (workerId) => {
    const reviews = await prisma.review.findMany({
        where: { workerId },
        select: { rating: true },
    });
    if (reviews.length === 0) return;
    const avg = reviews.reduce((s, r) => s + r.rating, 0) / reviews.length;
    await prisma.worker.update({
        where: { id: workerId },
        data: { avgRating: parseFloat(avg.toFixed(2)) },
    });
};

/**
 * POST /api/booking
 * Customer creates a new booking and initializes escrow hold.
 * Body: { categoryId, address, lat?, lng?, problemDesc?, problemPhoto?, scheduledAt?, isInspection? }
 */
const createBooking = async (req, res) => {
    try {
        const {
            categoryId,
            address,
            lat,
            lng,
            problemDesc,
            problemPhoto,
            scheduledAt,
            isInspection,
            paymentMethod,
        } = req.body;

        if (!categoryId || !address?.trim()) {
            return res.status(400).json({ message: 'categoryId and address are required' });
        }

        const category = await prisma.serviceCategory.findUnique({ where: { id: categoryId } });
        if (!category) return res.status(404).json({ message: 'Category not found' });

        const basePrice = isInspection ? 99 : (category.fixedPrice ?? 0);
        const inspectionFee = isInspection ? 99 : null;
        const parsedLat = lat !== undefined && lat !== null ? Number(lat) : null;
        const parsedLng = lng !== undefined && lng !== null ? Number(lng) : null;

        const booking = await prisma.booking.create({
            data: {
                userId: req.user.id,
                categoryId,
                address: address.trim(),
                lat: Number.isFinite(parsedLat) ? parsedLat : null,
                lng: Number.isFinite(parsedLng) ? parsedLng : null,
                problemDesc: problemDesc ?? null,
                problemPhoto: problemPhoto ?? null,
                scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
                isInspection: Boolean(isInspection),
                inspectionFee,
                basePrice,
                status: 'pending',
            },
            include: { category: true },
        });

        let escrow = null;
        try {
            const escrowOrder = await createEscrowOrder({ bookingId: booking.id, amount: basePrice, paymentMethod });
            escrow = await prisma.escrowTransaction.create({
                data: {
                    bookingId: booking.id,
                    razorpayOrderId: escrowOrder.razorpayOrderId,
                    razorpayPaymentId: escrowOrder.razorpayPaymentId,
                    amount: basePrice,
                    status: 'held',
                },
            });
        } catch (escrowErr) {
            logger.warn(`Escrow hold init warning for booking ${booking.id}: ${escrowErr.message}`);
        }

        logger.info(`Booking ${booking.id} created by user ${req.user.id}`);
        return res.status(201).json({ ...booking, escrow });
    } catch (error) {
        logger.error('createBooking error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/booking/pending
 * Worker-facing. Returns pending bookings matching worker skills AND serviceRadius (via Haversine).
 */
const getPendingBookings = async (req, res) => {
    try {
        const worker = req.user.data;
        if (['suspended', 'banned'].includes(worker.status)) {
            return res.status(403).json({ message: 'Your account is suspended' });
        }

        const skills = await prisma.workerSkill.findMany({
            where: { workerId: req.user.id },
            select: { categoryId: true },
        });
        const baseCategoryIds = skills.map(s => s.categoryId);

        let categoryIds = [...baseCategoryIds];
        if (baseCategoryIds.length > 0) {
            const children = await prisma.serviceCategory.findMany({
                where: { parentId: { in: baseCategoryIds } },
                select: { id: true },
            });
            categoryIds = [...categoryIds, ...children.map(c => c.id)];
        }

        const where = {
            status: 'pending',
            workerId: null,
        };

        if (baseCategoryIds.length > 0) {
            where.categoryId = { in: categoryIds };
        }

        const bookings = await prisma.booking.findMany({
            where,
            include: {
                category: { select: { name: true, iconUrl: true } },
                user: { select: { id: true, name: true } },
            },
            orderBy: { createdAt: 'asc' },
            take: 50,
        });

        const queryLat = req.query.lat !== undefined ? Number(req.query.lat) : null;
        const queryLng = req.query.lng !== undefined ? Number(req.query.lng) : null;
        const workerLat = Number.isFinite(queryLat) ? queryLat : worker.homeLat;
        const workerLng = Number.isFinite(queryLng) ? queryLng : worker.homeLng;
        const hasWorkerCoords = Number.isFinite(workerLat) && Number.isFinite(workerLng);
        const radiusKm = worker.serviceRadius || 10;

        const matched = bookings
            .map((b) => {
                if (hasWorkerCoords && Number.isFinite(b.lat) && Number.isFinite(b.lng)) {
                    const dist = haversineKm(workerLat, workerLng, b.lat, b.lng);
                    return { ...b, distanceKm: parseFloat(dist.toFixed(1)) };
                }
                return { ...b, distanceKm: null };
            })
            .filter((b) => b.distanceKm === null || b.distanceKm <= radiusKm)
            .sort((a, b) => {
                if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
                return new Date(a.createdAt) - new Date(b.createdAt);
            })
            .slice(0, 20);

        return res.status(200).json(matched);
    } catch (error) {
        logger.error('getPendingBookings error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/booking/:id/accept
 * Worker atomically accepts a pending booking.
 */
const acceptBooking = async (req, res) => {
    try {
        const otp = generateOtp();

        const claimed = await prisma.booking.updateMany({
            where: {
                id: req.params.id,
                status: 'pending',
                workerId: null,
            },
            data: {
                workerId: req.user.id,
                status: 'accepted',
                otpCode: otp,
                acceptedAt: new Date(),
            },
        });

        if (claimed.count === 0) {
            const existing = await prisma.booking.findUnique({ where: { id: req.params.id } });
            if (!existing) return res.status(404).json({ message: 'Booking not found' });
            return res.status(409).json({
                message: existing.workerId
                    ? 'Booking already accepted by another worker'
                    : `Cannot accept booking with status '${existing.status}'`,
            });
        }

        const updated = await prisma.booking.findUnique({
            where: { id: req.params.id },
            include: {
                category: true,
                user: { select: { id: true, name: true, phone: true } },
            },
        });

        await notify({
            recipientId: updated.userId,
            recipientType: 'user',
            bookingId: updated.id,
            type: 'booking_accepted',
            title: 'Worker Found! 🎉',
            body: `A worker is on the way for your ${updated.category.name} booking.`,
        });

        logger.info(`Booking ${updated.id} accepted by worker ${req.user.id}`);
        return res.status(200).json({ message: 'Booking accepted', booking: updated });
    } catch (error) {
        logger.error('acceptBooking error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/booking/:id/verify-otp
 * Worker enters the 4-digit OTP shown to the customer to confirm check-in.
 */
const verifyCheckinOtp = async (req, res) => {
    try {
        const { otp } = req.body;
        if (!otp) return res.status(400).json({ message: 'OTP is required' });

        const booking = await prisma.booking.findFirst({
            where: { id: req.params.id, workerId: req.user.id },
        });
        if (!booking) return res.status(404).json({ message: 'Booking not found' });
        if (booking.status !== 'accepted') {
            return res.status(409).json({ message: `Cannot verify OTP for status '${booking.status}'` });
        }

        if (String(booking.otpCode) !== String(otp)) {
            return res.status(400).json({ message: 'Invalid OTP. Please try again.' });
        }

        const updated = await prisma.booking.update({
            where: { id: booking.id },
            data: {
                otpVerified: true,
                status: 'in_progress',
                startedAt: new Date(),
            },
        });

        await notify({
            recipientId: booking.userId,
            recipientType: 'user',
            bookingId: booking.id,
            type: 'job_started',
            title: 'Job Started ✅',
            body: 'The worker has checked in and started working.',
        });

        return res.status(200).json({ message: 'OTP verified. Job is now in progress.', booking: updated });
    } catch (error) {
        logger.error('verifyCheckinOtp error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/booking/:id/complete
 * Worker marks the job as complete and uploads a proof photo URL.
 */
const completeBooking = async (req, res) => {
    try {
        const { proofPhoto } = req.body;

        const booking = await prisma.booking.findFirst({
            where: { id: req.params.id, workerId: req.user.id },
        });
        if (!booking) return res.status(404).json({ message: 'Booking not found' });
        if (booking.status !== 'in_progress') {
            return res.status(409).json({ message: `Cannot complete booking with status '${booking.status}'` });
        }

        const updated = await prisma.booking.update({
            where: { id: booking.id },
            data: {
                status: 'completed',
                proofPhoto: proofPhoto ?? null,
                completedAt: new Date(),
            },
        });

        await notify({
            recipientId: booking.userId,
            recipientType: 'user',
            bookingId: booking.id,
            type: 'job_completed',
            title: 'Job Completed 🏁',
            body: 'Please confirm the job and leave a review.',
        });

        return res.status(200).json({ message: 'Booking marked as completed', booking: updated });
    } catch (error) {
        logger.error('completeBooking error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/booking/:id/confirm
 * Customer confirms the completed job — triggers escrow release & worker earning record.
 */
const confirmBooking = async (req, res) => {
    try {
        const booking = await prisma.booking.findFirst({
            where: { id: req.params.id, userId: req.user.id },
            include: { worker: true, category: true, escrow: true },
        });
        if (!booking) return res.status(404).json({ message: 'Booking not found' });
        if (booking.status !== 'completed') {
            return res.status(409).json({ message: `Cannot confirm booking with status '${booking.status}'` });
        }
        if (!booking.workerId) return res.status(400).json({ message: 'No worker assigned' });

        const finalPrice = booking.finalPrice ?? booking.basePrice;
        const rate = await getCommissionRateDecimal();
        const commission = parseFloat((finalPrice * rate).toFixed(2));
        const netAmount = parseFloat((finalPrice - commission).toFixed(2));

        const txs = [
            prisma.booking.update({
                where: { id: booking.id },
                data: { status: 'confirmed', confirmedAt: new Date() },
            }),
            prisma.workerEarning.upsert({
                where: { bookingId: booking.id },
                create: {
                    workerId: booking.workerId,
                    bookingId: booking.id,
                    grossAmount: finalPrice,
                    commission,
                    netAmount,
                },
                update: { grossAmount: finalPrice, commission, netAmount },
            }),
            prisma.worker.update({
                where: { id: booking.workerId },
                data: { totalJobs: { increment: 1 } },
            }),
        ];

        if (booking.escrow) {
            txs.push(
                prisma.escrowTransaction.update({
                    where: { id: booking.escrow.id },
                    data: {
                        status: 'released',
                        amount: finalPrice,
                        workerAmount: netAmount,
                        userRefund: 0,
                        releasedAt: new Date(),
                    },
                })
            );
        }

        const [updatedBooking] = await prisma.$transaction(txs);

        await notify({
            recipientId: booking.workerId,
            recipientType: 'worker',
            bookingId: booking.id,
            type: 'job_confirmed',
            title: 'Payment Confirmed 💰',
            body: `You earned ₹${netAmount} for ${booking.category.name}.`,
        });

        return res.status(200).json({ message: 'Booking confirmed', booking: updatedBooking });
    } catch (error) {
        logger.error('confirmBooking error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/booking/:id/cancel
 * Customer or worker cancels a booking (pending, accepted, or emergency during in_progress).
 */
const cancelBooking = async (req, res) => {
    try {
        const booking = await prisma.booking.findUnique({
            where: { id: req.params.id },
            include: { escrow: true },
        });
        if (!booking) return res.status(404).json({ message: 'Booking not found' });

        const isUser = req.user.role === 'USER' && booking.userId === req.user.id;
        const isWorker = req.user.role === 'WORKER' && booking.workerId === req.user.id;
        if (!isUser && !isWorker) {
            return res.status(403).json({ message: 'Forbidden' });
        }

        if (!['pending', 'accepted', 'in_progress'].includes(booking.status)) {
            return res.status(409).json({ message: `Cannot cancel booking with status '${booking.status}'` });
        }

        const txs = [
            prisma.booking.update({
                where: { id: booking.id },
                data: { status: 'cancelled', cancelledAt: new Date() },
            }),
        ];

        if (booking.escrow && booking.escrow.status === 'held') {
            txs.push(
                prisma.escrowTransaction.update({
                    where: { id: booking.escrow.id },
                    data: { status: 'refunded', workerAmount: 0, userRefund: booking.escrow.amount },
                })
            );
        }

        const [updated] = await prisma.$transaction(txs);
        liveLocations.delete(booking.id);

        return res.status(200).json({ message: 'Booking cancelled', booking: updated });
    } catch (error) {
        logger.error('cancelBooking error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/booking/:id/review
 * Customer submits a review after job is confirmed.
 */
const submitReview = async (req, res) => {
    try {
        const { rating, punctuality, quality, behaviour, value, comment, tags } = req.body;

        if (!rating || rating < 1 || rating > 5) {
            return res.status(400).json({ message: 'Rating must be between 1 and 5' });
        }

        const booking = await prisma.booking.findFirst({
            where: { id: req.params.id, userId: req.user.id },
        });
        if (!booking) return res.status(404).json({ message: 'Booking not found' });
        if (booking.status !== 'confirmed') {
            return res.status(409).json({ message: 'Can only review confirmed bookings' });
        }
        if (!booking.workerId) return res.status(400).json({ message: 'No worker assigned' });

        const existing = await prisma.review.findUnique({ where: { bookingId: booking.id } });
        if (existing) return res.status(409).json({ message: 'Review already submitted' });

        const review = await prisma.review.create({
            data: {
                bookingId: booking.id,
                userId: req.user.id,
                workerId: booking.workerId,
                rating: Number(rating),
                punctuality: punctuality ?? null,
                quality: quality ?? null,
                behaviour: behaviour ?? null,
                value: value ?? null,
                comment: comment ?? null,
                tags: Array.isArray(tags) ? tags : [],
            },
        });

        await refreshWorkerRating(booking.workerId);

        return res.status(201).json({ message: 'Review submitted', review });
    } catch (error) {
        logger.error('submitReview error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/booking/:id/chat
 */
const getChat = async (req, res) => {
    try {
        const booking = await prisma.booking.findUnique({ where: { id: req.params.id } });
        if (!booking) return res.status(404).json({ message: 'Booking not found' });

        const isUser = req.user.role === 'USER' && booking.userId === req.user.id;
        const isWorker = req.user.role === 'WORKER' && booking.workerId === req.user.id;
        const isAdmin = req.user.role === 'ADMIN';
        if (!isUser && !isWorker && !isAdmin) return res.status(403).json({ message: 'Forbidden' });

        const messages = await prisma.chatMessage.findMany({
            where: { bookingId: req.params.id },
            orderBy: { sentAt: 'asc' },
        });
        return res.status(200).json(messages);
    } catch (error) {
        logger.error('getChat error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/booking/:id/chat
 */
const sendChat = async (req, res) => {
    try {
        const { message } = req.body;
        if (!message?.trim()) return res.status(400).json({ message: 'Message cannot be empty' });

        const booking = await prisma.booking.findUnique({ where: { id: req.params.id } });
        if (!booking) return res.status(404).json({ message: 'Booking not found' });

        const isUser = req.user.role === 'USER' && booking.userId === req.user.id;
        const isWorker = req.user.role === 'WORKER' && booking.workerId === req.user.id;
        if (!isUser && !isWorker) return res.status(403).json({ message: 'Forbidden' });

        const msg = await prisma.chatMessage.create({
            data: {
                bookingId: booking.id,
                senderRole: req.user.role === 'USER' ? 'user' : 'worker',
                userId: req.user.role === 'USER' ? req.user.id : null,
                workerId: req.user.role === 'WORKER' ? req.user.id : null,
                message: message.trim(),
            },
        });
        return res.status(201).json(msg);
    } catch (error) {
        logger.error('sendChat error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/booking/:id/location
 * Worker updates live en-route GPS coordinates (fallback/mirror for Firebase RTDB).
 */
const updateLiveLocation = async (req, res) => {
    try {
        const { lat, lng } = req.body;
        const parsedLat = Number(lat);
        const parsedLng = Number(lng);
        if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
            return res.status(400).json({ message: 'Valid lat and lng are required' });
        }

        const booking = await prisma.booking.findFirst({
            where: { id: req.params.id, workerId: req.user.id },
            select: { id: true },
        });
        if (!booking) return res.status(404).json({ message: 'Booking not found' });

        const entry = { lat: parsedLat, lng: parsedLng, updatedAt: Date.now() };
        liveLocations.set(booking.id, entry);
        return res.status(200).json(entry);
    } catch (error) {
        logger.error('updateLiveLocation error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/booking/:id/location
 * Customer fetches worker's latest en-route coordinates (fallback when Firebase RTDB is disabled).
 */
const getLiveLocation = async (req, res) => {
    try {
        const booking = await prisma.booking.findUnique({
            where: { id: req.params.id },
            select: { id: true, userId: true, workerId: true },
        });
        if (!booking) return res.status(404).json({ message: 'Booking not found' });

        const isUser = req.user.role === 'USER' && booking.userId === req.user.id;
        const isWorker = req.user.role === 'WORKER' && booking.workerId === req.user.id;
        if (!isUser && !isWorker) return res.status(403).json({ message: 'Forbidden' });

        const entry = liveLocations.get(booking.id) ?? null;
        return res.status(200).json(entry);
    } catch (error) {
        logger.error('getLiveLocation error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/booking/categories
 */
const getCategories = async (req, res) => {
    try {
        const categories = await prisma.serviceCategory.findMany({
            where: { isActive: true },
            orderBy: { name: 'asc' },
        });
        return res.status(200).json(categories);
    } catch (error) {
        logger.error('getCategories error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/booking/categories/:id/workers
 */
const getWorkersByCategory = async (req, res) => {
    try {
        const userLat = req.query.lat !== undefined ? Number(req.query.lat) : null;
        const userLng = req.query.lng !== undefined ? Number(req.query.lng) : null;
        const hasCoords = Number.isFinite(userLat) && Number.isFinite(userLng);

        const skills = await prisma.workerSkill.findMany({
            where: { categoryId: req.params.id },
            include: {
                worker: {
                    select: {
                        id: true, name: true, profilePhoto: true,
                        avgRating: true, totalJobs: true, city: true,
                        isAvailable: true, status: true,
                        homeLat: true, homeLng: true, serviceRadius: true,
                    },
                },
            },
        });
        const workers = skills
            .map(s => s.worker)
            .filter(w => w.status === 'verified' && w.isAvailable)
            .map((w) => {
                if (hasCoords && Number.isFinite(w.homeLat) && Number.isFinite(w.homeLng)) {
                    const dist = haversineKm(userLat, userLng, w.homeLat, w.homeLng);
                    return { ...w, distanceKm: parseFloat(dist.toFixed(1)) };
                }
                return { ...w, distanceKm: null };
            })
            .filter(w => w.distanceKm === null || w.distanceKm <= (w.serviceRadius || 10))
            .sort((a, b) => {
                if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
                return (b.avgRating || 0) - (a.avgRating || 0);
            });

        return res.status(200).json(workers);
    } catch (error) {
        logger.error('getWorkersByCategory error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/booking/workers/:id
 * Public/authenticated worker summary + reviews for WorkerDetail screen.
 */
const getWorkerPublicProfile = async (req, res) => {
    try {
        const worker = await prisma.worker.findUnique({
            where: { id: req.params.id },
            select: {
                id: true,
                name: true,
                city: true,
                profilePhoto: true,
                avgRating: true,
                totalJobs: true,
                aadhaarVerified: true,
                policeVerified: true,
                status: true,
                createdAt: true,
                skills: {
                    include: { category: { select: { id: true, name: true, parentId: true } } },
                },
                reviews: {
                    take: 5,
                    orderBy: { createdAt: 'desc' },
                    include: { user: { select: { name: true } } },
                },
            },
        });
        if (!worker) return res.status(404).json({ message: 'Worker not found' });
        return res.status(200).json(worker);
    } catch (error) {
        logger.error('getWorkerPublicProfile error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/booking/:id/request-price
 */
const requestPriceChange = async (req, res) => {
    try {
        const { amount, reason } = req.body;
        const parsedAmount = Number(amount);
        if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
            return res.status(400).json({ message: 'Amount must be a positive number' });
        }
        if (!reason?.trim()) {
            return res.status(400).json({ message: 'Reason is required' });
        }

        const booking = await prisma.booking.findUnique({ where: { id: req.params.id } });

        if (!booking) return res.status(404).json({ message: 'Booking not found' });
        if (booking.workerId !== req.user.id) return res.status(403).json({ message: 'Not authorized' });
        if (booking.status !== 'accepted' && booking.status !== 'in_progress') {
            return res.status(400).json({ message: 'Price can only be changed during en-route or in-progress status' });
        }

        const updated = await prisma.booking.update({
            where: { id: booking.id },
            data: {
                adjustmentPrice: parsedAmount,
                adjustmentReason: reason.trim(),
            },
        });

        return res.status(200).json({ message: 'Price change requested', booking: updated });
    } catch (error) {
        logger.error('requestPriceChange error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/booking/:id/respond-price
 */
const respondPriceChange = async (req, res) => {
    try {
        const { action } = req.body; // 'accept' | 'reject'
        if (!['accept', 'reject'].includes(action)) {
            return res.status(400).json({ message: "action must be 'accept' or 'reject'" });
        }

        const booking = await prisma.booking.findUnique({
            where: { id: req.params.id },
            include: { escrow: true },
        });

        if (!booking) return res.status(404).json({ message: 'Booking not found' });
        if (booking.userId !== req.user.id) return res.status(403).json({ message: 'Not authorized' });

        if (!booking.adjustmentPrice) {
            return res.status(400).json({ message: 'No pending price adjustment found' });
        }

        const updateData = {
            adjustmentPrice: null,
            adjustmentReason: null,
        };

        if (action === 'accept') {
            updateData.finalPrice = booking.adjustmentPrice;
        }

        const txs = [
            prisma.booking.update({
                where: { id: booking.id },
                data: updateData,
            }),
        ];

        if (action === 'accept' && booking.escrow) {
            txs.push(
                prisma.escrowTransaction.update({
                    where: { id: booking.escrow.id },
                    data: { amount: booking.adjustmentPrice },
                })
            );
        }

        const [updated] = await prisma.$transaction(txs);

        return res.status(200).json({
            message: action === 'accept' ? 'Price adjustment approved' : 'Price adjustment rejected',
            booking: updated,
        });
    } catch (error) {
        logger.error('respondPriceChange error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

const getRecentReviews = async (req, res) => {
    try {
        const reviews = await prisma.review.findMany({
            orderBy: { createdAt: 'desc' },
            take: 15,
            include: {
                user: { select: { name: true, city: true } },
                booking: { include: { category: { select: { name: true } } } },
            },
        });
        return res.status(200).json(reviews);
    } catch (error) {
        logger.error('getRecentReviews error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

module.exports = {
    createBooking,
    getPendingBookings,
    acceptBooking,
    verifyCheckinOtp,
    completeBooking,
    confirmBooking,
    cancelBooking,
    submitReview,
    getChat,
    sendChat,
    updateLiveLocation,
    getLiveLocation,
    getCategories,
    getWorkersByCategory,
    getWorkerPublicProfile,
    requestPriceChange,
    respondPriceChange,
    getRecentReviews,
};
