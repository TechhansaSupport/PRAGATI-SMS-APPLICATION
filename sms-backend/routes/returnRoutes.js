const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth');
const {
    searchInvoicesForReturn,
    processReturnOrReplacement,
    getReturnRecords,
    getReturnRecordById
} = require('../controllers/returnController');

router.use(protect);

router.get('/invoices/search', searchInvoicesForReturn);
router.post('/process', processReturnOrReplacement);
router.get('/', getReturnRecords);
router.get('/:id', getReturnRecordById);

module.exports = router;
