const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { loginStoreAdmin, loginFrontdesk, changeCredentials } = require('../controllers/authController');
const { protect } = require('../middlewares/auth');

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 20, // 20 attempts per window
    message: { success: false, message: 'Too many login attempts from this IP. Please try again after 15 minutes.' },
    standardHeaders: true,
    legacyHeaders: false
});

router.post('/login', loginLimiter, loginStoreAdmin);
router.post('/frontdesk-login', loginLimiter, loginFrontdesk);
router.put('/change-credentials', protect, changeCredentials);

module.exports = router;
