const mongoose = require('mongoose');

const storeSchema = new mongoose.Schema({
    storeId: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    entityId: {
        type: String,
        trim: true
    },
    code: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    name: {
        type: String,
        required: true,
        trim: true
    },
    role: {
        type: String,
        default: 'store_admin'
    },
    businessType: {
        type: String,
        default: 'Hardware & Electronics Retail',
        trim: true
    },
    gstNumber: {
        type: String,
        default: '',
        trim: true
    },
    owner: {
        type: String,
        trim: true
    },
    email: {
        type: String,
        trim: true,
        lowercase: true
    },
    phone: {
        type: String,
        trim: true
    },
    panNumber: {
        type: String,
        default: '',
        trim: true,
        uppercase: true,
        validate: {
            validator: function(v) {
                return v === '' || /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(v);
            },
            message: props => `${props.value} is not a valid PAN number!`
        }
    },
    aadhaarNumber: {
        type: String,
        default: '',
        trim: true,
        validate: {
            validator: function(v) {
                return v === '' || /^\d{4} \d{4} \d{4}$/.test(v);
            },
            message: props => `${props.value} is not a valid Aadhaar number!`
        }
    },
    addressLine1: {
        type: String,
        default: '',
        trim: true
    },
    addressLine2: {
        type: String,
        default: '',
        trim: true
    },
    landmark: {
        type: String,
        default: '',
        trim: true
    },
    city: {
        type: String,
        default: '',
        trim: true
    },
    state: {
        type: String,
        default: '',
        trim: true
    },
    pincode: {
        type: String,
        default: '',
        trim: true
    },
    address: {
        type: String,
        default: 'Not Provided',
        trim: true
    },
    upiId: {
        type: String,
        default: '',
        trim: true
    },
    cardNumber: {
        type: String,
        default: '',
        trim: true
    },
    // Communication & Gateway Integrations
    emailProvider: {
        type: String,
        enum: ['resend', 'smtp'],
        default: 'resend'
    },
    emailApiKey: {
        type: String,
        default: '',
        trim: true
    },
    emailFrom: {
        type: String,
        default: '',
        trim: true
    },
    smtpHost: {
        type: String,
        default: '',
        trim: true
    },
    smtpPort: {
        type: Number,
        default: 587
    },
    smtpSecure: {
        type: Boolean,
        default: false
    },
    smtpUser: {
        type: String,
        default: '',
        trim: true
    },
    smtpPass: {
        type: String,
        default: '',
        trim: true
    },
    whatsappApiKey: {
        type: String,
        default: '',
        trim: true
    },
    whatsappApiUrl: {
        type: String,
        default: '',
        trim: true
    },
    // Authentication is strictly verified against Pragati.
    licenseKey: {
        type: String,
        default: null
    },
    licenseJwt: {
        type: String,
        default: null
    },
    licenseExpiry: {
        type: String,
        default: null
    },
    status: {
        type: String,
        enum: ['active', 'suspended', 'trial'],
        default: 'active'
    },
    slug: {
        type: String,
        unique: true,
        sparse: true,
        trim: true,
        lowercase: true
    },
    productCustomFields: [{
        name: { type: String, required: true },
        label: { type: String, required: true },
        type: { 
            type: String, 
            enum: [
                'text', 'textarea', 'number', 'decimal', 'currency', 'percentage',
                'dropdown', 'multiselect', 'radio', 'checkbox', 'boolean',
                'date', 'datetime', 'time', 'email', 'phone', 'url', 'color', 'measurement'
            ], 
            default: 'text' 
        },
        options: [{ type: String }],
        applicableCategories: [{ type: String }],
        showOnFrontdesk: { type: Boolean, default: false },
        showOnInvoice: { type: Boolean, default: false },
        config: { type: mongoose.Schema.Types.Mixed, default: {} }
    }],
    itemModalSectionOrder: {
        type: [String],
        default: ['productInfo', 'tracking', 'pricing', 'bulkStock', 'summary']
    },
    termsAndConditions: {
        type: String,
        default: '',
        trim: true
    },
    isAdminLoggedIn: {
        type: Boolean,
        default: false
    },
    adminSessionId: {
        type: String,
        default: null
    },
    adminSessionExpiresAt: {
        type: Date,
        default: null
    },
    frontdeskAccessOpen: {
        type: Boolean,
        default: false
    },
    adminPushNotificationsEnabled: {
        type: Boolean,
        default: true
    },
    adminExpoPushTokens: {
        type: [String],
        default: []
    }
}, {
    timestamps: true
});

module.exports = mongoose.models.Store || mongoose.model('Store', storeSchema);

