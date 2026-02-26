const db              = require('../config/db');
const { asyncHandler }  = require('../middleware/errorHandler');
const { refreshIdeaScore } = require('../utils/trending');

exports.list = asyncHandler(async (req, res) => {
  const { id: ideaId } = req.params;
  const page   = Math.max(Number(req.query.page)  || 1, 1);
  const limit  = Math.min(Number(req.query.limit) || 20, 50);
  const offset = (page - 1) * limit;

  const { rows: ideaCheck } = await db.query(
    'SELECT id FROM ideas WHERE id = $1 AND deleted_at IS NULL',
    [ideaId]
  );
  if (!ideaCheck[0]) return res.status(404).json({ error: 'Idea not found' });

  const { rows: comments } = await db.query(`
    SELECT
      c.id, c.content, c.parent_id, c.created_at, c.updated_at,
      c.deleted_at IS NOT NULL AS is_deleted,
      u.id AS author_id, u.username AS author_username,
      u.avatar_color AS author_avatar_color,
      (SELECT COUNT(*) FROM comments r WHERE r.parent_id = c.id AND r.deleted_at IS NULL) AS reply_count
    FROM comments c
    JOIN users u ON u.id = c.user_id
    WHERE c.idea_id = $1 AND c.parent_id IS NULL
    ORDER BY c.created_at ASC
    LIMIT $2 OFFSET $3
  `, [ideaId, limit, offset]);

  const { rows: countRows } = await db.query(
    'SELECT COUNT(*) FROM comments WHERE idea_id = $1 AND parent_id IS NULL AND deleted_at IS NULL',
    [ideaId]
  );

  const format = (c) => ({
    id:         c.id,
    content:    c.is_deleted ? '[deleted]' : c.content,
    is_deleted: c.is_deleted,
    parent_id:  c.parent_id,
    reply_count: Number(c.reply_count),
    created_at: c.created_at,
    updated_at: c.updated_at,
    author: c.is_deleted ? null : {
      id:           c.author_id,
      username:     c.author_username,
      avatar_color: c.author_avatar_color,
    },
  });

  res.json({
    data: comments.map(format),
    meta: {
      total: Number(countRows[0].count),
      page,
      limit,
    },
  });
});

exports.replies = asyncHandler(async (req, res) => {
  const { commentId } = req.params;

  const { rows } = await db.query(`
    SELECT
      c.id, c.content, c.parent_id, c.created_at, c.updated_at,
      c.deleted_at IS NOT NULL AS is_deleted,
      u.id AS author_id, u.username AS author_username,
      u.avatar_color AS author_avatar_color
    FROM comments c
    JOIN users u ON u.id = c.user_id
    WHERE c.parent_id = $1
    ORDER BY c.created_at ASC
  `, [commentId]);

  res.json({ data: rows });
});

exports.create = asyncHandler(async (req, res) => {
  const { id: ideaId } = req.params;
  const { content, parent_id } = req.body;

  const { rows: ideaRows } = await db.query(
    'SELECT id FROM ideas WHERE id = $1 AND deleted_at IS NULL',
    [ideaId]
  );
  if (!ideaRows[0]) return res.status(404).json({ error: 'Idea not found' });

  if (parent_id) {
    const { rows: parentRows } = await db.query(
      'SELECT id FROM comments WHERE id = $1 AND idea_id = $2 AND deleted_at IS NULL',
      [parent_id, ideaId]
    );
    if (!parentRows[0]) {
      return res.status(400).json({ error: 'Parent comment not found or does not belong to this idea' });
    }
  }

  const client = await db.getClient();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `INSERT INTO comments (content, user_id, idea_id, parent_id)
       VALUES ($1, $2, $3, $4) RETURNING id, content, parent_id, created_at, updated_at`,
      [content, req.user.id, ideaId, parent_id || null]
    );

    // Increment comment_count only for top-level comments
    if (!parent_id) {
      await client.query(
        'UPDATE ideas SET comment_count = comment_count + 1 WHERE id = $1',
        [ideaId]
      );
    }

    await client.query('COMMIT');

    // Refresh trending async
    refreshIdeaScore(ideaId).catch(() => {});

    res.status(201).json({
      data: {
        ...rows[0],
        author: {
          id:           req.user.id,
          username:     req.user.username,
          avatar_color: req.user.avatar_color,
        },
      },
      message: 'Comment added',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

exports.update = asyncHandler(async (req, res) => {
  const { commentId } = req.params;

  const { rows } = await db.query(
    'SELECT id, user_id FROM comments WHERE id = $1 AND deleted_at IS NULL',
    [commentId]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Comment not found' });
  if (rows[0].user_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only edit your own comments' });
  }

  const { rows: updated } = await db.query(
    'UPDATE comments SET content = $1 WHERE id = $2 RETURNING id, content, updated_at',
    [req.body.content, commentId]
  );

  res.json({ data: updated[0], message: 'Comment updated' });
});

exports.remove = asyncHandler(async (req, res) => {
  const { commentId } = req.params;

  const { rows } = await db.query(
    'SELECT id, user_id, idea_id, parent_id FROM comments WHERE id = $1 AND deleted_at IS NULL',
    [commentId]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Comment not found' });
  if (rows[0].user_id !== req.user.id && req.user.role === 'member') {
    return res.status(403).json({ error: 'You can only delete your own comments' });
  }

  await db.query('UPDATE comments SET deleted_at = NOW() WHERE id = $1', [commentId]);

  if (!rows[0].parent_id) {
    await db.query(
      'UPDATE ideas SET comment_count = GREATEST(comment_count - 1, 0) WHERE id = $1',
      [rows[0].idea_id]
    );
  }

  res.json({ message: 'Comment deleted' });
});
