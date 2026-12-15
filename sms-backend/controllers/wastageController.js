const ReturnRecord = require('../models/ReturnRecord');
const InventoryUnit = require('../models/InventoryUnit');
const Item = require('../models/Item');
const Store = require('../models/Store');
const Invoice = require('../models/Invoice');
const PDFDocument = require('pdfkit');
const axios = require('axios');
const crypto = require('crypto');

/**
 * Normalizes serial number string by removing formatting artifacts
 */
const cleanSerial = (sn) => {
    if (!sn) return '';
    return String(sn)
        .replace(/^[•\s*-]+SN-?/i, '')
        .replace(/^[•\s*-]+/g, '')
        .trim();
};

const getBaseUrl = (req) => process.env.PUBLIC_API_URL || process.env.FRONTEND_URL || `${req.protocol}://${req.get('host')}`;

/**
 * Helper to get a single complete wastage record with all product details
 */
const getSingleWastageRecord = async (id, storeId = null) => {
    let query = { 'returnedItem.condition': 'defective' };
    if (storeId) query.storeId = storeId;

    const isObjectId = require('mongoose').Types.ObjectId.isValid(id);
    let ret = null;

    if (isObjectId) {
        ret = await ReturnRecord.findOne({ ...query, _id: id }).lean();
    }
    if (!ret) {
        ret = await ReturnRecord.findOne({
            ...query,
            $or: [
                { recordNumber: id },
                { replacementInvoiceNumber: id },
                { originalInvoiceNumber: id },
                { 'returnedItem.serialNumber': new RegExp(`^${id}$`, 'i') }
            ]
        }).lean();
    }

    if (ret) {
        const returnedItem = ret.returnedItem || {};
        const itemDef = returnedItem.itemId ? await Item.findOne({ storeId: ret.storeId, _id: returnedItem.itemId }).lean() : null;
        const store = await Store.findOne({ storeId: ret.storeId }).lean();
        const sn = cleanSerial(returnedItem.serialNumber);

        // Ensure persistent downloadToken exists for public download links
        let dlToken = ret.downloadToken;
        if (!dlToken) {
            dlToken = crypto.randomBytes(16).toString('hex');
            await ReturnRecord.updateOne({ _id: ret._id }, { $set: { downloadToken: dlToken } });
        }

        return {
            _id: ret._id,
            source: 'return_record',
            recordNumber: ret.recordNumber,
            type: ret.type,
            serialNumber: sn || returnedItem.serialNumber || 'N/A',
            rawSerialNumber: returnedItem.serialNumber || '',
            macAddress: returnedItem.macAddress || '',
            downloadToken: dlToken,
            storeId: ret.storeId,
            store,

            itemId: returnedItem.itemId || itemDef?._id,
            name: itemDef?.name || returnedItem.name || 'Unnamed Product',
            category: itemDef?.category || returnedItem.category || 'General',
            brand: itemDef?.companyName || returnedItem.brand || 'N/A',
            variant: itemDef?.variant || returnedItem.variant || '',
            modelName: itemDef?.modelName || '',
            modelYear: itemDef?.modelYear || null,
            sku: itemDef?.sku || 'N/A',
            barcode: itemDef?.barcode || 'N/A',
            description: itemDef?.description || '',
            unitOfMeasurement: itemDef?.unitOfMeasurement || 'Piece',
            unitDetails: itemDef?.unitDetails || {},
            manufacturer: itemDef?.manufacturer || '',
            countryOfOrigin: itemDef?.countryOfOrigin || '',
            specifications: itemDef?.specifications || {},
            customFields: itemDef?.customFields || {},
            notes: itemDef?.notes || '',
            trackingType: itemDef?.trackingType || (sn ? 'serial' : 'quantity'),

            pricing: {
                purchasePrice: itemDef?.pricing?.purchasePrice || 0,
                sellingPrice: returnedItem.originalPrice || itemDef?.pricing?.sellingPrice || itemDef?.price || 0,
                mrp: itemDef?.pricing?.mrp || 0,
                taxCategory: itemDef?.pricing?.taxCategory || '',
                tax: itemDef?.pricing?.tax || 0,
                discount: itemDef?.pricing?.discount || 0
            },
            originalPrice: returnedItem.originalPrice || itemDef?.price || 0,

            defectReason: returnedItem.defectReason || 'Defective',
            defectNote: returnedItem.defectNote || '',
            condition: 'defective',
            originalInvoiceNumber: ret.originalInvoiceNumber || 'N/A',
            originalInvoiceDate: ret.originalInvoiceDate || null,
            customer: {
                name: ret.customer?.name || 'Customer',
                phone: ret.customer?.phone || '',
                email: ret.customer?.email || ''
            },
            processedBy: ret.processedBy || 'Store Staff',
            replacementInvoiceNumber: ret.replacementInvoiceNumber || '',
            returnedDate: ret.createdAt,
            status: 'defective_wastage'
        };
    }

    // Fallback: check damaged InventoryUnit
    let uQuery = { status: 'damaged' };
    if (storeId) uQuery.storeId = storeId;

    let unit = null;
    if (isObjectId) {
        unit = await InventoryUnit.findOne({ ...uQuery, _id: id }).lean();
    }
    if (!unit) {
        unit = await InventoryUnit.findOne({
            ...uQuery,
            $or: [
                { serialNumber: new RegExp(`^${id}$`, 'i') },
                { assignedTo: new RegExp(id, 'i') }
            ]
        }).lean();
    }

    if (unit) {
        const itemDef = unit.itemId ? await Item.findOne({ storeId: unit.storeId, _id: unit.itemId }).lean() : null;
        const store = await Store.findOne({ storeId: unit.storeId }).lean();
        const sn = cleanSerial(unit.serialNumber);
        const assignedText = unit.assignedTo || '';
        const recordMatch = assignedText.match(/Record:\s*([^)]+)/i);
        const defectMatch = assignedText.match(/WASTAGE:\s*([^()]+)/i);

        return {
            _id: unit._id,
            source: 'inventory_damaged_unit',
            recordNumber: recordMatch ? recordMatch[1].trim() : 'DMG-' + unit._id.toString().slice(-6),
            type: 'inventory_loss',
            serialNumber: sn || unit.serialNumber || 'N/A',
            rawSerialNumber: unit.serialNumber || '',
            macAddress: unit.macAddress || '',
            downloadToken: 'tok_' + unit._id.toString().slice(-12),
            storeId: unit.storeId,
            store,

            itemId: unit.itemId,
            name: itemDef?.name || 'Damaged Stock Item',
            category: itemDef?.category || 'General',
            brand: itemDef?.companyName || 'N/A',
            variant: itemDef?.variant || '',
            modelName: itemDef?.modelName || '',
            modelYear: itemDef?.modelYear || null,
            sku: itemDef?.sku || 'N/A',
            barcode: itemDef?.barcode || 'N/A',
            description: itemDef?.description || '',
            unitOfMeasurement: itemDef?.unitOfMeasurement || 'Piece',
            unitDetails: itemDef?.unitDetails || {},
            manufacturer: itemDef?.manufacturer || '',
            countryOfOrigin: itemDef?.countryOfOrigin || '',
            specifications: itemDef?.specifications || {},
            customFields: itemDef?.customFields || {},
            notes: itemDef?.notes || '',
            trackingType: itemDef?.trackingType || (sn ? 'serial' : 'quantity'),

            pricing: {
                purchasePrice: itemDef?.pricing?.purchasePrice || 0,
                sellingPrice: itemDef?.pricing?.sellingPrice || itemDef?.price || 0,
                mrp: itemDef?.pricing?.mrp || 0,
                taxCategory: itemDef?.pricing?.taxCategory || '',
                tax: itemDef?.pricing?.tax || 0,
                discount: itemDef?.pricing?.discount || 0
            },
            originalPrice: itemDef?.price || itemDef?.pricing?.sellingPrice || 0,

            defectReason: defectMatch ? defectMatch[1].trim() : 'Defective / Damaged Piece',
            defectNote: assignedText,
            condition: 'defective',
            originalInvoiceNumber: 'N/A',
            originalInvoiceDate: null,
            customer: { name: 'Customer Return / Damaged', phone: '', email: '' },
            processedBy: 'Store Staff',
            replacementInvoiceNumber: '',
            returnedDate: unit.assignedAt || unit.updatedAt || unit.createdAt,
            status: 'defective_wastage'
        };
    }

    return null;
};

/**
 * Builds the PDF document for Wastage / Defective Product Detail Sheet
 */
const buildWastagePDF = (doc, item, store, publicUrl = '') => {
    const startX = 36;
    const pageWidth = 595.28;
    const contentWidth = pageWidth - startX * 2;
    const endX = startX + contentWidth;

    const storeName = store && store.name ? store.name.toUpperCase() : 'PRAGATI SMS AUTHORIZED STORE';
    let address = '123 Tech Avenue, Block B, IT Park';
    if (store && (store.addressLine1 || store.city)) {
        address = [store.addressLine1, store.addressLine2, store.city, store.state, store.pincode].filter(Boolean).join(', ');
    }
    const phone = store && store.phone ? store.phone : '+91 99999 88888';
    const email = store && store.email ? store.email : 'store@techhansa.com';
    const gstin = store && store.gstNumber ? store.gstNumber : '';

    // 1. Header Banner
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#1c1917').text(storeName, { align: 'center' });
    doc.font('Helvetica').fontSize(8.5).fillColor('#78716c').text(address, { align: 'center' });
    doc.text(`Phone: ${phone} | Email: ${email}${gstin ? ` | GSTIN: ${gstin}` : ''}`, { align: 'center' });

    let currentY = doc.y + 6;
    doc.moveTo(startX, currentY).lineTo(endX, currentY).lineWidth(1).strokeColor('#eadace').stroke();
    currentY += 8;

    // 2. Title Badge
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#9f1239').text('DEFECTIVE PRODUCT SPECIFICATION & WASTAGE SHEET', { align: 'center' });
    const dateFormatted = item.returnedDate ? new Date(item.returnedDate).toLocaleString() : new Date().toLocaleString();
    doc.font('Courier').fontSize(8).fillColor('#78716c').text(`Record #: ${item.recordNumber}   |   Orig. Invoice: ${item.originalInvoiceNumber}   |   Date: ${dateFormatted}`, { align: 'center' });

    currentY = doc.y + 10;

    // 3. Highlight Box: Mandatory Serial Number & Defect Reason
    doc.roundedRect(startX, currentY, contentWidth, 54, 6)
        .fillAndStroke('#fff1f2', '#fecdd3');

    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#9f1239').text('MANDATORY SERIAL NUMBER (SN)', startX + 12, currentY + 8);
    doc.font('Courier-Bold').fontSize(14).fillColor('#881337').text(item.serialNumber || 'N/A', startX + 12, currentY + 22);

    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#9f1239').text('DEFECT REASON', startX + 300, currentY + 8, { width: 200, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#b91c1c').text((item.defectReason || 'Defective').toUpperCase(), startX + 300, currentY + 22, { width: 200, align: 'right' });
    if (item.defectNote) {
        doc.font('Helvetica-Oblique').fontSize(8).fillColor('#78716c').text(`Note: ${item.defectNote}`, startX + 250, currentY + 38, { width: 250, align: 'right' });
    }

    currentY += 66;

    // Helper for structured tables
    const drawSectionHeader = (title) => {
        doc.rect(startX, currentY, contentWidth, 16).fill('#faf6f0');
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#c09460').text(title.toUpperCase(), startX + 8, currentY + 4);
        currentY += 19;
    };

    const drawRow = (label1, val1, label2, val2, isAlt = false) => {
        const rowH = 18;
        if (isAlt) {
            doc.rect(startX, currentY, contentWidth, rowH).fill('#fbf8f3');
        }
        const colW = (contentWidth / 2);
        
        // Col 1
        doc.font('Helvetica').fontSize(8).fillColor('#78716c').text(label1, startX + 8, currentY + 4);
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#1c1917').text(String(val1 || 'N/A'), startX + 100, currentY + 4, { width: colW - 105, lineBreak: false });

        // Col 2
        if (label2) {
            doc.font('Helvetica').fontSize(8).fillColor('#78716c').text(label2, startX + colW + 8, currentY + 4);
            doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#1c1917').text(String(val2 || 'N/A'), startX + colW + 100, currentY + 4, { width: colW - 105, lineBreak: false });
        }
        currentY += rowH;
    };

    // 4. Product Master Specifications
    drawSectionHeader('1. Product Specifications & Master Attributes');
    drawRow('Product Name:', item.name, 'Category:', item.category);
    drawRow('Brand / Make:', item.brand, 'Tracking Mode:', item.trackingType, true);
    drawRow('SKU:', item.sku, 'Barcode:', item.barcode);
    drawRow('Unit of Meas.:', item.unitOfMeasurement, 'Variant:', item.variant || 'N/A', true);
    drawRow('Manufacturer:', item.manufacturer || 'N/A', 'Origin Country:', item.countryOfOrigin || 'N/A');

    // Custom Fields
    if (item.customFields && Object.keys(item.customFields).length > 0) {
        const customSpecs = Object.entries(item.customFields).map(([k, v]) => `${k}: ${v}`).join('  |  ');
        doc.rect(startX, currentY, contentWidth, 22).fill('#fbf8f3');
        doc.font('Helvetica').fontSize(8).fillColor('#78716c').text('Custom Specs:', startX + 8, currentY + 5);
        doc.font('Helvetica-Bold').fontSize(8).fillColor('#1c1917').text(customSpecs, startX + 80, currentY + 5, { width: contentWidth - 90 });
        currentY += 24;
    } else {
        currentY += 4;
    }

    currentY += 4;

    // 5. Valuation & Financial Loss
    drawSectionHeader('2. Valuation & Financial Loss Details');
    drawRow('Loss Value:', `Rs. ${Math.round(item.originalPrice || 0)}`, 'Selling Price:', `Rs. ${Math.round(item.pricing?.sellingPrice || item.originalPrice || 0)}`);
    drawRow('Purchase (Cost):', item.pricing?.purchasePrice ? `Rs. ${Math.round(item.pricing.purchasePrice)}` : 'Rs. 0 / Not Set', 'MRP:', item.pricing?.mrp ? `Rs. ${Math.round(item.pricing.mrp)}` : 'Rs. 0', true);

    currentY += 6;

    // 6. Customer Return & Audit Trail
    drawSectionHeader('3. Customer Return & Audit Trail');
    drawRow('Customer Name:', item.customer?.name || 'Walk-in', 'Customer Phone:', item.customer?.phone || 'N/A');
    drawRow('Return Type:', (item.type || '').toUpperCase(), 'Original Inv #:', item.originalInvoiceNumber, true);
    drawRow('Authorized Staff:', item.processedBy || 'Store Staff', 'Replacement Inv:', item.replacementInvoiceNumber || 'N/A');

    currentY += 10;

    // 7. Online Link & Verification
    if (publicUrl) {
        doc.roundedRect(startX, currentY, contentWidth, 34, 4)
            .fillAndStroke('#faf6f0', '#eadace');
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#c09460').text('OFFICIAL VERIFICATION & ONLINE DOWNLOAD LINK:', startX + 10, currentY + 5);
        doc.font('Courier').fontSize(7).fillColor('#1c1917').text(publicUrl, startX + 10, currentY + 18, { width: contentWidth - 20, lineBreak: false });
        currentY += 42;
    }

    // 8. Signatures & Footer
    currentY = Math.max(currentY + 10, 740);
    doc.moveTo(startX, currentY).lineTo(endX, currentY).lineWidth(0.8).strokeColor('#d0d0ce').stroke();
    currentY += 8;

    doc.font('Helvetica').fontSize(7.5).fillColor('#78716c').text(
        `Store Owner / Admin Signature: _______________________      |      Customer / Staff Acknowledgment: _______________________`,
        startX, currentY, { align: 'center', width: contentWidth }
    );
};

/**
 * @desc    Get all wastage and defective items with full product details
 * @route   GET /api/wastage
 * @access  Private (Store Admin)
 */
exports.getWastageItems = async (req, res) => {
    try {
        const storeId = req.storeId;
        if (!storeId) {
            return res.status(400).json({ success: false, error: 'Store context required' });
        }

        const defectiveReturns = await ReturnRecord.find({
            storeId,
            'returnedItem.condition': 'defective'
        }).sort({ createdAt: -1 }).lean();

        const damagedUnits = await InventoryUnit.find({
            storeId,
            status: 'damaged'
        }).sort({ updatedAt: -1 }).lean();

        const itemIdSet = new Set();
        defectiveReturns.forEach(r => {
            if (r.returnedItem && r.returnedItem.itemId) {
                itemIdSet.add(r.returnedItem.itemId.toString());
            }
        });
        damagedUnits.forEach(u => {
            if (u.itemId) {
                itemIdSet.add(u.itemId.toString());
            }
        });

        const items = await Item.find({
            storeId,
            _id: { $in: Array.from(itemIdSet) }
        }).lean();

        const itemMap = new Map(items.map(it => [it._id.toString(), it]));

        const results = [];
        const processedUnitKeys = new Set();

        for (const ret of defectiveReturns) {
            const returnedItem = ret.returnedItem || {};
            const itemDef = itemMap.get(returnedItem.itemId ? returnedItem.itemId.toString() : '') || null;
            const sn = cleanSerial(returnedItem.serialNumber);

            if (sn) {
                processedUnitKeys.add(sn.toLowerCase());
            }
            if (returnedItem.itemId) {
                processedUnitKeys.add(`${returnedItem.itemId.toString()}_${sn.toLowerCase()}`);
            }

            results.push({
                _id: ret._id,
                source: 'return_record',
                recordNumber: ret.recordNumber,
                type: ret.type,
                serialNumber: sn || returnedItem.serialNumber || 'N/A',
                rawSerialNumber: returnedItem.serialNumber || '',
                macAddress: returnedItem.macAddress || '',
                downloadToken: ret.downloadToken,
                
                itemId: returnedItem.itemId || itemDef?._id,
                name: itemDef?.name || returnedItem.name || 'Unnamed Product',
                category: itemDef?.category || returnedItem.category || 'General',
                brand: itemDef?.companyName || returnedItem.brand || 'N/A',
                variant: itemDef?.variant || returnedItem.variant || '',
                modelName: itemDef?.modelName || '',
                modelYear: itemDef?.modelYear || null,
                sku: itemDef?.sku || 'N/A',
                barcode: itemDef?.barcode || 'N/A',
                description: itemDef?.description || '',
                unitOfMeasurement: itemDef?.unitOfMeasurement || 'Piece',
                unitDetails: itemDef?.unitDetails || {},
                manufacturer: itemDef?.manufacturer || '',
                countryOfOrigin: itemDef?.countryOfOrigin || '',
                specifications: itemDef?.specifications || {},
                customFields: itemDef?.customFields || {},
                notes: itemDef?.notes || '',
                shortageThreshold: itemDef?.shortageThreshold || 10,
                stockSettings: itemDef?.stockSettings || {},
                trackingType: itemDef?.trackingType || (sn ? 'serial' : 'quantity'),
                
                pricing: {
                    purchasePrice: itemDef?.pricing?.purchasePrice || 0,
                    sellingPrice: returnedItem.originalPrice || itemDef?.pricing?.sellingPrice || itemDef?.price || 0,
                    mrp: itemDef?.pricing?.mrp || 0,
                    taxCategory: itemDef?.pricing?.taxCategory || '',
                    tax: itemDef?.pricing?.tax || 0,
                    discount: itemDef?.pricing?.discount || 0
                },
                originalPrice: returnedItem.originalPrice || itemDef?.price || 0,

                defectReason: returnedItem.defectReason || 'Defective',
                defectNote: returnedItem.defectNote || '',
                condition: 'defective',
                originalInvoiceNumber: ret.originalInvoiceNumber || 'N/A',
                originalInvoiceDate: ret.originalInvoiceDate || null,
                customer: {
                    name: ret.customer?.name || 'Customer',
                    phone: ret.customer?.phone || '',
                    email: ret.customer?.email || ''
                },
                processedBy: ret.processedBy || 'Store Staff',
                replacementInvoiceNumber: ret.replacementInvoiceNumber || '',
                returnedDate: ret.createdAt,
                status: 'defective_wastage'
            });
        }

        for (const unit of damagedUnits) {
            const rawSn = unit.serialNumber || '';
            const sn = cleanSerial(rawSn);
            const unitKey1 = sn ? sn.toLowerCase() : '';
            const unitKey2 = `${unit.itemId?.toString()}_${unitKey1}`;

            if ((unitKey1 && processedUnitKeys.has(unitKey1)) || processedUnitKeys.has(unitKey2)) {
                continue;
            }

            const itemDef = itemMap.get(unit.itemId ? unit.itemId.toString() : '') || null;
            const assignedText = unit.assignedTo || '';
            const recordMatch = assignedText.match(/Record:\s*([^)]+)/i);
            const defectMatch = assignedText.match(/WASTAGE:\s*([^()]+)/i);

            results.push({
                _id: unit._id,
                source: 'inventory_damaged_unit',
                recordNumber: recordMatch ? recordMatch[1].trim() : 'DMG-' + unit._id.toString().slice(-6),
                type: 'inventory_loss',
                serialNumber: sn || rawSn || 'N/A',
                rawSerialNumber: rawSn,
                macAddress: unit.macAddress || '',
                downloadToken: 'tok_' + unit._id.toString().slice(-12),
                
                itemId: unit.itemId,
                name: itemDef?.name || 'Damaged Stock Item',
                category: itemDef?.category || 'General',
                brand: itemDef?.companyName || 'N/A',
                variant: itemDef?.variant || '',
                modelName: itemDef?.modelName || '',
                modelYear: itemDef?.modelYear || null,
                sku: itemDef?.sku || 'N/A',
                barcode: itemDef?.barcode || 'N/A',
                description: itemDef?.description || '',
                unitOfMeasurement: itemDef?.unitOfMeasurement || 'Piece',
                unitDetails: itemDef?.unitDetails || {},
                manufacturer: itemDef?.manufacturer || '',
                countryOfOrigin: itemDef?.countryOfOrigin || '',
                specifications: itemDef?.specifications || {},
                customFields: itemDef?.customFields || {},
                notes: itemDef?.notes || '',
                shortageThreshold: itemDef?.shortageThreshold || 10,
                stockSettings: itemDef?.stockSettings || {},
                trackingType: itemDef?.trackingType || (sn ? 'serial' : 'quantity'),

                pricing: {
                    purchasePrice: itemDef?.pricing?.purchasePrice || 0,
                    sellingPrice: itemDef?.pricing?.sellingPrice || itemDef?.price || 0,
                    mrp: itemDef?.pricing?.mrp || 0,
                    taxCategory: itemDef?.pricing?.taxCategory || '',
                    tax: itemDef?.pricing?.tax || 0,
                    discount: itemDef?.pricing?.discount || 0
                },
                originalPrice: itemDef?.price || itemDef?.pricing?.sellingPrice || 0,

                defectReason: defectMatch ? defectMatch[1].trim() : 'Defective / Damaged Piece',
                defectNote: assignedText,
                condition: 'defective',
                originalInvoiceNumber: 'N/A',
                originalInvoiceDate: null,
                customer: { name: 'Customer Return / Damaged', phone: '', email: '' },
                processedBy: 'Store Staff',
                replacementInvoiceNumber: '',
                returnedDate: unit.assignedAt || unit.updatedAt || unit.createdAt,
                status: 'defective_wastage'
            });
        }

        const totalPieces = results.length;
        const totalWastageValue = results.reduce((sum, item) => sum + (Number(item.originalPrice) || 0), 0);
        const serializedCount = results.filter(item => item.serialNumber && item.serialNumber !== 'N/A').length;

        return res.status(200).json({
            success: true,
            count: totalPieces,
            summary: {
                totalPieces,
                totalWastageValue,
                serializedCount
            },
            data: results
        });
    } catch (err) {
        console.error('Error fetching wastage items:', err);
        return res.status(500).json({
            success: false,
            error: 'Server error retrieving wastage items'
        });
    }
};

/**
 * @desc    Download Wastage PDF (Authenticated)
 * @route   GET /api/wastage/:id/download
 */
exports.downloadWastagePDF = async (req, res, next) => {
    try {
        const item = await getSingleWastageRecord(req.params.id, req.storeId);
        if (!item) {
            return res.status(404).json({ success: false, message: 'Wastage item not found' });
        }

        const publicUrl = `${getBaseUrl(req)}/api/wastage/public/${item.recordNumber}/download?token=${item.downloadToken}`;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="Wastage-Spec-${item.serialNumber || item.recordNumber}.pdf"`);

        const doc = new PDFDocument({ margin: 36, size: 'A4' });
        doc.pipe(res);
        buildWastagePDF(doc, item, item.store, publicUrl);
        doc.end();
    } catch (err) {
        next(err);
    }
};

/**
 * Generates an elegant, fully responsive mobile & desktop web view for the wastage / defective product specification sheet
 */
const renderWastageHTML = (item, store, invoice, publicUrl, downloadPdfUrl, autoPrint) => {
    const storeName = store && store.name ? store.name.toUpperCase() : 'TECHHANSA AUTHORIZED STORE';
    const storeContact = store?.phone || store?.email || '';
    const storeAddress = store?.address || '';
    const storeGstin = store?.gstin || '';
    const formattedDate = item.returnedDate ? new Date(item.returnedDate).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short'
    }) : 'N/A';

    const customFieldsHtml = item.customFields && Object.keys(item.customFields).length > 0
        ? `<div class="section-box" style="margin-top: 14px;">
            <div class="box-label">CUSTOM FIELDS &amp; TECHNICAL ATTRIBUTES (FROM PRODUCT FORM)</div>
            <div class="specs-grid" style="margin-top: 8px;">
                ${Object.entries(item.customFields).map(([k, v]) => `
                    <div class="attr-card" style="grid-column: span 2;">
                        <span class="attr-title">${k.replace(/([A-Z])/g, ' $1')}</span>
                        <span class="attr-val font-mono">${String(v)}</span>
                    </div>
                `).join('')}
            </div>
           </div>`
        : '';

    const invoiceSectionHtml = invoice
        ? `<div class="section-box" style="margin-top: 16px; border-left: 4px solid #c09460; background: #faf8f5;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                <div>
                    <div class="box-label" style="color: #c09460;">ASSOCIATED TAX INVOICE RECORD</div>
                    <div style="font-size: 14px; font-weight: 700; color: #1c1917; margin-top: 2px;">
                        Invoice #: <span class="font-mono">${invoice.invoiceNumber}</span>
                    </div>
                    <div style="font-size: 12px; color: #78716c; margin-top: 2px;">
                        Total: <strong>₹${Number(invoice.total || 0).toFixed(2)}</strong> &bull; Mode: <strong>${invoice.paymentMethod || 'Paid'}</strong> &bull; Status: <strong>${(invoice.status || 'paid').toUpperCase()}</strong>
                    </div>
                </div>
                <a href="/api/invoices/public/${invoice.invoiceNumber}/download?token=${invoice.downloadToken || ''}" class="btn btn-outline" style="font-size: 11px; padding: 6px 12px;">
                    🧾 Download Tax Invoice PDF
                </a>
            </div>
           </div>`
        : '';

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${item.name} - Defective Product Specification & Invoice</title>
    <style>
        :root {
            --primary: #c09460;
            --primary-hover: #a87e4c;
            --bg: #faf6f0;
            --card: #ffffff;
            --text-dark: #1c1917;
            --text-muted: #78716c;
            --border: #eadace;
            --rose: #9f1239;
            --rose-bg: #fff1f2;
            --rose-border: #fecdd3;
        }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            background-color: var(--bg);
            color: var(--text-dark);
            line-height: 1.5;
            padding: 16px;
            padding-bottom: 90px;
        }
        .container {
            max-width: 820px;
            margin: 0 auto;
            background: var(--card);
            border-radius: 14px;
            border: 1px solid var(--border);
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05);
            overflow: hidden;
        }
        .header-bar {
            background: #fff;
            padding: 20px 24px;
            border-bottom: 1px solid var(--border);
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 12px;
        }
        .store-brand {
            font-size: 16px;
            font-weight: 800;
            color: var(--text-dark);
            letter-spacing: 0.5px;
        }
        .store-meta {
            font-size: 11px;
            color: var(--text-muted);
            margin-top: 2px;
        }
        .btn-group {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
        }
        .btn {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 8px 16px;
            border-radius: 8px;
            font-size: 12px;
            font-weight: 700;
            text-decoration: none;
            cursor: pointer;
            transition: all 0.2s ease;
            border: none;
        }
        .btn-primary {
            background-color: var(--primary);
            color: #ffffff;
            box-shadow: 0 2px 6px rgba(192, 148, 96, 0.25);
        }
        .btn-primary:hover {
            background-color: var(--primary-hover);
        }
        .btn-secondary {
            background-color: #f5f5f4;
            color: var(--text-dark);
            border: 1px solid #d6d3d1;
        }
        .btn-secondary:hover {
            background-color: #e7e5e4;
        }
        .btn-outline {
            background-color: transparent;
            color: var(--primary);
            border: 1px solid var(--primary);
        }
        .btn-outline:hover {
            background-color: #faf6f0;
        }
        .content {
            padding: 24px;
        }
        .title-section {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 12px;
            margin-bottom: 20px;
        }
        .product-title {
            font-size: 20px;
            font-weight: 800;
            color: var(--text-dark);
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
        }
        .badge-defective {
            background-color: var(--rose-bg);
            color: var(--rose);
            border: 1px solid var(--rose-border);
            font-size: 10px;
            font-weight: 800;
            padding: 3px 8px;
            border-radius: 6px;
            letter-spacing: 0.5px;
            font-family: monospace;
        }
        .record-ref {
            font-size: 12px;
            color: var(--text-muted);
            font-family: monospace;
            margin-top: 4px;
        }
        .sn-banner {
            background-color: var(--rose-bg);
            border: 1px solid var(--rose-border);
            border-radius: 10px;
            padding: 16px 20px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 14px;
            margin-bottom: 24px;
        }
        .sn-code-box {
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 18px;
            font-weight: 800;
            color: var(--rose);
            background: #ffffff;
            border: 1px solid var(--rose-border);
            padding: 6px 14px;
            border-radius: 6px;
            display: inline-flex;
            align-items: center;
            gap: 10px;
            box-shadow: 0 1px 3px rgba(0,0,0,0.04);
        }
        .defect-reason-box {
            text-align: right;
        }
        .defect-title {
            font-size: 10px;
            font-weight: 800;
            font-family: monospace;
            color: var(--rose);
            letter-spacing: 0.5px;
        }
        .defect-val {
            font-size: 15px;
            font-weight: 800;
            color: #881337;
            margin-top: 2px;
        }
        .defect-note {
            font-size: 11px;
            color: var(--text-muted);
            font-style: italic;
            margin-top: 2px;
        }
        .section-box {
            margin-bottom: 22px;
        }
        .section-heading {
            font-size: 11px;
            font-weight: 800;
            letter-spacing: 0.8px;
            text-transform: uppercase;
            color: var(--primary);
            border-bottom: 1px solid var(--border);
            padding-bottom: 6px;
            margin-bottom: 12px;
            display: flex;
            align-items: center;
            gap: 6px;
        }
        .specs-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
            gap: 10px;
        }
        .attr-card {
            background-color: var(--bg);
            border: 1px solid var(--border);
            border-radius: 8px;
            padding: 10px 12px;
        }
        .attr-title {
            font-size: 10px;
            color: var(--text-muted);
            font-family: monospace;
            text-transform: uppercase;
            display: block;
        }
        .attr-val {
            font-size: 12.5px;
            font-weight: 600;
            color: var(--text-dark);
            margin-top: 3px;
            display: block;
        }
        .font-mono {
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        }
        .loss-card {
            background-color: var(--rose-bg);
            border: 1px solid var(--rose-border);
        }
        .loss-card .attr-title {
            color: var(--rose);
            font-weight: 800;
        }
        .loss-card .attr-val {
            color: var(--rose);
            font-size: 14px;
            font-weight: 800;
        }
        .box-label {
            font-size: 10px;
            font-weight: 800;
            color: var(--primary);
            font-family: monospace;
            letter-spacing: 0.5px;
        }
        .footer-note {
            background: #faf8f5;
            border-top: 1px solid var(--border);
            padding: 16px 24px;
            font-size: 11px;
            color: var(--text-muted);
            text-align: center;
            line-height: 1.6;
        }
        .sticky-mobile-bar {
            display: none;
            position: fixed;
            bottom: 0;
            left: 0;
            right: 0;
            background: rgba(255, 255, 255, 0.95);
            backdrop-filter: blur(8px);
            border-top: 1px solid var(--border);
            padding: 12px 16px;
            box-shadow: 0 -4px 15px rgba(0,0,0,0.08);
            z-index: 1000;
        }
        .sticky-mobile-bar .btn-group {
            width: 100%;
        }
        .sticky-mobile-bar .btn {
            flex: 1;
            justify-content: center;
            padding: 12px;
            font-size: 13px;
        }
        @media (max-width: 640px) {
            body { padding: 10px; padding-bottom: 90px; }
            .header-bar { padding: 14px; }
            .content { padding: 14px; }
            .sn-banner { flex-direction: column; align-items: flex-start; }
            .defect-reason-box { text-align: left; }
            .specs-grid { grid-template-columns: 1fr 1fr; }
            .btn-group.desktop-only { display: none; }
            .sticky-mobile-bar { display: block; }
        }
        @media print {
            body { background: #fff; padding: 0; }
            .container { box-shadow: none; border: none; }
            .no-print, .sticky-mobile-bar, .header-bar .btn-group { display: none !important; }
            .btn { display: none !important; }
        }
    </style>
</head>
<body>
    <div class="container">
        <!-- Header -->
        <div class="header-bar">
            <div>
                <div class="store-brand">${storeName}</div>
                <div class="store-meta">
                    ${storeAddress ? `${storeAddress} &bull; ` : ''}
                    ${storeContact ? `Contact: ${storeContact} &bull; ` : ''}
                    ${storeGstin ? `GSTIN: ${storeGstin}` : 'Verified Store Management Document'}
                </div>
            </div>
            <div class="btn-group desktop-only no-print">
                <a href="${downloadPdfUrl}" class="btn btn-primary" download>
                    📥 Download PDF
                </a>
                <button onclick="window.print()" class="btn btn-secondary">
                    🖨️ Print Sheet
                </button>
            </div>
        </div>

        <div class="content">
            <!-- Product Title Banner -->
            <div class="title-section">
                <div>
                    <h1 class="product-title">
                        ${item.name}
                        <span class="badge-defective">DEFECTIVE / WASTAGE</span>
                    </h1>
                    <div class="record-ref">
                        Record #: <strong>${item.recordNumber}</strong> &bull; Original Invoice: <strong>${item.originalInvoiceNumber}</strong>
                        ${item.replacementInvoiceNumber ? ` &bull; Replacement Inv: <strong>${item.replacementInvoiceNumber}</strong>` : ''}
                    </div>
                </div>
            </div>

            <!-- Serial Number & Defect Banner -->
            <div class="sn-banner">
                <div>
                    <div class="defect-title">MANDATORY SERIAL NUMBER (SN)</div>
                    <div class="sn-code-box" style="margin-top: 6px;">
                        <span id="snText">${item.serialNumber || 'N/A'}</span>
                        <button onclick="copySN()" class="btn btn-secondary no-print" style="padding: 3px 8px; font-size: 10px;">
                            Copy
                        </button>
                    </div>
                </div>
                <div class="defect-reason-box">
                    <div class="defect-title">DEFECT REASON</div>
                    <div class="defect-val">${item.defectReason || 'Defective Piece'}</div>
                    ${item.defectNote ? `<div class="defect-note">"${item.defectNote}"</div>` : ''}
                </div>
            </div>

            <!-- Section 1: Specifications & Master Details -->
            <div class="section-box">
                <div class="section-heading">📦 Product Specifications &amp; Master Details</div>
                <div class="specs-grid">
                    <div class="attr-card">
                        <span class="attr-title">Product Name</span>
                        <span class="attr-val">${item.name}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Category</span>
                        <span class="attr-val">${item.category}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Brand / Make</span>
                        <span class="attr-val">${item.brand || 'N/A'}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Tracking Type</span>
                        <span class="attr-val font-mono" style="color: var(--primary); text-transform: uppercase;">${item.trackingType}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">SKU</span>
                        <span class="attr-val font-mono">${item.sku || 'N/A'}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Barcode</span>
                        <span class="attr-val font-mono">${item.barcode || 'N/A'}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Unit of Measurement</span>
                        <span class="attr-val">${item.unitOfMeasurement || 'Piece'}</span>
                    </div>
                    ${item.variant ? `
                    <div class="attr-card">
                        <span class="attr-title">Variant</span>
                        <span class="attr-val">${item.variant}</span>
                    </div>` : ''}
                    ${item.modelName ? `
                    <div class="attr-card">
                        <span class="attr-title">Model Name</span>
                        <span class="attr-val">${item.modelName}</span>
                    </div>` : ''}
                    ${item.manufacturer ? `
                    <div class="attr-card">
                        <span class="attr-title">Manufacturer</span>
                        <span class="attr-val">${item.manufacturer}</span>
                    </div>` : ''}
                    ${item.countryOfOrigin ? `
                    <div class="attr-card">
                        <span class="attr-title">Country of Origin</span>
                        <span class="attr-val">${item.countryOfOrigin}</span>
                    </div>` : ''}
                </div>

                ${customFieldsHtml}
            </div>

            <!-- Section 2: Valuation & Pricing Details -->
            <div class="section-box">
                <div class="section-heading">💰 Financial Loss &amp; Pricing Details</div>
                <div class="specs-grid">
                    <div class="attr-card loss-card">
                        <span class="attr-title">Defect Loss Value</span>
                        <span class="attr-val font-mono">₹${Math.round(item.originalPrice || 0)}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Selling Price</span>
                        <span class="attr-val font-mono" style="color: var(--primary);">₹${Math.round(item.pricing?.sellingPrice || item.originalPrice || 0)}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Purchase Price (Cost)</span>
                        <span class="attr-val font-mono">${item.pricing?.purchasePrice ? `₹${Math.round(item.pricing.purchasePrice)}` : '₹0 / Not Set'}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">MRP</span>
                        <span class="attr-val font-mono">${item.pricing?.mrp ? `₹${Math.round(item.pricing.mrp)}` : '₹0'}</span>
                    </div>
                </div>
            </div>

            <!-- Section 3: Customer Return & Transaction Audit -->
            <div class="section-box">
                <div class="section-heading">📑 Customer Return &amp; Transaction Audit</div>
                <div class="specs-grid">
                    <div class="attr-card">
                        <span class="attr-title">Return Record #</span>
                        <span class="attr-val font-mono">${item.recordNumber}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Original Invoice #</span>
                        <span class="attr-val font-mono" style="color: var(--primary);">${item.originalInvoiceNumber}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Return Type</span>
                        <span class="attr-val font-mono" style="text-transform: uppercase;">${item.type}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Customer Name</span>
                        <span class="attr-val">${item.customer?.name || 'Walk-in'}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Customer Contact</span>
                        <span class="attr-val font-mono">${item.customer?.phone || item.customer?.email || 'N/A'}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Processed By (Cashier)</span>
                        <span class="attr-val">${item.processedBy || 'Store Staff'}</span>
                    </div>
                    <div class="attr-card">
                        <span class="attr-title">Date Processed</span>
                        <span class="attr-val font-mono">${formattedDate}</span>
                    </div>
                    ${item.replacementInvoiceNumber ? `
                    <div class="attr-card">
                        <span class="attr-title">Replacement Invoice #</span>
                        <span class="attr-val font-mono">${item.replacementInvoiceNumber}</span>
                    </div>` : ''}
                </div>
            </div>

            ${invoiceSectionHtml}

            <!-- Direct Verification Link Notice -->
            <div class="section-box" style="background: #faf6f0; border: 1px solid var(--border); border-radius: 8px; padding: 12px 16px;">
                <div class="box-label">OFFICIAL ONLINE VERIFICATION LINK:</div>
                <div class="font-mono" style="font-size: 11px; word-break: break-all; color: var(--text-dark); margin-top: 4px;">
                    ${publicUrl}
                </div>
            </div>
        </div>

        <div class="footer-note">
            This document is an electronically generated official product specification and defective piece audit certificate.<br>
            Authorized by <strong>${storeName}</strong> &bull; Powered by Techhansa Pragati Store Management System
        </div>
    </div>

    <!-- Sticky Bottom Bar for Mobile Viewers -->
    <div class="sticky-mobile-bar no-print">
        <div class="btn-group">
            <a href="${downloadPdfUrl}" class="btn btn-primary" download>
                📥 Download PDF to Device
            </a>
            <button onclick="window.print()" class="btn btn-secondary">
                🖨️ Print
            </button>
        </div>
    </div>

    <script>
        function copySN() {
            var sn = document.getElementById('snText').innerText;
            navigator.clipboard.writeText(sn).then(function() {
                alert('Serial Number copied to clipboard: ' + sn);
            });
        }
        ${autoPrint ? `window.addEventListener('load', function() { setTimeout(function() { window.print(); }, 400); });` : ''}
    </script>
</body>
</html>`;
};

/**
 * @desc    Public View Wastage Sheet (Opens directly on phone/device without login, interactive invoice & PDF download)
 * @route   GET /api/wastage/public/:id
 */
exports.publicViewWastage = async (req, res, next) => {
    try {
        const item = await getSingleWastageRecord(req.params.id);
        if (!item) {
            return res.status(404).send('<!DOCTYPE html><html><head><title>Not Found</title></head><body style="font-family:sans-serif;text-align:center;padding:50px;"><h2>Document Not Found or Expired</h2><p>The requested defective product specification or invoice sheet could not be found.</p></body></html>');
        }

        // Direct PDF download if format=pdf is requested
        if (req.query.format === 'pdf' || req.query.download === '1') {
            return exports.publicDownloadWastagePDF(req, res, next);
        }

        const publicUrl = `${getBaseUrl(req)}/api/wastage/public/${item.recordNumber}?token=${item.downloadToken}`;
        const downloadPdfUrl = `${getBaseUrl(req)}/api/wastage/public/${item.recordNumber}/download?token=${item.downloadToken}`;

        // Find linked invoice if available
        let invoice = null;
        const targetInv = item.replacementInvoiceNumber || item.originalInvoiceNumber;
        if (targetInv && targetInv !== 'N/A') {
            invoice = await Invoice.findOne({ invoiceNumber: targetInv }).lean();
        }

        const autoPrint = req.query.print === '1' || req.query.print === 'true';
        const html = renderWastageHTML(item, item.store, invoice, publicUrl, downloadPdfUrl, autoPrint);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.status(200).send(html);
    } catch (err) {
        next(err);
    }
};

/**
 * @desc    Public Download Wastage PDF (Opens directly on phone/device without login)
 * @route   GET /api/wastage/public/:id/download
 */
exports.publicDownloadWastagePDF = async (req, res, next) => {
    try {
        const item = await getSingleWastageRecord(req.params.id);
        if (!item) {
            return res.status(404).send('<h3>Document not found or has expired.</h3>');
        }

        const publicUrl = `${getBaseUrl(req)}/api/wastage/public/${item.recordNumber}?token=${item.downloadToken}`;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="Product-Spec-${item.serialNumber || item.recordNumber}.pdf"`);

        const doc = new PDFDocument({ margin: 36, size: 'A4' });
        doc.pipe(res);
        buildWastagePDF(doc, item, item.store, publicUrl);
        doc.end();
    } catch (err) {
        next(err);
    }
};

/**
 * @desc    Send Wastage Sheet via WhatsApp with link
 * @route   POST /api/wastage/:id/whatsapp
 */
exports.sendWastageWhatsApp = async (req, res, next) => {
    try {
        const item = await getSingleWastageRecord(req.params.id, req.storeId);
        if (!item) return res.status(404).json({ success: false, message: 'Wastage record not found' });

        const targetPhone = req.body?.phone || item.customer?.phone;
        if (!targetPhone || targetPhone === 'N/A') {
            return res.status(400).json({ success: false, message: 'Target phone number is required' });
        }

        const storeName = item.store?.name || 'our store';
        const publicUrl = `${getBaseUrl(req)}/api/wastage/public/${item.recordNumber}?token=${item.downloadToken}`;

        const msg = `*DEFECTIVE PRODUCT SPECIFICATION & INVOICE*\nStore: ${storeName}\nProduct: ${item.name}\nSerial Number: ${item.serialNumber}\nDefect: ${item.defectReason}\nRecord: ${item.recordNumber}\n\nView and download your official document here:\n${publicUrl}\n\nThank you!`;

        const { sendStoreWhatsApp } = require('../services/communicationService');
        const store = item.store || await Store.findOne({ storeId: req.storeId });
        await sendStoreWhatsApp({
            store,
            to: targetPhone,
            message: msg
        });

        return res.status(200).json({
            success: true,
            message: `WhatsApp message sent to ${targetPhone}`,
            link: publicUrl,
            rawMessage: msg
        });
    } catch (err) {
        next(err);
    }
};

/**
 * @desc    Send Wastage Sheet via SMS with direct click-to-open link
 * @route   POST /api/wastage/:id/sms
 */
exports.sendWastageSMS = async (req, res, next) => {
    try {
        const item = await getSingleWastageRecord(req.params.id, req.storeId);
        if (!item) return res.status(404).json({ success: false, message: 'Wastage record not found' });

        const targetPhone = req.body?.phone || item.customer?.phone;
        if (!targetPhone || targetPhone === 'N/A') {
            return res.status(400).json({ success: false, message: 'Target phone number is required' });
        }

        const storeName = item.store?.name || 'our store';
        const publicUrl = `${getBaseUrl(req)}/api/wastage/public/${item.recordNumber}?token=${item.downloadToken}`;

        const msg = `Hello ${item.customer?.name || 'Customer'}, view and download the official product specification & defect sheet for ${item.name} (SN: ${item.serialNumber}) from ${storeName}: ${publicUrl} Thanks!`;

        if (process.env.SMS_API_URL && process.env.SMS_API_KEY) {
            await axios.post(process.env.SMS_API_URL, {
                to: targetPhone,
                message: msg,
                apiKey: process.env.SMS_API_KEY
            });
        } else {
            console.log(`[SMS Mock] Sent to ${targetPhone}:\n${msg}`);
        }

        return res.status(200).json({
            success: true,
            message: `SMS sent successfully to ${targetPhone}`,
            link: publicUrl,
            rawMessage: msg
        });
    } catch (err) {
        next(err);
    }
};

/**
 * @desc    Send Wastage Sheet via Email with direct link and PDF attachment
 * @route   POST /api/wastage/:id/email
 */
exports.sendWastageEmail = async (req, res, next) => {
    try {
        const item = await getSingleWastageRecord(req.params.id, req.storeId);
        if (!item) return res.status(404).json({ success: false, message: 'Wastage record not found' });

        const targetEmail = req.body?.email || item.customer?.email;
        if (!targetEmail || targetEmail === 'N/A') {
            return res.status(400).json({ success: false, message: 'Target email is required' });
        }

        const storeName = item.store?.name || 'Store';
        const publicUrl = `${getBaseUrl(req)}/api/wastage/public/${item.recordNumber}/download?token=${item.downloadToken}`;

        // Generate PDF in memory buffer for attachment
        const doc = new PDFDocument({ margin: 36, size: 'A4' });
        const buffers = [];
        doc.on('data', buffers.push.bind(buffers));
        
        doc.on('end', async () => {
            const pdfData = Buffer.concat(buffers);
            const html = `
                <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eadace; border-radius: 8px;">
                    <h2 style="color: #9f1239; margin-top: 0;">Defective Product Specification Sheet</h2>
                    <p>Dear <strong>${item.customer?.name || 'Customer'}</strong>,</p>
                    <p>Here is the official defective product specification and audit sheet from <strong>${storeName}</strong>.</p>
                    
                    <div style="background-color: #fff1f2; padding: 15px; border-radius: 6px; border: 1px solid #fecdd3; margin: 15px 0;">
                        <p style="margin: 0; font-size: 14px;"><strong>Product:</strong> ${item.name}</p>
                        <p style="margin: 5px 0; font-size: 14px;"><strong>Serial Number (SN):</strong> <span style="font-family: monospace; font-weight: bold; color: #881337;">${item.serialNumber}</span></p>
                        <p style="margin: 5px 0; font-size: 14px;"><strong>Defect Reason:</strong> ${item.defectReason}</p>
                        <p style="margin: 5px 0; font-size: 14px;"><strong>Record Number:</strong> ${item.recordNumber}</p>
                    </div>

                    <div style="text-align: center; margin: 25px 0;">
                        <a href="${publicUrl}" style="background-color: #c09460; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
                            View & Download PDF on Your Device
                        </a>
                    </div>

                    <p style="font-size: 12px; color: #78716c;">Direct link: <a href="${publicUrl}">${publicUrl}</a></p>
                    <hr style="border: 0; border-top: 1px solid #eadace; margin: 20px 0;" />
                    <p style="font-size: 11px; color: #a8a29e;">${storeName} &bull; Powered by Techhansa Pragati SMS</p>
                </div>
            `;

            const { sendStoreEmail } = require('../services/communicationService');
            const store = item.store || await Store.findOne({ storeId: req.storeId });
            try {
                await sendStoreEmail({
                    store,
                    to: targetEmail,
                    subject: `Defective Product Sheet - ${item.name} [SN: ${item.serialNumber}]`,
                    html,
                    attachments: [{
                        filename: `Product-Spec-${item.serialNumber || item.recordNumber}.pdf`,
                        content: pdfData
                    }]
                });
                return res.status(200).json({ success: true, message: `Email sent to ${targetEmail}`, link: publicUrl });
            } catch (e) {
                console.error('Email error:', e);
                return res.status(400).json({ success: false, message: e.message || 'Failed to send email' });
            }

            return res.status(200).json({
                success: true,
                message: `Email sent successfully to ${targetEmail}`,
                link: publicUrl
            });
        });

        buildWastagePDF(doc, item, item.store, publicUrl);
        doc.end();
    } catch (err) {
        next(err);
    }
};
