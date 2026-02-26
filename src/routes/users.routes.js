const { Router }   = require('express');
const ctrl         = require('../controllers/users.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { updateProfileSchema } = require('../schemas/validators');

const router = Router();

router.get('/me',                   authenticate,                          ctrl.updateProfile); // returns profile
router.patch('/me',                 authenticate, validate(updateProfileSchema), ctrl.updateProfile);
router.post('/me/change-password',  authenticate,                          ctrl.changePassword);
router.get('/:username',                                                   ctrl.getProfile);
router.get('/:username/ideas',                                             ctrl.getUserIdeas);

module.exports = router;
