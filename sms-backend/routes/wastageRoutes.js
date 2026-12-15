const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middlewares/auth');
const {
    getWastageItems,
    downloadWastagePDF,
    publicDownloadWastagePDF,
    publicViewWastage,
    sendWastageWhatsApp,
    sendWastageSMS,
    sendWastageEmail
} = require('../controllers/wastageController');

// Public route: accessible by recipient via SMS / WhatsApp link on their phone/device without login
router.get('/public/:id', publicViewWastage);
router.get('/public/:id/download', publicDownloadWastagePDF);

// Protected routes: Store Admin access
router.use(protect);

router.get('/', authorize('store_admin', 'superadmin', 'admin'), getWastageItems);
router.get('/:id/download', authorize('store_admin', 'superadmin', 'admin'), downloadWastagePDF);
router.post('/:id/whatsapp', authorize('store_admin', 'superadmin', 'admin'), sendWastageWhatsApp);
router.post('/:id/sms', authorize('store_admin', 'superadmin', 'admin'), sendWastageSMS);
router.post('/:id/email', authorize('store_admin', 'superadmin', 'admin'), sendWastageEmail);

module.exports = router;
