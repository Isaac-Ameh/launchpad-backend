// categories.routes.js
const { Router } = require('express');
const ctrl       = require('../controllers/categories.controller');
const router     = Router();

router.get('/',       ctrl.list);
router.get('/:slug',  ctrl.getBySlug);

module.exports = router;
