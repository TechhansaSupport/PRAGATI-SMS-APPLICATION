const express = require('express');
const router = express.Router();
const { getStoreInfo, updateStoreInfo, addCustomField, deleteCustomField, testEmail, testWhatsApp } = require('../controllers/storeController');
const { protect } = require('../middlewares/auth');

router.use(protect);

router.get('/', getStoreInfo);
router.put('/', updateStoreInfo);
router.post('/custom-fields', addCustomField);
router.delete('/custom-fields/:name', deleteCustomField);
router.post('/test-email', testEmail);
router.post('/test-whatsapp', testWhatsApp);

module.exports = router;
