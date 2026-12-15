const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
    action: {
        type: String,
        required: true,
        trim: true
    },
    storeName: {
        type: String,
        default: '',
        trim: true
    },
    adminName: {
        type: String,
        default: 'Techhansa Root SuperAdmin',
        trim: true
    },
    details: {
        type: String,
        required: true
    },
    time: {
        type: String,
        default: () => new Date().toISOString().replace('T', ' ').substring(0, 19)
    }
}, {
    timestamps: true
});

module.exports = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);
