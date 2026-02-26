const { Router } = require('express');
const ctrl       = require('../controllers/auth.controller');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { registerSchema, loginSchema } = require('../schemas/validators');

const router = Router();

router.post('/register', validate(registerSchema), ctrl.register);
router.post('/login',    validate(loginSchema),    ctrl.login);
router.post('/refresh',                            ctrl.refresh);
router.post('/logout',                             ctrl.logout);
router.get('/me', authenticate,                    ctrl.me);

module.exports = router;
