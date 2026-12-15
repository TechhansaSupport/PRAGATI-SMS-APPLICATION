const express = require('express');
const router = express.Router();
const {
    createFrontdesk,
    getFrontdesks,
    getFrontdeskById,
    updateFrontdesk,
    deleteFrontdesk
} = require('../controllers/frontdeskController');
const { protect, authorize } = require('../middlewares/auth');

router.use(protect);
router.use(authorize('store_admin', 'superadmin', 'admin'));

router.route('/')
    .get(getFrontdesks)
    .post(createFrontdesk);

router.route('/:id')
    .get(getFrontdeskById)
    .put(updateFrontdesk)
    .delete(deleteFrontdesk);

module.exports = router;
