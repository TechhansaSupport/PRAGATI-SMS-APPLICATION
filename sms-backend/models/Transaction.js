const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema({
    storeId: { type: String, required: true },
    id: { type: String, required: true },
    date: { type: String, required: true },
    user: { type: String, required: true },
    action: { type: String, required: true },
    item: { type: String, required: true },
    invoice: { type: String, required: true },
    amount: { type: Number, required: true }
});

transactionSchema.index({ storeId: 1, _id: -1 });

module.exports = mongoose.model('Transaction', transactionSchema);
