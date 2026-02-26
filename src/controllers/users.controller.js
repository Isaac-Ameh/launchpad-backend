const bcrypt          = require('bcryptjs');
const db              = require('../config/db');
const { asyncHandler }  = require('../middleware/errorHandler');

exports.getProfile = asyncHandler(async (req, res) => {
  const { rows } = await db.query(`
    SELECT
      u.id, u.username, u.avatar_color, u.bio, u.role, u.created_at,
      COUNT(DISTINCT i.id)  AS idea_count,
      COUNT(DISTINCT v.id)  AS total_votes_received
    FROM users u
    LEFT JOIN ideas i ON i.user_id = u.id AND i.deleted_at IS NULL
    LEFT JOIN votes v ON v.idea_id = i.id
    WHERE u.username = $1 AND u.is_active = TRUE
    GROUP BY u.id
  `, [req.params.username]);

  if (!rows[0]) return res.status(404).json({ error: 'User not found' });

  res.json({
    data: {
      ...rows[0],
      idea_count:            Number(rows[0].idea_count),
      total_votes_received:  Number(rows[0].total_votes_received),
    },
  });
});

exports.getUserIdeas = asyncHandler(async (req, res) => {
  const page   = Math.max(Number(req.query.page)  || 1, 1);
  const limit  = Math.min(Number(req.query.limit) || 10, 50);
  const offset = (page - 1) * limit;

  const { rows: userRows } = await db.query(
    'SELECT id FROM users WHERE username = $1',
    [req.params.username]
  );
  if (!userRows[0]) return res.status(404).json({ error: 'User not found' });

  const { rows } = await db.query(`
    SELECT
      i.id, i.title, i.description, i.stage,
      i.vote_count, i.comment_count, i.created_at,
      c.name AS category_name, c.slug AS category_slug, c.icon AS category_icon, c.color AS category_color
    FROM ideas i
    JOIN categories c ON c.id = i.category_id
    WHERE i.user_id = $1 AND i.deleted_at IS NULL
    ORDER BY i.created_at DESC
    LIMIT $2 OFFSET $3
  `, [userRows[0].id, limit, offset]);

  const { rows: countRows } = await db.query(
    'SELECT COUNT(*) FROM ideas WHERE user_id = $1 AND deleted_at IS NULL',
    [userRows[0].id]
  );

  res.json({
    data: rows,
    meta: { total: Number(countRows[0].count), page, limit },
  });
});

exports.updateProfile = asyncHandler(async (req, res) => {
  const { username, bio, avatar_color } = req.body;
  const userId = req.user.id;

  const fields  = [];
  const values  = [];

  if (username !== undefined) {
    // Check uniqueness
    const { rows } = await db.query(
      'SELECT id FROM users WHERE username = $1 AND id != $2',
      [username, userId]
    );
    if (rows[0]) return res.status(409).json({ error: 'Username already taken' });
    values.push(username); fields.push(`username = $${values.length}`);
  }
  if (bio          !== undefined) { values.push(bio);          fields.push(`bio = $${values.length}`); }
  if (avatar_color !== undefined) { values.push(avatar_color); fields.push(`avatar_color = $${values.length}`); }

  if (!fields.length) return res.status(400).json({ error: 'No fields to update' });

  values.push(userId);
  const { rows } = await db.query(
    `UPDATE users SET ${fields.join(', ')} WHERE id = $${values.length}
     RETURNING id, username, email, avatar_color, bio, role`,
    values
  );

  res.json({ data: rows[0], message: 'Profile updated' });
});

exports.changePassword = asyncHandler(async (req, res) => {
  const { current_password, new_password } = req.body;

  if (!current_password || !new_password) {
    return res.status(400).json({ error: 'current_password and new_password are required' });
  }
  if (new_password.length < 8) {
    return res.status(422).json({ error: 'New password must be at least 8 characters' });
  }

  const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  const valid = await bcrypt.compare(current_password, rows[0].password_hash);
  if (!valid) return res.status(401).json({ error: 'Current password is incorrect' });

  const newHash = await bcrypt.hash(new_password, 12);
  await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [newHash, req.user.id]);

  // Invalidate all refresh tokens on password change
  await db.query('DELETE FROM refresh_tokens WHERE user_id = $1', [req.user.id]);

  res.json({ message: 'Password changed successfully. Please log in again.' });
});
