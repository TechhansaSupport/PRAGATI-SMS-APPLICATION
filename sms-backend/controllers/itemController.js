const Item = require('../models/Item');
const InventoryUnit = require('../models/InventoryUnit');
const { createStoreNotification } = require('../services/notificationService');

// Helper function to calculate stock stats for items
const calculateItemStats = (item, units) => {
    const itemUnits = units.filter(u => u.itemId.toString() === item._id.toString());
    const totalStock = itemUnits.length;
    const available = itemUnits.filter(u => u.status === 'available').length;
    const assigned = itemUnits.filter(u => u.status === 'assigned').length;
    const inRepair = itemUnits.filter(u => u.status === 'in_repair').length;
    const damaged = itemUnits.filter(u => u.status === 'damaged').length;
    const sold = itemUnits.filter(u => u.status === 'sold').length;

    let stockStatus = 'Available';
    if (available === 0) {
        stockStatus = 'Out of Stock';
    } else if (available <= (item.shortageThreshold || 10)) {
        stockStatus = 'Shortage';
    }

    return {
        ...(typeof item.toObject === 'function' ? item.toObject() : item),
        totalStock,
        availableStock: available,
        assignedStock: assigned,
        inRepairStock: inRepair,
        damagedStock: damaged,
        wastageStock: damaged,
        soldStock: sold,
        status: stockStatus,
        inventoryUnits: itemUnits
    };
};

// Shared normalize function for case-insensitive comparison
const normalize = (str) => (str || '').trim().toLowerCase();

/**
 * Validates inventory units for duplicates:
 *   1. Duplicates within the submitted batch itself
 *   2. Duplicates against existing database records
 * Returns { valid: true, unitsToAdd } or { valid: false, error }
 */
const validateInventoryUnits = async (inventoryUnits, itemId, storeId, trackingType = 'individual') => {
    if (!inventoryUnits || !Array.isArray(inventoryUnits) || inventoryUnits.length === 0) {
        return { valid: true, unitsToAdd: [] };
    }

    const snSet = new Set();
    const macSet = new Set();
    const duplicateSNsInRequest = [];
    const duplicateMAcsInRequest = [];
    const unitsToAdd = [];

    for (const unit of inventoryUnits) {
        const sn = unit.serialNumber?.trim() || undefined;
        const mac = unit.macAddress?.trim() || undefined;

        if (!sn && !mac) {
            if (trackingType === 'quantity' || trackingType === 'non-tracked') {
                unitsToAdd.push({
                    itemId,
                    storeId,
                    serialNumber: null,
                    macAddress: null,
                    status: 'available'
                });
            }
            continue;
        }

        // For quantity/non-tracked tracking, identifiers are actually ignored/not expected, but if provided, validate them anyway
        // Check for duplicates within the same request (case-insensitive)
        if (sn) {
            const normSn = sn.toLowerCase();
            if (snSet.has(normSn)) {
                duplicateSNsInRequest.push(sn);
            } else {
                snSet.add(normSn);
            }
        }

        if (mac) {
            const normMac = mac.toLowerCase();
            if (macSet.has(normMac)) {
                duplicateMAcsInRequest.push(mac);
            } else {
                macSet.add(normMac);
            }
        }

        unitsToAdd.push({
            itemId,
            storeId,
            serialNumber: sn,
            macAddress: mac,
            status: 'available'
        });
    }

    // If there are in-request duplicates, reject immediately
    if (duplicateSNsInRequest.length > 0 || duplicateMAcsInRequest.length > 0) {
        let errorMsg = 'Duplicate identifiers found in this submission:\n';
        if (duplicateSNsInRequest.length > 0) {
            errorMsg += `\nDuplicate Serial Numbers:\n${duplicateSNsInRequest.map(s => `• ${s}`).join('\n')}`;
        }
        if (duplicateMAcsInRequest.length > 0) {
            errorMsg += `\nDuplicate MAC Addresses:\n${duplicateMAcsInRequest.map(m => `• ${m}`).join('\n')}`;
        }
        return { valid: false, error: errorMsg };
    }

    // Check against database for existing serial numbers (case-insensitive)
    if (snSet.size > 0) {
        const snArray = Array.from(snSet);
        // Build case-insensitive regex patterns for each SN
        const snRegexPatterns = snArray.map(sn => new RegExp(`^${sn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
        const existingSNs = await InventoryUnit.find({
            storeId,
            serialNumber: { $in: snRegexPatterns }
        }).select('serialNumber');

        if (existingSNs.length > 0) {
            const dupes = existingSNs.map(u => u.serialNumber);
            return {
                valid: false,
                error: `These Serial Numbers already exist in inventory:\n${dupes.map(s => `• ${s}`).join('\n')}`
            };
        }
    }

    // Check against database for existing MAC addresses (case-insensitive)
    if (macSet.size > 0) {
        const macArray = Array.from(macSet);
        const macRegexPatterns = macArray.map(mac => new RegExp(`^${mac.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
        const existingMACs = await InventoryUnit.find({
            storeId,
            macAddress: { $in: macRegexPatterns }
        }).select('macAddress');

        if (existingMACs.length > 0) {
            const dupes = existingMACs.map(u => u.macAddress);
            return {
                valid: false,
                error: `These MAC Addresses already exist in inventory:\n${dupes.map(m => `• ${m}`).join('\n')}`
            };
        }
    }

    return { valid: true, unitsToAdd };
};

exports.createItem = async (req, res, next) => {
    try {
        req.body.storeId = req.storeId;
        const { inventoryUnits, bulkQuantity, ...itemData } = req.body;

        // Product Identity matching — PRICE IS NOT PART OF IDENTITY
        // Identity = Name + Category + Brand + Model (case-insensitive, trimmed)
        const nameNorm = normalize(itemData.name);
        const catNorm = normalize(itemData.category);
        const brandNorm = normalize(itemData.companyName);
        const modelNorm = normalize(itemData.modelName);
        const variantNorm = normalize(itemData.variant);

        const existingItems = await Item.find({ storeId: req.storeId });
        let item = existingItems.find(i =>
            normalize(i.name) === nameNorm &&
            normalize(i.category) === catNorm &&
            normalize(i.companyName) === brandNorm &&
            normalize(i.modelName) === modelNorm &&
            normalize(i.variant) === variantNorm
        );

        let isNewItem = false;

        if (item) {
            // Existing product found — update price, threshold, and custom attributes if provided
            const updateFields = {};
            if (itemData.price !== undefined) updateFields.price = itemData.price;
            if (itemData.shortageThreshold !== undefined) updateFields.shortageThreshold = itemData.shortageThreshold;
            if (itemData.customFields && typeof itemData.customFields === 'object' && Object.keys(itemData.customFields).length > 0) {
                updateFields.customFields = { ...(item.customFields || {}), ...itemData.customFields };
            }
            if (Object.keys(updateFields).length > 0) {
                item = await Item.findByIdAndUpdate(item._id, updateFields, { new: true, runValidators: true });
            }
        } else {
            isNewItem = true;
            item = await Item.create(itemData);
        }

        // Handle quantity translation
        let processedUnits = inventoryUnits || [];
        if ((item.trackingType === 'quantity' || item.trackingType === 'non-tracked') && bulkQuantity) {
            const qty = parseInt(bulkQuantity, 10);
            if (qty > 0) {
                processedUnits = Array(qty).fill({ serialNumber: '', macAddress: '' });
            }
        }

        // Validate inventory units BEFORE inserting any
        const validation = await validateInventoryUnits(processedUnits, item._id, req.storeId, item.trackingType);

        if (!validation.valid) {
            // If we just created a brand-new item and units failed, rollback the item
            if (isNewItem) {
                await Item.findByIdAndDelete(item._id);
            }
            return res.status(400).json({ success: false, error: validation.error });
        }

        if (validation.unitsToAdd.length > 0) {
            try {
                await InventoryUnit.insertMany(validation.unitsToAdd);
            } catch (err) {
                // If we just created a brand-new item and insert failed, rollback
                if (isNewItem) {
                    await Item.findByIdAndDelete(item._id);
                }
                throw err;
            }
        }

        // Fetch all units for this item to return accurate stats
        const allUnits = await InventoryUnit.find({ itemId: item._id });
        const finalItem = calculateItemStats(item, allUnits);

        const addedQty = validation.unitsToAdd.length;
        const actorName = req.username || 'Store Admin';
        void createStoreNotification({
            storeId: req.storeId,
            type: 'item_added',
            title: isNewItem ? 'New Product Added' : 'Stock Added to Product',
            message: `${item.name}${addedQty > 0 ? ` (${addedQty} unit${addedQty === 1 ? '' : 's'})` : ''} added by ${actorName}.`,
            actor: actorName,
            referenceId: item._id.toString(),
            metadata: { itemId: item._id.toString(), itemName: item.name, quantityAdded: addedQty }
        });

        res.status(201).json({ success: true, data: finalItem });
    } catch (error) {
        next(error);
    }
};

exports.getItems = async (req, res, next) => {
    try {
        const hasPagination = Boolean(req.query.page || req.query.limit);
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = hasPagination ? Math.min(100, parseInt(req.query.limit) || 50) : 100;
        const skip = (page - 1) * limit;

        const [items, total] = await Promise.all([
            Item.aggregate([
                { $match: { storeId: req.storeId } },
                { $sort: { createdAt: -1, _id: -1 } },
                { $skip: skip },
                { $limit: limit },
                {
                    $lookup: {
                        from: "inventoryunits",
                        localField: "_id",
                        foreignField: "itemId",
                        as: "inventoryUnits"
                    }
                }
            ]),
            Item.countDocuments({ storeId: req.storeId })
        ]);

        const data = items.map(item => {
            const units = item.inventoryUnits || [];
            const available = units.filter(u => u.status === 'available').length;
            const assigned = units.filter(u => u.status === 'assigned').length;
            const inRepair = units.filter(u => u.status === 'in_repair').length;
            const damaged = units.filter(u => u.status === 'damaged').length;
            const sold = units.filter(u => u.status === 'sold').length;
            const totalStock = units.length;
            let stockStatus = 'Available';
            if (available === 0) {
                stockStatus = 'Out of Stock';
            } else if (available <= (item.shortageThreshold || 10)) {
                stockStatus = 'Shortage';
            }
            return {
                ...item,
                totalStock,
                availableStock: available,
                assignedStock: assigned,
                inRepairStock: inRepair,
                damagedStock: damaged,
                wastageStock: damaged,
                soldStock: sold,
                status: stockStatus
            };
        });

        res.status(200).json({
            success: true,
            count: data.length,
            total,
            page,
            totalPages: Math.ceil(total / limit) || 1,
            data
        });
    } catch (error) {
        next(error);
    }
};

exports.getItemById = async (req, res, next) => {
    try {
        const item = await Item.findOne({ _id: req.params.id, storeId: req.storeId }).lean();
        if (!item) {
            return res.status(404).json({ success: false, message: 'Item not found' });
        }

        const units = await InventoryUnit.find({ itemId: item._id }).lean();
        const finalItem = calculateItemStats(item, units);

        res.status(200).json({ success: true, data: finalItem });
    } catch (error) {
        next(error);
    }
};

exports.updateItem = async (req, res, next) => {
    try {
        let item = await Item.findOne({ _id: req.params.id, storeId: req.storeId });
        if (!item) {
            return res.status(404).json({ success: false, message: 'Item not found' });
        }

        const { inventoryUnits, bulkQuantity, _id, id, storeId, totalStock, availableStock, assignedStock, inRepairStock, soldStock, status, ...updateData } = req.body;

        // Only update with safe fields — strip out computed/identity fields that shouldn't overwrite
        item = await Item.findByIdAndUpdate(req.params.id, updateData, { new: true, runValidators: true });

        // Handle quantity translation for edits
        let processedUnits = inventoryUnits || [];
        if ((item.trackingType === 'quantity' || item.trackingType === 'non-tracked') && bulkQuantity) {
            const qty = parseInt(bulkQuantity, 10);
            if (qty > 0) {
                processedUnits = Array(qty).fill({ serialNumber: '', macAddress: '' });
            }
        }

        // If new inventory units are being added during edit
        if (processedUnits.length > 0) {
            const validation = await validateInventoryUnits(processedUnits, item._id, req.storeId, item.trackingType);

            if (!validation.valid) {
                return res.status(400).json({ success: false, error: validation.error });
            }

            if (validation.unitsToAdd.length > 0) {
                await InventoryUnit.insertMany(validation.unitsToAdd);
                const actorName = req.username || 'Store Admin';
                const addedQty = validation.unitsToAdd.length;
                void createStoreNotification({
                    storeId: req.storeId,
                    type: 'item_added',
                    title: 'Stock Added to Inventory',
                    message: `${addedQty} unit${addedQty === 1 ? '' : 's'} added to ${item.name} by ${actorName}.`,
                    actor: actorName,
                    referenceId: item._id.toString(),
                    metadata: { itemId: item._id.toString(), itemName: item.name, quantityAdded: addedQty }
                });
            }
        }

        const units = await InventoryUnit.find({ itemId: item._id });
        const finalItem = calculateItemStats(item, units);

        res.status(200).json({ success: true, data: finalItem });
    } catch (error) {
        next(error);
    }
};

exports.deleteItem = async (req, res, next) => {
    try {
        const { id } = req.params;
        let item = null;
        if (req.storeId) {
            item = await Item.findOne({
                _id: id,
                $or: [{ storeId: req.storeId }, { storeId: new RegExp(`^${req.storeId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }]
            });
        }
        if (!item) {
            return res.status(404).json({ success: false, message: 'Item not found' });
        }
        await Item.findByIdAndDelete(item._id);
        await InventoryUnit.deleteMany({ $or: [{ itemId: item._id }, { itemId: String(item._id) }] });

        res.status(200).json({ success: true, message: 'Item deleted successfully', id: item._id });
    } catch (error) {
        next(error);
    }
};
