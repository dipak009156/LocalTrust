const express = require('express');
const router = express.Router();

const { requireAuth, requireAdmin } = require('../middleware/auth');
const {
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
} = require('../controllers/admin.controller');

router.use(requireAuth, requireAdmin);

router.get  ('/ping',                  (req, res) => res.json({ ok: true }));
router.get  ('/stats',                 getStats);
router.get  ('/analytics',             getAnalytics);
router.get  ('/search',                searchAll);
router.get  ('/settings',              getSettings);
router.patch('/settings',              updateSettings);

router.get  ('/workers',               getWorkers);
router.patch('/workers/:id/verify',    verifyWorker);
router.patch('/workers/:id/reject',    rejectWorker);
router.patch('/workers/:id/status',    updateWorkerStatus);

router.get  ('/customers',             getCustomers);
router.patch('/customers/:id/status',  updateCustomerStatus);

router.get  ('/bookings',              getBookings);
router.get  ('/bookings/:id',          getBookingDetail);
router.get  ('/disputes',              getDisputes);
router.patch('/disputes/:id/resolve',  resolveDispute);

router.get   ('/categories',           getCategories);
router.post  ('/categories',           createCategory);
router.delete('/categories/:id',       deleteCategory);

module.exports = router;
