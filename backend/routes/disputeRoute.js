const express = require('express');
const router = express.Router();

const { requireAuth, requireUser, requireWorker } = require('../middleware/auth');
const { raiseDispute, getDispute, workerRespond } = require('../controllers/dispute.controller');

router.use(requireAuth);

router.post ('/',                    requireUser,   raiseDispute);
router.get  ('/:bookingId',          getDispute);
router.patch('/:bookingId/respond',  requireWorker, workerRespond);

module.exports = router;
