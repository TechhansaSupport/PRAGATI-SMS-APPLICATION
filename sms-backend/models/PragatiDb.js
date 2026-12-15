const mongoose = require('mongoose');
const controlPlane = require('./controlPlane');

// Models now use the dedicated controlPlane connection (mongoose.createConnection)
// instead of mongoose.connection.useDb(). This gives SMS its own isolated connection
// to the shared Pragati database for identity and tenant data.

const PragatiTenantSchema = new mongoose.Schema({
    slug: String,
    entity_id: String,
    status: String,
}, { strict: false });

const PragatiUserSchema = new mongoose.Schema({
    entity_id: String,
    username: String,
    password_hash: String,
    role: String
}, { strict: false });

const PragatiTenant = controlPlane.model('Tenant', PragatiTenantSchema, 'tenants');
const PragatiUser = controlPlane.model('User', PragatiUserSchema, 'users');

module.exports = {
    PragatiTenant,
    PragatiUser
};
