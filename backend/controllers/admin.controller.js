const prisma = require('../lib/prisma');
const logger = require('../utils/logger');
const { getPlatformSettings, getCommissionRateDecimal } = require('../lib/settings');

/**
 * GET /api/admin/stats
 * Platform-level metrics for the dashboard.
 */
const getStats = async (req, res) => {
    try {
        const [
            totalUsers,
            totalWorkers,
            pendingKyc,
            activeDisputes,
            completedBookings,
            pendingBookings,
        ] = await Promise.all([
            prisma.user.count(),
            prisma.worker.count(),
            prisma.worker.count({ where: { aadhaarFront: { not: null }, aadhaarVerified: false } }),
            prisma.dispute.count({ where: { outcome: 'pending' } }),
            prisma.booking.count({ where: { status: 'confirmed' } }),
            prisma.booking.count({ where: { status: 'pending' } }),
        ]);

        const [heldEscrow, earningsAgg] = await Promise.all([
            prisma.escrowTransaction.aggregate({
                where: { status: 'held' },
                _sum: { amount: true },
            }),
            prisma.workerEarning.aggregate({ _sum: { grossAmount: true } }),
        ]);

        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

        const recentBookings = await prisma.booking.groupBy({
            by: ['status'],
            where: { createdAt: { gte: sevenDaysAgo } },
            _count: true,
        });

        const totalEscrow = (heldEscrow._sum.amount ?? 0) || (earningsAgg._sum.grossAmount ?? 0);

        return res.status(200).json({
            totalUsers,
            totalWorkers,
            pendingKyc,
            activeDisputes,
            completedBookings,
            pendingBookings,
            totalEscrow,
            recentTrends: recentBookings,
        });
    } catch (error) {
        logger.error('admin getStats error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/admin/workers?status=pending_kyc|rejected|all
 */
const getWorkers = async (req, res) => {
    try {
        const { status } = req.query;
        const where = {};
        if (status === 'pending_kyc') {
            where.aadhaarFront = { not: null };
            where.aadhaarVerified = false;
        } else if (status === 'rejected') {
            where.kycRejectedReason = { not: null };
            where.aadhaarVerified = false;
        }

        const workers = await prisma.worker.findMany({
            where,
            include: {
                skills: { include: { category: { select: { name: true } } } },
                _count: { select: { bookings: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 100,
        });
        return res.status(200).json(workers);
    } catch (error) {
        logger.error('admin getWorkers error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * PATCH /api/admin/workers/:id/verify
 */
const verifyWorker = async (req, res) => {
    try {
        const updated = await prisma.worker.update({
            where: { id: req.params.id },
            data: { aadhaarVerified: true, status: 'verified', kycRejectedReason: null },
        });
        logger.info(`Admin ${req.user.id} approved KYC for worker ${req.params.id}`);
        return res.status(200).json({ message: 'Worker verified', worker: updated });
    } catch (error) {
        if (error.code === 'P2025') return res.status(404).json({ message: 'Worker not found' });
        logger.error('admin verifyWorker error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * PATCH /api/admin/workers/:id/reject
 */
const rejectWorker = async (req, res) => {
    try {
        const { reason } = req.body;
        const updated = await prisma.worker.update({
            where: { id: req.params.id },
            data: {
                aadhaarFront: null,
                aadhaarBack: null,
                aadhaarSelfie: null,
                aadhaarVerified: false,
                kycRejectedReason: reason || 'Rejected by admin',
            },
        });
        logger.info(`Admin ${req.user.id} rejected KYC for worker ${req.params.id} — reason: ${reason}`);
        return res.status(200).json({ message: 'Worker KYC rejected', worker: updated });
    } catch (error) {
        if (error.code === 'P2025') return res.status(404).json({ message: 'Worker not found' });
        logger.error('admin rejectWorker error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/admin/customers
 */
const getCustomers = async (req, res) => {
    try {
        const users = await prisma.user.findMany({
            include: { _count: { select: { bookings: true, reviews: true } } },
            orderBy: { createdAt: 'desc' },
            take: 100,
        });
        return res.status(200).json(users);
    } catch (error) {
        logger.error('admin getCustomers error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * PATCH /api/admin/customers/:id/status
 * Ban or unban a customer. Body: { isBanned: boolean, banReason?: string }
 */
const updateCustomerStatus = async (req, res) => {
    try {
        const { isBanned, banReason } = req.body;
        if (typeof isBanned !== 'boolean') {
            return res.status(400).json({ message: 'isBanned must be a boolean' });
        }
        const updated = await prisma.user.update({
            where: { id: req.params.id },
            data: {
                isBanned,
                banReason: isBanned ? (banReason || 'Banned by admin') : null,
            },
            include: { _count: { select: { bookings: true, reviews: true } } },
        });
        return res.status(200).json({
            message: isBanned ? 'Customer banned' : 'Customer unbanned',
            customer: updated,
        });
    } catch (error) {
        if (error.code === 'P2025') return res.status(404).json({ message: 'Customer not found' });
        logger.error('admin updateCustomerStatus error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/admin/bookings
 */
const getBookings = async (req, res) => {
    try {
        const { status } = req.query;
        const bookings = await prisma.booking.findMany({
            where: status ? { status } : {},
            include: {
                category: { select: { name: true } },
                user: { select: { id: true, name: true, phone: true } },
                worker: { select: { id: true, name: true, phone: true } },
                escrow: { select: { status: true, amount: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 200,
        });
        return res.status(200).json(bookings);
    } catch (error) {
        logger.error('admin getBookings error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/admin/bookings/:id
 */
const getBookingDetail = async (req, res) => {
    try {
        const booking = await prisma.booking.findUnique({
            where: { id: req.params.id },
            include: {
                category: true,
                user: true,
                worker: true,
                review: true,
                earning: true,
                escrow: true,
                dispute: true,
                chatMessages: { orderBy: { sentAt: 'asc' } },
            },
        });
        if (!booking) return res.status(404).json({ message: 'Booking not found' });
        return res.status(200).json(booking);
    } catch (error) {
        logger.error('admin getBookingDetail error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * PATCH /api/admin/workers/:id/status
 */
const updateWorkerStatus = async (req, res) => {
    try {
        const { status } = req.body;
        const validStatuses = ['provisional', 'verified', 'suspended', 'banned'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ message: `status must be one of: ${validStatuses.join(', ')}` });
        }

        const worker = await prisma.worker.update({
            where: { id: req.params.id },
            data: {
                status,
                ...(status !== 'verified' && { isAvailable: false }),
            },
        });
        return res.status(200).json({ message: 'Worker status updated', worker });
    } catch (error) {
        if (error.code === 'P2025') return res.status(404).json({ message: 'Worker not found' });
        logger.error('admin updateWorkerStatus error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/admin/disputes
 */
const getDisputes = async (req, res) => {
    try {
        const disputes = await prisma.dispute.findMany({
            include: {
                booking: {
                    include: {
                        category: { select: { name: true } },
                        user: { select: { id: true, name: true } },
                        worker: { select: { id: true, name: true } },
                    },
                },
            },
            orderBy: { createdAt: 'desc' },
        });
        return res.status(200).json(disputes);
    } catch (error) {
        logger.error('admin getDisputes error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * PATCH /api/admin/disputes/:id/resolve
 */
const resolveDispute = async (req, res) => {
    try {
        const { outcome, adminNote } = req.body;

        const validOutcomes = ['released_to_worker', 'refunded_to_user', 'split'];
        if (!outcome || !validOutcomes.includes(outcome)) {
            return res.status(400).json({ message: `outcome must be one of: ${validOutcomes.join(', ')}` });
        }

        const dispute = await prisma.dispute.findUnique({
            where: { id: req.params.id },
            select: { bookingId: true, outcome: true },
        });
        if (!dispute) return res.status(404).json({ message: 'Dispute not found' });
        if (dispute.outcome !== 'pending') {
            return res.status(409).json({ message: 'Dispute has already been resolved' });
        }

        const booking = await prisma.booking.findUnique({
            where: { id: dispute.bookingId },
            include: { worker: true, category: true, escrow: true },
        });
        if (!booking) return res.status(404).json({ message: 'Booking not found' });

        const rate = await getCommissionRateDecimal();
        const bookingStatus =
            outcome === 'released_to_worker' ? 'confirmed' :
            outcome === 'refunded_to_user'   ? 'cancelled' :
            'confirmed';

        const txs = [
            prisma.dispute.update({
                where: { id: req.params.id },
                data: { outcome, adminNote: adminNote ?? null, resolvedAt: new Date() },
            }),
            prisma.booking.update({
                where: { id: dispute.bookingId },
                data: { status: bookingStatus },
            }),
        ];

        const totalAmount = booking.finalPrice ?? booking.basePrice;

        if (outcome === 'released_to_worker' && booking.workerId) {
            const commission = parseFloat((totalAmount * rate).toFixed(2));
            const netAmount = parseFloat((totalAmount - commission).toFixed(2));

            txs.push(
                prisma.workerEarning.upsert({
                    where: { bookingId: booking.id },
                    create: {
                        workerId: booking.workerId,
                        bookingId: booking.id,
                        grossAmount: totalAmount,
                        commission,
                        netAmount,
                    },
                    update: { grossAmount: totalAmount, commission, netAmount },
                }),
                prisma.worker.update({
                    where: { id: booking.workerId },
                    data: { totalJobs: { increment: 1 } },
                })
            );

            if (booking.escrow) {
                txs.push(
                    prisma.escrowTransaction.update({
                        where: { id: booking.escrow.id },
                        data: { status: 'released', workerAmount: netAmount, userRefund: 0, releasedAt: new Date() },
                    })
                );
            }
        }

        if (outcome === 'refunded_to_user' && booking.escrow) {
            txs.push(
                prisma.escrowTransaction.update({
                    where: { id: booking.escrow.id },
                    data: { status: 'refunded', workerAmount: 0, userRefund: booking.escrow.amount },
                })
            );
        }

        if (outcome === 'split' && booking.workerId) {
            const match = adminNote ? adminNote.match(/₹([\d.]+) to Worker/) : null;
            const rawWorkerShare = match ? parseFloat(match[1]) : parseFloat((totalAmount / 2).toFixed(2));
            const workerShare = Math.max(0, Math.min(totalAmount, rawWorkerShare));
            const userRefund = parseFloat(((booking.escrow?.amount ?? totalAmount) - workerShare).toFixed(2));

            if (workerShare > 0) {
                const commission = parseFloat((workerShare * rate).toFixed(2));
                const netAmount = parseFloat((workerShare - commission).toFixed(2));

                txs.push(
                    prisma.workerEarning.upsert({
                        where: { bookingId: booking.id },
                        create: {
                            workerId: booking.workerId,
                            bookingId: booking.id,
                            grossAmount: workerShare,
                            commission,
                            netAmount,
                        },
                        update: { grossAmount: workerShare, commission, netAmount },
                    }),
                    prisma.worker.update({
                        where: { id: booking.workerId },
                        data: { totalJobs: { increment: 1 } },
                    })
                );
            }

            if (booking.escrow) {
                txs.push(
                    prisma.escrowTransaction.update({
                        where: { id: booking.escrow.id },
                        data: { status: 'split', workerAmount: workerShare, userRefund },
                    })
                );
            }
        }

        const [updatedDispute] = await prisma.$transaction(txs);

        return res.status(200).json({ message: 'Dispute resolved', dispute: updatedDispute });
    } catch (error) {
        logger.error('admin resolveDispute error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/admin/categories
 */
const getCategories = async (req, res) => {
    try {
        const categories = await prisma.serviceCategory.findMany({
            where: { parentId: null },
            include: { children: true },
            orderBy: { name: 'asc' },
        });
        return res.status(200).json(categories);
    } catch (error) {
        logger.error('admin getCategories error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * POST /api/admin/categories
 */
const createCategory = async (req, res) => {
    try {
        const { name, parentId, fixedPrice, iconUrl } = req.body;
        if (!name?.trim()) {
            return res.status(400).json({ message: 'Category name is required' });
        }
        const category = await prisma.serviceCategory.create({
            data: {
                name: name.trim(),
                parentId: parentId || null,
                fixedPrice: fixedPrice !== undefined && fixedPrice !== null ? Number(fixedPrice) : null,
                iconUrl: iconUrl || null,
            },
        });
        return res.status(201).json(category);
    } catch (error) {
        logger.error('admin createCategory error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * DELETE /api/admin/categories/:id
 */
const deleteCategory = async (req, res) => {
    try {
        await prisma.serviceCategory.delete({ where: { id: req.params.id } });
        return res.status(200).json({ message: 'Category deleted' });
    } catch (error) {
        if (error.code === 'P2025') return res.status(404).json({ message: 'Category not found' });
        if (error.code === 'P2003') {
            return res.status(409).json({
                message: 'Cannot delete category with existing sub-categories, worker skills, or bookings.',
            });
        }
        logger.error('admin deleteCategory error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/admin/analytics?range=week|month|quarter|all
 */
const getAnalytics = async (req, res) => {
    try {
        const { range = 'week' } = req.query;
        const days = range === 'month' ? 30 : range === 'quarter' ? 90 : range === 'all' ? 365 : 7;
        const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

        const [bookings, earnings, topWorkersRaw, users] = await Promise.all([
            prisma.booking.findMany({
                where: { createdAt: { gte: since } },
                include: { category: { select: { name: true } } },
            }),
            prisma.workerEarning.findMany({
                where: { createdAt: { gte: since } },
            }),
            prisma.worker.findMany({
                orderBy: [{ totalJobs: 'desc' }, { avgRating: 'desc' }],
                take: 5,
                include: { earnings: { select: { grossAmount: true } } },
            }),
            prisma.user.findMany({ select: { city: true, _count: { select: { bookings: true } } } }),
        ]);

        // Daily revenue buckets (last 7 days or grouped)
        const bucketCount = Math.min(days, 14);
        const revenueMap = new Map();
        for (let i = bucketCount - 1; i >= 0; i--) {
            const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
            const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
            revenueMap.set(label, 0);
        }
        for (const e of earnings) {
            const label = new Date(e.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
            if (revenueMap.has(label)) {
                revenueMap.set(label, revenueMap.get(label) + (e.grossAmount ?? 0));
            }
        }
        const revenue = Array.from(revenueMap.entries()).map(([name, amount]) => ({ name, amount: Math.round(amount) }));

        // Bookings by category
        const catCounts = new Map();
        let disputedCount = 0;
        for (const b of bookings) {
            const name = b.category?.name || 'Other';
            catCounts.set(name, (catCounts.get(name) || 0) + 1);
            if (b.status === 'disputed') disputedCount++;
        }
        const categories = Array.from(catCounts.entries())
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 6);

        const totalCommission = earnings.reduce((s, e) => s + (e.commission ?? 0), 0);
        const disputeRate = bookings.length > 0 ? parseFloat(((disputedCount / bookings.length) * 100).toFixed(1)) : 0;

        const topWorkers = topWorkersRaw.map(w => ({
            name: w.name || w.phone,
            jobs: w.totalJobs,
            rating: Number((w.avgRating || 0).toFixed(1)),
            earnings: Math.round(w.earnings.reduce((s, e) => s + (e.grossAmount ?? 0), 0)),
        }));

        const cityMap = new Map();
        for (const u of users) {
            const city = u.city || 'Unspecified';
            cityMap.set(city, (cityMap.get(city) || 0) + (u._count?.bookings || 0));
        }
        const topCities = Array.from(cityMap.entries())
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 5);

        return res.status(200).json({
            disputeRate,
            totalCommission: Math.round(totalCommission),
            totalBookings: bookings.length,
            revenue,
            categories,
            topWorkers,
            topCities,
        });
    } catch (error) {
        logger.error('admin getAnalytics error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/admin/settings
 */
const getSettings = async (req, res) => {
    try {
        const settings = await getPlatformSettings();
        return res.status(200).json(settings);
    } catch (error) {
        logger.error('admin getSettings error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * PATCH /api/admin/settings
 */
const updateSettings = async (req, res) => {
    try {
        const updates = [];
        const { commissionRate, notifyDisputes, notifyVerifications, notifyLargeEscrow } = req.body;

        if (commissionRate !== undefined) {
            const pct = Number(commissionRate);
            if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
                return res.status(400).json({ message: 'commissionRate must be between 0 and 100' });
            }
            updates.push(['commissionRate', String(pct)]);
        }
        if (notifyDisputes !== undefined) updates.push(['notifyDisputes', String(Boolean(notifyDisputes))]);
        if (notifyVerifications !== undefined) updates.push(['notifyVerifications', String(Boolean(notifyVerifications))]);
        if (notifyLargeEscrow !== undefined) updates.push(['notifyLargeEscrow', String(Boolean(notifyLargeEscrow))]);

        await Promise.all(
            updates.map(([key, value]) =>
                prisma.platformSetting.upsert({
                    where: { key },
                    update: { value },
                    create: { key, value },
                })
            )
        );

        const settings = await getPlatformSettings();
        return res.status(200).json({ message: 'Settings saved', settings });
    } catch (error) {
        logger.error('admin updateSettings error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * GET /api/admin/search?q=...
 */
const searchAll = async (req, res) => {
    try {
        const q = String(req.query.q || '').trim();
        if (!q) return res.status(200).json([]);

        const [bookings, customers, workers] = await Promise.all([
            prisma.booking.findMany({
                where: {
                    OR: [
                        { id: { contains: q, mode: 'insensitive' } },
                        { address: { contains: q, mode: 'insensitive' } },
                        { category: { name: { contains: q, mode: 'insensitive' } } },
                    ],
                },
                include: { category: { select: { name: true } } },
                take: 4,
            }),
            prisma.user.findMany({
                where: {
                    OR: [
                        { name: { contains: q, mode: 'insensitive' } },
                        { phone: { contains: q } },
                    ],
                },
                take: 3,
            }),
            prisma.worker.findMany({
                where: {
                    OR: [
                        { name: { contains: q, mode: 'insensitive' } },
                        { phone: { contains: q } },
                    ],
                },
                take: 3,
            }),
        ]);

        const results = [
            ...bookings.map(b => ({
                type: 'Booking',
                text: `${b.id.slice(0, 8)}… — ${b.category?.name || 'Service'}`,
                to: `/admin/bookings/${b.id}`,
            })),
            ...customers.map(c => ({
                type: 'Customer',
                text: `${c.name || 'Customer'} (${c.phone})`,
                to: '/admin/customers',
            })),
            ...workers.map(w => ({
                type: 'Worker',
                text: `${w.name || 'Worker'} (${w.phone})`,
                to: '/admin/workers',
            })),
        ];

        return res.status(200).json(results);
    } catch (error) {
        logger.error('admin searchAll error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

module.exports = {
    getStats,
    getWorkers,
    verifyWorker,
    rejectWorker,
    getCustomers,
    updateCustomerStatus,
    getBookings,
    getBookingDetail,
    getDisputes,
    resolveDispute,
    updateWorkerStatus,
    getCategories,
    createCategory,
    deleteCategory,
    getAnalytics,
    getSettings,
    updateSettings,
    searchAll,
};
