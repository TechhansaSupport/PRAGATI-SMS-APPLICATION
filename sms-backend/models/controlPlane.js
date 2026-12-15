const mongoose = require('mongoose');

// Create a dedicated connection to the Pragati control plane database for identity data.
// This uses mongoose.createConnection() instead of the default connection,
// ensuring SMS's business data (invoices, items, stores) stays in the SMS database
// while user identity and tenant data is read/written from the shared 'pragati' database.
const controlPlane = mongoose.createConnection(process.env.MONGODB_URI || process.env.MONGO_URI, {
  dbName: process.env.CONTROL_PLANE_DB_NAME || 'pragati',
  maxPoolSize: 20,
  minPoolSize: 5,
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45000,
});

controlPlane.on('error', (err) => console.error('[Control Plane] DB connection error:', err.message));
controlPlane.once('open', () => console.log(`[Control Plane] Connected to Pragati DB (${controlPlane.name})`));

module.exports = controlPlane;
