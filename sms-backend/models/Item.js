const mongoose = require('mongoose');

const itemSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, 'Item name is required'],
        trim: true
    },
    category: {
        type: String,
        required: [true, 'Category is required']
    },
    trackingType: {
        type: String,
        enum: ['quantity', 'batch', 'lot', 'serial', 'batch-expiry', 'non-tracked'],
        default: 'quantity',
        description: 'Tracking mode for the product'
    },
    sku: {
        type: String,
        default: '',
        trim: true
    },
    barcode: {
        type: String,
        default: '',
        trim: true
    },
    description: {
        type: String,
        default: '',
        trim: true
    },
    unitOfMeasurement: {
        type: String,
        default: 'Piece',
        trim: true
    },
    unitDetails: {
        baseUnit: { type: String, default: 'Piece', trim: true },
        purchaseUnit: { type: String, default: '', trim: true },
        salesUnit: { type: String, default: '', trim: true },
        conversion: { type: String, default: '', trim: true }
    },
    specifications: {
        type: Map,
        of: String,
        default: {}
    },
    companyName: {
        type: String,
        default: '',
        trim: true
    },
    manufacturer: {
        type: String,
        default: '',
        trim: true
    },
    countryOfOrigin: {
        type: String,
        default: '',
        trim: true
    },
    variant: {
        type: String,
        default: '',
        trim: true
    },
    modelName: {
        type: String,
        default: '',
        trim: true
    },
    modelYear: {
        type: Number,
        default: null
    },
    price: {
        type: Number,
        default: 0,
        min: 0
    },
    pricing: {
        purchasePrice: { type: Number, default: 0, min: 0 },
        sellingPrice: { type: Number, default: 0, min: 0 },
        mrp: { type: Number, default: 0, min: 0 },
        taxCategory: { type: String, default: '', trim: true },
        tax: { type: Number, default: 0, min: 0 },
        discount: { type: Number, default: 0, min: 0 }
    },
    notes: {
        type: String,
        default: '',
        trim: true
    }, 
    shortageThreshold: {
        type: Number,
        default: 10
    },
    stockSettings: {
        reorderLevel: { type: Number, default: 10, min: 0 },
        reorderQuantity: { type: Number, default: 50, min: 0 }
    },
    storeId: {
        type: String,
        required: true
    },
    customFields: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    }
}, {
    timestamps: true
});

itemSchema.index({ storeId: 1 });
itemSchema.index({ storeId: 1, createdAt: -1, _id: -1 });
itemSchema.index({ storeId: 1, category: 1 });

module.exports = mongoose.model('Item', itemSchema);
