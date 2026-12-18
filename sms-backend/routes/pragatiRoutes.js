const express = require('express');
const router = express.Router();
const Store = require('../models/Store');

router.post('/webhook', express.json(), async (req, res) => {
  try {
    // 1. Verify the shared secret
    const crypto = require('crypto');
    const secret = req.headers['x-pragati-secret'];
    const WEBHOOK_SECRET = process.env.PRAGATI_WEBHOOK_SECRET;
    if (!WEBHOOK_SECRET) {
      console.error('[Pragati Webhook] PRAGATI_WEBHOOK_SECRET is not configured.');
      return res.status(500).json({ error: 'Server configuration error' });
    }
    if (!secret) {
      return res.status(401).json({ error: 'Unauthorized webhook call' });
    }
    const secretBuf = Buffer.from(secret);
    const webhookBuf = Buffer.from(WEBHOOK_SECRET);
    if (secretBuf.length !== webhookBuf.length || !crypto.timingSafeEqual(secretBuf, webhookBuf)) {
      return res.status(401).json({ error: 'Unauthorized webhook call' });
    }

    // 2. Validate payload
    const { event, status } = req.body;
    const rawSlug = String(req.body.slug || '').trim();
    const slug = rawSlug.toLowerCase();
    if (!event || !slug || !status) {
      return res.status(400).json({ error: 'Missing event, slug, or status' });
    }

    if (!['tenant.suspended', 'tenant.activated', 'tenant.created'].includes(event)) {
      return res.status(400).json({ error: 'Unknown event type' });
    }

    // If Pragati is PUSHING the new tenant details (credentials and license) to SMS
    if (event === 'tenant.created') {
      const { storeName, licenseKey, licenseExpiry, entity_id } = req.body;
      
      const newStore = await Store.findOneAndUpdate(
        { $or: [{ slug }, { entityId: entity_id }] },
        {
          slug,
          code: slug, // fallback mapping
          storeId: slug,
          name: storeName || 'New Store',
          licenseKey,
          licenseExpiry,
          entityId: entity_id, // Save Pragati's entity ID directly if sent via webhook
          status: status || 'active'
        },
        { new: true, upsert: true } // Upsert creates it if it doesn't exist
      );

      console.log(`[Pragati Webhook] tenant.created → slug=${slug}, entityId=${entity_id}`);
      return res.json({ success: true, slug, store: newStore });
    }

    // 3. Update local Tenant record to stay in sync with Pragati (for suspended/activated)
    const updateData = { status };
    
    // If renewing the license, Pragati might optionally send a new expiry date
    if (req.body.licenseExpiry) {
      updateData.licenseExpiry = req.body.licenseExpiry;
    }

    const tenant = await Store.findOneAndUpdate(
      { $or: [{ slug }, { slug: rawSlug }, { code: slug }, { code: rawSlug }, { storeId: slug }, { storeId: rawSlug }] },
      updateData,
      { new: true }
    );

    if (!tenant) {
      return res.status(404).json({ error: `Tenant "${slug}" not found` });
    }

    console.log(`[Pragati Webhook] ${event} → slug=${slug}, status=${status}`);
    return res.json({ success: true, slug, status });
  } catch (err) {
    console.error('[Pragati Webhook] Error:', err);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
});

module.exports = router;
