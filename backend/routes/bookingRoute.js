const express = require('express');
const router = express.Router();

const { requireAuth, requireUser, requireVerifiedWorker } = require('../middleware/auth');
const {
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
} = require('../controllers/booking.controller');

// ─── Public routes ──────────────────────────────────────────────────────────
router.get('/recent-reviews', getRecentReviews);

// ─── Authenticated routes ────────────────────────────────────────────────────
router.use(requireAuth);

// Service categories & public worker discovery
router.get('/categories',             getCategories);
router.get('/categories/:id/workers', getWorkersByCategory);
router.get('/workers/:id',            getWorkerPublicProfile);

// Customer creates a booking
router.post('/', requireUser, createBooking);

// Worker views pending jobs
router.get('/pending', requireVerifiedWorker, getPendingBookings);

// Job lifecycle — Worker side
router.post('/:id/accept',     requireVerifiedWorker, acceptBooking);
router.post('/:id/verify-otp', requireVerifiedWorker, verifyCheckinOtp);
router.post('/:id/complete',   requireVerifiedWorker, completeBooking);

// Job lifecycle — Customer side
router.post('/:id/confirm', requireUser, confirmBooking);
router.post('/:id/review',  requireUser, submitReview);

// Price adjustment
router.post('/:id/request-price', requireVerifiedWorker, requestPriceChange);
router.post('/:id/respond-price', requireUser, respondPriceChange);

// Live location (REST fallback for Firebase RTDB)
router.post('/:id/location', requireVerifiedWorker, updateLiveLocation);
router.get ('/:id/location', getLiveLocation);

// Cancellation — either side
router.post('/:id/cancel', cancelBooking);

// In-app chat — user, worker, or admin
router.get ('/:id/chat', getChat);
router.post('/:id/chat', sendChat);

module.exports = router;
