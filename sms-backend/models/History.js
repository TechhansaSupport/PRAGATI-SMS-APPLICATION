const mongoose = require('mongoose');

const historySchema = new mongoose.Schema({
    frontdesk: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Frontdesk',
        required: true
    },
    item: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Item',
        default: null
    },
    itemName: {
        type: String,
        default: ''
    },
    details: {
        type: String,
        required: true
    },
    invoiceNumber: {
        type: String,
        default: ''
    },
    invoiceDate: {
        type: Date,
        default: null
    },
    billingAmount: {
        type: Number,
        default: null
    }
}, {
    timestamps: { createdAt: true, updatedAt: false }
});

module.exports = mongoose.model('History', historySchema);
