const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const Store = require('../models/Store');
const AuditLog = require('../models/AuditLog');
const { PragatiTenant, PragatiUser } = require('../models/PragatiDb');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    console.error('FATAL: JWT_SECRET environment variable is missing.');
}

exports.loginStoreAdmin = async (req, res, next) => {
    try {
        const { slug, username, password } = req.body;
        if (!username || !password || !slug) {
            return res.status(400).json({ success: false, message: 'Please provide slug, username and password' });
        }

        // 1. Validate Tenant against Pragati
        const tenant = await PragatiTenant.findOne({ slug });
        if (!tenant) {
            return res.status(401).json({ success: false, message: 'Invalid credentials or workspace not found.' });
        }

        if (tenant.status !== 'active') {
            return res.status(403).json({
                error: 'Your account has been suspended or is inactive. Please contact Techhansa support.',
                code: 'TENANT_SUSPENDED',
            });
        }

        // 2. Validate User identity against Pragati
        const user = await PragatiUser.findOne({ entity_id: tenant.entity_id, username });
        if (!user) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        // 3. Verify Password
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        // 4. Ensure local store metadata exists (for frontend compatibility)
        let store = await Store.findOne({ slug });
        if (!store) {
            // Lazy provision basic metadata if missing
            store = await Store.create({
                slug,
                code: slug,
                storeId: slug,
                name: tenant.name || 'Store',
                entityId: tenant.entity_id,
                status: tenant.status
            });
        } else {
            let updated = false;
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

        // Generate JWT token
        const token = jwt.sign(
            { id: store._id, storeId: store.storeId, entityId: store.entityId, username: user.username, role: 'store_admin' },
            JWT_SECRET,
            { expiresIn: '1d' }
        );

        // Record audit log locally
        await AuditLog.create({
            action: 'STORE_ADMIN_LOGIN',
            storeName: store.name,
            adminName: user.username,
            details: `Store admin logged into frontdesk portal.`
        });

        res.status(200).json({
            success: true,
            token,
            store: {
                storeId: store.storeId,
                name: store.name,
                username: user.username,
                code: store.code,
                owner: store.owner || tenant.owner_name || ''
            }
        });
    } catch (error) {
        console.error('Login Error:', error);
        next(error);
    }
};

exports.loginFrontdesk = async (req, res, next) => {
    try {
        const { slug, username, password } = req.body;
        const Frontdesk = require('../models/Frontdesk');
        
        if (!username || !password || !slug) {
            return res.status(400).json({ success: false, message: 'Please provide slug, email and password' });
        }

        // 1. Validate Tenant against Pragati (Tenant status overrides local DB)
        const tenant = await PragatiTenant.findOne({ slug });
        if (!tenant) {
            return res.status(401).json({ success: false, message: 'Invalid workspace.' });
        }

        if (tenant.status !== 'active') {
            return res.status(403).json({
                error: 'Your account has been suspended or is inactive. Please contact Techhansa support.',
                code: 'TENANT_SUSPENDED',
            });
        }

        // 2. Frontdesk users are local to the store
        const frontdesk = await Frontdesk.findOne({ frontdeskEmail: username }).select('+password_hash +frontdeskPassword');
        if (!frontdesk) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        // Verify the frontdesk belongs to this tenant
        const store = await Store.findOne({ storeId: frontdesk.storeId });
        if (!store || store.slug !== slug) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        // Sync entityId locally if missing
        if (store.entityId !== tenant.entity_id) {
            store.entityId = tenant.entity_id;
            await store.save();
        }

        const isMatch = await bcrypt.compare(password, frontdesk.password_hash || '');
        if (!isMatch) {
            // Also check for plain text password to handle old unhashed records gracefully (optional but recommended for migration)
            if (frontdesk.frontdeskPassword !== password) {
                return res.status(401).json({ success: false, message: 'Invalid credentials' });
            } else {
                // Password was plain text and matched, let's hash it and save it for future logins
                frontdesk.frontdeskPassword = password; // pre-save hook will hash it and set password_hash
                await frontdesk.save();
            }
        }

        const token = jwt.sign(
            { id: frontdesk._id, storeId: frontdesk.storeId, entityId: store.entityId, username: frontdesk.frontdeskName, role: 'frontdesk' },
            JWT_SECRET,
            { expiresIn: '1d' }
        );

        res.status(200).json({
            success: true,
            token,
            user: {
                id: frontdesk._id,
                storeId: frontdesk.storeId,
                name: frontdesk.frontdeskName,
                email: frontdesk.frontdeskEmail,
                role: 'frontdesk'
            }
        });
    } catch (error) {
        console.error('Login Error:', error);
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

            let pragatiUser = await PragatiUser.findOne({ entity_id: entityId, username: req.user.superAdminUsername || req.user.username || req.user.name });
            if (!pragatiUser) {
                pragatiUser = await PragatiUser.findOne({ entity_id: entityId, role: 'Admin' });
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
