const { Router }   = require('express');
const ctrl         = require('../controllers/comments.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { updateCommentSchema } = require('../schemas/validators');

const router = Router();

router.put('/:commentId',    authenticate, validate(updateCommentSchema), ctrl.update);
router.delete('/:commentId', authenticate,                                ctrl.remove);

module.exports = router;
