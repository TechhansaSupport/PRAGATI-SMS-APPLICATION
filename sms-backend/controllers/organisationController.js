const Organisation = require('../models/organisation');

// @desc    Create new organisation
// @route   POST /api/organisations
exports.createOrganisation = async (req, res, next) => {
    try {
        const organisation = await Organisation.create(req.body);
        res.status(201).json({
            success: true,
            data: organisation
        });
    } catch (error) {
        next(error);
    }
};

// @desc    Get all organisations
// @route   GET /api/organisations
exports.getOrganisations = async (req, res, next) => {
    try {
        const organisations = await Organisation.find();
        res.status(200).json({
            success: true,
            count: organisations.length,
            data: organisations
        });
    } catch (error) {
        next(error);
    }
};

// @desc    Get single organisation by ID
// @route   GET /api/organisations/:id
exports.getOrganisationById = async (req, res, next) => {
    try {
        const organisation = await Organisation.findById(req.params.id);
        if (!organisation) {
            return res.status(404).json({
                success: false,
                message: 'Organisation not found'
            });
        }
        res.status(200).json({
            success: true,
            data: organisation
        });
    } catch (error) {
        next(error);
    }
};

// @desc    Update organisation
// @route   PUT /api/organisations/:id
exports.updateOrganisation = async (req, res, next) => {
    try {
        const organisation = await Organisation.findByIdAndUpdate(
            req.params.id,
            req.body,
            { new: true, runValidators: true }
        );
        if (!organisation) {
            return res.status(404).json({
                success: false,
                message: 'Organisation not found'
            });
        }
        res.status(200).json({
            success: true,
            data: organisation
        });
    } catch (error) {
        next(error);
    }
};

// @desc    Delete organisation
// @route   DELETE /api/organisations/:id
exports.deleteOrganisation = async (req, res, next) => {
    try {
        const organisation = await Organisation.findByIdAndDelete(req.params.id);
        if (!organisation) {
            return res.status(404).json({
                success: false,
                message: 'Organisation not found'
            });
        }
        res.status(200).json({
            success: true,
            message: 'Organisation deleted successfully'
        });
    } catch (error) {
        next(error);
    }
};
