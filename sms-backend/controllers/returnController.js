const ReturnRecord = require('../models/ReturnRecord');
const Invoice = require('../models/Invoice');
const Item = require('../models/Item');
const InventoryUnit = require('../models/InventoryUnit');
const Transaction = require('../models/Transaction');
const StoreAudit = require('../models/StoreAudit');
const Customer = require('../models/Customer');
const { createStoreNotification } = require('../services/notificationService');

// Serial matching helpers to handle bullets, prefixes, dashes, and whitespace
const normalizeSerial = (str) => {
    if (!str) return '';
    return str
        .toString()
        .trim()
        .toLowerCase()
        .replace(/^[\s•\-\*\#\:\.]+/, '')
        .replace(/[\s\t]+/g, ' ')
        .trim();
};

const getCoreAlphanumeric = (str) => {
    return normalizeSerial(str)
        .replace(/^(sn|s\/n|serial|mac)[-:\s]*/i, '')
        .replace(/[^a-z0-9]/g, '');
};

const isSerialMatching = (stored, input) => {
    const normStored = normalizeSerial(stored);
    const normInput = normalizeSerial(input);
    if (normStored && normInput && normStored === normInput) return true;

    const coreStored = getCoreAlphanumeric(stored);
    const coreInput = getCoreAlphanumeric(input);
    if (coreStored && coreInput && coreStored === coreInput) return true;

    return false;
};

// Helper to augment invoices and their items with existing return/replacement history and limitation status
const augmentInvoicesWithReturnHistory = async (invoices, storeId) => {
    if (!invoices || invoices.length === 0) return invoices;

    const invoiceNumbers = invoices.map(i => i.invoiceNumber);
    const returnRecords = await ReturnRecord.find({
        storeId,
        originalInvoiceNumber: { $in: invoiceNumbers },
        status: { $ne: 'cancelled' }
    }).sort({ createdAt: -1 }).lean();

    const returnsByInvoice = {};
    for (const ret of returnRecords) {
        if (!returnsByInvoice[ret.originalInvoiceNumber]) {
            returnsByInvoice[ret.originalInvoiceNumber] = [];
        }
        returnsByInvoice[ret.originalInvoiceNumber].push(ret);
    }

    for (const inv of invoices) {
        const invReturns = returnsByInvoice[inv.invoiceNumber] || [];
        inv.returnRecords = invReturns;
        inv.hasReturns = invReturns.length > 0;

        let allItemsFullyReturned = (inv.items && inv.items.length > 0);

        for (const it of (inv.items || [])) {
            const matchingReturns = invReturns.filter(ret => {
                const retItemId = (ret.returnedItem?.itemId || '').toString();
                const itId = (it.id || it._id || '').toString();
                const isIdMatch = retItemId && itId && retItemId === itId;
                const isNameMatch = ret.returnedItem?.name && it.name && ret.returnedItem.name.trim().toLowerCase() === it.name.trim().toLowerCase();
                return isIdMatch || isNameMatch;
            });

            const totalReturnedQty = matchingReturns.reduce((sum, r) => sum + (parseInt(r.returnedItem?.quantity || 1, 10)), 0);
            const billedQty = parseInt(it.quantity || 1, 10);
            const isFullyReturned = totalReturnedQty >= billedQty;
            const remainingQty = Math.max(0, billedQty - totalReturnedQty);

            if (!isFullyReturned) {
                allItemsFullyReturned = false;
            }

            const returnedSerials = matchingReturns
                .map(r => r.returnedItem?.serialNumber)
                .filter(Boolean);

            const lastReturn = matchingReturns[0] || null;

            it.alreadyReturnedQty = totalReturnedQty;
            it.remainingReturnableQty = remainingQty;
            it.isFullyReturned = isFullyReturned;
            it.returnedSerials = returnedSerials;
            it.lastReturn = lastReturn ? {
                recordNumber: lastReturn.recordNumber,
                type: lastReturn.type,
                createdAt: lastReturn.createdAt,
                refundAmount: lastReturn.financials?.refundAmount,
                additionalPayment: lastReturn.financials?.additionalPayment,
                condition: lastReturn.returnedItem?.condition
            } : null;
        }

        inv.isFullyReturned = allItemsFullyReturned && inv.hasReturns;
    }

    return invoices;
};

/**
 * Search invoices for Return/Replacement verification
 * Supports query by Invoice Number, Customer Name, Phone, or Date string
 */
exports.searchInvoicesForReturn = async (req, res, next) => {
    try {
        const { query } = req.query;
        if (!query || query.trim() === '') {
            // Return latest 25 invoices
            const invoices = await Invoice.find({ storeId: req.storeId, status: { $ne: 'draft' } })
                .sort({ date: -1 })
                .limit(25)
                .lean();
            await augmentInvoicesWithReturnHistory(invoices, req.storeId);
            return res.status(200).json({ success: true, count: invoices.length, data: invoices });
        }

        const trimmed = query.trim();
        const searchRegex = new RegExp(trimmed, 'i');

        // Build query
        const filter = {
            storeId: req.storeId,
            status: { $ne: 'draft' },
            $or: [
                { invoiceNumber: searchRegex },
                { customerName: searchRegex },
                { customerPhone: searchRegex }
            ]
        };

        // Support search by Purchase Date (e.g. DD-MM-YYYY, DD/MM/YYYY, or standard YYYY-MM-DD)
        const dateParts = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
        if (dateParts) {
            const day = parseInt(dateParts[1], 10);
            const month = parseInt(dateParts[2], 10) - 1;
            let year = parseInt(dateParts[3], 10);
            if (year < 100) year += 2000;
            const startOfDay = new Date(year, month, day, 0, 0, 0, 0);
            const endOfDay = new Date(year, month, day, 23, 59, 59, 999);
            if (!isNaN(startOfDay.getTime())) {
                filter.$or.push({ date: { $gte: startOfDay, $lte: endOfDay } });
            }
        } else {
            const parsed = new Date(trimmed);
            if (!isNaN(parsed.getTime()) && parsed.getFullYear() > 2000) {
                const startOfDay = new Date(parsed);
                startOfDay.setHours(0, 0, 0, 0);
                const endOfDay = new Date(parsed);
                endOfDay.setHours(23, 59, 59, 999);
                filter.$or.push({ date: { $gte: startOfDay, $lte: endOfDay } });
            }
        }

        const invoices = await Invoice.find(filter)
            .sort({ date: -1 })
            .limit(30)
            .lean();

        await augmentInvoicesWithReturnHistory(invoices, req.storeId);
        res.status(200).json({ success: true, count: invoices.length, data: invoices });
    } catch (error) {
        next(error);
    }
};

/**
 * Calculates the exact money paid per unit by the customer for an item on an invoice,
 * including base price, item-specific or invoice-level discounts, and item-specific or invoice-level taxes.
 */
const calculatePaidPricePerUnit = (item, invoice) => {
    if (!item) return 0;

    // Single-item invoice shortcut: exact invoice total / quantity
    if (invoice && Array.isArray(invoice.items) && invoice.items.length === 1 && Number(invoice.total) > 0) {
        const q = Number(item.quantity) || 1;
        return Math.round(Number(invoice.total) / q);
    }

    const unitBase = parseFloat(item.price || 0);
    const discountRate = parseFloat(item.discountRate || 0);
    let taxRate = parseFloat(item.taxRate || 0);

    // Fallback to global invoice tax only if NO items had specific taxRate defined
    if (invoice && Number(invoice.tax) > 0) {
        const hasAnyItemSpecificTax = invoice.items?.some(it => parseFloat(it.taxRate || 0) > 0);
        if (!hasAnyItemSpecificTax) {
            const taxableBase = Number(invoice.subtotal) - (Number(invoice.discountTotal) || 0);
            if (taxableBase > 0) {
                taxRate = (Number(invoice.tax) / taxableBase) * 100;
            }
        }
    }

    const discountedUnit = unitBase * (1 - discountRate / 100);
    const paidPerUnit = discountedUnit * (1 + taxRate / 100);

    return Math.round(paidPerUnit);
};

/**
 * Process a Return / Refund or a Replacement
 */
exports.processReturnOrReplacement = async (req, res, next) => {
    try {
        const {
            type, // 'refund' | 'replacement'
            originalInvoiceNumber,
            returnedItem,
            replacementItem,
            condition, // 'good' | 'defective'
            defectReason,
            defectNote,
            additionalPaymentMethod,
            refundMethod,
            notes
        } = req.body;

        const storeId = req.storeId;

        if (!type || !['refund', 'replacement'].includes(type)) {
            return res.status(400).json({ success: false, error: 'Invalid operation type. Must be "refund" or "replacement".' });
        }

        if (!originalInvoiceNumber) {
            return res.status(400).json({ success: false, error: 'Original invoice number is required.' });
        }

        if (!returnedItem || !returnedItem.itemId || !returnedItem.name) {
            return res.status(400).json({ success: false, error: 'Returned item details are required.' });
        }

        if (!condition || !['good', 'defective'].includes(condition)) {
            return res.status(400).json({ success: false, error: 'Product condition must be specified as "good" or "defective".' });
        }

        // 1. Verify original invoice exists
        const originalInvoice = await Invoice.findOne({ storeId, invoiceNumber: originalInvoiceNumber });
        if (!originalInvoice) {
            return res.status(404).json({ success: false, error: 'Original invoice could not be found or verified.' });
        }

        // Determine staff or store responsible for processing this action
        const Store = require('../models/Store');
        const store = await Store.findOne({ storeId }).select('name').lean();
        const storeName = store?.name || 'MegaMart';

        const isFrontdesk = (req.role === 'frontdesk' || req.user?.role === 'frontdesk' || req.user?.frontdeskRole === 'frontdesk');

        let processedBy;
        if (isFrontdesk) {
            processedBy = req.user?.frontdeskName || req.username || req.body.processedBy || 'Frontdesk';
        } else {
            // Admin is processing from store admin panel -> show storename everywhere
            processedBy = storeName;
        }

        // Find the matching item on the invoice
        const matchedInvoiceItem = originalInvoice.items.find(it => 
            (it.id && it.id.toString() === returnedItem.itemId.toString()) || 
            it.name.toLowerCase() === returnedItem.name.toLowerCase()
        );

        if (!matchedInvoiceItem) {
            return res.status(400).json({ success: false, error: 'The selected product does not match any item on the original invoice.' });
        }

        // STRICT LIMITATION CHECK: Verify whether this product has already been refunded or replaced on this invoice
        const existingReturnsForItem = await ReturnRecord.find({
            storeId,
            originalInvoiceNumber,
            status: { $ne: 'cancelled' },
            $or: [
                { 'returnedItem.itemId': returnedItem.itemId },
                { 'returnedItem.name': new RegExp(`^${matchedInvoiceItem.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
            ]
        }).sort({ createdAt: -1 }).lean();

        const totalAlreadyReturnedQty = existingReturnsForItem.reduce((sum, r) => sum + (parseInt(r.returnedItem?.quantity || 1, 10)), 0);
        const billedQty = parseInt(matchedInvoiceItem.quantity || 1, 10);
        const availableToReturn = Math.max(0, billedQty - totalAlreadyReturnedQty);

        if (availableToReturn <= 0) {
            const lastRec = existingReturnsForItem[0];
            const actionLabel = lastRec?.type === 'replacement' ? 'replaced' : 'refunded';
            return res.status(400).json({
                success: false,
                error: `This product has already been once ${actionLabel} on invoice #${originalInvoiceNumber} (Record #${lastRec?.recordNumber || ''}). It cannot be refunded or replaced again!`
            });
        }

        const returnQty = parseInt(returnedItem.quantity || 1, 10);
        if (returnQty > availableToReturn) {
            return res.status(400).json({
                success: false,
                error: `Cannot return ${returnQty} unit(s). Only ${availableToReturn} unit(s) remaining eligible for return on this invoice (${totalAlreadyReturnedQty} unit(s) already refunded/replaced).`
            });
        }

        // Serial verification if serialized
        let matchedOriginalSerial = '';
        if (returnedItem.serialNumber && returnedItem.serialNumber.trim() !== '') {
            const inputSerial = returnedItem.serialNumber.trim();

            // Prevent returning a serial number that was already returned/replaced
            const alreadyReturnedSnMatch = existingReturnsForItem.find(r => 
                r.returnedItem?.serialNumber && isSerialMatching(r.returnedItem.serialNumber, inputSerial)
            );
            if (alreadyReturnedSnMatch) {
                const actionLabel = alreadyReturnedSnMatch.type === 'replacement' ? 'replaced' : 'refunded';
                return res.status(400).json({
                    success: false,
                    error: `Serial Number "${inputSerial}" on invoice #${originalInvoiceNumber} has already been once ${actionLabel} (Record #${alreadyReturnedSnMatch.recordNumber}). It cannot be refunded or replaced again!`
                });
            }

            if (matchedInvoiceItem.serialNumber) {
                const serialList = matchedInvoiceItem.serialNumber
                    .split(/[,;\n]/)
                    .map(s => s.trim())
                    .filter(Boolean);

                const foundMatch = serialList.find(s => isSerialMatching(s, inputSerial));
                if (!foundMatch) {
                    return res.status(400).json({ 
                        success: false, 
                        error: `Serial verification failed: Serial Number "${inputSerial}" was not sold in this invoice.` 
                    });
                }
                matchedOriginalSerial = foundMatch;
            }
        }

        // Calculate the actual amount paid per unit (including taxes and discounts) from the original invoice
        const paidPricePerUnit = calculatePaidPricePerUnit(matchedInvoiceItem, originalInvoice);
        
        let originalTotal;
        if (originalInvoice.items?.length === 1 && returnQty === (matchedInvoiceItem.quantity || 1) && Number(originalInvoice.total) > 0) {
            originalTotal = Math.round(Number(originalInvoice.total));
        } else {
            originalTotal = Math.round(paidPricePerUnit * returnQty);
        }
        const originalItemPrice = paidPricePerUnit;

        // Generate unique Record Number
        const now = new Date();
        const dd = String(now.getDate()).padStart(2, '0');
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const yy = String(now.getFullYear()).slice(-2);
        const rand = Math.floor(1000 + Math.random() * 9000);
        const prefix = type === 'replacement' ? 'RPL' : 'RET';
        const recordNumber = `${prefix}-${dd}${mm}${yy}-${rand}`;

        // 2. Handle Inventory Update for Returned Product
        if (returnedItem.serialNumber && returnedItem.serialNumber.trim() !== '') {
            const inputSn = returnedItem.serialNumber.trim();
            const cleanSn = normalizeSerial(inputSn);
            const origSn = matchedOriginalSerial || inputSn;

            // Search variations for unit in inventory (raw, clean, original from invoice)
            const snCandidates = [...new Set([inputSn, origSn, cleanSn, normalizeSerial(origSn)].filter(Boolean))];
            const snRegexes = snCandidates.map(s => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));

            if (condition === 'good') {
                // Return to normal available inventory
                await InventoryUnit.findOneAndUpdate(
                    { storeId, itemId: returnedItem.itemId, serialNumber: { $in: snRegexes } },
                    { 
                        $set: { 
                            status: 'available', 
                            assignedTo: null, 
                            assignedAt: null 
                        } 
                    },
                    { upsert: true }
                );
            } else {
                // Move to defective / damaged wastage inventory
                await InventoryUnit.findOneAndUpdate(
                    { storeId, itemId: returnedItem.itemId, serialNumber: { $in: snRegexes } },
                    { 
                        $set: { 
                            status: 'damaged', 
                            assignedTo: `WASTAGE: ${defectReason || 'Defective'} (Record: ${recordNumber})`, 
                            assignedAt: new Date() 
                        } 
                    },
                    { upsert: true }
                );
            }
        } else {
            // Non-serialized item (e.g. quantity based / grocery)
            if (condition === 'good') {
                // Re-enable an equivalent sold unit to available
                const soldUnit = await InventoryUnit.findOne({ storeId, itemId: returnedItem.itemId, status: 'sold' });
                if (soldUnit) {
                    soldUnit.status = 'available';
                    soldUnit.assignedTo = null;
                    soldUnit.assignedAt = null;
                    await soldUnit.save();
                } else {
                    // Create available inventory unit
                    await InventoryUnit.create({
                        storeId,
                        itemId: returnedItem.itemId,
                        status: 'available'
                    });
                }
            } else {
                // Defective non-serialized -> marked as damaged / wastage
                await InventoryUnit.create({
                    storeId,
                    itemId: returnedItem.itemId,
                    status: 'damaged',
                    assignedTo: `WASTAGE: ${defectReason || 'Defective'} (Record: ${recordNumber})`,
                    assignedAt: new Date()
                });
            }
        }

        let financials = {
            originalAmount: originalTotal,
            replacementAmount: 0,
            priceDifference: 0,
            additionalPayment: 0,
            additionalPaymentMethod: additionalPaymentMethod || 'Cash',
            refundAmount: 0,
            refundMethod: refundMethod || originalInvoice.paymentMethod || 'Cash'
        };

        let replacementInvoiceNumber = '';

        // 3. Process Replacement Logic (if type === 'replacement')
        if (type === 'replacement') {
            if (!replacementItem || !replacementItem.itemId) {
                return res.status(400).json({ success: false, error: 'Replacement product must be selected.' });
            }

            const repProduct = await Item.findOne({ _id: replacementItem.itemId, storeId });
            if (!repProduct) {
                return res.status(404).json({ success: false, error: 'Selected replacement product not found.' });
            }

            const replacementPrice = parseFloat(repProduct.pricing?.sellingPrice || repProduct.price || 0);

            // STRICT ENFORCEMENT: Replacement Product Price >= Original Product Paid Value
            if (replacementPrice < originalTotal) {
                return res.status(400).json({
                    success: false,
                    error: `Lower Price Replacement is strictly prohibited! The replacement product price (₹${Math.round(replacementPrice)}) cannot be cheaper than the returned product paid value (₹${Math.round(originalTotal)}).`
                });
            }

            const priceDiff = Math.max(0, Math.round(replacementPrice - originalTotal));
            financials.replacementAmount = replacementPrice;
            financials.priceDifference = priceDiff;
            financials.additionalPayment = priceDiff > 0 ? priceDiff : 0;
            financials.additionalPaymentMethod = priceDiff > 0 ? (additionalPaymentMethod || 'Cash') : 'None (₹0 Equal Exchange)';

            // Decrement / allocate inventory for replacement product
            if (replacementItem.serialNumber && replacementItem.serialNumber.trim() !== '') {
                const repUnit = await InventoryUnit.findOne({ 
                    storeId, 
                    itemId: repProduct._id, 
                    serialNumber: replacementItem.serialNumber.trim(), 
                    status: 'available' 
                });
                if (!repUnit) {
                    return res.status(400).json({ 
                        success: false, 
                        error: `Selected serial number ${replacementItem.serialNumber} is not available in stock.` 
                    });
                }
                repUnit.status = 'sold';
                repUnit.assignedTo = `REPLACEMENT: ${recordNumber}`;
                repUnit.assignedAt = new Date();
                await repUnit.save();
            } else {
                // Quantity-based replacement item
                const repAvailUnit = await InventoryUnit.findOne({ 
                    storeId, 
                    itemId: repProduct._id, 
                    status: 'available' 
                });
                if (repAvailUnit) {
                    repAvailUnit.status = 'sold';
                    repAvailUnit.assignedTo = `REPLACEMENT: ${recordNumber}`;
                    repAvailUnit.assignedAt = new Date();
                    await repAvailUnit.save();
                }
            }

            // Create official Replacement Invoice
            const secondsSinceMidnight = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
            replacementInvoiceNumber = `RPL-${dd}-${mm}-${yy}-${secondsSinceMidnight}`;

            const repInvoice = await Invoice.create({
                storeId,
                invoiceNumber: replacementInvoiceNumber,
                date: new Date(),
                customerName: originalInvoice.customerName,
                customerPhone: originalInvoice.customerPhone,
                customerEmail: originalInvoice.customerEmail,
                paymentMethod: financials.additionalPaymentMethod,
                subtotal: replacementPrice,
                discountTotal: originalTotal, // exchange value credited (whole money customer paid)
                tax: 0,
                total: financials.additionalPayment,
                items: [{
                    id: repProduct._id.toString(),
                    name: `${repProduct.name} [REPLACEMENT]`,
                    serialNumber: replacementItem.serialNumber || '',
                    category: repProduct.category,
                    price: replacementPrice,
                    quantity: 1,
                    brand: repProduct.companyName,
                    variant: repProduct.variant,
                    description: `Given as replacement for ${returnedItem.name} (from Inv #${originalInvoiceNumber})`
                }],
                billedBy: processedBy,
                status: 'finalized'
            });

            // Log Transaction for Additional Payment
            await Transaction.create({
                storeId,
                id: `TRX-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
                date: new Date().toLocaleString(),
                user: processedBy,
                action: 'Replacement Difference Payment',
                item: `Replaced: ${returnedItem.name} ➔ ${repProduct.name}`,
                invoice: replacementInvoiceNumber,
                amount: financials.additionalPayment
            });

            // Log Store Audit
            await StoreAudit.create({
                storeId,
                id: `AUD-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
                date: new Date().toISOString().replace('T', ' ').substring(0, 19),
                admin: processedBy,
                type: 'PRODUCT_REPLACEMENT',
                details: `Replaced [${returnedItem.name}${returnedItem.serialNumber ? ` SN:${returnedItem.serialNumber}` : ''}] with [${repProduct.name}${replacementItem.serialNumber ? ` SN:${replacementItem.serialNumber}` : ''}]. Condition: ${condition.toUpperCase()}${condition === 'defective' ? ` (${defectReason || 'Defective'})` : ''}. Additional paid: ₹${financials.additionalPayment} via ${financials.additionalPaymentMethod}.`
            });
        } 
        
        // 4. Process Refund Logic (if type === 'refund')
        else if (type === 'refund') {
            financials.refundAmount = originalTotal;
            financials.refundMethod = refundMethod || originalInvoice.paymentMethod || 'Cash';

            // Log Transaction for Refund (negative amount payout)
            await Transaction.create({
                storeId,
                id: `TRX-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
                date: new Date().toLocaleString(),
                user: processedBy,
                action: 'Product Return & Refund Issued',
                item: `Refunded: ${returnedItem.name} (Inv: #${originalInvoiceNumber})`,
                invoice: originalInvoiceNumber,
                amount: -originalTotal
            });

            // Log Store Audit
            await StoreAudit.create({
                storeId,
                id: `AUD-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
                date: new Date().toISOString().replace('T', ' ').substring(0, 19),
                admin: processedBy,
                type: 'PRODUCT_RETURN_REFUND',
                details: `Processed return & refund of ₹${originalTotal} via ${financials.refundMethod} for [${returnedItem.name}${returnedItem.serialNumber ? ` SN:${returnedItem.serialNumber}` : ''}]. Condition: ${condition.toUpperCase()}${condition === 'defective' ? ` (Defect: ${defectReason || 'Defective'})` : ''}.`
            });

            // Update customer CRM totalSpent
            if (originalInvoice.customerPhone || originalInvoice.customerEmail) {
                const customer = await Customer.findOne({
                    storeId,
                    $or: [
                        { phone: originalInvoice.customerPhone },
                        { email: originalInvoice.customerEmail }
                    ].filter(Boolean)
                });
                if (customer) {
                    customer.totalSpent = Math.max(0, (customer.totalSpent || 0) - originalTotal);
                    await customer.save();
                }
            }
        }

        // 5. Create ReturnRecord Document
        const returnRecord = await ReturnRecord.create({
            storeId,
            recordNumber,
            type,
            originalInvoiceId: originalInvoice._id,
            originalInvoiceNumber,
            originalInvoiceDate: originalInvoice.date,
            customer: {
                name: originalInvoice.customerName,
                phone: originalInvoice.customerPhone || '',
                email: originalInvoice.customerEmail || ''
            },
            originalPaymentMethod: originalInvoice.paymentMethod || 'Cash',
            returnedItem: {
                itemId: returnedItem.itemId,
                name: returnedItem.name,
                category: returnedItem.category || matchedInvoiceItem.category || '',
                brand: returnedItem.brand || matchedInvoiceItem.brand || '',
                variant: returnedItem.variant || matchedInvoiceItem.variant || '',
                originalPrice: originalItemPrice,
                quantity: returnQty,
                serialNumber: returnedItem.serialNumber || '',
                macAddress: returnedItem.macAddress || '',
                condition,
                defectReason: condition === 'defective' ? (defectReason || 'Defective') : '',
                defectNote: condition === 'defective' ? (defectNote || '') : ''
            },
            replacementItem: type === 'replacement' ? {
                itemId: replacementItem.itemId,
                name: replacementItem.name,
                category: replacementItem.category || '',
                brand: replacementItem.brand || '',
                variant: replacementItem.variant || '',
                price: financials.replacementAmount,
                quantity: 1,
                serialNumber: replacementItem.serialNumber || '',
                macAddress: replacementItem.macAddress || ''
            } : undefined,
            financials,
            processedBy,
            status: 'completed',
            replacementInvoiceNumber,
            notes: notes || ''
        });

        try {
            const { invalidateItemsCache } = require('./itemController');
            if (typeof invalidateItemsCache === 'function') invalidateItemsCache(storeId);
        } catch (e) {}

        if (condition === 'defective') {
            void createStoreNotification({
                storeId,
                type: 'wastage_added',
                title: 'Wastage Item Logged',
                message: `${returnedItem.name} (${returnQty} unit${returnQty === 1 ? '' : 's'}) added to wastage (${defectReason || 'Defective'}) on #${recordNumber} by ${processedBy}.`,
                actor: processedBy,
                referenceId: recordNumber,
                metadata: {
                    recordNumber,
                    itemId: returnedItem.itemId,
                    itemName: returnedItem.name,
                    defectReason: defectReason || 'Defective',
                    quantity: returnQty
                }
            });
        }

        res.status(201).json({
            success: true,
            message: type === 'replacement' ? 'Replacement completed successfully!' : 'Return & Refund processed successfully!',
            data: returnRecord
        });
    } catch (error) {
        console.error('processReturnOrReplacement error:', error);
        next(error);
    }
};

/**
 * Get all Returns & Replacements for Admin and Frontdesk
 */
exports.getReturnRecords = async (req, res, next) => {
    try {
        const { type, limit = 100 } = req.query;
        const query = { storeId: req.storeId };
        if (type && ['refund', 'replacement'].includes(type)) {
            query.type = type;
        }

        const records = await ReturnRecord.find(query)
            .sort({ createdAt: -1 })
            .limit(parseInt(limit, 10))
            .lean();

        res.status(200).json({ success: true, count: records.length, data: records });
    } catch (error) {
        next(error);
    }
};

/**
 * Get details of a single Return / Replacement record
 */
exports.getReturnRecordById = async (req, res, next) => {
    try {
        const record = await ReturnRecord.findOne({
            storeId: req.storeId,
            $or: [
                { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null },
                { recordNumber: req.params.id },
                { replacementInvoiceNumber: req.params.id }
            ].filter(Boolean)
        }).lean();

        if (!record) {
            return res.status(404).json({ success: false, error: 'Return or replacement record not found.' });
        }

        res.status(200).json({ success: true, data: record });
    } catch (error) {
        next(error);
    }
};
