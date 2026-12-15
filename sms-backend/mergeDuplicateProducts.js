const mongoose = require('mongoose');
const Item = require('./models/Item');
const InventoryUnit = require('./models/InventoryUnit');

mongoose.connect('mongodb://127.0.0.1:27017/pragati').then(async () => {
    console.log('Connected to MongoDB for product merge migration.');
    
    try {
        const normalize = (str) => (str || '').trim().toLowerCase();
        
        const allItems = await Item.find({});
        console.log(`Found ${allItems.length} total products.`);
        
        const identityMap = new Map();
        
        for (const item of allItems) {
            const idKey = `${normalize(item.name)}|${normalize(item.category)}|${normalize(item.companyName)}|${normalize(item.modelName)}|${Number(item.price)}`;
            
            if (!identityMap.has(idKey)) {
                identityMap.set(idKey, []);
            }
            identityMap.get(idKey).push(item);
        }
        
        for (const [key, itemsGroup] of identityMap.entries()) {
            if (itemsGroup.length > 1) {
                console.log(`Found duplicate group for identity: ${key} (${itemsGroup.length} duplicates)`);
                
                // Sort by creation date so we keep the oldest canonical item
                itemsGroup.sort((a, b) => a.createdAt - b.createdAt);
                
                const canonicalItem = itemsGroup[0];
                const duplicateItems = itemsGroup.slice(1);
                
                let mergedUnits = 0;
                
                for (const dup of duplicateItems) {
                    console.log(`Merging units from product ID ${dup._id} to canonical product ID ${canonicalItem._id}`);
                    
                    // Update all units referencing the duplicate
                    const result = await InventoryUnit.updateMany(
                        { itemId: dup._id },
                        { $set: { itemId: canonicalItem._id } }
                    );
                    
                    mergedUnits += result.modifiedCount;
                    
                    // Safely remove the duplicate product
                    await Item.findByIdAndDelete(dup._id);
                }
                
                console.log(`Migrated ${mergedUnits} units and removed ${duplicateItems.length} duplicate product entries.`);
            }
        }
        
        console.log('Migration complete.');
    } catch (err) {
        console.error('Migration error:', err);
    } finally {
        mongoose.disconnect();
    }
});
