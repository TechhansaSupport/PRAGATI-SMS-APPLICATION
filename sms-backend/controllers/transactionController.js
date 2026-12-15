const Transaction = require('../models/Transaction');
const Store = require('../models/Store');

exports.createTransaction = async (req, res, next) => {
    try {
        req.body.storeId = req.storeId;
        const store = await Store.findOne({ storeId: req.storeId }).select('name').lean();
        const storeName = store?.name || 'MegaMart';

        const isFrontdesk = (req.role === 'frontdesk' || req.user?.role === 'frontdesk' || req.user?.frontdeskRole === 'frontdesk');
        if (isFrontdesk) {
            req.body.user = req.user?.frontdeskName || req.username || req.body.user || 'Frontdesk';
        } else {
            req.body.user = storeName;
        }

        const transaction = await Transaction.create(req.body);
        res.status(201).json({ success: true, data: transaction });
    } catch (error) {
        next(error);
    }
};

exports.getTransactions = async (req, res, next) => {
    try {
        const limit = parseInt(req.query.limit) || 200;
        const [store, transactions] = await Promise.all([
            Store.findOne({ storeId: req.storeId }).select('name owner').lean(),
            Transaction.find({ storeId: req.storeId }).sort({ _id: -1 }).limit(limit).lean()
        ]);
        const storeName = store?.name || 'MegaMart';

        // Cross-reference Invoice collection to detect and enforce exact invoice amounts
        const Invoice = require('../models/Invoice');
        const invoiceNumbers = transactions.map(t => t.invoice).filter(Boolean);
        const invoices = await Invoice.find({ 
            storeId: req.storeId, 
            invoiceNumber: { $in: invoiceNumbers } 
        }).select('invoiceNumber total').lean();
        
        const invoiceTotalMap = {};
        invoices.forEach(inv => {
            if (inv.invoiceNumber && inv.total !== undefined) {
                invoiceTotalMap[inv.invoiceNumber] = inv.total;
            }
        });

        const mappedTransactions = transactions.map(t => {
            const u = (t.user || '').trim();
            const isUserAdmin = !u || u.toLowerCase().includes('_admin') || u === 'Store Admin' || (store?.owner && u.toLowerCase() === store.owner.toLowerCase());
            const authoritativeAmount = (t.invoice && invoiceTotalMap[t.invoice] !== undefined)
                ? invoiceTotalMap[t.invoice]
                : t.amount;

            return {
                ...t,
                amount: authoritativeAmount,
                user: isUserAdmin ? storeName : u
            };
        });

        res.status(200).json({ success: true, count: mappedTransactions.length, data: mappedTransactions });
    } catch (error) {
        next(error);
    }
};
