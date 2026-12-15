const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Store = require('../models/Store');
const License = require('../models/License');
const AuditLog = require('../models/AuditLog');

const JWT_SECRET = process.env.JWT_SECRET || 'TECHHANSA_SMS_CRYPTOGRAPHIC_SIGNING_SECRET_2026';

// Helper: Generate Unique License Key String
const generateLicenseKey = () => {
    const part1 = Math.floor(1000 + Math.random() * 9000);
    const part2 = Math.floor(1000 + Math.random() * 9000);
    const part3 = Math.floor(1000 + Math.random() * 9000);
    return `TH-LIC-${part1}-${part2}-${part3}`;
};

// Helper: Generate Cryptographic JWT License Token
const signLicenseJwt = (storeData, licenseKey, expiryDate) => {
    const payload = {
        storeId: storeData.storeId,
        storeCode: storeData.code,
        storeName: storeData.name,
        owner: storeData.owner,
        email: storeData.email,
        phone: storeData.phone,
        panNumber: storeData.panNumber || '',
        gstNumber: storeData.gstNumber || '',
        businessType: storeData.businessType,
        licenseKey: licenseKey,
        issuedAt: new Date().toISOString(),
        expiryDate: expiryDate,
        issuer: 'Techhansa Platform Authority',
        algorithm: 'HS256',
        isCryptographicallyGated: true
    };

    return jwt.sign(payload, JWT_SECRET, { expiresIn: '730d' }); // 2-year token window
};

// ==========================================
// 1. ONBOARD NEW STORE & PROVISION LICENSE
// ==========================================
exports.onboardStore = async (req, res, next) => {
    try {
        const {
            storeName,
            businessType,
            customBusinessType,
            gstNumber,
            ownerName,
            email,
            contactNumber,
            panNumber,
            aadhaarNumber,
            addressLine1,
            addressLine2,
            landmark,
            city,
            state,
            pincode,
            address,
            superAdminUsername,
            superAdminPassword,
            generateLicenseImmediately,
            expiryDate: customExpiryDate,
            durationOption
        } = req.body;

        if (!storeName || !ownerName || !email || !contactNumber || !address || !superAdminUsername || !superAdminPassword) {
            return res.status(400).json({
                success: false,
                message: 'Missing required onboarding fields (storeName, ownerName, email, contactNumber, address, credentials).'
            });
        }

        const resolvedBusinessType = businessType === 'Other' && customBusinessType
            ? `Other (${customBusinessType})`
            : (businessType || 'Hardware & Electronics Retail');

        // Generate sequential Store ID from MongoDB
        const totalStoresCount = await Store.countDocuments();
        const newStoreId = `STR-${String(totalStoresCount + 1).padStart(3, '0')}`;
        const storeCode = `TH-STR-${Math.floor(100 + Math.random() * 900)}`;

        let newLicenseKey = null;
        let licenseJwt = null;
        let expiryDateStr = null;

        // Calculate License Expiry Date & Generate JWT
        if (generateLicenseImmediately) {
            newLicenseKey = generateLicenseKey();

            if (customExpiryDate) {
                expiryDateStr = customExpiryDate;
            } else if (durationOption === '2 Years') {
                const exp = new Date();
                exp.setFullYear(exp.getFullYear() + 2);
                expiryDateStr = exp.toISOString().split('T')[0];
            } else {
                const exp = new Date();
                exp.setFullYear(exp.getFullYear() + 1);
                expiryDateStr = exp.toISOString().split('T')[0];
            }

            licenseJwt = signLicenseJwt({
                storeId: newStoreId,
                code: storeCode,
                name: storeName,
                owner: ownerName,
                email: email,
                phone: contactNumber,
                panNumber: panNumber,
                gstNumber: gstNumber,
                businessType: resolvedBusinessType
            }, newLicenseKey, expiryDateStr);
        }

        // Save Store document in MongoDB
        const newStore = await Store.create({
            storeId: newStoreId,
            code: storeCode,
            name: storeName,
            businessType: resolvedBusinessType,
            gstNumber: (gstNumber || '').toUpperCase(),
            owner: ownerName,
            email: email.toLowerCase(),
            phone: contactNumber,
            panNumber: (panNumber || '').toUpperCase(),
            aadhaarNumber: aadhaarNumber || '',
            addressLine1: addressLine1 || '',
            addressLine2: addressLine2 || '',
            landmark: landmark || '',
            city: city || '',
            state: state || '',
            pincode: pincode || '',
            address: address,
            superAdminUsername: superAdminUsername,
            superAdminPassword: superAdminPassword,
            licenseKey: newLicenseKey,
            licenseJwt: licenseJwt,
            licenseExpiry: expiryDateStr,
            status: generateLicenseImmediately ? 'active' : 'pending_license'
        });

        // Strictly 1 License per store: Delete any pre-existing licenses for this store
        let newLicense = null;
        if (generateLicenseImmediately) {
            await License.deleteMany({
                $or: [
                    { storeId: newStoreId },
                    { storeName: storeName },
                    { storeCode: storeCode }
                ]
            });

            const totalLicensesCount = await License.countDocuments();
            const licenseDocId = `LIC-${String(totalLicensesCount + 1).padStart(3, '0')}`;

            newLicense = await License.create({
                licenseId: licenseDocId,
                storeId: newStoreId,
                storeName: storeName,
                storeCode: storeCode,
                key: newLicenseKey,
                jwtToken: licenseJwt,
                status: 'active',
                issuedDate: new Date().toISOString().split('T')[0],
                expiryDate: expiryDateStr,
                durationOption: durationOption || '1 Year',
                issuedBy: 'Techhansa Root SuperAdmin',
                notes: 'Issued upon tenant onboarding'
            });
        }

        // Save Audit Log in MongoDB
        await AuditLog.create({
            action: 'STORE_ONBOARDED',
            storeName: storeName,
            adminName: 'Techhansa Root SuperAdmin',
            details: `Onboarded store ${storeCode} (${storeName}). Super Admin: ${superAdminUsername}. License: ${newLicenseKey || 'None'}.`
        });

        return res.status(201).json({
            success: true,
            message: `Store ${storeName} onboarded and saved to database successfully`,
            store: newStore,
            license: newLicense,
            jwtToken: licenseJwt
        });

    } catch (error) {
        console.error('[Onboarding MongoDB Error]:', error);
        next(error);
    }
};

// ==========================================
// 2. GET ALL STORES
// ==========================================
exports.getAllStores = async (req, res, next) => {
    try {
        const stores = await Store.find().sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            count: stores.length,
            data: stores
        });
    } catch (error) {
        next(error);
    }
};

// ==========================================
// 3. GET SINGLE STORE BY ID OR CODE
// ==========================================
exports.getStoreById = async (req, res, next) => {
    try {
        const { id } = req.params;
        const queryConditions = [{ storeId: id }, { code: id }, { name: id }];
        if (mongoose.Types.ObjectId.isValid(id)) {
            queryConditions.push({ _id: id });
        }

        const store = await Store.findOne({ $or: queryConditions });

        if (!store) {
            return res.status(404).json({
                success: false,
                message: 'Store not found in database'
            });
        }

        res.status(200).json({
            success: true,
            data: store
        });
    } catch (error) {
        next(error);
    }
};

// ==========================================
// 4. TOGGLE STORE STATUS (LOCK / UNLOCK)
// ==========================================
exports.toggleStoreStatus = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { status } = req.body; // 'active' | 'suspended'

        const queryConditions = [{ storeId: id }, { code: id }];
        if (mongoose.Types.ObjectId.isValid(id)) {
            queryConditions.push({ _id: id });
        }

        const store = await Store.findOneAndUpdate(
            { $or: queryConditions },
            { status: status },
            { new: true }
        );

        if (!store) {
            return res.status(404).json({
                success: false,
                message: 'Store not found'
            });
        }

        // Record Audit Log
        await AuditLog.create({
            action: status === 'active' ? 'STORE_UNLOCKED' : 'STORE_LOCKED',
            storeName: store.name,
            adminName: 'Techhansa Root SuperAdmin',
            details: `Store status changed to ${status}.`
        });

        res.status(200).json({
            success: true,
            message: `Store ${store.name} status updated to ${status}`,
            data: store
        });
    } catch (error) {
        next(error);
    }
};

// ==========================================
// 5. GET ALL LICENSES (STRICTLY 1 LATEST PER STORE)
// ==========================================
exports.getAllLicenses = async (req, res, next) => {
    try {
        const allLicenses = await License.find().sort({ createdAt: -1 });

        // Filter and ensure strictly 1 latest license per store
        const seenStores = new Set();
        const uniqueLicenses = [];
        const duplicateLicenseIds = [];

        for (const lic of allLicenses) {
            const storeIdentifier = (lic.storeId || lic.storeName || '').trim();
            if (storeIdentifier && !seenStores.has(storeIdentifier)) {
                seenStores.add(storeIdentifier);
                uniqueLicenses.push(lic);
            } else {
                duplicateLicenseIds.push(lic._id);
            }
        }

        // Auto-clean any legacy duplicate licenses from database
        if (duplicateLicenseIds.length > 0) {
            await License.deleteMany({ _id: { $in: duplicateLicenseIds } });
        }

        res.status(200).json({
            success: true,
            count: uniqueLicenses.length,
            data: uniqueLicenses
        });
    } catch (error) {
        next(error);
    }
};

// ==========================================
// 6. GENERATE / RE-ISSUE LICENSE (STRICTLY 1 LICENSE PER STORE)
// ==========================================
exports.generateLicense = async (req, res, next) => {
    try {
        const { storeId, customExpiryDate, durationOption, notes, activateImmediately } = req.body;

        const queryConditions = [{ storeId: storeId }, { code: storeId }, { name: storeId }];
        if (mongoose.Types.ObjectId.isValid(storeId)) {
            queryConditions.push({ _id: storeId });
        }

        const store = await Store.findOne({ $or: queryConditions });

        if (!store) {
            return res.status(404).json({
                success: false,
                message: 'Store not found'
            });
        }

        const newKey = generateLicenseKey();
        let expiryDateStr = customExpiryDate;
        if (!expiryDateStr) {
            const exp = new Date();
            exp.setFullYear(exp.getFullYear() + (durationOption === '2 Years' ? 2 : 1));
            expiryDateStr = exp.toISOString().split('T')[0];
        }

        const jwtToken = signLicenseJwt(store, newKey, expiryDateStr);

        // Find ALL previous licenses for this store across all identifiers
        const previousLicenses = await License.find({
            $or: [
                { storeId: store.storeId },
                { storeId: store._id.toString() },
                { storeCode: store.code },
                { storeName: store.name }
            ]
        });

        const hadPreviousLicense = previousLicenses.length > 0;
        const previousKey = hadPreviousLicense ? previousLicenses[0].key : null;

        // Delete ALL existing licenses for this store (Complete cleanup)
        await License.deleteMany({
            $or: [
                { storeId: store.storeId },
                { storeId: store._id.toString() },
                { storeCode: store.code },
                { storeName: store.name }
            ]
        });

        const totalLicensesCount = await License.countDocuments();
        const licenseDocId = `LIC-${String(totalLicensesCount + 1).padStart(3, '0')}`;

        const newLicense = await License.create({
            licenseId: licenseDocId,
            storeId: store.storeId,
            storeName: store.name,
            storeCode: store.code,
            key: newKey,
            jwtToken: jwtToken,
            status: activateImmediately ? 'active' : 'suspended',
            issuedDate: new Date().toISOString().split('T')[0],
            expiryDate: expiryDateStr,
            durationOption: durationOption || '1 Year',
            issuedBy: 'Techhansa Root SuperAdmin',
            notes: notes || (hadPreviousLicense ? `Re-issued (Replaced key ${previousKey})` : 'Standalone License Provisioning')
        });

        // Update Store Record in MongoDB with the new single license info
        store.licenseKey = newKey;
        store.licenseJwt = jwtToken;
        store.licenseExpiry = expiryDateStr;
        store.status = activateImmediately ? 'active' : store.status;
        await store.save();

        // Audit Log
        await AuditLog.create({
            action: hadPreviousLicense ? 'LICENSE_REISSUED' : 'LICENSE_GENERATED',
            storeName: store.name,
            adminName: 'Techhansa Root SuperAdmin',
            details: hadPreviousLicense
                ? `Revoked previous key (${previousKey}) and issued new key ${newKey} with signed JWT for ${store.name} (Expires: ${expiryDateStr}).`
                : `Generated key ${newKey} with signed JWT for ${store.name} (Expires: ${expiryDateStr}).`
        });

        res.status(201).json({
            success: true,
            message: hadPreviousLicense
                ? `Previous key (${previousKey}) deleted and new key ${newKey} assigned`
                : `Cryptographic key issued for ${store.name}`,
            license: newLicense,
            jwtToken: jwtToken,
            revokedPreviousKey: previousKey
        });
    } catch (error) {
        next(error);
    }
};

// ==========================================
// 7. RENEW LICENSE
// ==========================================
exports.renewLicense = async (req, res, next) => {
    try {
        const { licenseId, customExpiryDate, durationOption, notes } = req.body;

        const queryConditions = [{ licenseId: licenseId }, { key: licenseId }];
        if (mongoose.Types.ObjectId.isValid(licenseId)) {
            queryConditions.push({ _id: licenseId });
        }

        const license = await License.findOne({ $or: queryConditions });

        if (!license) {
            return res.status(404).json({
                success: false,
                message: 'License record not found'
            });
        }

        const store = await Store.findOne({
            $or: [{ storeId: license.storeId }, { code: license.storeCode }, { name: license.storeName }]
        }) || {
            storeId: license.storeId,
            code: license.storeCode,
            name: license.storeName
        };

        let newExpiryDate = customExpiryDate;
        if (!newExpiryDate) {
            const exp = new Date(license.expiryDate > new Date().toISOString().split('T')[0] ? license.expiryDate : new Date());
            exp.setFullYear(exp.getFullYear() + (durationOption === '2 Years' ? 2 : 1));
            newExpiryDate = exp.toISOString().split('T')[0];
        }

        // Re-sign Cryptographic JWT
        const newJwt = signLicenseJwt(store, license.key, newExpiryDate);

        license.expiryDate = newExpiryDate;
        license.status = 'active';
        license.jwtToken = newJwt;
        license.durationOption = durationOption || '1 Year';
        license.notes = notes || 'Renewed lease';
        await license.save();

        // Update Store
        await Store.findOneAndUpdate(
            { $or: [{ storeId: license.storeId }, { code: license.storeCode }, { name: license.storeName }] },
            { licenseExpiry: newExpiryDate, licenseJwt: newJwt, status: 'active' }
        );

        // Audit Log
        await AuditLog.create({
            action: 'LICENSE_RENEWED',
            storeName: license.storeName,
            adminName: 'Techhansa Root SuperAdmin',
            details: `Renewed cryptographic lease for ${license.storeName} to ${newExpiryDate}.`
        });

        res.status(200).json({
            success: true,
            message: `License renewed until ${newExpiryDate}`,
            license: license,
            jwtToken: newJwt
        });
    } catch (error) {
        next(error);
    }
};

// ==========================================
// 8. GET PLATFORM HISTORY / AUDIT LOGS
// ==========================================
exports.getPlatformHistory = async (req, res, next) => {
    try {
        const history = await AuditLog.find().sort({ createdAt: -1 }).limit(100);
        res.status(200).json({
            success: true,
            count: history.length,
            data: history
        });
    } catch (error) {
        next(error);
    }
};

// ==========================================
// 9. DELETE STORE
// ==========================================
exports.deleteStore = async (req, res, next) => {
    try {
        const { id } = req.params;
        const store = await Store.findOne({ storeId: id }).catch(() => null) || await Store.findById(id).catch(() => null);
        if (!store) {
            return res.status(404).json({ success: false, message: 'Store not found' });
        }
        await Store.findByIdAndDelete(store._id);
        await License.deleteMany({ storeId: store.storeId });
        await AuditLog.create({
            action: 'STORE_DELETED',
            storeName: store.name || 'Unknown',
            adminName: 'Techhansa Root SuperAdmin',
            details: `Deleted store ${store.code} (${store.name}) and revoked associated licenses.`
        });
        res.status(200).json({ success: true, message: 'Store successfully deleted from platform' });
    } catch (error) {
        next(error);
    }
};
