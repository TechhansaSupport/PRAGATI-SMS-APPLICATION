const mongoose = require('mongoose');

const invoiceItemSchema = new mongoose.Schema({
    id: { type: String },
    name: { type: String, required: true },
    serialNumber: { type: String },
    category: { type: String },
    price: { type: Number, required: true },
    quantity: { type: Number, required: true },
    taxRate: { type: Number, default: 0 },
    discountRate: { type: Number, default: 0 },
    unitOfMeasurement: { type: String },
    brand: { type: String },
    variant: { type: String },
    manufacturer: { type: String },
    countryOfOrigin: { type: String },
    description: { type: String },
    customFields: { type: mongoose.Schema.Types.Mixed },
    specifications: { type: mongoose.Schema.Types.Mixed }
});

const invoiceSchema = new mongoose.Schema({
    storeId: { type: String, required: true },
    invoiceNumber: { type: String, required: true },
    date: { type: Date, default: Date.now },
    customerName: { type: String, required: true },
    customerPhone: { type: String },
    customerEmail: { type: String },
    paymentMethod: { type: String, default: 'Cash' },
    splitPayments: [{
        method: { type: String },
        amount: { type: Number }
    }],
    subtotal: { type: Number, required: true },
    discountTotal: { type: Number, default: 0 },
    tax: { type: Number, required: true },
    total: { type: Number, required: true },
    items: [invoiceItemSchema],
    billedBy: { type: String },
    status: { type: String, default: 'completed' },
    downloadToken: {
        type: String,
        default: () => require('crypto').randomBytes(16).toString('hex'),
        index: true
    }
}, { timestamps: true });

invoiceSchema.index({ storeId: 1, date: -1 });
invoiceSchema.index({ storeId: 1, status: 1, date: 1 });
invoiceSchema.index({ invoiceNumber: 1 });

module.exports = mongoose.model('Invoice', invoiceSchema);
