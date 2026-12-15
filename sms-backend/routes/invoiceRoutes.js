const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth');
const { createInvoice, getInvoices, getInvoice, sendInvoiceEmail, sendInvoiceSMS, sendInvoiceWhatsApp, downloadInvoicePDF, publicDownloadInvoicePDF, finalizeInvoice, revokeInvoice, getPaymentStats } = require('../controllers/invoiceController');

router.get('/public/:invoiceNumber/download', publicDownloadInvoicePDF);

router.use(protect);

router.get('/stats/payments', getPaymentStats);

router.post('/', createInvoice);
router.get('/', getInvoices);
router.get('/:id', getInvoice);
router.get('/:id/download', downloadInvoicePDF);
router.post('/:id/finalize', finalizeInvoice);
router.post('/:id/revoke', revokeInvoice);
router.post('/:id/email', sendInvoiceEmail);
router.post('/:id/sms', sendInvoiceSMS);
router.post('/:id/whatsapp', sendInvoiceWhatsApp);

module.exports = router;
