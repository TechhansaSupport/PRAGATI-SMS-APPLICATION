const Notification = require('../models/Notification');
const Store = require('../models/Store');

exports.getNotifications = async (req, res, next) => {
    try {
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));

        const [notifications, unreadCount, store] = await Promise.all([
            Notification.find({ storeId: req.storeId })
                .sort({ createdAt: -1 })
                .limit(limit)
                .lean(),
            Notification.countDocuments({ storeId: req.storeId, read: false }),
            Store.findOne({ storeId: req.storeId })
                .select('adminPushNotificationsEnabled')
                .lean()
        ]);

        res.status(200).json({
            success: true,
            unreadCount,
            pushEnabled: store?.adminPushNotificationsEnabled !== false,
            count: notifications.length,
            data: notifications
        });
    } catch (error) {
        next(error);
    }
};

exports.markNotificationRead = async (req, res, next) => {
    try {
        const notification = await Notification.findOneAndUpdate(
            { _id: req.params.id, storeId: req.storeId },
            { $set: { read: true } },
            { new: true }
        ).lean();

        if (!notification) {
            return res.status(404).json({ success: false, message: 'Notification not found' });
        }

        const unreadCount = await Notification.countDocuments({ storeId: req.storeId, read: false });
        res.status(200).json({ success: true, unreadCount, data: notification });
    } catch (error) {
        next(error);
    }
};

exports.markAllNotificationsRead = async (req, res, next) => {
    try {
        await Notification.updateMany(
            { storeId: req.storeId, read: false },
            { $set: { read: true } }
        );

        res.status(200).json({ success: true, unreadCount: 0, message: 'All notifications marked as read' });
    } catch (error) {
        next(error);
    }
};

exports.updateNotificationPreferences = async (req, res, next) => {
    try {
        const { pushEnabled, expoPushToken, removeToken } = req.body || {};
        const store = await Store.findOne({ storeId: req.storeId });

        if (!store) {
            return res.status(404).json({ success: false, message: 'Store not found' });
        }

        if (typeof pushEnabled === 'boolean') {
            store.adminPushNotificationsEnabled = pushEnabled;
        }

        let tokens = Array.isArray(store.adminExpoPushTokens) ? [...store.adminExpoPushTokens] : [];

        if (typeof removeToken === 'string' && removeToken.trim()) {
            tokens = tokens.filter((t) => t !== removeToken.trim());
        }

        if (typeof expoPushToken === 'string' && expoPushToken.trim()) {
            const cleanToken = expoPushToken.trim();
            if (!tokens.includes(cleanToken)) {
                tokens = [cleanToken, ...tokens].slice(0, 5);
            }
        }

        store.adminExpoPushTokens = tokens;
        await store.save();

        res.status(200).json({
            success: true,
            pushEnabled: store.adminPushNotificationsEnabled,
            tokenCount: store.adminExpoPushTokens.length
        });
    } catch (error) {
        next(error);
    }
};
