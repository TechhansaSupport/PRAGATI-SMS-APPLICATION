const axios = require('axios');
const Notification = require('../models/Notification');
const Store = require('../models/Store');

const isValidExpoPushToken = (token) => {
    if (typeof token !== 'string') return false;
    const trimmed = token.trim();
    return /^Expo(nent)?PushToken\[.+\]$/.test(trimmed);
};

/**
 * Persists an in-app notification for the Store Admin and dispatches a mobile push
 * via Expo Push API only when Store Admin has enabled push notifications in Settings.
 * Never throws so core inventory/billing/return operations are never blocked.
 */
exports.createStoreNotification = async ({
    storeId,
    type,
    title,
    message,
    actor = 'Store Staff',
    referenceId = '',
    metadata = {}
}) => {
    try {
        if (!storeId || !type || !title || !message) return null;

        const doc = await Notification.create({
            storeId,
            type,
            title,
            message,
            actor,
            referenceId,
            metadata,
            read: false,
            pushed: false
        });

        const store = await Store.findOne({ storeId })
            .select('adminPushNotificationsEnabled adminExpoPushTokens')
            .lean();

        const pushEnabled = store?.adminPushNotificationsEnabled !== false;
        const tokens = (store?.adminExpoPushTokens || []).filter(isValidExpoPushToken);

        if (pushEnabled && tokens.length > 0) {
            const payloads = tokens.map((to) => ({
                to,
                sound: 'default',
                title,
                body: message,
                data: {
                    notificationId: doc._id.toString(),
                    type,
                    referenceId,
                    storeId
                },
                priority: 'high'
            }));

            try {
                await axios.post('https://exp.host/--/api/v2/push/send', payloads, {
                    headers: {
                        Accept: 'application/json',
                        'Content-Type': 'application/json'
                    },
                    timeout: 8000
                });
                doc.pushed = true;
                await doc.save();
            } catch (pushErr) {
                console.warn('[Notification Push Error]:', pushErr.message);
            }
        }

        return doc;
    } catch (err) {
        console.error('[Notification Service Error]:', err.message);
        return null;
    }
};
