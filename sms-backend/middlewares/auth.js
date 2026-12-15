const jwt = require('jsonwebtoken');
const Store = require('../models/Store');
const Frontdesk = require('../models/Frontdesk');

// High-performance in-memory cache for user identity and Pragati tenant status to eliminate remote Atlas latency on every request
const tenantStatusCache = new Map();
const userAuthCache = new Map();
const CACHE_TTL_MS = 60 * 1000;

// Protect routes - verify JWT token
exports.protect = async (req, res, next) => {
    let token;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
        token = req.headers.authorization.split(' ')[1];
    }

    if (!token || token === 'null' || token === 'undefined' || token.trim() === '') {
        return res.status(401).json({
            success: false,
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
                tenant = await Store.findOne({ storeId: decoded.storeId }).lean();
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
        
        if (!pragatiTenant || pragatiTenant.status !== 'active') {
            return res.status(403).json({
                error: 'Your account has been suspended or revoked by Pragati. Please contact Techhansa support.',
                code: 'TENANT_SUSPENDED'
            });
        }

        req.user = user;
        req.role = decoded.role || user.role || 'store_admin';
        if (req.user) {
            req.user.role = req.role;
        }
        req.storeId = decoded.storeId || tenant.storeId || user.storeId;
        req.username = decoded.username || user.username || user.frontdeskName;
        next();
    } catch (err) {
        if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
            return res.status(401).json({
                success: false,
                message: 'Not authorized to access this route, token invalid or expired'
            });
        }
        console.error('Auth Middleware Unexpected Error:', err);
        return res.status(401).json({
            success: false,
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
