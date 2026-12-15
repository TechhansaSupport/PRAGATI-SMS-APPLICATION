const mongoose = require('mongoose');
const dotenv = require('dotenv');
dotenv.config();

const Item = require('./models/Item');
const Frontdesk = require('./models/Frontdesk');
const Store = require('./models/Store');

const migrate = async () => {
    try {
        await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/techhansa-sms');
        console.log('Connected to MongoDB');

        // Migrate Items
        const items = await Item.find({ storeId: { $exists: false } });
        console.log(`Found ${items.length} items without storeId.`);
        for (const item of items) {
            // Assign to first store as a fallback, or handle differently
            const fallbackStore = await Store.findOne();
            if (fallbackStore) {
                item.storeId = fallbackStore.storeId;
                await item.save();
                console.log(`Migrated item ${item.name} to store ${fallbackStore.storeId}`);
            }
        }

        // Migrate Frontdesk
        const frontdesks = await Frontdesk.find({ storeId: { $exists: false } });
        console.log(`Found ${frontdesks.length} frontdesk users without storeId.`);
        for (const fd of frontdesks) {
            const fallbackStore = await Store.findOne();
            if (fallbackStore) {
                fd.storeId = fallbackStore.storeId;
                await fd.save();
                console.log(`Migrated frontdesk ${fd.frontdeskEmail} to store ${fallbackStore.storeId}`);
            }
        }

        console.log('Migration completed successfully.');
        process.exit(0);
    } catch (err) {
        console.error('Migration failed:', err);
        process.exit(1);
    }
};

migrate();
