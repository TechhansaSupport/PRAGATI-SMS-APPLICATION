const express = require('express');
const router = express.Router();
const { getCustomers, getCustomerById, sendBulkWhatsApp } = require('../controllers/customerController');
const { protect, checkPermission } = require('../middlewares/auth');

// All customer routes require authentication
router.use(protect);

router.get('/', getCustomers);
router.get('/:id', getCustomerById);
router.post('/whatsapp/bulk', sendBulkWhatsApp);

module.exports = router;
