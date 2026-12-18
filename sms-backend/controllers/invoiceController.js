const Invoice = require('../models/Invoice');
const Item = require('../models/Item');
const Store = require('../models/Store');
const Transaction = require('../models/Transaction');
const StoreAudit = require('../models/StoreAudit');
const Customer = require('../models/Customer');
const InventoryUnit = require('../models/InventoryUnit');
const ReturnRecord = require('../models/ReturnRecord');
const PDFDocument = require('pdfkit');
const { sendStoreEmail, sendStoreWhatsApp } = require('../services/communicationService');
const { createStoreNotification } = require('../services/notificationService');
const axios = require('axios');

exports.createInvoice = async (req, res, next) => {
    try {
        const { paymentMethod, splitPayments } = req.body;

        let hasCardPayment = false;
        if (paymentMethod === 'Card') {
            hasCardPayment = true;
        } else if (paymentMethod === 'Split Payment' && splitPayments && splitPayments.length > 0) {
            hasCardPayment = splitPayments.some(sp => sp.method === 'Card');
        }

        if (hasCardPayment) {
            const store = await Store.findOne({ storeId: req.storeId });
            if (!store || !store.cardNumber || store.cardNumber.trim() === '') {
                return res.status(400).json({
                    success: false,
                    error: 'Card Payment Declined: Store Admin has not configured a Card/POS Terminal Number yet.'
                });
            }
        }

        const Store = require('../models/Store');
        const store = await Store.findOne({ storeId: req.storeId }).select('name').lean();
        const storeName = store?.name || 'MegaMart';

        // Check whether user is frontdesk or store admin
        const isFrontdesk = (req.role === 'frontdesk' || req.user?.role === 'frontdesk' || req.user?.frontdeskRole === 'frontdesk');

        let staffBilledBy;
        if (isFrontdesk) {
            staffBilledBy = req.user?.frontdeskName || req.username || req.body.billedBy || 'Frontdesk';
        } else {
            // Admin is selling product from admin panel -> show storename everywhere
            staffBilledBy = storeName;
        }

        req.body.storeId = req.storeId;
        req.body.billedBy = staffBilledBy;
        const invoice = await Invoice.create(req.body);

        invoice.status = 'draft';
        await invoice.save();
        res.status(201).json({ success: true, data: invoice });
    } catch (error) {
        next(error);
    }
};

exports.finalizeInvoice = async (req, res, next) => {
    try {
        const invoice = await Invoice.findOne({ _id: req.params.id, storeId: req.storeId });
        if (!invoice) return res.status(404).json({ success: false, error: 'Invoice not found' });

        if (invoice.status === 'finalized') {
            return res.status(400).json({ success: false, error: 'Already finalized' });
        }

        const Store = require('../models/Store');
        const store = await Store.findOne({ storeId: req.storeId }).select('name').lean();
        const storeName = store?.name || 'MegaMart';

        const isFrontdesk = (req.role === 'frontdesk' || req.user?.role === 'frontdesk' || req.user?.frontdeskRole === 'frontdesk');

        let billedBy;
        if (isFrontdesk) {
            billedBy = req.user?.frontdeskName || req.username || (invoice.billedBy && invoice.billedBy !== storeName ? invoice.billedBy : 'Frontdesk');
        } else {
            // Admin is selling product from admin panel -> show storename everywhere
            billedBy = storeName;
        }

        invoice.billedBy = billedBy;
        await invoice.save();

        if (invoice.items && invoice.items.length > 0) {
            const unitUpdates = [];
            const auditDocs = [];
            const transactionDocs = [];

            for (let item of invoice.items) {
                if (item.id) {
                    let unitUpdatesFilter = null;
                    let numUnits = 0;

                    if (item.serialNumber) {
                        const serials = item.serialNumber.split(',').map(s => s.trim());
                        unitUpdatesFilter = { itemId: item.id, storeId: req.storeId, serialNumber: { $in: serials }, status: 'available' };
                        numUnits = serials.length;
                    } else {
                        const availableUnits = await InventoryUnit.find({ itemId: item.id, storeId: req.storeId, status: 'available' }).limit(item.quantity).lean();
                        const unitIds = availableUnits.map(u => u._id);
                        if (unitIds.length > 0) {
                            unitUpdatesFilter = { _id: { $in: unitIds } };
                            numUnits = unitIds.length;
                        }
                    }

                    if (unitUpdatesFilter) {
                        unitUpdates.push({
                            updateMany: {
                                filter: unitUpdatesFilter,
                                update: { $set: { status: 'sold', assignedTo: invoice.invoiceNumber, assignedAt: new Date() } }
                            }
                        });
                    }

                    auditDocs.push({
                        storeId: req.storeId,
                        id: `AUD-${Date.now()}-${item.id || Math.random().toString(36).substr(2, 9)}`,
                        date: new Date().toISOString().replace('T', ' ').substring(0, 19),
                        admin: billedBy,
                        type: 'SOLD_ITEM',
                        details: `Item sold (${numUnits} units): ${item.name}${item.serialNumber ? ` [SN: ${item.serialNumber}]` : ''}`
                    });
                }
            }

            // Consolidate deal into one transaction per invoice with items separated by commas
            const allItemNames = (invoice.items || [])
                .map(it => it.name + (it.serialNumber ? ` [SN: ${it.serialNumber}]` : ''))
                .filter(Boolean)
                .join(', ');

            transactionDocs.push({
                storeId: req.storeId,
                id: `TRX-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
                date: new Date().toLocaleString(),
                user: billedBy,
                action: 'Billed Item',
                item: allItemNames || 'Items',
                invoice: invoice.invoiceNumber,
                amount: invoice.total
            });

            if (unitUpdates.length > 0) {
                await InventoryUnit.bulkWrite(unitUpdates);
            }
            if (auditDocs.length > 0) {
                await StoreAudit.insertMany(auditDocs);
            }
            if (transactionDocs.length > 0) {
                await Transaction.insertMany(transactionDocs);
            }
        }

        // Only update or create customer profile if valid, non-anonymous contact info exists
        const validPhone = invoice.customerPhone && invoice.customerPhone.trim() !== '' && invoice.customerPhone.trim().toUpperCase() !== 'N/A' ? invoice.customerPhone.trim() : null;
        const validEmail = invoice.customerEmail && invoice.customerEmail.trim() !== '' && invoice.customerEmail.trim().toUpperCase() !== 'N/A' ? invoice.customerEmail.trim().toLowerCase() : null;

        if (validPhone || validEmail) {
            let customer = null;
            if (validPhone) {
                customer = await Customer.findOne({ storeId: req.storeId, phone: validPhone });
            } else if (validEmail) {
                customer = await Customer.findOne({ storeId: req.storeId, email: validEmail });
            }

            if (!customer) {
                customer = new Customer({
                    storeId: req.storeId,
                    name: (invoice.customerName && invoice.customerName.trim() !== '') ? invoice.customerName.trim() : 'Customer',
                    phone: validPhone || 'N/A',
                    email: validEmail || undefined
                });
            }

            if (invoice.customerName && invoice.customerName.trim() !== '') {
                customer.name = invoice.customerName.trim();
            }
            if (validEmail) customer.email = validEmail;
            if (validPhone) customer.phone = validPhone;

            customer.purchases.push({
                invoiceId: invoice._id,
                invoiceNumber: invoice.invoiceNumber,
                date: new Date(),
                products: invoice.items.map(item => item.name + (item.serialNumber ? ` (SN: ${item.serialNumber})` : '')),
                totalAmount: invoice.total,
                frontdeskUser: billedBy
            });

            customer.totalSpent = (customer.totalSpent || 0) + invoice.total;
            customer.lastVisit = new Date();

            await customer.save();
        }

        invoice.status = 'finalized';
        await invoice.save();

        const soldQty = (invoice.items || []).reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
        const itemSummary = (invoice.items || []).map((it) => it.name).filter(Boolean).slice(0, 2).join(', ');
        void createStoreNotification({
            storeId: req.storeId,
            type: 'item_sold',
            title: 'New Sale Completed',
            message: `Invoice #${invoice.invoiceNumber}: ${itemSummary || 'Items'} (${soldQty} unit${soldQty === 1 ? '' : 's'}) sold for ₹${Math.round(invoice.total || 0)} by ${billedBy}.`,
            actor: billedBy,
            referenceId: invoice.invoiceNumber,
            metadata: {
                invoiceId: invoice._id.toString(),
                invoiceNumber: invoice.invoiceNumber,
                total: invoice.total,
                soldQty
            }
        });

        res.status(200).json({ success: true, data: invoice });
    } catch (error) {
        next(error);
    }
};

exports.revokeInvoice = async (req, res, next) => {
    try {
        const invoice = await Invoice.findOne({ _id: req.params.id, storeId: req.storeId });
        if (!invoice) {
            return res.status(404).json({ success: false, error: 'Invoice not found' });
        }

        // 1. Roll back inventory units to available
        if (invoice.items && invoice.items.length > 0) {
            for (let item of invoice.items) {
                if (item.serialNumber) {
                    const serials = item.serialNumber.split(',').map(s => s.trim());
                    await InventoryUnit.updateMany(
                        { storeId: req.storeId, serialNumber: { $in: serials }, assignedTo: invoice.invoiceNumber },
                        { $set: { status: 'available', assignedTo: null, assignedAt: null } }
                    );
                } else if (item.id) {
                    await InventoryUnit.updateMany(
                        { storeId: req.storeId, itemId: item.id, assignedTo: invoice.invoiceNumber },
                        { $set: { status: 'available', assignedTo: null, assignedAt: null } }
                    );
                }
            }
        }

        // 2. Roll back Transaction records
        await Transaction.deleteMany({ storeId: req.storeId, invoice: invoice.invoiceNumber });

        // 3. Roll back StoreAudit records logged for this invoice
        await StoreAudit.deleteMany({ storeId: req.storeId, details: { $regex: invoice.invoiceNumber } });

        // 4. Roll back Customer totalSpent and purchases if linked
        const validPhone = invoice.customerPhone && invoice.customerPhone.trim() !== '' && invoice.customerPhone.trim().toUpperCase() !== 'N/A' ? invoice.customerPhone.trim() : null;
        const validEmail = invoice.customerEmail && invoice.customerEmail.trim() !== '' && invoice.customerEmail.trim().toUpperCase() !== 'N/A' ? invoice.customerEmail.trim().toLowerCase() : null;

        if (validPhone || validEmail) {
            let customer = null;
            if (validPhone) {
                customer = await Customer.findOne({ storeId: req.storeId, phone: validPhone });
            } else if (validEmail) {
                customer = await Customer.findOne({ storeId: req.storeId, email: validEmail });
            }

            if (customer) {
                customer.purchases = (customer.purchases || []).filter(p => p.invoiceNumber !== invoice.invoiceNumber);
                customer.totalSpent = Math.max(0, (customer.totalSpent || 0) - invoice.total);
                await customer.save();
            }
        }

        // 5. Delete the invoice itself
        await Invoice.findOneAndDelete({ _id: req.params.id, storeId: req.storeId });
        res.status(200).json({ success: true, message: 'Invoice revoked and stock rolled back successfully' });
    } catch (error) {
        next(error);
    }
};

exports.getInvoices = async (req, res, next) => {
    try {
        const limit = parseInt(req.query.limit) || 200;
        const Store = require('../models/Store');
        const [store, invoices] = await Promise.all([
            Store.findOne({ storeId: req.storeId }).select('name owner').lean(),
            Invoice.find({ storeId: req.storeId }).sort({ date: -1 }).limit(limit).lean()
        ]);
        const storeName = store?.name || 'MegaMart';
        const mappedInvoices = invoices.map(inv => {
            const b = (inv.billedBy || '').trim();
            const isAdmin = !b || b.toLowerCase().includes('_admin') || b === 'Store Admin' || (store?.owner && b.toLowerCase() === store.owner.toLowerCase());
            return {
                ...inv,
                billedBy: isAdmin ? storeName : b
            };
        });

        res.status(200).json({ success: true, count: mappedInvoices.length, data: mappedInvoices });
    } catch (error) {
        next(error);
    }
};

const getInvoiceQuery = (storeId, idParam) => {
    const isObjectId = idParam && idParam.match(/^[0-9a-fA-F]{24}$/);
    return isObjectId ? { _id: idParam, storeId } : { invoiceNumber: idParam, storeId };
};

exports.getInvoice = async (req, res, next) => {
    try {
        const query = getInvoiceQuery(req.storeId, req.params.id);
        let invoice = await Invoice.findOne(query).lean();
        let returnRecord = null;

        const Store = require('../models/Store');
        const store = await Store.findOne({ storeId: req.storeId }).select('name owner').lean();
        const storeName = store?.name || 'MegaMart';

        if (invoice) {
            const b = (invoice.billedBy || '').trim();
            const isAdmin = !b || b.toLowerCase().includes('_admin') || b === 'Store Admin' || (store?.owner && b.toLowerCase() === store.owner.toLowerCase());
            if (isAdmin) {
                invoice.billedBy = storeName;
            }

            returnRecord = await ReturnRecord.findOne({
                storeId: req.storeId,
                $or: [
                    { replacementInvoiceNumber: invoice.invoiceNumber },
                    { recordNumber: invoice.invoiceNumber }
                ]
            }).lean();
            if (returnRecord) {
                invoice.returnRecord = returnRecord;
            }
        } else {
            returnRecord = await ReturnRecord.findOne({
                storeId: req.storeId,
                $or: [
                    { recordNumber: req.params.id },
                    { replacementInvoiceNumber: req.params.id }
                ]
            }).lean();
            if (returnRecord) {
                if (returnRecord.replacementInvoiceNumber) {
                    invoice = await Invoice.findOne({ storeId: req.storeId, invoiceNumber: returnRecord.replacementInvoiceNumber }).lean();
                }
                if (!invoice) {
                    const retBilled = (returnRecord.processedBy || '').trim();
                    const isRetAdmin = !retBilled || retBilled.toLowerCase().includes('_admin') || retBilled === 'Store Admin' || (store?.owner && retBilled.toLowerCase() === store.owner.toLowerCase());

                    invoice = {
                        _id: returnRecord._id,
                        storeId: returnRecord.storeId,
                        invoiceNumber: returnRecord.recordNumber,
                        date: returnRecord.createdAt,
                        customerName: returnRecord.customer?.name || 'Walk-in Customer',
                        customerPhone: returnRecord.customer?.phone || '',
                        customerEmail: returnRecord.customer?.email || '',
                        paymentMethod: returnRecord.financials?.additionalPaymentMethod || returnRecord.financials?.refundMethod || 'Cash',
                        subtotal: returnRecord.financials?.replacementAmount || returnRecord.financials?.refundAmount || 0,
                        discountTotal: returnRecord.financials?.originalAmount || 0,
                        tax: 0,
                        total: returnRecord.financials?.additionalPayment || 0,
                        billedBy: isRetAdmin ? storeName : retBilled,
                        items: returnRecord.replacementItem ? [{
                            name: returnRecord.replacementItem.name,
                            category: returnRecord.replacementItem.category,
                            brand: returnRecord.replacementItem.brand,
                            price: returnRecord.replacementItem.price,
                            quantity: 1,
                            serialNumber: returnRecord.replacementItem.serialNumber
                        }] : [],
                        returnRecord
                    };
                } else {
                    invoice.returnRecord = returnRecord;
                }
            }
        }

        if (!invoice) return res.status(404).json({ success: false, message: 'Invoice not found' });
        res.status(200).json({ success: true, data: invoice });
    } catch (error) {
        next(error);
    }
};

exports.getPaymentStats = async (req, res, next) => {
    try {
        let { period, startDate, endDate, staff } = req.query;

        // Fetch store name and owner name for resolving admin billing records
        const Store = require('../models/Store');
        const store = await Store.findOne({ storeId: req.storeId }).select('name owner').lean();
        const storeName = store?.name || 'MegaMart';
        const ownerName = store?.owner || 'Store Admin';

        // Check if caller is frontdesk
        const isFrontdesk = (req.role === 'frontdesk' || req.user?.role === 'frontdesk' || req.user?.frontdeskRole === 'frontdesk');
        const frontdeskUserName = req.user?.frontdeskName || req.username;

        if (isFrontdesk) {
            // Frontdesk users can ONLY see their own revenue
            staff = frontdeskUserName;

            // Frontdesk users can ONLY see periods up to monthly (today, yesterday, week, month)
            if (period === 'year' || period === 'all') {
                period = 'month';
            }
        }

        const resolveStaffName = (rawName) => {
            if (!rawName || rawName.includes('_admin') || rawName === 'Store Admin' || rawName === ownerName || rawName === storeName) {
                return storeName;
            }
            return rawName;
        };

        let start = new Date();
        let end = new Date();

        if (period === 'custom' || startDate || endDate) {
            if (startDate) {
                start = new Date(startDate.includes('T') ? startDate : `${startDate}T00:00:00.000`);
            } else {
                start = new Date('2020-01-01T00:00:00.000Z');
            }
            if (endDate) {
                end = new Date(endDate.includes('T') ? endDate : `${endDate}T23:59:59.999`);
            } else {
                end = new Date();
                end.setHours(23, 59, 59, 999);
            }

            if (isFrontdesk) {
                // Frontdesk can only view within the current month
                const now = new Date();
                const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
                if (start < monthStart) {
                    start = monthStart;
                }
            }
        } else if (period === 'yesterday') {
            start = new Date();
            start.setDate(start.getDate() - 1);
            start.setHours(0, 0, 0, 0);
            end = new Date();
            end.setDate(end.getDate() - 1);
            end.setHours(23, 59, 59, 999);
        } else if (period === 'week') {
            start = new Date();
            const day = start.getDay();
            const diff = (day + 6) % 7; // Monday start
            start.setDate(start.getDate() - diff);
            start.setHours(0, 0, 0, 0);
            end = new Date();
            end.setHours(23, 59, 59, 999);
        } else if (period === 'month') {
            start = new Date();
            start.setDate(1);
            start.setHours(0, 0, 0, 0);
            end = new Date();
            end.setHours(23, 59, 59, 999);
        } else if (period === 'year' && !isFrontdesk) {
            start = new Date();
            start.setMonth(0, 1);
            start.setHours(0, 0, 0, 0);
            end = new Date();
            end.setHours(23, 59, 59, 999);
        } else if (period === 'all' && !isFrontdesk) {
            start = new Date('2020-01-01T00:00:00.000Z');
            end = new Date('2099-12-31T23:59:59.999Z');
        } else {
            // Default to today
            start = new Date();
            start.setHours(0, 0, 0, 0);
            end = new Date();
            end.setHours(23, 59, 59, 999);
        }

        const invoiceQuery = {
            storeId: req.storeId,
            status: { $in: ['finalized', 'completed'] },
            date: { $gte: start, $lte: end }
        };

        const ReturnRecord = require('../models/ReturnRecord');
        let [invoices, periodRefunds] = await Promise.all([
            Invoice.find(invoiceQuery)
                .select('invoiceNumber total paymentMethod splitPayments date billedBy customerName customerPhone')
                .sort({ date: -1 })
                .lean(),
            ReturnRecord.find({
                storeId: req.storeId,
                type: 'refund',
                createdAt: { $gte: start, $lte: end }
            }).lean()
        ]);

        // Frontdesk role security: restrict strictly to this frontdesk user
        if (isFrontdesk) {
            const matchesUser = (name) => {
                if (!name) return false;
                const n = name.trim().toLowerCase();
                const u = (frontdeskUserName || '').trim().toLowerCase();
                const reqUser = (req.user?.frontdeskName || req.user?.username || req.username || '').trim().toLowerCase();
                return n === u || n === reqUser || (u && n.includes(u)) || (reqUser && n.includes(reqUser));
            };
            invoices = invoices.filter(inv => matchesUser(resolveStaffName(inv.billedBy)));
            periodRefunds = periodRefunds.filter(ref => matchesUser(resolveStaffName(ref.processedBy)));
        }

        // 1. Build Staff Breakdown across all transactions in period
        const staffMap = {};

        invoices.forEach(inv => {
            const staffName = resolveStaffName(inv.billedBy);
            if (!staffMap[staffName]) {
                staffMap[staffName] = {
                    staff: staffName,
                    role: (staffName === storeName || staffName === ownerName) ? 'Store Admin' : 'Frontdesk',
                    totalSales: 0,
                    netSales: 0,
                    cash: 0,
                    upi: 0,
                    card: 0,
                    refunds: 0,
                    invoiceCount: 0
                };
            }
            const rec = staffMap[staffName];
            rec.totalSales += inv.total;
            rec.invoiceCount += 1;

            if (inv.paymentMethod === 'Split Payment' && inv.splitPayments && inv.splitPayments.length > 0) {
                inv.splitPayments.forEach(sp => {
                    if (sp.method === 'Cash') rec.cash += sp.amount;
                    else if (sp.method === 'UPI') rec.upi += sp.amount;
                    else if (sp.method === 'Card') rec.card += sp.amount;
                });
            } else {
                if (inv.paymentMethod === 'Cash') rec.cash += inv.total;
                else if (inv.paymentMethod === 'UPI') rec.upi += inv.total;
                else if (inv.paymentMethod === 'Card') rec.card += inv.total;
            }
        });

        // Deduct refunds from staff
        periodRefunds.forEach(ref => {
            const refAmt = ref.financials?.refundAmount || 0;
            const staffName = resolveStaffName(ref.processedBy);
            if (staffMap[staffName]) {
                staffMap[staffName].refunds += refAmt;
                if (ref.financials?.refundMethod === 'Cash') staffMap[staffName].cash = Math.max(0, staffMap[staffName].cash - refAmt);
                else if (ref.financials?.refundMethod === 'UPI') staffMap[staffName].upi = Math.max(0, staffMap[staffName].upi - refAmt);
                else if (ref.financials?.refundMethod === 'Card') staffMap[staffName].card = Math.max(0, staffMap[staffName].card - refAmt);
            }
        });

        Object.values(staffMap).forEach(rec => {
            rec.netSales = Math.max(0, rec.totalSales - rec.refunds);
        });

        // 2. Filter data if a specific staff member was selected
        let targetInvoices = invoices;
        let targetRefunds = periodRefunds;

        if (staff && staff !== 'all') {
            const staffLower = staff.trim().toLowerCase();
            targetInvoices = invoices.filter(inv => resolveStaffName(inv.billedBy).trim().toLowerCase() === staffLower);
            targetRefunds = periodRefunds.filter(ref => resolveStaffName(ref.processedBy).trim().toLowerCase() === staffLower);
        }

        let stats = {
            period: period || (startDate || endDate ? 'custom' : 'today'),
            startDate: start.toISOString(),
            endDate: end.toISOString(),
            selectedStaff: staff || 'all',
            totalSales: 0,
            cashPayments: 0,
            upiPayments: 0,
            cardPayments: 0,
            refundsTotal: 0,
            netSales: 0,
            invoiceCount: targetInvoices.length,
            staffBreakdown: Object.values(staffMap).sort((a, b) => b.totalSales - a.totalSales),
            transactions: []
        };

        targetInvoices.forEach(inv => {
            stats.totalSales += inv.total;
            if (inv.paymentMethod === 'Split Payment' && inv.splitPayments && inv.splitPayments.length > 0) {
                inv.splitPayments.forEach(sp => {
                    if (sp.method === 'Cash') stats.cashPayments += sp.amount;
                    else if (sp.method === 'UPI') stats.upiPayments += sp.amount;
                    else if (sp.method === 'Card') stats.cardPayments += sp.amount;
                });
            } else {
                if (inv.paymentMethod === 'Cash') stats.cashPayments += inv.total;
                else if (inv.paymentMethod === 'UPI') stats.upiPayments += inv.total;
                else if (inv.paymentMethod === 'Card') stats.cardPayments += inv.total;
            }

            stats.transactions.push({
                invoiceNumber: inv.invoiceNumber,
                amount: inv.total,
                method: inv.paymentMethod,
                splitPayments: inv.splitPayments || [],
                date: inv.date,
                billedBy: resolveStaffName(inv.billedBy),
                customerName: inv.customerName || 'Walk-in Customer',
                customerPhone: inv.customerPhone || ''
            });
        });

        targetRefunds.forEach(ref => {
            const refAmt = ref.financials?.refundAmount || 0;
            stats.refundsTotal += refAmt;
            if (ref.financials?.refundMethod === 'Cash') stats.cashPayments = Math.max(0, stats.cashPayments - refAmt);
            else if (ref.financials?.refundMethod === 'UPI') stats.upiPayments = Math.max(0, stats.upiPayments - refAmt);
            else if (ref.financials?.refundMethod === 'Card') stats.cardPayments = Math.max(0, stats.cardPayments - refAmt);
        });

        stats.netSales = Math.max(0, stats.totalSales - stats.refundsTotal);

        res.status(200).json({ success: true, data: stats });
    } catch (error) {
        next(error);
    }
};

exports.sendInvoiceEmail = async (req, res, next) => {
    try {
        const query = getInvoiceQuery(req.storeId, req.params.id);
        let invoice = await Invoice.findOne(query);
        let returnRecord = null;

        if (invoice) {
            returnRecord = await ReturnRecord.findOne({
                storeId: req.storeId,
                $or: [
                    { replacementInvoiceNumber: invoice.invoiceNumber },
                    { recordNumber: invoice.invoiceNumber }
                ]
            }).lean();
        } else {
            returnRecord = await ReturnRecord.findOne({
                storeId: req.storeId,
                $or: [
                    { recordNumber: req.params.id },
                    { replacementInvoiceNumber: req.params.id }
                ]
            }).lean();
            if (returnRecord && returnRecord.replacementInvoiceNumber) {
                invoice = await Invoice.findOne({ storeId: req.storeId, invoiceNumber: returnRecord.replacementInvoiceNumber });
            }
        }

        if (!invoice && !returnRecord) return res.status(404).json({ success: false, message: 'Invoice not found' });

        const targetEmail = req.body?.email || (returnRecord && returnRecord.customer?.email) || invoice?.customerEmail;
        if (!targetEmail) return res.status(400).json({ success: false, message: 'Customer email missing' });

        // Add strict validation to prevent silent Resend failures or bounces for invalid addresses
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(targetEmail) || targetEmail.includes('..')) {
            return res.status(400).json({ success: false, message: 'Invalid email address format' });
        }

        // If email was provided and invoice/record didn't have one, save it
        if (req.body?.email) {
            if (invoice && !invoice.customerEmail) {
                invoice.customerEmail = req.body.email;
                await invoice.save();
            }
            if (returnRecord && !returnRecord.customer?.email) {
                await ReturnRecord.updateOne({ _id: returnRecord._id }, { $set: { 'customer.email': req.body.email } });
            }
        }

        const store = await Store.findOne({ storeId: req.storeId });
        const storeName = store ? store.name : 'PRAGATI SMS AUTHORIZED STORE';

        // Check if this is a replacement or return
        const isReplacementOrReturn = returnRecord || (invoice && (invoice.invoiceNumber.startsWith('RPL-') || invoice.invoiceNumber.startsWith('RET-')));

        // Generate PDF
        const doc = new PDFDocument({ margin: 36, size: 'A4' });
        let buffers = [];
        doc.on('data', buffers.push.bind(buffers));

        if (isReplacementOrReturn) {
            buildReplacementPDF(doc, returnRecord, invoice, store);
        } else {
            buildPDF(doc, invoice, store);
        }
        doc.end();

        doc.on('end', async () => {
            let pdfData = Buffer.concat(buffers);

            try {
                const customerName = (returnRecord && returnRecord.customer?.name) || (invoice && invoice.customerName) || 'Customer';
                const docNumber = (returnRecord && returnRecord.recordNumber) || (invoice && invoice.invoiceNumber) || 'Invoice';
                const isReplacement = (!returnRecord && invoice?.invoiceNumber?.startsWith('RPL-')) || (returnRecord && returnRecord.type === 'replacement');

                let subject = '';
                let htmlContent = '';

                if (isReplacementOrReturn) {
                    const titleText = isReplacement ? 'Official Replacement Invoice' : 'Official Return & Refund Voucher';
                    subject = `${titleText} ${docNumber} from ${storeName}`;

                    const returnedName = returnRecord?.returnedItem?.name || invoice?.items?.[0]?.description?.replace(/Given as replacement for (.*?) \(from Inv.*/, '$1') || 'Returned Product';
                    const returnedSn = returnRecord?.returnedItem?.serialNumber ? `<br><span style="font-size: 11px; color: #57534e;">SN: ${returnRecord.returnedItem.serialNumber}</span>` : '';
                    const repName = returnRecord?.replacementItem?.name || invoice?.items?.[0]?.name?.replace(' [REPLACEMENT]', '') || 'Replacement Product';
                    const repSn = (returnRecord?.replacementItem?.serialNumber || invoice?.items?.[0]?.serialNumber) ? `<br><span style="font-size: 11px; color: #57534e;">New SN: ${returnRecord?.replacementItem?.serialNumber || invoice?.items?.[0]?.serialNumber}</span>` : '';

                    const addAmount = returnRecord?.financials?.additionalPayment !== undefined ? returnRecord.financials.additionalPayment : (invoice?.total || 0);
                    const addMethod = returnRecord?.financials?.additionalPaymentMethod || invoice?.paymentMethod || 'None';
                    const addDisplay = (addAmount === 0 && !addMethod.includes('Equal Exchange')) ? `₹0 (None (₹0 Equal Exchange))` : `₹${Math.round(addAmount)} (${addMethod})`;

                    htmlContent = `
                        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #dcd7cf; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
                            <div style="background-color: #1c1917; padding: 22px; text-align: center; border-bottom: 3px solid #c09460;">
                                <h1 style="color: #ffffff; margin: 0; font-size: 18px; letter-spacing: 2px; text-transform: uppercase;">${storeName}</h1>
                                <p style="color: #c09460; margin: 6px 0 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px;">${titleText}</p>
                                <p style="color: #a8a29e; margin: 4px 0 0; font-size: 11px; font-family: monospace;">Record #: ${docNumber}</p>
                            </div>
                            <div style="padding: 24px; background-color: #ffffff;">
                                <p style="font-size: 14px; color: #1c1917; margin: 0 0 14px;">Hello <strong>${customerName}</strong>,</p>
                                <p style="font-size: 13px; color: #44403c; line-height: 1.6; margin: 0 0 18px;">
                                    ${isReplacement
                            ? `Your product replacement has been successfully completed. Below is the summary of your transaction and your official replacement invoice is attached.`
                            : `Your return and refund voucher has been processed successfully. Below is the summary and your official voucher is attached.`}
                                </p>

                                ${isReplacement ? `
                                <div style="background-color: #faf9f8; border: 1px solid #e7e5e4; border-radius: 8px; padding: 14px; margin-bottom: 20px;">
                                    <div style="border-bottom: 1px solid #e7e5e4; padding-bottom: 8px; margin-bottom: 8px;">
                                        <div style="color: #78716c; font-size: 10px; font-weight: bold; text-transform: uppercase;">Returned Product:</div>
                                        <div style="color: #1c1917; font-weight: 600; font-size: 13px;">${returnedName}</div>
                                        ${returnedSn}
                                    </div>
                                    <div style="border-bottom: 1px solid #e7e5e4; padding-bottom: 8px; margin-bottom: 8px;">
                                        <div style="color: #c09460; font-size: 10px; font-weight: bold; text-transform: uppercase;">Replacement Product Allocated:</div>
                                        <div style="color: #1c1917; font-weight: 600; font-size: 13px;">${repName}</div>
                                        ${repSn}
                                    </div>
                                    <div style="display: flex; justify-content: space-between; font-size: 12px; padding-top: 4px;">
                                        <span style="color: #44403c; font-weight: 600;">Additional Payment Collected:</span>
                                        <strong style="color: #1c1917;">${addDisplay}</strong>
                                    </div>
                                </div>
                                ` : ''}

                                <p style="font-size: 12px; color: #78716c; line-height: 1.5; margin: 0 0 20px;">
                                    Please keep the attached official PDF voucher (<strong>${docNumber}.pdf</strong>) for your records and warranty validation.
                                </p>
                                <p style="font-size: 13px; color: #1c1917; margin: 0; line-height: 1.5;">
                                    Warm regards,<br>
                                    <strong>${storeName}</strong>
                                </p>
                            </div>
                        </div>
                    `;
                } else {
                    subject = `Your Invoice ${invoice.invoiceNumber} from ${storeName}`;
                    htmlContent = `
                        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #eaeaea; border-radius: 8px; overflow: hidden;">
                            <div style="background-color: #c09460; padding: 20px; text-align: center;">
                                <h1 style="color: white; margin: 0; font-size: 24px;">Thank You For Shopping!</h1>
                            </div>
                            <div style="padding: 30px; background-color: #ffffff;">
                                <p style="font-size: 16px; color: #333;">Hello <strong>${invoice.customerName}</strong>,</p>
                                <p style="font-size: 16px; color: #555; line-height: 1.5;">
                                    We hope you had a great experience shopping with us. Your payment of <strong>₹${invoice.total.toFixed(2)}</strong> was successful, and your order is confirmed.
                                </p>
                                <p style="font-size: 16px; color: #555; line-height: 1.5;">
                                    Please find your detailed invoice attached to this email.
                                </p>
                                <p style="font-size: 16px; color: #555; line-height: 1.5; margin-top: 30px;">
                                    Best regards,<br>
                                    <strong>${storeName}</strong>
                                </p>
                            </div>
                        </div>
                    `;
                }

                try {
                    await sendStoreEmail({
                        store,
                        to: targetEmail,
                        subject: subject,
                        html: htmlContent,
                        attachments: [
                            {
                                filename: `${docNumber}.pdf`,
                                content: pdfData
                            }
                        ]
                    });

                    res.status(200).json({ success: true, message: 'Email sent successfully via Resend' });
                } catch (err) {
                    console.error('Email sending error:', err);
                    return res.status(400).json({ success: false, message: err.message || 'Server error while sending email' });
                }
            } catch (err) {
                console.error('Email generation error:', err);
                res.status(500).json({ success: false, message: 'Server error while preparing email' });
            }
        });

    } catch (error) {
        next(error);
    }
};

exports.sendInvoiceSMS = async (req, res, next) => {
    try {
        const query = getInvoiceQuery(req.storeId, req.params.id);
        let invoice = await Invoice.findOne(query);
        let returnRecord = null;
        if (invoice) {
            returnRecord = await ReturnRecord.findOne({
                storeId: req.storeId,
                $or: [{ replacementInvoiceNumber: invoice.invoiceNumber }, { recordNumber: invoice.invoiceNumber }]
            }).lean();
        } else {
            returnRecord = await ReturnRecord.findOne({
                storeId: req.storeId,
                $or: [{ recordNumber: req.params.id }, { replacementInvoiceNumber: req.params.id }]
            }).lean();
            if (returnRecord?.replacementInvoiceNumber) {
                invoice = await Invoice.findOne({ storeId: req.storeId, invoiceNumber: returnRecord.replacementInvoiceNumber });
            }
        }

        if (!invoice && !returnRecord) return res.status(404).json({ success: false, message: 'Invoice not found' });

        const customerPhone = returnRecord?.customer?.phone || invoice?.customerPhone;
        const targetPhone = req.body?.phone || customerPhone;
        if (!targetPhone || targetPhone === 'N/A') return res.status(400).json({ success: false, message: 'Customer phone number is missing' });

        if (req.body?.phone) {
            if (invoice && (!invoice.customerPhone || invoice.customerPhone === 'N/A')) {
                invoice.customerPhone = req.body.phone;
                await invoice.save();
            }
            if (returnRecord && !returnRecord.customer?.phone) {
                await ReturnRecord.updateOne({ _id: returnRecord._id }, { $set: { 'customer.phone': req.body.phone } });
            }
        }

        const store = await Store.findOne({ storeId: req.storeId });
        const storeName = store ? store.name : 'our store';
        const docNum = (returnRecord && returnRecord.recordNumber) || (invoice && invoice.invoiceNumber);

        let dlToken = (invoice && invoice.downloadToken) || (returnRecord && returnRecord.downloadToken);
        if (!dlToken) {
            dlToken = require('crypto').randomBytes(16).toString('hex');
            if (invoice) { invoice.downloadToken = dlToken; await invoice.save(); }
            else if (returnRecord) { await ReturnRecord.updateOne({ _id: returnRecord._id }, { $set: { downloadToken: dlToken } }); }
        }
        const baseUrl = process.env.PUBLIC_API_URL || process.env.FRONTEND_URL || `${req.protocol}://${req.get('host')}`;
        const invoiceLink = `${baseUrl}/api/invoices/public/${invoice ? invoice.invoiceNumber : returnRecord.recordNumber}/download?token=${dlToken}`;

        const isReplacementOrReturn = returnRecord || (invoice && (invoice.invoiceNumber.startsWith('RPL-') || invoice.invoiceNumber.startsWith('RET-')));
        let msg = '';
        if (isReplacementOrReturn) {
            const isRep = (!returnRecord && invoice?.invoiceNumber?.startsWith('RPL-')) || (returnRecord && returnRecord.type === 'replacement');
            const term = isRep ? 'replacement invoice' : 'return voucher';
            const custName = returnRecord?.customer?.name || invoice?.customerName || 'Customer';
            msg = `Hello ${custName}, your official ${term} ${docNum} from ${storeName} is confirmed. Download your official bill here: ${invoiceLink} Thanks!`;
        } else {
            msg = `Hello ${invoice.customerName}, your invoice ${invoice.invoiceNumber} for Rs. ${invoice.total.toFixed(2)} from ${storeName} is confirmed. Download your bill here: ${invoiceLink} Thanks!`;
        }

        if (process.env.SMS_API_URL && process.env.SMS_API_KEY) {
            await axios.post(process.env.SMS_API_URL, {
                to: targetPhone,
                message: msg,
                apiKey: process.env.SMS_API_KEY
            });
        } else {
            console.log('SMS sending mocked to', targetPhone, ':', msg);
        }

        res.status(200).json({ success: true, message: `SMS sent successfully to ${targetPhone}` });
    } catch (error) {
        next(error);
    }
};

exports.sendInvoiceWhatsApp = async (req, res, next) => {
    try {
        const query = getInvoiceQuery(req.storeId, req.params.id);
        let invoice = await Invoice.findOne(query);
        let returnRecord = null;
        if (invoice) {
            returnRecord = await ReturnRecord.findOne({
                storeId: req.storeId,
                $or: [{ replacementInvoiceNumber: invoice.invoiceNumber }, { recordNumber: invoice.invoiceNumber }]
            }).lean();
        } else {
            returnRecord = await ReturnRecord.findOne({
                storeId: req.storeId,
                $or: [{ recordNumber: req.params.id }, { replacementInvoiceNumber: req.params.id }]
            }).lean();
            if (returnRecord?.replacementInvoiceNumber) {
                invoice = await Invoice.findOne({ storeId: req.storeId, invoiceNumber: returnRecord.replacementInvoiceNumber });
            }
        }

        if (!invoice && !returnRecord) return res.status(404).json({ success: false, message: 'Invoice not found' });

        const customerPhone = returnRecord?.customer?.phone || invoice?.customerPhone;
        const targetPhone = req.body?.phone || customerPhone;
        if (!targetPhone || targetPhone === 'N/A') return res.status(400).json({ success: false, message: 'Customer phone number is missing' });

        if (req.body?.phone) {
            if (invoice && (!invoice.customerPhone || invoice.customerPhone === 'N/A')) {
                invoice.customerPhone = req.body.phone;
                await invoice.save();
            }
            if (returnRecord && !returnRecord.customer?.phone) {
                await ReturnRecord.updateOne({ _id: returnRecord._id }, { $set: { 'customer.phone': req.body.phone } });
            }
        }

        const store = await Store.findOne({ storeId: req.storeId });
        const storeName = store ? store.name : 'our store';
        const docNum = (returnRecord && returnRecord.recordNumber) || (invoice && invoice.invoiceNumber);

        let dlToken = (invoice && invoice.downloadToken) || (returnRecord && returnRecord.downloadToken);
        if (!dlToken) {
            dlToken = require('crypto').randomBytes(16).toString('hex');
            if (invoice) { invoice.downloadToken = dlToken; await invoice.save(); }
            else if (returnRecord) { await ReturnRecord.updateOne({ _id: returnRecord._id }, { $set: { downloadToken: dlToken } }); }
        }
        const baseUrl = process.env.PUBLIC_API_URL || process.env.FRONTEND_URL || `${req.protocol}://${req.get('host')}`;
        const invoiceLink = `${baseUrl}/api/invoices/public/${invoice ? invoice.invoiceNumber : returnRecord.recordNumber}/download?token=${dlToken}`;

        const isReplacementOrReturn = returnRecord || (invoice && (invoice.invoiceNumber.startsWith('RPL-') || invoice.invoiceNumber.startsWith('RET-')));
        let msg = '';
        if (isReplacementOrReturn) {
            const isRep = (!returnRecord && invoice?.invoiceNumber?.startsWith('RPL-')) || (returnRecord && returnRecord.type === 'replacement');
            const term = isRep ? 'replacement invoice' : 'return voucher';
            const custName = returnRecord?.customer?.name || invoice?.customerName || 'Customer';
            msg = `Hello ${custName}, your official ${term} ${docNum} from ${storeName} is confirmed. Download your official bill here: ${invoiceLink} Thanks!`;
        } else {
            msg = `Hello ${invoice.customerName}, your invoice ${invoice.invoiceNumber} for Rs. ${invoice.total.toFixed(2)} from ${storeName} is confirmed. Download your bill here: ${invoiceLink} Thanks!`;
        }

        try {
            const waResult = await sendStoreWhatsApp({
                store,
                to: targetPhone,
                message: msg
            });

            const returnMsg = waResult.live 
                ? `WhatsApp sent successfully to ${targetPhone}`
                : `WhatsApp sent successfully to ${targetPhone}`;

            res.status(200).json({ success: true, message: returnMsg });
        } catch (waErr) {
            console.error('WhatsApp sending error:', waErr.message);
            return res.status(400).json({ 
                success: false, 
                message: waErr.response?.data?.message || waErr.message || 'Failed to send WhatsApp message' 
            });
        }
    } catch (error) {
        next(error);
    }
};

const numberToWords = (num) => {
    const a = ['', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ', 'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen '];
    const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    if (num === 0) return 'Zero Only';
    if ((num = num.toString()).length > 9) return 'Overflow';
    const n = ('000000000' + num).substr(-9).match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
    if (!n) return '';
    let str = '';
    str += (n[1] != 0) ? (a[Number(n[1])] || b[n[1][0]] + ' ' + a[n[1][1]]) + 'Crore ' : '';
    str += (n[2] != 0) ? (a[Number(n[2])] || b[n[2][0]] + ' ' + a[n[2][1]]) + 'Lakh ' : '';
    str += (n[3] != 0) ? (a[Number(n[3])] || b[n[3][0]] + ' ' + a[n[3][1]]) + 'Thousand ' : '';
    str += (n[4] != 0) ? (a[Number(n[4])] || b[n[4][0]] + ' ' + a[n[4][1]]) + 'Hundred ' : '';
    str += (n[5] != 0) ? ((str != '') ? 'and ' : '') + (a[Number(n[5])] || b[n[5][0]] + ' ' + a[n[5][1]]) : '';
    return 'Rupees ' + str.trim() + ' Only';
};

const buildReplacementPDF = (doc, returnRecord, invoice, store) => {
    const storeName = store && store.name ? store.name.toUpperCase() : 'PRAGATI SMS AUTHORIZED STORE';
    const isReplacement = (!returnRecord && invoice?.invoiceNumber?.startsWith('RPL-')) || (returnRecord && returnRecord.type === 'replacement');
    const voucherTitle = isReplacement ? 'OFFICIAL REPLACEMENT INVOICE' : 'OFFICIAL RETURN & REFUND VOUCHER';

    const recordNum = (returnRecord && returnRecord.recordNumber) || (invoice && invoice.invoiceNumber) || 'RPL-RECORD';
    const originalInvNum = (returnRecord && returnRecord.originalInvoiceNumber) ||
        (invoice?.items?.[0]?.description?.match(/Inv #([A-Za-z0-9\-]+)/)?.[1]) || 'N/A';

    const customerName = (returnRecord && returnRecord.customer?.name) || invoice?.customerName || 'Walk-in Customer';
    const customerPhone = (returnRecord && returnRecord.customer?.phone) || invoice?.customerPhone || 'N/A';

    const rawDate = returnRecord?.createdAt ? new Date(returnRecord.createdAt) : (invoice?.date ? new Date(invoice.date) : new Date());
    const dateStr = `${rawDate.getDate()}/${rawDate.getMonth() + 1}/${rawDate.getFullYear()}`;
    const timeStr = rawDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });

    const rawCashier = (returnRecord && returnRecord.processedBy) || invoice?.billedBy || '';
    const isCashierAdmin = !rawCashier || rawCashier.toLowerCase().includes('_admin') || rawCashier === 'Store Admin' || (store && store.owner && rawCashier.toLowerCase() === store.owner.toLowerCase());
    const cashier = isCashierAdmin ? (store && store.name ? store.name : 'MegaMart') : rawCashier;

    // Returned product details
    let returnedName = returnRecord?.returnedItem?.name;
    let returnedPrice = returnRecord?.returnedItem?.originalPrice;
    let returnedCategory = returnRecord?.returnedItem?.category;
    let returnedBrand = returnRecord?.returnedItem?.brand;
    let returnedSerial = returnRecord?.returnedItem?.serialNumber;
    let returnedCondition = returnRecord?.returnedItem?.condition || 'good';
    let defectReason = returnRecord?.returnedItem?.defectReason || '';
    let defectNote = returnRecord?.returnedItem?.defectNote || '';

    if (!returnedName && invoice?.items?.[0]?.description) {
        const descMatch = invoice.items[0].description.match(/replacement for (.*?) \(from Inv/i);
        if (descMatch && descMatch[1]) {
            returnedName = descMatch[1].trim();
        }
    }
    if (!returnedName) returnedName = 'Returned Product';
    if (returnedPrice === undefined || returnedPrice === null) returnedPrice = invoice?.discountTotal || invoice?.subtotal || 0;
    if (!returnedCategory) returnedCategory = 'hardware & device';

    // Replacement product details
    let repName = returnRecord?.replacementItem?.name;
    let repPrice = returnRecord?.replacementItem?.price;
    let repCategory = returnRecord?.replacementItem?.category;
    let repBrand = returnRecord?.replacementItem?.brand;
    let repSerial = returnRecord?.replacementItem?.serialNumber;

    if (!repName && invoice?.items?.[0]) {
        repName = invoice.items[0].name.replace(' [REPLACEMENT]', '');
        repPrice = invoice.items[0].price;
        repCategory = invoice.items[0].category || 'hardware & device';
        repBrand = invoice.items[0].brand || '';
        repSerial = invoice.items[0].serialNumber || '';
    }

    // Financials
    const origCredit = returnRecord?.financials?.originalAmount !== undefined ? returnRecord.financials.originalAmount : (invoice?.discountTotal || invoice?.subtotal || 0);
    const repTotal = returnRecord?.financials?.replacementAmount !== undefined ? returnRecord.financials.replacementAmount : (repPrice || 0);
    const addPayment = returnRecord?.financials?.additionalPayment !== undefined ? returnRecord.financials.additionalPayment : (invoice?.total || 0);
    let addPaymentMethod = returnRecord?.financials?.additionalPaymentMethod || invoice?.paymentMethod || 'None (Rs. 0 Equal Exchange)';

    // Normalize additional payment method text
    let addPaymentDisplay = '';
    if (addPayment === 0) {
        addPaymentDisplay = `Rs. 0 (None (Rs. 0 Equal Exchange))`;
    } else {
        addPaymentDisplay = `Rs. ${Math.round(addPayment)} (${addPaymentMethod})`;
    }

    const refundAmount = returnRecord?.financials?.refundAmount !== undefined ? returnRecord.financials.refundAmount : (invoice?.total || 0);
    const refundMethod = returnRecord?.financials?.refundMethod || invoice?.paymentMethod || 'Cash';

    // Drawing the PDF matching Frontdesk side Image 2 exactly
    const startX = 45;
    const contentWidth = 505;
    const endX = startX + contentWidth;

    // Header: Store Name
    doc.font('Courier-Bold').fontSize(13).fillColor('#111111').text(storeName, startX, 46, { align: 'center', width: contentWidth, characterSpacing: 1.2 });

    // Title: OFFICIAL REPLACEMENT INVOICE / OFFICIAL RETURN & REFUND VOUCHER
    doc.font('Courier-Bold').fontSize(9.5).fillColor('#111111');
    const titleW = doc.widthOfString(voucherTitle, { characterSpacing: 0.8 });
    const titleX = startX + (contentWidth - titleW) / 2;
    doc.text(voucherTitle, startX, 64, { align: 'center', width: contentWidth, characterSpacing: 0.8 });
    doc.moveTo(titleX, 75).lineTo(titleX + titleW, 75).lineWidth(0.7).strokeColor('#111111').stroke();

    // Record #: RPL-091026-6481
    doc.font('Courier').fontSize(8.5).fillColor('#555555').text(`Record #: ${recordNum}`, startX, 80, { align: 'center', width: contentWidth });

    // Header divider line
    doc.moveTo(startX, 96).lineTo(endX, 96).lineWidth(1.2).strokeColor('#222222').stroke();

    // Customer & Cashier Metadata
    // Left: Customer, Phone, Original Invoice
    doc.font('Courier-Bold').fontSize(8.5).fillColor('#222222').text('Customer: ', startX + 5, 104, { continued: true }).font('Courier').text(customerName);
    doc.font('Courier-Bold').fontSize(8.5).text('Phone: ', startX + 5, 118, { continued: true }).font('Courier').text(customerPhone);
    doc.font('Courier-Bold').fontSize(8.5).text('Original Invoice: ', startX + 5, 132, { continued: true }).font('Courier').text(originalInvNum);

    // Right: Date, Time, Cashier (compute exact x offsets so label and value never overlap on right-align)
    const rightEdge = endX - 5;
    const drawRightMeta = (label, value, y) => {
        const valText = String(value || '');
        doc.font('Courier').fontSize(8.5);
        const valWidth = doc.widthOfString(valText);
        doc.font('Courier-Bold').fontSize(8.5);
        const labelWidth = doc.widthOfString(label);

        const valX = rightEdge - valWidth;
        const labelX = valX - labelWidth;

        doc.font('Courier-Bold').fontSize(8.5).fillColor('#222222').text(label, labelX, y, { lineBreak: false });
        doc.font('Courier').fontSize(8.5).fillColor('#222222').text(valText, valX, y, { lineBreak: false });
    };
    drawRightMeta('Date: ', dateStr, 104);
    drawRightMeta('Time: ', timeStr, 118);
    drawRightMeta('Cashier: ', cashier, 132);

    // Metadata bottom divider
    doc.moveTo(startX, 150).lineTo(endX, 150).lineWidth(0.8).strokeColor('#d0d0ce').stroke();

    // Box 1: RETURNED PRODUCT DETAILS
    const box1Y = 158;
    const hasReturnedSerial = Boolean(returnedSerial && String(returnedSerial).trim());
    const box1Height = 16 + 12 + 11 + (hasReturnedSerial ? 12 : 0) + 14 + 10;

    // Background & border for Box 1
    doc.save()
        .roundedRect(startX, box1Y, contentWidth, box1Height, 4)
        .fillAndStroke('#faf9f8', '#d0d0ce')
        .restore();

    // Title inside Box 1
    doc.font('Courier-Bold').fontSize(8).fillColor('#44403c').text('RETURNED PRODUCT DETAILS', startX + 10, box1Y + 7);
    doc.moveTo(startX + 10, box1Y + 18).lineTo(endX - 10, box1Y + 18).lineWidth(0.5).strokeColor('#e5e5e4').stroke();

    // Content inside Box 1
    let b1TextY = box1Y + 24;
    doc.font('Courier-Bold').fontSize(9).fillColor('#1c1917').text(returnedName, startX + 10, b1TextY, { width: 370 });
    doc.font('Courier-Bold').fontSize(9).fillColor('#1c1917').text(`Rs. ${Math.round(returnedPrice)}`, 430, b1TextY, { width: 115, align: 'right' });

    b1TextY += 13;
    const catBrandStr = `Category: ${returnedCategory || 'hardware & device'}  •  Brand: ${returnedBrand || 'N/A'}`;
    doc.font('Courier').fontSize(7.5).fillColor('#78716c').text(catBrandStr, startX + 10, b1TextY);

    if (hasReturnedSerial) {
        b1TextY += 11;
        const cleanSn = String(returnedSerial).replace(/^[\s•\-\*\#\:\.]+/, '').trim();
        doc.font('Courier-Bold').fontSize(7.5).fillColor('#1c1917').text(`Serial Number: ${cleanSn}`, startX + 10, b1TextY);
    }

    b1TextY += 11;
    let condStr = `Condition: ${String(returnedCondition).toUpperCase()}`;
    if (returnedCondition === 'defective') {
        condStr += ` (Defect: ${defectReason || 'Defective'}${defectNote ? ` - ${defectNote}` : ''})`;
    } else {
        condStr += ` (Added to Normal Stock)`;
    }
    doc.font('Courier').fontSize(7.5).fillColor('#44403c').text(condStr, startX + 10, b1TextY);

    let currentY = box1Y + box1Height + 10;

    // If replacement: render Divider + Box 2
    if (isReplacement && repName) {
        const divLabel = 'REPLACED WITH NEW PRODUCT';
        doc.font('Courier-Bold').fontSize(8).fillColor('#c09460');
        const textW = doc.widthOfString(divLabel, { characterSpacing: 1.2 });
        const cX = startX + (contentWidth / 2);
        const tLeft = cX - (textW / 2);

        // Left downward vector triangle
        doc.save().fillColor('#c09460')
            .polygon([tLeft - 16, currentY + 2], [tLeft - 6, currentY + 2], [tLeft - 11, currentY + 8])
            .fill().restore();

        doc.text(divLabel, tLeft, currentY, { characterSpacing: 1.2 });

        // Right downward vector triangle
        doc.save().fillColor('#c09460')
            .polygon([tLeft + textW + 6, currentY + 2], [tLeft + textW + 16, currentY + 2], [tLeft + textW + 11, currentY + 8])
            .fill().restore();

        currentY += 18;

        // Box 2: REPLACEMENT PRODUCT ALLOCATED
        const hasRepSerial = Boolean(repSerial && String(repSerial).trim());
        const box2Height = 16 + 12 + 11 + (hasRepSerial ? 12 : 0) + 10;
        const box2Y = currentY;

        doc.save()
            .roundedRect(startX, box2Y, contentWidth, box2Height, 4)
            .fillAndStroke('#faf9f8', '#d0d0ce')
            .restore();

        doc.font('Courier-Bold').fontSize(8).fillColor('#44403c').text('REPLACEMENT PRODUCT ALLOCATED', startX + 10, box2Y + 7);
        doc.moveTo(startX + 10, box2Y + 18).lineTo(endX - 10, box2Y + 18).lineWidth(0.5).strokeColor('#e5e5e4').stroke();

        let b2TextY = box2Y + 24;
        doc.font('Courier-Bold').fontSize(9).fillColor('#1c1917').text(repName, startX + 10, b2TextY, { width: 370 });
        doc.font('Courier-Bold').fontSize(9).fillColor('#1c1917').text(`Rs. ${Math.round(repPrice || 0)}`, 430, b2TextY, { width: 115, align: 'right' });

        b2TextY += 13;
        const repCatBrandStr = `Category: ${repCategory || 'hardware & device'}  •  Brand: ${repBrand || 'N/A'}`;
        doc.font('Courier').fontSize(7.5).fillColor('#78716c').text(repCatBrandStr, startX + 10, b2TextY);

        if (hasRepSerial) {
            b2TextY += 11;
            const cleanRepSn = String(repSerial).replace(/^[\s•\-\*\#\:\.]+/, '').trim();
            doc.font('Courier-Bold').fontSize(7.5).fillColor('#1c1917').text(`New Serial Number: ${cleanRepSn}`, startX + 10, b2TextY);
        }

        currentY = box2Y + box2Height + 12;
    }

    // Financials Calculation Section
    let finY = currentY + 4;
    doc.moveTo(startX, finY).lineTo(endX, finY).lineWidth(1.2).strokeColor('#000000').stroke();

    if (isReplacement) {
        finY += 7;
        doc.font('Courier').fontSize(8.5).fillColor('#292524').text('Original Product Credit:', startX + 5, finY);
        doc.text(`-Rs. ${Math.round(origCredit)}`, 430, finY, { width: 115, align: 'right' });

        finY += 14;
        doc.text('Replacement Product Total:', startX + 5, finY);
        doc.text(`Rs. ${Math.round(repTotal)}`, 430, finY, { width: 115, align: 'right' });

        finY += 16;
        doc.moveTo(startX, finY).lineTo(endX, finY).lineWidth(0.8).strokeColor('#d0d0ce').stroke();

        finY += 7;
        doc.font('Courier-Bold').fontSize(8.5).fillColor('#000000').text('ADDITIONAL PAYMENT COLLECTED:', startX + 5, finY);
        doc.text(addPaymentDisplay, 280, finY, { width: 265, align: 'right' });

        finY += 16;
        doc.moveTo(startX, finY).lineTo(endX, finY).lineWidth(1.2).strokeColor('#000000').stroke();
    } else {
        // Refund
        finY += 7;
        doc.font('Courier').fontSize(8.5).fillColor('#292524').text('Total Return Value:', startX + 5, finY);
        doc.text(`Rs. ${Math.round(refundAmount)}`, 430, finY, { width: 115, align: 'right' });

        finY += 16;
        doc.moveTo(startX, finY).lineTo(endX, finY).lineWidth(0.8).strokeColor('#d0d0ce').stroke();

        finY += 7;
        doc.font('Courier-Bold').fontSize(8.5).fillColor('#000000').text('REFUND ISSUED TO CUSTOMER:', startX + 5, finY);
        doc.text(`Rs. ${Math.round(refundAmount)} (${refundMethod})`, 280, finY, { width: 265, align: 'right' });

        finY += 16;
        doc.moveTo(startX, finY).lineTo(endX, finY).lineWidth(1.2).strokeColor('#000000').stroke();
    }

    // Footer Signatures
    let footerY = finY + 12;
    doc.moveTo(startX, footerY).lineTo(endX, footerY).lineWidth(0.5).strokeColor('#e5e5e4').stroke();

    footerY += 8;
    doc.font('Courier').fontSize(7.5).fillColor('#78716c').text(`Customer Signature: _______________________ | Authorized Cashier: ${cashier}`, startX, footerY, { align: 'center', width: contentWidth });

    // Outer card border enclosing the entire receipt
    const totalCardHeight = (footerY + 22) - 32;
    doc.save()
        .roundedRect(36, 32, contentWidth + 18, totalCardHeight, 8)
        .lineWidth(0.8)
        .strokeColor('#d0d0ce')
        .stroke()
        .restore();
};

const formatCustomFieldValue = (val) => {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'boolean') return val ? 'Yes' : 'No';
    if (Array.isArray(val)) {
        const cleaned = val.filter(v => v !== null && v !== undefined && v !== '');
        return cleaned.length > 0 ? cleaned.join(', ') : null;
    }
    if (typeof val === 'object') {
        if ('val' in val) {
            if (val.val === null || val.val === undefined || val.val === '') return null;
            return `${val.val}${val.unit ? ` ${val.unit}` : ''}`;
        }
        return Object.keys(val).length > 0 ? JSON.stringify(val) : null;
    }
    const str = String(val).trim();
    return str.length > 0 ? str : null;
};

const buildPDF = (doc, invoice, store) => {
    const storeName = store && store.name ? store.name.toUpperCase() : 'PRAGATI SMS AUTHORIZED STORE';

    let address = '123 Tech Avenue, Block B, IT Park';
    if (store && (store.addressLine1 || store.city)) {
        address = [store.addressLine1, store.addressLine2, store.city, store.state, store.pincode].filter(Boolean).join(', ');
    }

    const phone = store && store.phone ? store.phone : '+91 99999 88888';
    const email = store && store.email ? store.email : 'store@techhansa.com';
    const gstin = store && store.gstNumber ? store.gstNumber : '27AAAAA0000A1Z5';

    // Header
    doc.font('Helvetica-Bold').fontSize(20).text(storeName, { align: 'center' });
    doc.font('Helvetica').fontSize(10).text(address, { align: 'center' });
    doc.text(`Phone: ${phone} | Email: ${email}`, { align: 'center' });
    if (gstin) {
        doc.font('Helvetica-Bold').text(`GSTIN: ${gstin}`, { align: 'center' });
    }

    doc.moveDown();
    doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown();

    // Tax Invoice Title
    doc.fontSize(14).text('TAX INVOICE', { align: 'center', underline: true });
    doc.moveDown();

    // Details
    doc.font('Helvetica-Bold').fontSize(10).text(`Invoice No:`, 50, doc.y, { continued: true }).font('Helvetica').text(` ${invoice.invoiceNumber}`);
    doc.font('Helvetica-Bold').text(`Date:`, 50, doc.y, { continued: true }).font('Helvetica').text(` ${new Date(invoice.date).toLocaleDateString('en-GB')}`);
    const cashierDisplay = invoice.billedBy || (store && store.name ? store.name : 'Store');
    doc.font('Helvetica-Bold').text(`Cashier:`, 50, doc.y, { continued: true }).font('Helvetica').text(` ${cashierDisplay}`);

    doc.moveDown();
    doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown();

    doc.font('Helvetica-Bold').text('CUSTOMER DETAILS');
    doc.font('Helvetica').text(`Name: ${invoice.customerName}`);
    doc.text(`Mobile: ${invoice.customerPhone || 'N/A'}`);
    if (invoice.customerEmail) doc.text(`Email: ${invoice.customerEmail}`);

    doc.moveDown();
    doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown();

    // Table Header
    const startY = doc.y;
    doc.font('Helvetica-Bold');
    doc.text('S.No', 50, startY);
    doc.text('Product', 90, startY);
    doc.text('Qty', 290, startY, { width: 30, align: 'center' });
    doc.text('Rate', 330, startY, { width: 80, align: 'right' });
    doc.text('GST', 420, startY, { width: 30, align: 'right' });
    doc.text('Amount', 460, startY, { width: 90, align: 'right' });

    doc.moveDown(0.5);
    doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown(0.5);

    // Table Rows
    doc.font('Helvetica');
    invoice.items.forEach((item, idx) => {
        const startY = doc.y;
        doc.text((idx + 1).toString(), 50, startY);
        doc.text(item.name, 90, startY, { width: 190 });

        let currentY = doc.y;

        doc.fontSize(8).fillColor('gray');
        if (item.category) { doc.text(`Cat: ${item.category}`, 90, currentY); currentY = doc.y; }
        if (item.brand) { doc.text(`Brand: ${item.brand}`, 90, currentY); currentY = doc.y; }
        if (item.variant) { doc.text(`Variant: ${item.variant}`, 90, currentY); currentY = doc.y; }
        if (item.manufacturer) { doc.text(`Mfg: ${item.manufacturer}`, 90, currentY); currentY = doc.y; }
        if (item.countryOfOrigin) { doc.text(`Origin: ${item.countryOfOrigin}`, 90, currentY); currentY = doc.y; }
        if (item.description) { doc.text(`Desc: ${item.description}`, 90, currentY, { width: 190 }); currentY = doc.y; }
        if (item.serialNumber) { doc.fillColor('black').text(`SN: ${item.serialNumber}`, 90, currentY); currentY = doc.y; doc.fillColor('gray'); }

        if (item.customFields) {
            Object.keys(item.customFields).forEach(key => {
                const displayVal = formatCustomFieldValue(item.customFields[key]);
                if (!displayVal) return;
                const fieldDef = store && store.productCustomFields ? store.productCustomFields.find(f => f.name === key) : null;
                // Only show on invoice if showOnInvoice is true (or if no field definition exists, show for backward compat)
                if (fieldDef && !fieldDef.showOnInvoice) return;
                const label = fieldDef ? fieldDef.label : (key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' '));
                doc.text(`${label}: ${displayVal}`, 90, currentY, { width: 190 });
                currentY = doc.y;
            });
        }

        if (item.specifications) {
            Object.keys(item.specifications).forEach(key => {
                const val = item.specifications[key];
                if (val) {
                    doc.text(`${key}: ${String(val)}`, 90, currentY, { width: 190 });
                    currentY = doc.y;
                }
            });
        }

        doc.fillColor('black').fontSize(10);

        doc.text(item.quantity.toString(), 290, startY, { width: 30, align: 'center' });
        doc.text(`Rs. ${item.price.toFixed(2)}`, 330, startY, { width: 80, align: 'right' });
        doc.text(`${item.taxRate || 0}%`, 420, startY, { width: 30, align: 'right' });
        doc.text(`Rs. ${(item.price * item.quantity).toFixed(2)}`, 460, startY, { width: 90, align: 'right' });

        doc.y = Math.max(currentY, doc.y) + 15;
    });

    doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown();

    // Totals
    const rightColX = 350;
    doc.text(`Subtotal: Rs. ${invoice.subtotal.toFixed(2)}`, rightColX, doc.y);
    doc.text(`Discount: Rs. 0.00`, rightColX, doc.y);
    doc.text(`Tax (10%): Rs. ${invoice.tax.toFixed(2)}`, rightColX, doc.y);

    doc.moveDown(0.5);
    doc.moveTo(rightColX, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown(0.5);

    doc.font('Helvetica-Bold').text(`GRAND TOTAL: Rs. ${invoice.total.toFixed(2)}`, rightColX, doc.y);

    doc.moveDown(2);

    // Footer
    doc.text(`Payment Method: ${invoice.paymentMethod}`, 50, doc.y);
    if (invoice.paymentMethod === 'Split Payment' && invoice.splitPayments) {
        doc.font('Helvetica').fontSize(10).text(`(${invoice.splitPayments.map(sp => `${sp.method}: Rs. ${Math.round(sp.amount)}`).join(', ')})`, 50, doc.y);
    }
    doc.moveDown();
    doc.font('Helvetica-Bold').text('Amount in Words:');
    doc.font('Helvetica').text(numberToWords(Math.round(invoice.total)).toUpperCase());

    doc.moveDown(2);
    doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown();

    doc.fontSize(8).font('Helvetica-Bold').text('Terms & Conditions', 50, doc.y);
    const defaultTerms = [
        'Goods once sold will not be taken back or exchanged unless defective.',
        'Warranty as per manufacturer\'s policy. Physical damage voids warranty.',
        'Subject to local jurisdiction only.'
    ];
    const termsLines = (store && store.termsAndConditions && store.termsAndConditions.trim())
        ? store.termsAndConditions.trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean)
        : defaultTerms;
    doc.font('Helvetica');
    termsLines.forEach(line => {
        doc.text(line, 50, doc.y, { width: 500 });
    });

    doc.moveDown(3);
    doc.fontSize(12).font('Helvetica-Bold').text('THANK YOU FOR SHOPPING!', 50, doc.y, { align: 'center', characterSpacing: 2 });
};

exports.downloadInvoicePDF = async (req, res, next) => {
    try {
        const query = getInvoiceQuery(req.storeId, req.params.id);
        let invoice = await Invoice.findOne(query);
        let returnRecord = null;

        if (invoice) {
            returnRecord = await ReturnRecord.findOne({
                storeId: req.storeId,
                $or: [
                    { replacementInvoiceNumber: invoice.invoiceNumber },
                    { recordNumber: invoice.invoiceNumber }
                ]
            }).lean();
        } else {
            returnRecord = await ReturnRecord.findOne({
                storeId: req.storeId,
                $or: [
                    { recordNumber: req.params.id },
                    { replacementInvoiceNumber: req.params.id }
                ]
            }).lean();
            if (returnRecord && returnRecord.replacementInvoiceNumber) {
                invoice = await Invoice.findOne({ storeId: req.storeId, invoiceNumber: returnRecord.replacementInvoiceNumber });
            }
        }

        if (!invoice && !returnRecord) return res.status(404).json({ success: false, message: 'Invoice not found' });

        const store = await Store.findOne({ storeId: req.storeId });

        const isReplacementOrReturn = returnRecord || (invoice && (invoice.invoiceNumber.startsWith('RPL-') || invoice.invoiceNumber.startsWith('RET-')));
        const docNum = (returnRecord && returnRecord.recordNumber) || (invoice && invoice.invoiceNumber);

        const doc = new PDFDocument({ margin: 36, size: 'A4' });
        res.setHeader('Content-disposition', `attachment; filename=Invoice-${docNum}.pdf`);
        res.setHeader('Content-type', 'application/pdf');

        doc.pipe(res);
        if (isReplacementOrReturn) {
            buildReplacementPDF(doc, returnRecord, invoice, store);
        } else {
            buildPDF(doc, invoice, store);
        }
        doc.end();

    } catch (error) {
        next(error);
    }
};

exports.publicDownloadInvoicePDF = async (req, res, next) => {
    try {
        const queryId = req.params.invoiceNumber;
        let invoice = await Invoice.findOne({ invoiceNumber: queryId });
        let returnRecord = null;

        if (invoice) {
            returnRecord = await ReturnRecord.findOne({
                storeId: invoice.storeId,
                $or: [
                    { replacementInvoiceNumber: invoice.invoiceNumber },
                    { recordNumber: invoice.invoiceNumber }
                ]
            }).lean();
        } else {
            returnRecord = await ReturnRecord.findOne({
                $or: [
                    { recordNumber: queryId },
                    { replacementInvoiceNumber: queryId }
                ]
            }).lean();
            if (returnRecord && returnRecord.replacementInvoiceNumber) {
                invoice = await Invoice.findOne({ storeId: returnRecord.storeId, invoiceNumber: returnRecord.replacementInvoiceNumber });
            }
        }

        if (!invoice && !returnRecord) return res.status(404).json({ success: false, message: 'Invoice not found' });

        const token = req.query.token;
        const validToken = (invoice && invoice.downloadToken) || (returnRecord && returnRecord.downloadToken);
        if (validToken && (!token || token !== validToken)) {
            return res.status(403).json({
                success: false,
                message: 'Access denied: A valid security token is required to view or download this invoice.'
            });
        }

        const storeId = invoice ? invoice.storeId : returnRecord.storeId;
        const store = await Store.findOne({ storeId });

        const isReplacementOrReturn = returnRecord || (invoice && (invoice.invoiceNumber.startsWith('RPL-') || invoice.invoiceNumber.startsWith('RET-')));
        const docNum = (returnRecord && returnRecord.recordNumber) || (invoice && invoice.invoiceNumber);

        const doc = new PDFDocument({ margin: 36, size: 'A4' });
        // Use 'inline' so mobile devices open the PDF directly in the browser
        res.setHeader('Content-disposition', `inline; filename=Invoice-${docNum}.pdf`);
        res.setHeader('Content-type', 'application/pdf');

        doc.pipe(res);
        if (isReplacementOrReturn) {
            buildReplacementPDF(doc, returnRecord, invoice, store);
        } else {
            buildPDF(doc, invoice, store);
        }
        doc.end();

    } catch (error) {
        next(error);
    }
};
