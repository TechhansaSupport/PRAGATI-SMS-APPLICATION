const Frontdesk = require('../models/Frontdesk');
const bcrypt = require('bcryptjs');

exports.createFrontdesk = async (req, res, next) => {
    try {
        const {
            frontdeskName,
            frontdeskEmail,
            frontdeskPassword,
            frontdeskContactNumber,
            permissions,
            status
        } = req.body;

        if (!frontdeskName || !frontdeskName.trim()) {
            return res.status(400).json({ success: false, error: 'Staff name is required' });
        }
        if (!frontdeskEmail || !frontdeskEmail.trim()) {
            return res.status(400).json({ success: false, error: 'Email address is required' });
        }
        if (!frontdeskPassword) {
            return res.status(400).json({ success: false, error: 'Password is required' });
        }

        const effectiveStoreId = req.storeId || req.user?.storeId || req.user?.slug || req.headers['x-store-id'];
        if (!effectiveStoreId) {
            return res.status(400).json({ success: false, error: 'Store ID is required to create staff' });
        }

        // Check if a staff account already exists with this email
        const existing = await Frontdesk.findOne({ frontdeskEmail: frontdeskEmail.toLowerCase().trim() });
        if (existing) {
            return res.status(400).json({ success: false, error: `A staff member with email '${frontdeskEmail}' already exists` });
        }

        const payload = {
            storeId: effectiveStoreId,
            frontdeskName: frontdeskName.trim(),
            frontdeskEmail: frontdeskEmail.toLowerCase().trim(),
            frontdeskPassword,
            plainPassword: frontdeskPassword,
            frontdeskContactNumber: (frontdeskContactNumber || '').trim(),
            permissions,
            status: status || 'active'
        };

        // Populate entity_id for Pragati
        const effectiveEntityId = (req.user && (req.user.entityId || req.user.entity_id)) || req.entityId;
        if (effectiveEntityId) {
            payload.entity_id = effectiveEntityId;
        }

        const frontdesk = await Frontdesk.create(payload);
        res.status(201).json({ success: true, data: frontdesk });
    } catch (error) {
        console.error('Error creating frontdesk staff:', error);
        if (error.code === 11000) {
            return res.status(400).json({ success: false, error: 'A staff member with this email already exists' });
        }
        if (error.name === 'ValidationError') {
            const msg = Object.values(error.errors).map(e => e.message).join(', ');
            return res.status(400).json({ success: false, error: msg });
        }
        res.status(500).json({ success: false, error: error.message || 'Failed to create user' });
    }
};

exports.getFrontdesks = async (req, res, next) => {
    try {
        const frontdesks = await Frontdesk.find({ storeId: req.storeId }).select('+plainPassword +frontdeskPassword').lean();
        const data = frontdesks.map(obj => {
            delete obj.password_hash;
            if (!obj.plainPassword) {
                if (obj.frontdeskPassword && !obj.frontdeskPassword.startsWith('$2')) {
                    obj.plainPassword = obj.frontdeskPassword;
                } else {
                    obj.plainPassword = '••••••••';
                }
            }
            return obj;
        });
        res.status(200).json({ success: true, count: data.length, data });
    } catch (error) {
        next(error);
    }
};

exports.getFrontdeskById = async (req, res, next) => {
    try {
        const frontdesk = await Frontdesk.findOne({ _id: req.params.id, storeId: req.storeId }).select('+plainPassword +frontdeskPassword');
        if (!frontdesk) {
            return res.status(404).json({ success: false, message: 'Frontdesk not found' });
        }
        res.status(200).json({ success: true, data: frontdesk });
    } catch (error) {
        next(error);
    }
};

exports.updateFrontdesk = async (req, res, next) => {
    try {
        const {
            frontdeskName,
            frontdeskEmail,
            frontdeskPassword,
            frontdeskContactNumber,
            permissions,
            status
        } = req.body;

        const updateData = {};
        if (frontdeskName !== undefined) updateData.frontdeskName = frontdeskName;
        if (frontdeskEmail !== undefined) updateData.frontdeskEmail = frontdeskEmail;
        if (frontdeskContactNumber !== undefined) updateData.frontdeskContactNumber = frontdeskContactNumber;
        if (permissions !== undefined) updateData.permissions = permissions;
        if (status !== undefined) updateData.status = status;

        if (frontdeskPassword && frontdeskPassword.trim() !== '') {
            updateData.plainPassword = frontdeskPassword;
            const salt = await bcrypt.genSalt(10);
            const hash = await bcrypt.hash(frontdeskPassword, salt);
            updateData.password_hash = hash;
            updateData.frontdeskPassword = hash;
        }

        const frontdesk = await Frontdesk.findOneAndUpdate(
            { _id: req.params.id, storeId: req.storeId },
            updateData,
            { new: true, runValidators: true }
        );

        if (!frontdesk) {
            return res.status(404).json({ success: false, message: 'Frontdesk not found' });
        }

        res.status(200).json({ success: true, data: frontdesk });
    } catch (error) {
        next(error);
    }
};

exports.deleteFrontdesk = async (req, res, next) => {
    try {
        const frontdesk = await Frontdesk.findOneAndDelete({ _id: req.params.id, storeId: req.storeId });
        if (!frontdesk) {
            return res.status(404).json({ success: false, message: 'Frontdesk not found' });
        }
        res.status(200).json({ success: true, message: 'Frontdesk deleted successfully' });
    } catch (error) {
        next(error);
    }
};
