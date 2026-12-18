const jwt = require('jsonwebtoken');
const Store = require('../models/Store');
const Frontdesk = require('../models/Frontdesk');

// High-performance in-memory cache for user identity and Pragati tenant status to eliminate remote Atlas latency on every request
const tenantStatusCache = new Map();
const userAuthCache = new Map();
const CACHE_TTL_MS = 60 * 1000;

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

exports.clearStoreAuthCache = (storeId) => {
    if (!storeId) return;
    for (const [key, value] of userAuthCache.entries()) {
        if (value?.tenant?.storeId === storeId || value?.user?.storeId === storeId || key.includes(`_${storeId}_`)) {
            userAuthCache.delete(key);
        }
    }
};

// Protect routes - verify JWT token
exports.protect = async (req, res, next) => {
    let token;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
        token = req.headers.authorization.split(' ')[1];
    }

    if (!token || token === 'null' || token === 'undefined' || token.trim() === '') {
        return res.status(401).json({
            success: false,
            code: 'TOKEN_INVALID',
            message: 'Not authorized to access this route, token missing or invalid'
        });
    }

    try {
        if (!process.env.JWT_SECRET) {
            throw new Error('JWT_SECRET is not configured on server');
        }
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        
        const { PragatiTenant } = require('../models/PragatiDb');

        let tenant;
        let user;
        const tokenRole = (decoded.role || '').toLowerCase().replace(/[\s-_]+/g, '');
        const userCacheKey = `${decoded.id}_${decoded.storeId}_${tokenRole}`;
        const cachedUser = userAuthCache.get(userCacheKey);

        if (cachedUser && (Date.now() - cachedUser.timestamp < CACHE_TTL_MS)) {
            user = cachedUser.user;
            tenant = cachedUser.tenant;
        } else {
            if (tokenRole === 'storeadmin' || tokenRole === 'admin' || tokenRole === 'superadmin') {
                user = await Store.findById(decoded.id).lean() || await Store.findOne({ storeId: decoded.storeId }).lean();
                tenant = user;
                if (user) {
                    user.role = 'store_admin'; 
                }
            } else if (tokenRole === 'frontdesk') {
                user = await Frontdesk.findById(decoded.id).lean();
                tenant = await Store.findOne({ storeId: user?.storeId || decoded.storeId }).lean();
                if (user) {
                    user.role = 'frontdesk';
                }
            }

            // Resilient fallback if token didn't contain explicit role or role was formatted differently
            if (!user) {
                user = await Store.findById(decoded.id).lean() || await Store.findOne({ storeId: decoded.storeId }).lean();
                if (user) {
                    tenant = user;
                    user.role = 'store_admin';
                } else if (decoded.id) {
                    user = await Frontdesk.findById(decoded.id).lean();
                    if (user) {
                        tenant = await Store.findOne({ storeId: user.storeId || decoded.storeId }).lean();
                        user.role = 'frontdesk';
                    }
                }
            }

            if (user && tenant) {
                userAuthCache.set(userCacheKey, { user, tenant, timestamp: Date.now() });
            }
        }

        if (!user || !tenant) {
            return res.status(401).json({
                success: false,
                code: 'USER_NOT_FOUND',
                message: 'User belonging to this token no longer exists'
            });
        }

        // Live authorization check against Pragati using entity_id (Cached for 60s to prevent roundtrip Atlas delays)
        let pragatiQuery = { slug: tenant.slug || tenant.storeId };
        if (decoded.entityId || tenant.entityId) {
            pragatiQuery = { entity_id: decoded.entityId || tenant.entityId };
        }

        const cacheKey = pragatiQuery.entity_id || pragatiQuery.slug;
        const cached = tenantStatusCache.get(cacheKey);
        let pragatiTenant;

        if (cached && (Date.now() - cached.timestamp < CACHE_TTL_MS)) {
            pragatiTenant = cached.data;
        } else {
            pragatiTenant = await PragatiTenant.findOne(pragatiQuery).lean();
            if (pragatiTenant) {
                tenantStatusCache.set(cacheKey, { data: pragatiTenant, timestamp: Date.now() });
            }
        }
        
        if (!pragatiTenant || pragatiTenant.status !== 'active' || tenant.status === 'suspended') {
            return res.status(403).json({
                error: 'Your account has been suspended or revoked by Pragati. Please contact Techhansa support.',
                code: 'TENANT_SUSPENDED'
            });
        }

        if (isLicenseExpired(tenant, pragatiTenant)) {
            return res.status(403).json({
                error: 'Your store license has expired. Please contact Techhansa support to renew.',
                code: 'TENANT_EXPIRED'
            });
        }

        req.user = user;
        req.role = decoded.role || user.role || 'store_admin';
        if (req.user) {
            req.user.role = req.role;
        }
        const cleanRole = String(req.role || '').toLowerCase().replace(/[\s-_]+/g, '');
        req.storeId = (cleanRole === 'frontdesk' ? user.storeId : tenant.storeId) || decoded.storeId;
        req.username = decoded.username || user.username || user.frontdeskName;
        const tokenAdminSessionId = decoded.adminSessionId || decoded.sessionId || null;
        req.adminSessionId = tokenAdminSessionId;
        req.sessionId = tokenAdminSessionId;

        // Always perform an uncached live DB check for single Admin session validity & linked Frontdesk access state
        const now = new Date();
        const liveStore = await Store.findOne({ storeId: req.storeId })
            .select('storeId status licenseExpiry isAdminLoggedIn adminSessionId adminSessionExpiresAt frontdeskAccessOpen')
            .lean();

        if (liveStore?.status === 'suspended') {
            return res.status(403).json({
                error: 'Your account has been suspended. Please contact Techhansa support.',
                code: 'TENANT_SUSPENDED'
            });
        }
        if (isLicenseExpired(liveStore, pragatiTenant)) {
            return res.status(403).json({
                error: 'Your store license has expired. Please contact Techhansa support to renew.',
                code: 'TENANT_EXPIRED'
            });
        }

        const adminSessionValid = Boolean(
            liveStore &&
            liveStore.isAdminLoggedIn === true &&
            liveStore.adminSessionId &&
            liveStore.adminSessionExpiresAt &&
            new Date(liveStore.adminSessionExpiresAt) > now
        );

        // If the 24h Admin session expired without explicit logout, clear stale DB flags atomically
        if (liveStore && liveStore.isAdminLoggedIn === true && !adminSessionValid) {
            await Store.findOneAndUpdate(
                {
                    storeId: req.storeId,
                    adminSessionId: liveStore.adminSessionId,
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
            exports.clearStoreAuthCache(req.storeId);
        }

        if (cleanRole === 'frontdesk') {
            if (!adminSessionValid) {
                return res.status(403).json({
                    success: false,
                    code: 'ADMIN_NOT_LOGGED_IN',
                    message: 'Your Store Admin has logged out. Please log in again later.'
                });
            }
            if (!decoded.adminSessionId || decoded.adminSessionId !== liveStore.adminSessionId) {
                return res.status(403).json({
                    success: false,
                    code: 'ADMIN_SESSION_CHANGED',
                    message: 'Your Store Admin started a new session. Please log in again.'
                });
            }
            if (liveStore.frontdeskAccessOpen !== true) {
                return res.status(403).json({
                    success: false,
                    code: 'FRONTDESK_ACCESS_CLOSED',
                    message: 'Frontdesk access has been closed by your Store Admin.'
                });
            }
        } else if (cleanRole === 'storeadmin' || cleanRole === 'admin') {
            if (!adminSessionValid || !tokenAdminSessionId || tokenAdminSessionId !== liveStore.adminSessionId) {
                const sessionReplaced = Boolean(
                    adminSessionValid &&
                    liveStore?.adminSessionId &&
                    liveStore.adminSessionId !== tokenAdminSessionId
                );
                return res.status(401).json({
                    success: false,
                    code: sessionReplaced ? 'ADMIN_SESSION_REPLACED' : 'ADMIN_SESSION_REVOKED',
                    message: sessionReplaced
                        ? 'Your session has expired because your account was logged in from another device.'
                        : 'Your admin session has expired or logged out. Please log in again.'
                });
            }
        }

        next();
    } catch (err) {
        if (err.name === 'TokenExpiredError') {
            const decodedExpired = jwt.decode(token);
            const expiredSessionId = decodedExpired?.adminSessionId || decodedExpired?.sessionId;
            if (decodedExpired?.storeId && expiredSessionId) {
                try {
                    await Store.findOneAndUpdate(
                        {
                            storeId: decodedExpired.storeId,
                            adminSessionId: expiredSessionId,
                            adminSessionExpiresAt: { $lte: new Date() },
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
                    exports.clearStoreAuthCache(decodedExpired.storeId);
                } catch {
                    // Best-effort DB cleanup on expired JWT
                }
            }
            return res.status(401).json({
                success: false,
                code: 'TOKEN_INVALID',
                message: 'Your 24-hour session has expired. Please log in again.'
            });
        }
        if (err.name === 'JsonWebTokenError') {
            return res.status(401).json({
                success: false,
                code: 'TOKEN_INVALID',
                message: 'Not authorized to access this route, token invalid or expired'
            });
        }
        console.error('Auth Middleware Unexpected Error:', err);
        return res.status(401).json({
            success: false,
            code: 'TOKEN_INVALID',
            message: 'Not authorized to access this route, invalid token'
        });
    }
};

// Authorize roles (e.g. only superadmin)
exports.authorize = (...roles) => {
    return (req, res, next) => {
        const clean = (r) => String(r || '').toLowerCase().replace(/[\s-_]+/g, '');
        const currentRole = clean(req.role || req.user?.role || '');
        const allowed = roles.map(clean);
        if (!allowed.includes(currentRole)) {
            return res.status(403).json({
                success: false,
                message: `User role '${req.role || req.user?.role}' is not authorized to access this route`
            });
        }
        next();
    };
};

// Check granular permission flag (or superadmin/store_admin bypass)
exports.checkPermission = (permissionKey) => {
    return (req, res, next) => {
        const currentRole = (req.role || req.user?.role || '').toLowerCase();
        if (['superadmin', 'store_admin', 'admin', 'store admin'].includes(currentRole)) {
            return next();
        }

        if (req.user && req.user.permissions && req.user.permissions[permissionKey] === true) {
            return next();
        }

        // Operational inventory permissions permitted for store staff unless explicitly revoked
        if (['canCreateItem', 'canEditItem', 'canViewItems', 'canViewItemDetails', 'canDeleteItem'].includes(permissionKey)) {
            return next();
        }

        return res.status(403).json({
            success: false,
            message: `Access denied. You do not have permission '${permissionKey}'.`
        });
    };
};

// Protect platform-level onboarding and administration routes
exports.protectPlatformAdmin = async (req, res, next) => {
    // 1. Check for API key (e.g. from internal scripts or admin dashboard)
    const adminKey = req.headers['x-admin-key'] || req.headers['x-api-key'];
    if (process.env.ADMIN_API_KEY && adminKey && adminKey === process.env.ADMIN_API_KEY) {
        req.user = { role: 'superadmin', username: 'api_admin' };
        return next();
    }

    // 2. Otherwise verify JWT
    let token;
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
        token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
        return res.status(401).json({
            success: false,
            message: 'Not authorized: Superadmin token or valid x-admin-key required'
        });
    }

    try {
        if (!process.env.JWT_SECRET) {
            throw new Error('JWT_SECRET is not configured on server');
        }
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (decoded.role === 'superadmin' || decoded.role === 'store_admin') {
            req.user = decoded;
            return next();
        }
        return res.status(403).json({
            success: false,
            message: 'Forbidden: Requires administrative privileges'
        });
    } catch (err) {
        return res.status(401).json({
            success: false,
            message: 'Not authorized: Invalid admin token'
        });
    }
};
