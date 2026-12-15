const express = require('express');
const router = express.Router();
const {
    onboardStore,
    getAllStores,
    getStoreById,
    toggleStoreStatus,
    getAllLicenses,
    generateLicense,
    renewLicense,
    getPlatformHistory,
    deleteStore
} = require('../controllers/onboardingController');
const { protectPlatformAdmin } = require('../middlewares/auth');

router.use(protectPlatformAdmin);

// Store Onboarding & Management
router.post('/store', onboardStore);
router.get('/stores', getAllStores);
router.get('/stores/:id', getStoreById);
router.patch('/stores/:id/status', toggleStoreStatus);
router.delete('/stores/:id', deleteStore);

// License Management & Cryptographic Signing
router.get('/licenses', getAllLicenses);
router.post('/licenses/generate', generateLicense);
router.post('/licenses/renew', renewLicense);

// Platform Audit Log
router.get('/history', getPlatformHistory);

module.exports = router;
