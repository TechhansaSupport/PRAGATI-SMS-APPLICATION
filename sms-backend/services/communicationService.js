const { Resend } = require('resend');
const nodemailer = require('nodemailer');
const axios = require('axios');

/**
 * Normalizes and formats the sender 'From' address for emails.
 * Handles:
 * - Domain only: "mycompany.com" => "Store Name <billing@mycompany.com>"
 * - Email only: "invoices@mycompany.com" => "Store Name <invoices@mycompany.com>"
 * - Preformatted: "Store Name <invoices@mycompany.com>" => unchanged
 * - Empty / undefined: Fallback to 'onboarding@resend.dev'
 */
const resolveFromEmail = (configuredFrom, storeName = 'Store') => {
    let clean = (configuredFrom || '').trim();
    if (!clean) {
        return 'onboarding@resend.dev';
    }

    // Already in 'Name <email@domain.com>' format
    if (clean.includes('<') && clean.includes('>')) {
        return clean;
    }

    const cleanStoreName = (storeName || 'Store').replace(/[<>\"]/g, '').trim();

    // User provided just a domain name (no '@'), e.g. "techhansa.com" or "mystore.in"
    if (!clean.includes('@')) {
        const domain = clean.replace(/^[./@]+|[./@]+$/g, '');
        return `${cleanStoreName} <billing@${domain}>`;
    }

    // User provided an email address without display name, e.g. "billing@techhansa.com"
    return `${cleanStoreName} <${clean}>`;
};

/**
 * Returns the effective email configuration strictly from the store profile.
 * No environment variable fallback — store admin MUST provide their own credentials.
 */
const getStoreEmailConfig = (store) => {
    const provider = store?.emailProvider === 'smtp' ? 'smtp' : 'resend';

    if (provider === 'smtp') {
        const smtpHost = (store?.smtpHost || '').trim();
        const smtpPort = parseInt(store?.smtpPort, 10) || 587;
        const smtpSecure = Boolean(store?.smtpSecure || smtpPort === 465);
        const smtpUser = (store?.smtpUser || '').trim();
        const smtpPass = (store?.smtpPass || '').trim();
        const from = resolveFromEmail(store?.emailFrom || smtpUser, store?.name);
        const isConfigured = Boolean(smtpHost && smtpUser && smtpPass);

        return {
            provider: 'smtp',
            smtpHost,
            smtpPort,
            smtpSecure,
            smtpUser,
            smtpPass,
            from,
            isConfigured
        };
    }

    // Resend Provider — strictly requires API key from store profile
    const apiKey = (store?.emailApiKey || '').trim();
    const from = resolveFromEmail(store?.emailFrom, store?.name);
    return {
        provider: 'resend',
        apiKey,
        from,
        isConfigured: Boolean(apiKey)
    };
};

/**
 * Returns the effective WhatsApp configuration strictly from the store profile.
 */
const getStoreWhatsAppConfig = (store) => {
    const apiKey = (store?.whatsappApiKey || '').trim();
    const apiUrl = (store?.whatsappApiUrl || '').trim();
    return {
        apiKey,
        apiUrl,
        isConfigured: Boolean(apiKey)
    };
};

/**
 * Sends an email via either Custom SMTP or Resend using store-specific credentials.
 * Throws an explicit error if the store admin has not configured their credentials.
 */
const sendStoreEmail = async ({ store, to, subject, html, attachments = [] }) => {
    const config = getStoreEmailConfig(store);

    if (config.provider === 'smtp') {
        if (!config.isConfigured) {
            throw new Error('Email service not configured. Please enter your SMTP Host, Username and Password in Store Profile.');
        }

        const transporter = nodemailer.createTransport({
            host: config.smtpHost,
            port: config.smtpPort,
            secure: config.smtpSecure,
            auth: {
                user: config.smtpUser,
                pass: config.smtpPass
            },
            tls: {
                rejectUnauthorized: false
            }
        });

        const mailOptions = {
            from: config.from,
            to,
            subject,
            html
        };

        if (attachments && attachments.length > 0) {
            mailOptions.attachments = attachments.map(att => ({
                filename: att.filename,
                content: att.content
            }));
        }

        const info = await transporter.sendMail(mailOptions);
        return { success: true, provider: 'smtp', messageId: info.messageId, from: config.from };
    }

    // Resend Provider
    if (!config.apiKey) {
        throw new Error('Email API key is not configured for this store. Please add your Resend API Key in Store Profile.');
    }

    const client = new Resend(config.apiKey);
    const payload = {
        from: config.from,
        to,
        subject,
        html
    };

    if (attachments && attachments.length > 0) {
        payload.attachments = attachments;
    }

    const response = await client.emails.send(payload);
    if (response.error) {
        const error = new Error(response.error.message || 'Failed to send email via Resend');
        error.resendError = response.error;
        throw error;
    }

    return { success: true, provider: 'resend', data: response.data || response, from: config.from };
};

/**
 * Sends a WhatsApp message using store-specific gateway credentials.
 * Throws an explicit error if the store admin has not configured their WhatsApp gateway.
 */
const sendStoreWhatsApp = async ({ store, to, message }) => {
    const config = getStoreWhatsAppConfig(store);

    if (!config.apiKey) {
        throw new Error('WhatsApp API key is not configured for this store. Please add your WhatsApp API Key in Store Profile.');
    }

    if (!config.apiUrl) {
        throw new Error('WhatsApp Gateway URL is not configured. Please enter your WhatsApp Gateway URL in Store Profile.');
    }

    const payload = {
        to,
        recipient: to,
        phone: to,
        message,
        apiKey: config.apiKey
    };
    const headers = {
        'Authorization': `Bearer ${config.apiKey}`,
        'x-api-key': config.apiKey,
        'Content-Type': 'application/json'
    };

    const response = await axios.post(config.apiUrl, payload, { headers, timeout: 15000 });
    return { success: true, live: true, data: response.data };
};

module.exports = {
    resolveFromEmail,
    getStoreEmailConfig,
    getStoreWhatsAppConfig,
    sendStoreEmail,
    sendStoreWhatsApp
};
