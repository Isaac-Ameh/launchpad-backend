require('dotenv').config();

const express     = require('express');
const cors        = require('cors');
const helmet      = require('helmet');
const morgan      = require('morgan');
const rateLimit   = require('express-rate-limit');

const authRoutes       = require('./routes/auth.routes');
const ideasRoutes      = require('./routes/ideas.routes');
const categoriesRoutes = require('./routes/categories.routes');
const commentsRoutes   = require('./routes/comments.routes');
const usersRoutes      = require('./routes/users.routes');
const { errorHandler } = require('./middleware/errorHandler');
const { refreshAllScores } = require('./utils/trending');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── SECURITY MIDDLEWARE ───────────────────────────────────────────────────────
app.use(helmet());
app.use(cors({
  origin:      process.env.CORS_ORIGIN?.split(',') || '*',
  credentials: true,
  methods:     ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
}));

// ── RATE LIMITING ─────────────────────────────────────────────────────────────
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 min
  max:      200,
  standardHeaders: true,
  legacyHeaders:   false,
  message: { error: 'Too many requests, please try again later.' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      20, // stricter for auth endpoints
  message: { error: 'Too many auth attempts, please try again later.' },
});

app.use(globalLimiter);
app.set('trust proxy', 1);

// ── BODY PARSING ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

// ── LOGGING ───────────────────────────────────────────────────────────────────
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
}

// ── HEALTH CHECK ──────────────────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({
    status:      'ok',
    service:     'launchpad-api',
    version:     '1.0.0',
    environment: process.env.NODE_ENV || 'development',
    timestamp:   new Date().toISOString(),
  });
});

// ── API ROUTES ────────────────────────────────────────────────────────────────
app.use('/api/auth',       authLimiter, authRoutes);
app.use('/api/ideas',      ideasRoutes);
app.use('/api/categories', categoriesRoutes);
app.use('/api/comments',   commentsRoutes);
app.use('/api/users',      usersRoutes);

// ── API DOCS (self-served JSON spec) ─────────────────────────────────────────
app.get('/api', (req, res) => {
  res.json({
    name:    'Launchpad API',
    version: '1.0.0',
    base_url: `${req.protocol}://${req.get('host')}/api`,
    endpoints: {
      auth: {
        'POST /auth/register':  'Register a new user',
        'POST /auth/login':     'Login and receive tokens',
        'POST /auth/refresh':   'Refresh access token',
        'POST /auth/logout':    'Revoke refresh token',
        'GET  /auth/me':        'Get authenticated user profile [auth]',
      },
      ideas: {
        'GET  /ideas':                        'List ideas (filter: sort, stage, category, search)',
        'POST /ideas':                        'Submit a new idea [auth]',
        'GET  /ideas/trending':               'Get trending ideas',
        'GET  /ideas/dashboard':              'Dashboard stats + aggregates',
        'GET  /ideas/:id':                    'Get single idea',
        'PUT  /ideas/:id':                    'Update idea (owner only) [auth]',
        'DELETE /ideas/:id':                  'Soft-delete idea (owner only) [auth]',
        'POST /ideas/:id/vote':               'Toggle vote on idea [auth]',
        'GET  /ideas/:id/vote':               'Check if authenticated user voted [auth]',
        'GET  /ideas/:id/comments':           'Get comments for an idea',
        'POST /ideas/:id/comments':           'Add a comment [auth]',
        'GET  /ideas/:id/comments/:cid/replies': 'Get replies to a comment',
      },
      categories: {
        'GET /categories':       'List all categories with idea counts',
        'GET /categories/:slug': 'Get single category',
      },
      comments: {
        'PUT    /comments/:id': 'Edit comment (owner only) [auth]',
        'DELETE /comments/:id': 'Soft-delete comment (owner only) [auth]',
      },
      users: {
        'GET   /users/:username':        'Get public user profile',
        'GET   /users/:username/ideas':  'Get ideas by user',
        'PATCH /users/me':               'Update own profile [auth]',
        'POST  /users/me/change-password': 'Change password [auth]',
      },
    },
  });
});

// ── 404 HANDLER ───────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found`, code: 'NOT_FOUND' });
});

// ── GLOBAL ERROR HANDLER ──────────────────────────────────────────────────────
app.use(errorHandler);

// ── START SERVER ──────────────────────────────────────────────────────────────
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀  Launchpad API running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`);

  // Refresh trending scores every 15 minutes
  if (process.env.NODE_ENV !== 'test') {
    setInterval(() => {
      refreshAllScores().catch(err => console.error('[Trending] Refresh failed:', err.message));
    }, 15 * 60 * 1000);
  }
});

server.on('error', (err) => {
  console.error('Server error:', err);
  process.exit(1);
});

module.exports = app;
