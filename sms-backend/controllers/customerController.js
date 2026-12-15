const Customer = require('../models/Customer');
const axios = require('axios');

exports.getCustomers = async (req, res, next) => {
    try {
        const limit = parseInt(req.query.limit) || 200;
        const customers = await Customer.find({ storeId: req.storeId }).sort({ lastVisit: -1 }).limit(limit).lean();
        res.status(200).json({ success: true, count: customers.length, data: customers });
    } catch (error) {
        next(error);
    }
};

exports.getCustomerById = async (req, res, next) => {
    try {
        const customer = await Customer.findOne({ _id: req.params.id, storeId: req.storeId }).lean();
        if (!customer) {
            return res.status(404).json({ success: false, message: 'Customer not found' });
        }
        res.status(200).json({ success: true, data: customer });
    } catch (error) {
        next(error);
    }
};

exports.sendBulkWhatsApp = async (req, res, next) => {
    try {
        const { customerIds, message } = req.body;
        
        if (!customerIds || !customerIds.length) {
            return res.status(400).json({ success: false, message: 'No customers selected' });
        }
        if (!message) {
            return res.status(400).json({ success: false, message: 'Message content is required' });
        }

        const customers = await Customer.find({ _id: { $in: customerIds }, storeId: req.storeId });
        
        let sentCount = 0;
        
        const Store = require('../models/Store');
        const store = await Store.findOne({ storeId: req.storeId });
        const { sendStoreWhatsApp } = require('../services/communicationService');

        // Sending WhatsApp messages (live if API configured, mock otherwise)
        for (const customer of customers) {
            if (customer.phone) {
                await sendStoreWhatsApp({
                    store,
                    to: customer.phone,
                    message: message
                }).catch(err => console.error(`WhatsApp fail to ${customer.phone}`, err.message));
                sentCount++;
            }
        }

        res.status(200).json({ success: true, message: `WhatsApp message processed for ${sentCount} customers` });
    } catch (error) {
        next(error);
    }
};
