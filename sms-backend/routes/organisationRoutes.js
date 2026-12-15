const express = require('express');
const router = express.Router();
const {
    createOrganisation,
    getOrganisations,
    getOrganisationById,
    updateOrganisation,
    deleteOrganisation
} = require('../controllers/organisationController');
const { protectPlatformAdmin } = require('../middlewares/auth');

router.use(protectPlatformAdmin);

router.route('/')
    .get(getOrganisations)
    .post(createOrganisation);

router.route('/:id')
    .get(getOrganisationById)
    .put(updateOrganisation)
    .delete(deleteOrganisation);

module.exports = router;
