const Store = require('../models/Store');
const StoreAudit = require('../models/StoreAudit');

const storeCache = new Map();
const STORE_CACHE_TTL_MS = 30 * 1000;

exports.getStoreInfo = async (req, res, next) => {
    try {
        const cached = storeCache.get(req.storeId);
        if (cached && (Date.now() - cached.timestamp < STORE_CACHE_TTL_MS)) {
            return res.status(200).json({ success: true, data: cached.data });
        }

        let store = await Store.findOne({ storeId: req.storeId }).lean();
        if (!store) {
            return res.status(404).json({ success: false, error: 'Store not found' });
        }
        if (!store.owner) {
            const { PragatiTenant } = require('../models/PragatiDb');
            const tenant = await PragatiTenant.findOne({ slug: store.slug || req.storeId }).lean();
            if (tenant && tenant.owner_name) {
                await Store.updateOne({ _id: store._id }, { $set: { owner: tenant.owner_name } });
                store.owner = tenant.owner_name;
            }
        }
        storeCache.set(req.storeId, { data: store, timestamp: Date.now() });
        res.status(200).json({ success: true, data: store });
    } catch (error) {
        next(error);
    }
};

exports.updateStoreInfo = async (req, res, next) => {
    try {
        storeCache.delete(req.storeId);
        // Prevent updating sensitive fields
        const { storeId, entityId, code, status, licenseKey, licenseJwt, licenseExpiry, ...updateFields } = req.body;
        
        const store = await Store.findOneAndUpdate(
            { storeId: req.storeId },
            updateFields,
            { new: true, runValidators: true }
        );

        if (!store) {
            return res.status(404).json({ success: false, error: 'Store not found' });
        }

        // If owner name was updated, propagate to item audit logs
        if (updateFields.owner && updateFields.owner.trim()) {
            await StoreAudit.updateMany(
                { storeId: req.storeId, type: { $in: ['CREATE', 'UPDATE', 'DELETE', 'CREATE_OR_UPDATE'] } },
                { $set: { admin: updateFields.owner.trim() } }
            );
        }

        res.status(200).json({ success: true, data: store, message: 'Store profile updated successfully' });
    } catch (error) {
        next(error);
    }
};

exports.addCustomField = async (req, res, next) => {
    try {
        const { name, label, type, options, config, applicableCategories, showOnFrontdesk, showOnInvoice } = req.body;
        
        if (!name || !label) {
            return res.status(400).json({ success: false, error: 'Name and label are required' });
        }

        const store = await Store.findOne({ storeId: req.storeId });
        if (!store) {
            return res.status(404).json({ success: false, error: 'Store not found' });
        }

        const existingIndex = store.productCustomFields.findIndex(f => f.name === name);
        const fieldData = {
            name,
            label,
            type: type || 'text',
            options: options || [],
            config: config || {},
            applicableCategories: applicableCategories || [],
            showOnFrontdesk: Boolean(showOnFrontdesk),
            showOnInvoice: Boolean(showOnInvoice)
        };

        if (existingIndex !== -1) {
            // Update existing custom field seamlessly instead of erroring with 400
            const currentObj = typeof store.productCustomFields[existingIndex].toObject === 'function'
                ? store.productCustomFields[existingIndex].toObject()
                : store.productCustomFields[existingIndex];
            store.productCustomFields[existingIndex] = { ...currentObj, ...fieldData };
        } else {
            store.productCustomFields.push(fieldData);
        }

        await store.save();
        storeCache.delete(req.storeId);

        res.status(200).json({ success: true, data: store.productCustomFields });
    } catch (error) {
        next(error);
    }
};

exports.deleteCustomField = async (req, res, next) => {
    try {
        const { name } = req.params;

        const store = await Store.findOne({ storeId: req.storeId });
        if (!store) {
            return res.status(404).json({ success: false, error: 'Store not found' });
        }

        store.productCustomFields = store.productCustomFields.filter(f => f.name !== name);
        await store.save();
        storeCache.delete(req.storeId);

        res.status(200).json({ success: true, data: store.productCustomFields });
    } catch (error) {
        next(error);
    }
};

exports.testEmail = async (req, res, next) => {
    try {
        const { 
            emailProvider, 
            apiKey, 
            fromEmail, 
            smtpHost, 
            smtpPort, 
            smtpSecure, 
            smtpUser, 
            smtpPass, 
            testRecipient 
        } = req.body;

        const store = await Store.findOne({ storeId: req.storeId });
        const effectiveProvider = emailProvider || store?.emailProvider || 'resend';

        const tempStore = {
            name: store?.name || 'Store',
            storeId: store?.storeId || req.storeId,
            emailProvider: effectiveProvider,
            emailApiKey: apiKey !== undefined ? apiKey : store?.emailApiKey,
            emailFrom: fromEmail !== undefined ? fromEmail : store?.emailFrom,
            smtpHost: smtpHost !== undefined ? smtpHost : store?.smtpHost,
            smtpPort: smtpPort !== undefined ? smtpPort : store?.smtpPort,
            smtpSecure: smtpSecure !== undefined ? smtpSecure : store?.smtpSecure,
            smtpUser: smtpUser !== undefined ? smtpUser : store?.smtpUser,
            smtpPass: smtpPass !== undefined ? smtpPass : store?.smtpPass
        };

        const recipient = (testRecipient && testRecipient.trim()) || store?.email || 'delivered@resend.dev';
        const { sendStoreEmail, getStoreEmailConfig } = require('../services/communicationService');
        const config = getStoreEmailConfig(tempStore);

        if (effectiveProvider === 'smtp' && !config.isConfigured) {
            return res.status(400).json({ 
                success: false, 
                message: 'Incomplete SMTP settings. Please provide SMTP Host, Port, Username and Password.' 
            });
        }
        if (effectiveProvider === 'resend' && !config.apiKey) {
            return res.status(400).json({ 
                success: false, 
                message: 'No Email API Key provided or found in store settings.' 
            });
        }

        const providerLabel = effectiveProvider === 'smtp' ? `Custom SMTP (${config.smtpHost}:${config.smtpPort})` : 'Resend API';

        const html = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #eadace; border-radius: 12px; background-color: #faf6f0;">
                <h2 style="color: #c09460; margin: 0 0 12px;">Email Integration Test Successful</h2>
                <p style="color: #44403c; font-size: 14px; line-height: 1.6; margin: 0 0 16px;">
                    Congratulations! Your store's email delivery system is properly configured via <strong>${providerLabel}</strong>.
                </p>
                <div style="background-color: #ffffff; padding: 14px; border-radius: 8px; border: 1px solid #eadace; font-size: 13px; color: #1c1917;">
                    <div><strong>Store Name:</strong> ${tempStore.name}</div>
                    <div style="margin-top: 6px;"><strong>Delivery Provider:</strong> ${providerLabel}</div>
                    <div style="margin-top: 6px;"><strong>Sender (From):</strong> <code>${config.from}</code></div>
                    <div style="margin-top: 6px;"><strong>Recipient (To):</strong> <code>${recipient}</code></div>
                </div>
                <p style="color: #78716c; font-size: 12px; margin-top: 18px; margin-bottom: 0;">
                    Automated invoices and return vouchers will now be delivered to your customers using these settings.
                </p>
            </div>
        `;

        await sendStoreEmail({
            store: tempStore,
            to: recipient,
            subject: `Test Email from ${tempStore.name} [${effectiveProvider.toUpperCase()} Verified]`,
            html
        });

        res.status(200).json({ 
            success: true, 
            message: `Test email sent successfully to ${recipient} via ${providerLabel}!` 
        });
    } catch (error) {
        console.error('Test email error:', error);
        res.status(400).json({ 
            success: false, 
            message: error.resendError?.message || error.message || 'Failed to send test email' 
        });
    }
};

exports.testWhatsApp = async (req, res, next) => {
    try {
        const { apiKey, apiUrl, testPhone } = req.body;
        const store = await Store.findOne({ storeId: req.storeId });

        const tempStore = {
            name: store?.name || 'Store',
            storeId: store?.storeId || req.storeId,
            whatsappApiKey: apiKey !== undefined ? apiKey : store?.whatsappApiKey,
            whatsappApiUrl: apiUrl !== undefined ? apiUrl : store?.whatsappApiUrl
        };

        const recipient = (testPhone && testPhone.trim()) || store?.phone;
        if (!recipient || recipient === 'N/A') {
            return res.status(400).json({ 
                success: false, 
                message: 'Please provide a test phone number to send WhatsApp test message.' 
            });
        }

        const { sendStoreWhatsApp } = require('../services/communicationService');
        const testMsg = `*Test Message from ${tempStore.name}*\nYour WhatsApp integration has been verified successfully!\nInvoices and alerts will be sent using these gateway settings.`;

        const result = await sendStoreWhatsApp({
            store: tempStore,
            to: recipient,
            message: testMsg
        });

        if (result.live) {
            res.status(200).json({ 
                success: true, 
                message: `Test WhatsApp message sent successfully to ${recipient}.` 
            });
        } else {
            res.status(200).json({ 
                success: true, 
                message: `WhatsApp verified in mock/demo mode for ${recipient}. Provide a Gateway URL to dispatch live messages.` 
            });
        }
    } catch (error) {
        console.error('Test WhatsApp error:', error);
        res.status(400).json({ 
            success: false, 
            message: error.response?.data?.message || error.message || 'Failed to send test WhatsApp message' 
        });
    }
};
