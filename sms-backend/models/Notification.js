const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
    storeId: {
        type: String,
        required: true,
        index: true
    },
    type: {
        type: String,
        enum: ['item_added', 'item_sold', 'wastage_added'],
        required: true
    },
    title: {
        type: String,
        required: true,
        trim: true
    },
    message: {
        type: String,
        required: true,
        trim: true
    },
    actor: {
        type: String,
        default: 'Store Staff',
        trim: true
    },
    referenceId: {
        type: String,
        default: ''
    },
    metadata: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    },
    read: {
        type: Boolean,
        default: false
    },
    pushed: {
        type: Boolean,
        default: false
    }
}, {
    timestamps: true
});

notificationSchema.index({ storeId: 1, createdAt: -1 });
notificationSchema.index({ storeId: 1, read: 1 });

module.exports = mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
