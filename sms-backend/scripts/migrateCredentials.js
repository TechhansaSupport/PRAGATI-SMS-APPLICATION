const mongoose = require('mongoose');
require('dotenv').config();

mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI).then(async () => {
    try {
        const result = await mongoose.connection.db.collection('stores').updateMany(
            {}, 
            { $unset: { superAdminPassword: "", superAdminUsername: "" } }
        );
        console.log('Migrated stores:', result.modifiedCount);
    } catch (e) {
        console.error(e);
    }
    process.exit(0);
});
