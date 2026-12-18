const express = require('express');
const router = express.Router();
const {
    getNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    updateNotificationPreferences
} = require('../controllers/notificationController');
const { protect, authorize } = require('../middlewares/auth');

router.use(protect);
router.use(authorize('store_admin', 'superadmin', 'admin'));

router.get('/', getNotifications);
router.patch('/read-all', markAllNotificationsRead);
router.patch('/:id/read', markNotificationRead);
router.put('/preferences', updateNotificationPreferences);

module.exports = router;
