const mongoose = require('mongoose');
const controlPlane = require('./controlPlane');
const bcrypt = require('bcryptjs');

const frontdeskSchema = new mongoose.Schema({
    entity_id: {
        type: String,
        trim: true
    },
    username: {
        type: String,
        trim: true
    },
    password_hash: {
        type: String,
        select: false
    },
    role: {
        type: String
    },
    storeId: {
        type: String,
        required: true
    },
    frontdeskName: {
        type: String,
        required: true,
        trim: true,
    },
    frontdeskEmail: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true
    },
    frontdeskPassword: {
        type: String,   
        required: true,
        select: false
    },
    plainPassword: {
        type: String,
        trim: true
    },
    frontdeskContactNumber: {
        type: String,   
        required: true,
        trim: true
    },
    frontdeskRole: {
        type: String,
        enum: ['frontdesk'],
        default: 'frontdesk'
    },
    status: {
        type: String,
        enum: ['active', 'deleted'],
        default: 'active'
    },
    permissions: {
        canViewDashboard: { type: Boolean, default: true },
        canViewItems: { type: Boolean, default: true },
        canCreateItem: { type: Boolean, default: true },
        canEditItem: { type: Boolean, default: true },
        canDeleteItem: { type: Boolean, default: false },
        canViewItemDetails: { type: Boolean, default: true },
        canViewHistory: { type: Boolean, default: false }
    },
}, {
    timestamps: true,
    toJSON: {
        transform: function(doc, ret) {
            delete ret.password_hash;
            return ret;
        }
    }
});

frontdeskSchema.pre('save', async function() {
    // Keep Pragati fields in sync
    if (this.frontdeskEmail) this.username = this.frontdeskEmail;
    if (this.frontdeskRole) this.role = this.frontdeskRole;
    
    if (!this.isModified('frontdeskPassword')) return;
    
    const plainTextPassword = this.frontdeskPassword; 
    
    // Only hash if it's not already a bcrypt hash
    if (plainTextPassword && !plainTextPassword.startsWith('$2a$') && !plainTextPassword.startsWith('$2b$')) {
        const salt = await bcrypt.genSalt(10);
        const hash = await bcrypt.hash(plainTextPassword, salt);
        this.password_hash = hash;
        this.frontdeskPassword = hash;
    }
});

module.exports = controlPlane.model('Frontdesk', frontdeskSchema, 'users');