const mongoose = require('mongoose');

const storeAuditSchema = new mongoose.Schema({
    storeId: { type: String, required: true },
    id: { type: String, required: true },
    date: { type: String, required: true },
    admin: { type: String, required: true },
    type: { type: String, required: true },
    details: { type: String, required: true }
});

storeAuditSchema.index({ storeId: 1, _id: -1 });

module.exports = mongoose.model('StoreAudit', storeAuditSchema);
