const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const crypto   = require('crypto');
const db       = require('../config/db');
const { asyncHandler } = require('../middleware/errorHandler');

// Avatar colours assigned round-robin on registration
const AVATAR_COLORS = [
  '#4f6ef7','#16a34a','#ea580c','#7c3aed',
  '#db2777','#2563eb','#d97706','#059669',
];

const generateTokens = (userId) => {
  const accessToken = jwt.sign(
    { sub: userId },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '15m' }
  );

  const refreshToken = crypto.randomBytes(64).toString('hex');
  return { accessToken, refreshToken };
};

const hashRefreshToken = (token) =>
  crypto.createHash('sha256').update(token).digest('hex');

exports.register = asyncHandler(async (req, res) => {
  const { username, email, password, bio } = req.body;

  const { rows: existing } = await db.query(
    'SELECT id FROM users WHERE email = $1 OR username = $2 LIMIT 1',
    [email.toLowerCase(), username.toLowerCase()]
  );
  if (existing.length) {
    return res.status(409).json({ error: 'Email or username already taken', code: 'DUPLICATE_ENTRY' });
  }

  const password_hash  = await bcrypt.hash(password, 12);
  const { rows: count } = await db.query('SELECT COUNT(*) FROM users');
  const avatar_color   = AVATAR_COLORS[Number(count[0].count) % AVATAR_COLORS.length];

  const { rows } = await db.query(
    `INSERT INTO users (username, email, password_hash, avatar_color, bio)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, username, email, avatar_color, role, created_at`,
    [username, email.toLowerCase(), password_hash, avatar_color, bio || null]
  );

  const user = rows[0];
  const { accessToken, refreshToken } = generateTokens(user.id);

  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '30 days')`,
    [user.id, hashRefreshToken(refreshToken)]
  );

  res.status(201).json({
    message: 'Account created successfully',
    user,
    access_token:  accessToken,
    refresh_token: refreshToken,
  });
});

exports.login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const { rows } = await db.query(
    'SELECT id, username, email, password_hash, avatar_color, role, bio, is_active FROM users WHERE email = $1',
    [email.toLowerCase()]
  );

  const user = rows[0];

  const passwordMatch = user
    ? await bcrypt.compare(password, user.password_hash)
    : await bcrypt.compare(password, '$2a$12$invalidhashfortimingnormalization');

  if (!user || !passwordMatch) {
    return res.status(401).json({ error: 'Invalid email or password', code: 'INVALID_CREDENTIALS' });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'Account is deactivated', code: 'ACCOUNT_INACTIVE' });
  }

  const { accessToken, refreshToken } = generateTokens(user.id);

  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '30 days')`,
    [user.id, hashRefreshToken(refreshToken)]
  );

  const { password_hash: _, ...safeUser } = user;

  res.json({
    message: 'Login successful',
    user: safeUser,
    access_token:  accessToken,
    refresh_token: refreshToken,
  });
});

exports.refresh = asyncHandler(async (req, res) => {
  const { refresh_token } = req.body;
  if (!refresh_token) {
    return res.status(400).json({ error: 'Refresh token required' });
  }

  const { rows } = await db.query(
    `SELECT rt.user_id, rt.expires_at
     FROM refresh_tokens rt
     WHERE rt.token_hash = $1`,
    [hashRefreshToken(refresh_token)]
  );

  if (!rows[0]) {
    return res.status(401).json({ error: 'Invalid refresh token', code: 'INVALID_REFRESH_TOKEN' });
  }
  if (new Date(rows[0].expires_at) < new Date()) {
    return res.status(401).json({ error: 'Refresh token expired', code: 'REFRESH_TOKEN_EXPIRED' });
  }

  await db.query('DELETE FROM refresh_tokens WHERE token_hash = $1', [hashRefreshToken(refresh_token)]);

  const { accessToken, refreshToken: newRefreshToken } = generateTokens(rows[0].user_id);
  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '30 days')`,
    [rows[0].user_id, hashRefreshToken(newRefreshToken)]
  );

  res.json({ access_token: accessToken, refresh_token: newRefreshToken });
});

exports.logout = asyncHandler(async (req, res) => {
  const { refresh_token } = req.body;
  if (refresh_token) {
    await db.query('DELETE FROM refresh_tokens WHERE token_hash = $1', [hashRefreshToken(refresh_token)]);
  }
  res.json({ message: 'Logged out successfully' });
});

exports.me = asyncHandler(async (req, res) => {
  const { rows } = await db.query(
    `SELECT u.id, u.username, u.email, u.avatar_color, u.role, u.bio, u.created_at,
            COUNT(DISTINCT i.id)  AS idea_count,
            COUNT(DISTINCT v.id)  AS vote_count
     FROM users u
     LEFT JOIN ideas i   ON i.user_id = u.id AND i.deleted_at IS NULL
     LEFT JOIN votes v   ON v.user_id = u.id
     WHERE u.id = $1
     GROUP BY u.id`,
    [req.user.id]
  );
  res.json({ user: rows[0] });
});
