const express = require('express');
const router = express.Router();
const { createTransaction, getTransactions } = require('../controllers/transactionController');
const { protect } = require('../middlewares/auth');

router.use(protect);
router.route('/').get(getTransactions).post(createTransaction);

module.exports = router;
