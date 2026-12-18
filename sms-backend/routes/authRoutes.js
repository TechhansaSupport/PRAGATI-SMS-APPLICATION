const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const {
    verifyStore,
    unifiedLogin,
    loginStoreAdmin,
    loginFrontdesk,
    logout,
    getFrontdeskAccessStatus,
    setFrontdeskAccessStatus,
    changeCredentials
} = require('../controllers/authController');
const { protect, authorize } = require('../middlewares/auth');

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 20, // 20 attempts per window
    message: { success: false, message: 'Too many login attempts from this IP. Please try again after 15 minutes.' },
    standardHeaders: true,
    legacyHeaders: false
});

const verifyStoreLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 40, // 40 store verification attempts per window
    message: { success: false, verified: false, message: 'Too many store verification attempts. Please try again after 15 minutes.' },
    standardHeaders: true,
    legacyHeaders: false
});

router.post('/verify-store', verifyStoreLimiter, verifyStore);
router.post('/unified-login', loginLimiter, unifiedLogin);
router.post('/login', loginLimiter, loginStoreAdmin);
router.post('/frontdesk-login', loginLimiter, loginFrontdesk);
router.post('/logout', protect, logout);
router.get('/session-status', protect, getFrontdeskAccessStatus);
router.get('/frontdesk-access', protect, getFrontdeskAccessStatus);
router.put('/frontdesk-access', protect, authorize('store_admin', 'admin', 'superadmin'), setFrontdeskAccessStatus);
router.put('/change-credentials', protect, changeCredentials);

module.exports = router;
