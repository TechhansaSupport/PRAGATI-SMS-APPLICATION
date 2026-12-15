const Store = require('../models/Store');
const StoreAudit = require('../models/StoreAudit');

exports.createStoreAudit = async (req, res, next) => {
    try {
        req.body.storeId = req.storeId;
        const store = await Store.findOne({ storeId: req.storeId }).select('owner').lean();
        const ownerName = store?.owner || 'Store Admin';

        // For item operations or admin placeholders, use the store admin's name from profile
        const isItemOp = ['CREATE', 'UPDATE', 'DELETE', 'CREATE_OR_UPDATE'].includes(req.body.type);
        const isAdminPlaceholder = !req.body.admin || req.body.admin.includes('_admin') || req.body.admin === 'Store Admin';
        if (isItemOp || isAdminPlaceholder) {
            req.body.admin = ownerName;
        }

        const audit = await StoreAudit.create(req.body);
        res.status(201).json({ success: true, data: audit });
    } catch (error) {
        next(error);
    }
};

exports.getStoreAudits = async (req, res, next) => {
    try {
        const limit = parseInt(req.query.limit) || 200;
        const [audits, store] = await Promise.all([
            StoreAudit.find({ storeId: req.storeId }).sort({ _id: -1 }).limit(limit).lean(),
            Store.findOne({ storeId: req.storeId }).select('owner').lean()
        ]);
        const ownerName = store?.owner || 'Store Admin';

        // Ensure item actions always reflect the store admin's saved profile name
        const mappedAudits = audits.map(audit => {
            const isItemOp = ['CREATE', 'UPDATE', 'DELETE', 'CREATE_OR_UPDATE'].includes(audit.type);
            const isAdminPlaceholder = !audit.admin || audit.admin.includes('_admin') || audit.admin === 'Store Admin';
            if (isItemOp || isAdminPlaceholder) {
                return { ...audit, admin: ownerName };
            }
            return audit;
        });

        res.status(200).json({ success: true, count: mappedAudits.length, data: mappedAudits });
    } catch (error) {
        next(error);
    }
};
