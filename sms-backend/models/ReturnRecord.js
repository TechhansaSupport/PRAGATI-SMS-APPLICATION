const mongoose = require('mongoose');

const returnRecordSchema = new mongoose.Schema({
    storeId: {
        type: String,
        required: true,
        index: true
    },
    recordNumber: {
        type: String,
        required: true,
        unique: true
    },
    type: {
        type: String,
        enum: ['replacement', 'refund'],
        required: true
    },
    originalInvoiceId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Invoice'
    },
    originalInvoiceNumber: {
        type: String,
        required: true,
        index: true
    },
    originalInvoiceDate: {
        type: Date
    },
    customer: {
        name: { type: String, default: 'Walk-in' },
        phone: { type: String, default: '' },
        email: { type: String, default: '' }
    },
    originalPaymentMethod: {
        type: String,
        default: 'Cash'
    },
    returnedItem: {
        itemId: { type: String, required: true },
        name: { type: String, required: true },
        category: { type: String, default: '' },
        brand: { type: String, default: '' },
        variant: { type: String, default: '' },
        originalPrice: { type: Number, required: true },
        quantity: { type: Number, default: 1 },
        serialNumber: { type: String, default: '' },
        macAddress: { type: String, default: '' },
        condition: {
            type: String,
            enum: ['good', 'defective'],
            required: true
        },
        defectReason: {
            type: String,
            default: '' // Defective, Damaged, Broken, Not Working, Missing Parts, Other
        },
        defectNote: {
            type: String,
            default: ''
        }
    },
    replacementItem: {
        itemId: { type: String },
        name: { type: String },
        category: { type: String },
        brand: { type: String },
        variant: { type: String },
        price: { type: Number },
        quantity: { type: Number, default: 1 },
        serialNumber: { type: String, default: '' },
        macAddress: { type: String, default: '' }
    },
    financials: {
        originalAmount: { type: Number, required: true },
        replacementAmount: { type: Number, default: 0 },
        priceDifference: { type: Number, default: 0 }, // replacementAmount - originalAmount
        additionalPayment: { type: Number, default: 0 },
        additionalPaymentMethod: { type: String, default: 'Cash' }, // Cash, UPI, Card
        refundAmount: { type: Number, default: 0 },
        refundMethod: { type: String, default: 'Cash' } // Cash, UPI, Card, Original Payment Source
    },
    processedBy: {
        type: String,
        required: true
    },
    status: {
        type: String,
        enum: ['completed', 'cancelled'],
        default: 'completed'
    },
    replacementInvoiceNumber: {
        type: String,
        default: ''
    },
    notes: {
        type: String,
        default: ''
    },
    downloadToken: {
        type: String,
        default: () => require('crypto').randomBytes(16).toString('hex'),
        index: true
    }
}, {
    timestamps: true
});

returnRecordSchema.index({ storeId: 1, createdAt: -1 });
returnRecordSchema.index({ storeId: 1, type: 1 });
returnRecordSchema.index({ storeId: 1, 'customer.phone': 1 });

module.exports = mongoose.model('ReturnRecord', returnRecordSchema);
