const mongoose = require('mongoose');

const customerSchema = new mongoose.Schema({
    storeId: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
    purchases: [{
        invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' },
        invoiceNumber: { type: String },
        date: { type: Date },
        products: [{ type: String }],
        totalAmount: { type: Number },
        frontdeskUser: { type: String } // The name or ID of the user who processed the sale
    }],
    totalSpent: { type: Number, default: 0 },
    lastVisit: { type: Date }
}, {
    timestamps: true
});

customerSchema.index({ storeId: 1, lastVisit: -1 });
customerSchema.index({ storeId: 1, phone: 1 });

module.exports = mongoose.model('Customer', customerSchema);
