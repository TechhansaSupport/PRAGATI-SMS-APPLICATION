const express = require('express');
const router = express.Router();
const { createStoreAudit, getStoreAudits } = require('../controllers/storeAuditController');
const { protect } = require('../middlewares/auth');

router.use(protect);
router.route('/').get(getStoreAudits).post(createStoreAudit);

module.exports = router;
