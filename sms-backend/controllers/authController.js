const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const Store = require('../models/Store');
const AuditLog = require('../models/AuditLog');
const { PragatiTenant, PragatiUser } = require('../models/PragatiDb');
const { clearStoreAuthCache } = require('../middlewares/auth');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    console.error('FATAL: JWT_SECRET environment variable is missing.');
}

const ADMIN_SESSION_DURATION_MS = 24 * 60 * 60 * 1000;

const normalizeSlug = (rawSlug) => String(rawSlug || '').trim().toLowerCase();

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isLicenseExpired = (store, tenant) => {
    const rawExpiry = store?.licenseExpiry || tenant?.licenseExpiry || tenant?.license_expiry;
    if (!rawExpiry || typeof rawExpiry !== 'string') return false;
    const trimmed = rawExpiry.trim();
    if (!trimmed) return false;
    const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const expiryDate = dateOnlyMatch
        ? new Date(`${trimmed}T23:59:59.999Z`)
        : new Date(trimmed);
    if (Number.isNaN(expiryDate.getTime())) return false;
    return expiryDate.getTime() < Date.now();
};

const findTenantBySlug = async (rawSlug) => {
    const normalized = normalizeSlug(rawSlug);
    if (!normalized) return null;
    const exact = await PragatiTenant.findOne({ slug: normalized }).lean();
    if (exact) return exact;
    return await PragatiTenant.findOne({ slug: new RegExp(`^${escapeRegex(normalized)}$`, 'i') }).lean();
};

const findStoreByTenantOrSlug = async (rawSlug, entityId = null) => {
    const normalized = normalizeSlug(rawSlug);
    const orConditions = [];
    if (normalized) {
        orConditions.push({ slug: normalized });
        orConditions.push({ slug: new RegExp(`^${escapeRegex(normalized)}$`, 'i') });
    }
    if (entityId) {
        orConditions.push({ entityId });
    }
    if (orConditions.length === 0) return null;
    return await Store.findOne({ $or: orConditions });
};

const buildPublicStorePayload = (store, tenant, canonicalSlug) => ({
    storeId: store?.storeId || canonicalSlug,
    slug: normalizeSlug(store?.slug || tenant?.slug || canonicalSlug),
    code: store?.code || canonicalSlug.toUpperCase(),
    name: store?.name || tenant?.name || 'Verified Store',
    businessType: store?.businessType || 'Retail Store',
    city: store?.city || '',
    state: store?.state || '',
    status: store?.status || tenant?.status || 'active'
});

const hasValidAdminSession = (store) => {
    if (!store || store.isAdminLoggedIn !== true || !store.adminSessionId || !store.adminSessionExpiresAt) {
        return false;
    }
    return new Date(store.adminSessionExpiresAt) > new Date();
};

const clearExpiredAdminSessionIfNeeded = async (store) => {
    if (!store || store.isAdminLoggedIn !== true) return store;
    if (hasValidAdminSession(store)) return store;

    // Lazily reset stale DB flags if Admin's 24-hour session expired without explicit logout
    await Store.findOneAndUpdate(
        {
            storeId: store.storeId,
            adminSessionId: store.adminSessionId,
            isAdminLoggedIn: true
        },
        {
            $set: {
                isAdminLoggedIn: false,
                frontdeskAccessOpen: false,
                adminSessionId: null,
                adminSessionExpiresAt: null
            }
        }
    );
    clearStoreAuthCache(store.storeId);
    store.isAdminLoggedIn = false;
    store.frontdeskAccessOpen = false;
    store.adminSessionId = null;
    store.adminSessionExpiresAt = null;
    return store;
};

const evaluateFrontdeskAccess = (store) => {
    if (!hasValidAdminSession(store)) {
        return {
            allowed: false,
            code: 'ADMIN_NOT_LOGGED_IN',
            message: 'Your Store Admin is currently logged out. Frontdesk access is disabled.'
        };
    }
    if (store?.frontdeskAccessOpen !== true) {
        return {
            allowed: false,
            code: 'FRONTDESK_ACCESS_CLOSED',
            message: 'Frontdesk access has been closed by your Store Admin.'
        };
    }
    return { allowed: true };
};

const ensureAndSyncStore = async (slug, tenant) => {
    const canonicalSlug = normalizeSlug(tenant?.slug || slug);
    let store = await findStoreByTenantOrSlug(canonicalSlug, tenant?.entity_id);
    if (!store) {
        store = await Store.create({
            slug: canonicalSlug,
            code: canonicalSlug,
            storeId: canonicalSlug,
            name: tenant.name || 'Store',
            entityId: tenant.entity_id,
            status: tenant.status,
            isAdminLoggedIn: false,
            adminSessionId: null,
            adminSessionExpiresAt: null,
            frontdeskAccessOpen: false
        });
    } else {
        let updated = false;
        if (!store.slug) {
            store.slug = canonicalSlug;
            updated = true;
        }
        if (store.status !== tenant.status) {
            store.status = tenant.status;
            updated = true;
        }
        if (store.entityId !== tenant.entity_id) {
            store.entityId = tenant.entity_id;
            updated = true;
        }
        if (updated) await store.save();
    }
    return store;
};

const createAdminSessionAndRespond = async (store, tenant, user, res) => {
    const adminSessionId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + ADMIN_SESSION_DURATION_MS);

    // Replace any existing Admin session atomically; only one Admin session stays active per store
    const updatedStore = await Store.findOneAndUpdate(
        { storeId: store.storeId },
        {
            $set: {
                isAdminLoggedIn: true,
                adminSessionId,
                adminSessionExpiresAt: expiresAt,
                frontdeskAccessOpen: true,
                entityId: tenant.entity_id,
                status: tenant.status
            }
        },
        { new: true }
    );
    clearStoreAuthCache(store.storeId);

    const token = jwt.sign(
        {
            id: updatedStore._id,
            storeId: updatedStore.storeId,
            entityId: updatedStore.entityId,
            username: user.username,
            role: 'store_admin',
            sessionId: adminSessionId,
            adminSessionId
        },
        JWT_SECRET,
        { expiresIn: '1d' }
    );

    await AuditLog.create({
        action: 'STORE_ADMIN_LOGIN',
        storeName: updatedStore.name,
        adminName: user.username,
        details: `Store admin logged into portal (single active session replaced prior sessions).`
    });

    return res.status(200).json({
        success: true,
        role: 'admin',
        token,
        store: {
            storeId: updatedStore.storeId,
            slug: normalizeSlug(updatedStore.slug || updatedStore.storeId),
            name: updatedStore.name,
            username: user.username,
            code: updatedStore.code,
            owner: updatedStore.owner || tenant.owner_name || '',
            frontdeskAccessOpen: true
        }
    });
};

const verifyFrontdeskAndRespond = async ({ frontdesk, store, tenant, password, res }) => {
    if (frontdesk.status && frontdesk.status !== 'active') {
        return res.status(403).json({
            success: false,
            message: 'This frontdesk account is inactive or disabled.'
        });
    }

    const isMatch = await bcrypt.compare(password, frontdesk.password_hash || '');
    if (!isMatch) {
        if (frontdesk.frontdeskPassword !== password) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }
        // Legacy plaintext migration
        frontdesk.frontdeskPassword = password;
        await frontdesk.save();
    }

    await clearExpiredAdminSessionIfNeeded(store);
    const access = evaluateFrontdeskAccess(store);
    if (!access.allowed) {
        return res.status(403).json({
            success: false,
            code: access.code,
            message: access.message
        });
    }

    if (store.entityId !== tenant.entity_id) {
        store.entityId = tenant.entity_id;
        await store.save();
    }

    // Bind Frontdesk JWT expiry so it never outlives the active Admin's 24h window
    const remainingAdminSeconds = Math.max(
        1,
        Math.floor((new Date(store.adminSessionExpiresAt).getTime() - Date.now()) / 1000)
    );
    const token = jwt.sign(
        {
            id: frontdesk._id,
            storeId: frontdesk.storeId,
            entityId: store.entityId,
            username: frontdesk.frontdeskName,
            role: 'frontdesk',
            adminSessionId: store.adminSessionId
        },
        JWT_SECRET,
        { expiresIn: Math.min(24 * 60 * 60, remainingAdminSeconds) }
    );

    return res.status(200).json({
        success: true,
        role: 'frontdesk',
        token,
        user: {
            id: frontdesk._id,
            storeId: frontdesk.storeId,
            name: frontdesk.frontdeskName,
            email: frontdesk.frontdeskEmail,
            role: 'frontdesk'
        },
        store: {
            storeId: store.storeId,
            slug: normalizeSlug(store.slug || store.storeId),
            name: store.name,
            code: store.code
        }
    });
};

const findStoreAdminUser = async (entityId, username) => {
    const candidate = await PragatiUser.findOne({
        entity_id: entityId,
        username,
        role: { $ne: 'frontdesk' },
        frontdeskRole: { $ne: 'frontdesk' }
    });
    if (!candidate) return null;
    // Extra defensive guard since PragatiUser and Frontdesk share the 'users' collection
    if (
        String(candidate.role || '').toLowerCase() === 'frontdesk' ||
        String(candidate.frontdeskRole || '').toLowerCase() === 'frontdesk' ||
        Boolean(candidate.frontdeskEmail)
    ) {
        return null;
    }
    return candidate;
};

exports.verifyStore = async (req, res, next) => {
    try {
        const normalizedSlug = normalizeSlug(req.body?.slug);
        if (!normalizedSlug) {
            return res.status(400).json({
                success: false,
                verified: false,
                code: 'SLUG_REQUIRED',
                message: 'Please enter a valid store slug.'
            });
        }

        // Resolve strictly from server-side Pragati tenant registry; ignore any client-supplied tenant/store IDs
        const tenant = await findTenantBySlug(normalizedSlug);
        if (!tenant) {
            return res.status(404).json({
                success: false,
                verified: false,
                code: 'STORE_NOT_FOUND',
                message: 'Store not found. Please check your store slug and try again.'
            });
        }

        const canonicalSlug = normalizeSlug(tenant.slug || normalizedSlug);
        const store = await findStoreByTenantOrSlug(canonicalSlug, tenant.entity_id);

        if (tenant.status !== 'active' || store?.status === 'suspended') {
            return res.status(403).json({
                success: false,
                verified: false,
                code: 'TENANT_SUSPENDED',
                message: 'This store account has been suspended or is inactive. Please contact Techhansa support.'
            });
        }

        if (isLicenseExpired(store, tenant)) {
            return res.status(403).json({
                success: false,
                verified: false,
                code: 'TENANT_EXPIRED',
                message: 'This store license has expired. Please contact Techhansa support to renew.'
            });
        }

        const publicStore = buildPublicStorePayload(store, tenant, canonicalSlug);

        return res.status(200).json({
            success: true,
            verified: true,
            tenant: {
                slug: publicStore.slug,
                storeId: publicStore.storeId,
                code: publicStore.code
            },
            store: publicStore
        });
    } catch (error) {
        console.error('Verify Store Error:', error);
        next(error);
    }
};

exports.unifiedLogin = async (req, res, next) => {
    try {
        const slug = normalizeSlug(req.body.slug);
        const username = String(req.body.username || '').trim();
        const password = req.body.password || '';

        if (!username || !password || !slug) {
            return res.status(400).json({ success: false, message: 'Please provide workspace slug, ID and password' });
        }

        // 1. Validate Tenant strictly from normalized slug (never trust client tenant/store IDs)
        const tenant = await findTenantBySlug(slug);
        if (!tenant) {
            return res.status(401).json({ success: false, message: 'Invalid credentials or workspace not found.' });
        }

        const canonicalSlug = normalizeSlug(tenant.slug || slug);
        const existingStore = await findStoreByTenantOrSlug(canonicalSlug, tenant.entity_id);

        if (tenant.status !== 'active' || existingStore?.status === 'suspended') {
            return res.status(403).json({
                error: 'Your account has been suspended or is inactive. Please contact Techhansa support.',
                message: 'Your account has been suspended or is inactive. Please contact Techhansa support.',
                code: 'TENANT_SUSPENDED',
            });
        }

        if (isLicenseExpired(existingStore, tenant)) {
            return res.status(403).json({
                error: 'Your store license has expired. Please contact Techhansa support to renew.',
                message: 'Your store license has expired. Please contact Techhansa support to renew.',
                code: 'TENANT_EXPIRED',
            });
        }

        // 2. Check Store Admin identity first in PragatiUser (strictly excluding Frontdesk docs in shared 'users' collection)
        const adminUser = await findStoreAdminUser(tenant.entity_id, username);
        if (adminUser) {
            const isAdminMatch = await bcrypt.compare(password, adminUser.password_hash);
            if (!isAdminMatch) {
                return res.status(401).json({ success: false, message: 'Invalid credentials' });
            }
            const store = await ensureAndSyncStore(canonicalSlug, tenant);
            return await createAdminSessionAndRespond(store, tenant, adminUser, res);
        }

        // 3. Otherwise check Frontdesk identity scoped strictly to this tenant's storeId
        const Frontdesk = require('../models/Frontdesk');
        const store = existingStore;
        if (!store) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        const frontdesk = await Frontdesk.findOne({
            frontdeskEmail: username.toLowerCase(),
            storeId: store.storeId
        }).select('+password_hash +frontdeskPassword');

        if (!frontdesk) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        return await verifyFrontdeskAndRespond({ frontdesk, store, tenant, password, res });
    } catch (error) {
        console.error('Unified Login Error:', error);
        next(error);
    }
};

exports.loginStoreAdmin = async (req, res, next) => {
    try {
        const slug = normalizeSlug(req.body.slug);
        const username = String(req.body.username || '').trim();
        const password = req.body.password || '';
        if (!username || !password || !slug) {
            return res.status(400).json({ success: false, message: 'Please provide slug, username and password' });
        }

        // 1. Validate Tenant against Pragati
        const tenant = await findTenantBySlug(slug);
        if (!tenant) {
            return res.status(401).json({ success: false, message: 'Invalid credentials or workspace not found.' });
        }

        const canonicalSlug = normalizeSlug(tenant.slug || slug);
        const existingStore = await findStoreByTenantOrSlug(canonicalSlug, tenant.entity_id);

        if (tenant.status !== 'active' || existingStore?.status === 'suspended') {
            return res.status(403).json({
                error: 'Your account has been suspended or is inactive. Please contact Techhansa support.',
                message: 'Your account has been suspended or is inactive. Please contact Techhansa support.',
                code: 'TENANT_SUSPENDED',
            });
        }

        if (isLicenseExpired(existingStore, tenant)) {
            return res.status(403).json({
                error: 'Your store license has expired. Please contact Techhansa support to renew.',
                message: 'Your store license has expired. Please contact Techhansa support to renew.',
                code: 'TENANT_EXPIRED',
            });
        }

        // 2. Validate Admin identity against Pragati (never match Frontdesk records)
        const user = await findStoreAdminUser(tenant.entity_id, username);
        if (!user) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        // 3. Verify Password
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        // 4. Ensure local store metadata exists & create active admin session
        const store = await ensureAndSyncStore(canonicalSlug, tenant);
        return await createAdminSessionAndRespond(store, tenant, user, res);
    } catch (error) {
        console.error('Login Error:', error);
        next(error);
    }
};

exports.loginFrontdesk = async (req, res, next) => {
    try {
        const slug = normalizeSlug(req.body.slug);
        const username = String(req.body.username || '').trim();
        const password = req.body.password || '';
        const Frontdesk = require('../models/Frontdesk');
        
        if (!username || !password || !slug) {
            return res.status(400).json({ success: false, message: 'Please provide slug, email and password' });
        }

        // 1. Validate Tenant against Pragati (Tenant status overrides local DB)
        const tenant = await findTenantBySlug(slug);
        if (!tenant) {
            return res.status(401).json({ success: false, message: 'Invalid workspace.' });
        }

        const canonicalSlug = normalizeSlug(tenant.slug || slug);
        const store = await findStoreByTenantOrSlug(canonicalSlug, tenant.entity_id);

        if (tenant.status !== 'active' || store?.status === 'suspended') {
            return res.status(403).json({
                error: 'Your account has been suspended or is inactive. Please contact Techhansa support.',
                message: 'Your account has been suspended or is inactive. Please contact Techhansa support.',
                code: 'TENANT_SUSPENDED',
            });
        }

        if (isLicenseExpired(store, tenant)) {
            return res.status(403).json({
                error: 'Your store license has expired. Please contact Techhansa support to renew.',
                message: 'Your store license has expired. Please contact Techhansa support to renew.',
                code: 'TENANT_EXPIRED',
            });
        }

        if (!store) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        // 2. Frontdesk users are scoped strictly to this tenant's storeId
        const frontdesk = await Frontdesk.findOne({
            frontdeskEmail: username.toLowerCase(),
            storeId: store.storeId
        }).select('+password_hash +frontdeskPassword');
        if (!frontdesk) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        return await verifyFrontdeskAndRespond({ frontdesk, store, tenant, password, res });
    } catch (error) {
        console.error('Login Error:', error);
        next(error);
    }
};

exports.logout = async (req, res, next) => {
    try {
        const cleanRole = String(req.role || '').toLowerCase().replace(/[\s-_]+/g, '');
        if (cleanRole === 'storeadmin' || cleanRole === 'admin') {
            const callerSessionId = req.adminSessionId || req.sessionId;
            if (!callerSessionId) {
                return res.status(401).json({
                    success: false,
                    code: 'ADMIN_SESSION_REVOKED',
                    message: 'Your admin session is missing or invalid.'
                });
            }

            // Atomic conditional update ensures an older token can never clear a newer Admin session
            const updatedStore = await Store.findOneAndUpdate(
                {
                    storeId: req.storeId,
                    adminSessionId: callerSessionId
                },
                {
                    $set: {
                        isAdminLoggedIn: false,
                        frontdeskAccessOpen: false,
                        adminSessionId: null,
                        adminSessionExpiresAt: null
                    }
                },
                { new: true }
            ).lean();

            if (!updatedStore) {
                return res.status(401).json({
                    success: false,
                    code: 'ADMIN_SESSION_REPLACED',
                    message: 'Your session was already replaced by another login.'
                });
            }

            clearStoreAuthCache(req.storeId);
        }
        return res.status(200).json({ success: true, message: 'Logged out successfully' });
    } catch (error) {
        next(error);
    }
};

exports.getFrontdeskAccessStatus = async (req, res, next) => {
    try {
        const store = await Store.findOne({ storeId: req.storeId })
            .select('storeId isAdminLoggedIn adminSessionId adminSessionExpiresAt frontdeskAccessOpen')
            .lean();
        if (!store) {
            return res.status(404).json({ success: false, message: 'Store not found' });
        }
        await clearExpiredAdminSessionIfNeeded(store);
        return res.status(200).json({
            success: true,
            valid: true,
            role: req.role,
            adminLoggedIn: hasValidAdminSession(store),
            frontdeskAccessOpen: Boolean(store.frontdeskAccessOpen)
        });
    } catch (error) {
        next(error);
    }
};

exports.setFrontdeskAccessStatus = async (req, res, next) => {
    try {
        if (typeof req.body?.isOpen !== 'boolean') {
            return res.status(400).json({ success: false, message: 'Please provide boolean isOpen value' });
        }
        const callerSessionId = req.adminSessionId || req.sessionId;
        const store = await Store.findOneAndUpdate(
            {
                storeId: req.storeId,
                isAdminLoggedIn: true,
                adminSessionId: callerSessionId,
                adminSessionExpiresAt: { $gt: new Date() }
            },
            { $set: { frontdeskAccessOpen: req.body.isOpen } },
            { new: true }
        ).select('isAdminLoggedIn adminSessionId adminSessionExpiresAt frontdeskAccessOpen').lean();

        if (!store) {
            const exists = await Store.exists({ storeId: req.storeId });
            if (!exists) {
                return res.status(404).json({ success: false, message: 'Store not found' });
            }
            return res.status(401).json({
                success: false,
                code: 'ADMIN_SESSION_REPLACED',
                message: 'Your session has expired because your account was logged in from another device.'
            });
        }
        clearStoreAuthCache(req.storeId);
        return res.status(200).json({
            success: true,
            adminLoggedIn: hasValidAdminSession(store),
            frontdeskAccessOpen: Boolean(store.frontdeskAccessOpen)
        });
    } catch (error) {
        next(error);
    }
};

exports.changeCredentials = async (req, res, next) => {
    try {
        const { currentPassword, newUsername, newPassword } = req.body;
        
        if (!currentPassword || !newPassword) {
            return res.status(400).json({ success: false, message: 'Please provide both your current password and a new password' });
        }

        if (req.user.role === 'store_admin') {
            // Update in PragatiDB (Authoritative Source)
            const tenant = await PragatiTenant.findOne({ slug: req.user.slug || req.user.storeId });
            const entityId = tenant?.entity_id || req.user.entityId;

            if (!entityId) {
                return res.status(400).json({ success: false, message: 'Could not resolve entityId' });
            }

            const targetUsername = req.username || req.user.superAdminUsername || req.user.username || req.user.name;
            let pragatiUser = await PragatiUser.findOne({ entity_id: entityId, username: targetUsername });
            if (!pragatiUser) {
                pragatiUser = await PragatiUser.findOne({
                    entity_id: entityId,
                    role: { $in: ['Admin', 'admin', 'store_admin', 'Store Admin'] }
                });
            }

            if (!pragatiUser) {
                return res.status(404).json({ success: false, message: 'Admin user not found in PragatiDB' });
            }

            // Verify current password
            const isMatch = await bcrypt.compare(currentPassword, pragatiUser.password_hash);
            if (!isMatch) {
                return res.status(401).json({ success: false, message: 'Current password does not match' });
            }

            if (newUsername) {
                pragatiUser.username = newUsername;
            }
            pragatiUser.password_hash = await bcrypt.hash(newPassword, 10);
            await pragatiUser.save();

            return res.status(200).json({ success: true, message: 'Credentials updated successfully in Pragati' });

        } else if (req.user.role === 'frontdesk') {
            // Update local frontdesk model
            const Frontdesk = require('../models/Frontdesk');
            const frontdesk = await Frontdesk.findById(req.user._id).select('+password_hash +frontdeskPassword');
            if (!frontdesk) {
                return res.status(404).json({ success: false, message: 'Frontdesk user not found' });
            }

            // Verify current password
            const isMatch = await bcrypt.compare(currentPassword, frontdesk.password_hash || frontdesk.frontdeskPassword || '');
            if (!isMatch) {
                return res.status(401).json({ success: false, message: 'Current password does not match' });
            }

            if (newUsername) {
                frontdesk.frontdeskEmail = newUsername;
            }
            const salt = await bcrypt.genSalt(10);
            const hash = await bcrypt.hash(newPassword, salt);
            frontdesk.password_hash = hash;
            frontdesk.frontdeskPassword = hash;
            await frontdesk.save();

            return res.status(200).json({ success: true, message: 'Credentials updated successfully' });
        } else {
            return res.status(403).json({ success: false, message: 'Unauthorized role' });
        }
    } catch (error) {
        console.error('Change Credentials Error:', error);
        next(error);
    }
};
