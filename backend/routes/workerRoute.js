const express = require('express');
const router = express.Router();

const { requireAuth, requireWorker, requireVerifiedWorker } = require('../middleware/auth');
const {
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
} = require('../controllers/worker.controller');

// All worker routes require JWT authentication + WORKER role
router.use(requireAuth, requireWorker);

router.get  ('/profile',                getProfile);
router.patch('/profile',                updateProfile);
router.patch('/availability',           toggleAvailability);
router.post ('/kyc',                    submitKyc);
router.post ('/skills',                 saveSkills);
router.get  ('/active-booking',         getActiveBooking);
router.get  ('/jobs',                   getJobs);
router.get  ('/bookings/:id',           getBookingDetail);
router.get  ('/earnings',               getEarnings);
router.post ('/payout',                 requireVerifiedWorker, requestPayout);
router.get  ('/notifications',          getNotifications);
router.patch('/notifications/:id/read', markNotificationRead);

module.exports = router;
