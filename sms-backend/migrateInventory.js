const mongoose = require('mongoose');
const dotenv = require('dotenv');

dotenv.config();

const migrate = async () => {
    try {
        console.log('Connecting to DB...');
        await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.DB_NAME || 'SMS' });
        console.log('Connected.');

        const db = mongoose.connection.db;
        const items = await db.collection('items').find({}).toArray();
        console.log(`Found ${items.length} items to migrate.`);

        let unitsCreated = 0;

        for (const item of items) {
            // Check if unit already exists
            const existingUnit = await db.collection('inventoryunits').findOne({ 
                itemId: item._id, 
                $or: [
                    { serialNumber: item.serialNumber },
                    { macAddress: item.macAddress }
                ]
            });

            if (!existingUnit && (item.serialNumber || item.macAddress)) {
                await db.collection('inventoryunits').insertOne({
                    itemId: item._id,
                    storeId: item.storeId,
                    serialNumber: item.serialNumber || undefined,
                    macAddress: item.macAddress || undefined,
                    status: item.status || 'available',
                    createdAt: new Date(),
                    updatedAt: new Date()
                });
                unitsCreated++;
            }
            
            // Clean up old fields from Item (optional, but good for keeping DB clean)
            // await db.collection('items').updateOne({ _id: item._id }, {
            //    $unset: { serialNumber: 1, macAddress: 1, status: 1, totalitem: 1 },
            //    $set: { shortageThreshold: 10 }
            // });
        }

        console.log(`Migration completed. Created ${unitsCreated} inventory units.`);
        process.exit(0);
    } catch (err) {
        console.error('Migration failed:', err);
        process.exit(1);
    }
};

migrate();
