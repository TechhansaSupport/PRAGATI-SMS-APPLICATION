const mongoose = require('mongoose');
require('dotenv').config();

mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI).then(async () => {
    try {
        const pragatiDb = mongoose.connection.useDb('pragati');
        const PragatiTenant = pragatiDb.collection('tenants');
        const stores = await mongoose.connection.db.collection('stores').find({}).toArray();
        
        let count = 0;
        for (const store of stores) {
            if (!store.entityId) {
                const tenant = await PragatiTenant.findOne({ slug: store.slug || store.storeId });
                if (tenant && tenant.entity_id) {
                    await mongoose.connection.db.collection('stores').updateOne(
                        { _id: store._id },
                        { $set: { entityId: tenant.entity_id } }
                    );
                    count++;
                }
            }
        }
        console.log('Migrated stores with entityId:', count);
    } catch (e) {
        console.error(e);
    }
    process.exit(0);
});
