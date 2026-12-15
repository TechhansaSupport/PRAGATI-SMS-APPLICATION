const mongoose = require('mongoose');

const licenseSchema = new mongoose.Schema({
    licenseId: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    storeId: {
        type: String,
        required: true,
        unique: true, // Enforce strictly 1 license per store
        trim: true
    },
    storeName: {
        type: String,
        required: true,
        trim: true
    },
    storeCode: {
        type: String,
        default: '',
        trim: true
    },
    key: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    jwtToken: {
        type: String,
        required: true
    },
    status: {
        type: String,
        enum: ['active', 'expired', 'revoked', 'suspended', 'inactive'],
        default: 'active'
    },
    issuedDate: {
        type: String,
        required: true
    },
    expiryDate: {
        type: String,
        required: true
    },
    durationOption: {
        type: String,
        default: '1 Year'
    },
    issuedBy: {
        type: String,
        default: 'Techhansa Root SuperAdmin'
    },
    notes: {
        type: String,
        default: 'Issued via Onboarding Portal'
    }
}, {
    timestamps: true
});

module.exports = mongoose.models.License || mongoose.model('License', licenseSchema);
