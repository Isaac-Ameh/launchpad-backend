const { Router }       = require('express');
const ctrl             = require('../controllers/ideas.controller');
const commentCtrl      = require('../controllers/comments.controller');
const { authenticate, optionalAuth } = require('../middleware/auth');
const { validate }     = require('../middleware/validate');
const {
  createIdeaSchema, updateIdeaSchema,
  ideaQuerySchema, createCommentSchema,
} = require('../schemas/validators');

const router = Router();

// Dashboard stats
router.get('/dashboard',          optionalAuth,                                                 ctrl.dashboard);

// Trending shortcut
router.get('/trending',           optionalAuth,                                                 ctrl.trending);

// Ideas CRUD
router.get('/',                   optionalAuth, validate(ideaQuerySchema, 'query'),             ctrl.list);
router.post('/',                  authenticate, validate(createIdeaSchema),                     ctrl.create);
router.get('/:id',                optionalAuth,                                                 ctrl.getById);
router.put('/:id',                authenticate, validate(updateIdeaSchema),                     ctrl.update);
router.delete('/:id',             authenticate,                                                 ctrl.remove);

// Voting
router.post('/:id/vote',          authenticate,                                                 ctrl.vote);
router.get('/:id/vote',           authenticate,                                                 ctrl.getVoteStatus);

// Comments on an idea
router.get('/:id/comments',       optionalAuth,                                                 commentCtrl.list);
router.post('/:id/comments',      authenticate, validate(createCommentSchema),                  commentCtrl.create);
router.get('/:id/comments/:commentId/replies', optionalAuth,                                   commentCtrl.replies);

module.exports = router;
