const mongoose = require('mongoose');

const inventoryUnitSchema = new mongoose.Schema({
    itemId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Item',
        required: true
    },
    storeId: {
        type: String,
        required: true
    },
    serialNumber: {
        type: String,
        trim: true
    },
    macAddress: {
        type: String,
        trim: true
    },
    status: {
        type: String,
        enum: ['available', 'assigned', 'in_repair', 'damaged', 'sold'],
        default: 'available'
    },
    assignedTo: {
        type: String, // could be invoiceId or customer Name
        default: null
    },
    assignedAt: {
        type: Date,
        default: null
    }
}, {
    timestamps: true
});

// A unit no longer requires an SN or MAC to support bulk/generic products
// inventoryUnitSchema.pre('validate', function() {
//     if (!this.serialNumber && !this.macAddress) {
//         throw new Error('At least one identifier (Serial Number or MAC Address) is required for an inventory unit.');
//     }
// });

// Ensure uniqueness within a store for SN and MAC (excluding empty/null values)
inventoryUnitSchema.index({ storeId: 1, serialNumber: 1 }, { unique: true, partialFilterExpression: { serialNumber: { $type: "string", $ne: "" } } });
inventoryUnitSchema.index({ storeId: 1, macAddress: 1 }, { unique: true, partialFilterExpression: { macAddress: { $type: "string", $ne: "" } } });

// Performance indexes
inventoryUnitSchema.index({ storeId: 1, itemId: 1, status: 1 });
inventoryUnitSchema.index({ itemId: 1 });

// Real-time asset aggregation stats scoped strictly to a specific store's items
inventoryUnitSchema.statics.getAssetStats = async function(storeId) {
    const sId = (storeId || '').trim();
    if (!sId) {
        return {
            totalAssets: 0,
            activeCirculation: 0,
            available: 0,
            assigned: 0,
            inRepair: 0,
            damaged: 0,
            sold: 0
        };
    }

    // Strictly find item IDs added by THIS specific store in its registry
    const Item = require('./Item');
    const storeItems = await Item.find({ storeId: sId }).select('_id').lean();
    const itemIds = storeItems.map(item => item._id);

    if (itemIds.length === 0) {
        return {
            totalAssets: 0,
            activeCirculation: 0,
            available: 0,
            assigned: 0,
            inRepair: 0,
            damaged: 0,
            sold: 0
        };
    }

    // Only count inventory units for items belonging to THIS store
    const baseFilter = {
        itemId: { $in: itemIds }
    };

    const [totalAssets, available, assigned, inRepair, damaged, sold] = await Promise.all([
        this.countDocuments(baseFilter),
        this.countDocuments({ ...baseFilter, status: 'available' }),
        this.countDocuments({ ...baseFilter, status: 'assigned' }),
        this.countDocuments({ ...baseFilter, status: 'in_repair' }),
        this.countDocuments({ ...baseFilter, status: 'damaged' }),
        this.countDocuments({ ...baseFilter, status: 'sold' })
    ]);

    const activeCirculation = available + assigned;

    return {
        totalAssets,
        activeCirculation,
        available,
        assigned,
        inRepair,
        damaged,
        sold
    };
};

module.exports = mongoose.model('InventoryUnit', inventoryUnitSchema);


