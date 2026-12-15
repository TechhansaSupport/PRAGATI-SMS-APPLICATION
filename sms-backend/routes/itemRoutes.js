const express = require('express');
const router = express.Router();
const {
    createItem,
    getItems,
    getItemById,
    updateItem,
    deleteItem
} = require('../controllers/itemController');
const { protect, authorize } = require('../middlewares/auth');
const InventoryUnit = require('../models/InventoryUnit');

router.use(protect);

router.get('/asset-stats', async (req, res, next) => {
    try {
        const pathSlug = req.query.storeId;
        const targetStoreId = (req.role === 'superadmin' && pathSlug) ? pathSlug : (req.storeId || pathSlug);
        const stats = await InventoryUnit.getAssetStats(targetStoreId);
        res.status(200).json({ success: true, data: stats });
    } catch (err) {
        next(err);
    }
});

router.route('/')
    .get(getItems)
    .post(authorize('store_admin', 'superadmin', 'admin'), createItem);

router.route('/:id')
    .get(getItemById)
    .put(authorize('store_admin', 'superadmin', 'admin'), updateItem)
    .delete(authorize('store_admin', 'superadmin', 'admin'), deleteItem);

module.exports = router;
