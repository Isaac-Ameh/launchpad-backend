const db                        = require('../config/db');
const { asyncHandler }          = require('../middleware/errorHandler');
const { refreshIdeaScore }      = require('../utils/trending');

const IDEA_SELECT = `
  i.id, i.title, i.description, i.problem, i.solution,
  i.stage, i.vote_count, i.comment_count, i.view_count,
  i.trending_score, i.is_featured, i.created_at, i.updated_at,
  c.id   AS category_id,  c.name AS category_name,
  c.slug AS category_slug, c.icon AS category_icon,
  c.color AS category_color,
  u.id          AS author_id,   u.username   AS author_username,
  u.avatar_color AS author_avatar_color
`;

const IDEA_FROM = `
  FROM ideas i
  JOIN categories c ON c.id = i.category_id
  JOIN users      u ON u.id = i.user_id
  WHERE i.deleted_at IS NULL
`;

const formatIdea = (row) => ({
  id:            row.id,
  title:         row.title,
  description:   row.description,
  problem:       row.problem,
  solution:      row.solution,
  stage:         row.stage,
  vote_count:    Number(row.vote_count),
  comment_count: Number(row.comment_count),
  view_count:    Number(row.view_count),
  trending_score: Number(row.trending_score),
  is_featured:   row.is_featured,
  has_voted:     row.has_voted || false,
  created_at:    row.created_at,
  updated_at:    row.updated_at,
  category: {
    id:    row.category_id,
    name:  row.category_name,
    slug:  row.category_slug,
    icon:  row.category_icon,
    color: row.category_color,
  },
  author: {
    id:           row.author_id,
    username:     row.author_username,
    avatar_color: row.author_avatar_color,
  },
});

exports.list = asyncHandler(async (req, res) => {
  const { page, limit, sort, stage, category, search, my_ideas } = req.query;
  const offset  = (page - 1) * limit;
  const userId  = req.user?.id || null;
  const params  = [];
  const filters = [];

  if (stage)    { params.push(stage);    filters.push(`i.stage = $${params.length}`); }
  if (category) {
    params.push(category);
    filters.push(`c.slug = $${params.length}`);
  }
  if (my_ideas && userId) {
    params.push(userId);
    filters.push(`i.user_id = $${params.length}`);
  }
  if (search) {
    params.push(search);
    filters.push(`to_tsvector('english', i.title || ' ' || COALESCE(i.description, '')) @@ plainto_tsquery('english', $${params.length})`);
  }

  const whereExtra = filters.length ? ' AND ' + filters.join(' AND ') : '';

  const orderMap = {
    newest:   'i.created_at DESC',
    votes:    'i.vote_count DESC, i.created_at DESC',
    trending: 'i.trending_score DESC, i.created_at DESC',
    comments: 'i.comment_count DESC, i.created_at DESC',
  };
  const orderBy = orderMap[sort] || orderMap.newest;

  // Voted subquery — conditionally joined when authenticated
  const votedJoin = userId
    ? `LEFT JOIN votes uv ON uv.idea_id = i.id AND uv.user_id = '${userId}'`
    : '';
  const votedSelect = userId ? ', (uv.id IS NOT NULL) AS has_voted' : ', false AS has_voted';

  const sql = `
    SELECT ${IDEA_SELECT} ${votedSelect}
    ${IDEA_FROM} ${votedJoin}
    ${whereExtra}
    ORDER BY ${orderBy}
    LIMIT $${params.push(limit)} OFFSET $${params.push(offset)}
  `;

  const countSql = `SELECT COUNT(*) ${IDEA_FROM} ${whereExtra}`;

  const [{ rows }, { rows: countRows }] = await Promise.all([
    db.query(sql, params),
    db.query(countSql, params.slice(0, params.length - 2)), // exclude limit/offset
  ]);

  const total = Number(countRows[0].count);

  res.json({
    data:  rows.map(formatIdea),
    meta: {
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
      has_next: page * limit < total,
    },
  });
});

exports.trending = asyncHandler(async (req, res) => {
  const limit  = Math.min(Number(req.query.limit) || 10, 50);
  const userId = req.user?.id || null;

  const votedJoin   = userId ? `LEFT JOIN votes uv ON uv.idea_id = i.id AND uv.user_id = '${userId}'` : '';
  const votedSelect = userId ? ', (uv.id IS NOT NULL) AS has_voted' : ', false AS has_voted';

  const { rows } = await db.query(`
    SELECT ${IDEA_SELECT} ${votedSelect}
    ${IDEA_FROM} ${votedJoin}
    ORDER BY i.trending_score DESC, i.created_at DESC
    LIMIT $1
  `, [limit]);

  res.json({ data: rows.map(formatIdea) });
});

exports.getById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const userId = req.user?.id || null;

  const votedJoin   = userId ? `LEFT JOIN votes uv ON uv.idea_id = i.id AND uv.user_id = '${userId}'` : '';
  const votedSelect = userId ? ', (uv.id IS NOT NULL) AS has_voted' : ', false AS has_voted';

  const { rows } = await db.query(`
    SELECT ${IDEA_SELECT} ${votedSelect}
    ${IDEA_FROM} ${votedJoin}
    AND i.id = $1
  `, [id]);

  if (!rows[0]) {
    return res.status(404).json({ error: 'Idea not found', code: 'NOT_FOUND' });
  }

  // Increment view count async — don't await so response isn't blocked
  db.query('UPDATE ideas SET view_count = view_count + 1 WHERE id = $1', [id]).catch(() => {});

  res.json({ data: formatIdea(rows[0]) });
});

exports.create = asyncHandler(async (req, res) => {
  const { title, description, problem, solution, stage, category_id } = req.body;

  // Verify category exists
  const { rows: catRows } = await db.query('SELECT id FROM categories WHERE id = $1', [category_id]);
  if (!catRows[0]) {
    return res.status(400).json({ error: 'Category not found', code: 'INVALID_CATEGORY' });
  }

  const { rows } = await db.query(
    `INSERT INTO ideas (title, description, problem, solution, stage, user_id, category_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [title, description, problem || null, solution || null, stage, req.user.id, category_id]
  );

  const idea = await db.query(`
    SELECT ${IDEA_SELECT}, false AS has_voted
    ${IDEA_FROM} AND i.id = $1
  `, [rows[0].id]);

  res.status(201).json({ data: formatIdea(idea.rows[0]), message: 'Idea created successfully' });
});

exports.update = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const { rows } = await db.query(
    'SELECT id, user_id FROM ideas WHERE id = $1 AND deleted_at IS NULL',
    [id]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Idea not found' });
  if (rows[0].user_id !== req.user.id && req.user.role === 'member') {
    return res.status(403).json({ error: 'You can only edit your own ideas' });
  }

  const fields  = ['title', 'description', 'problem', 'solution', 'stage', 'category_id'];
  const updates = [];
  const values  = [];

  fields.forEach(f => {
    if (req.body[f] !== undefined) {
      values.push(req.body[f]);
      updates.push(`${f} = $${values.length}`);
    }
  });

  if (!updates.length) {
    return res.status(400).json({ error: 'No fields to update' });
  }

  values.push(id);
  await db.query(
    `UPDATE ideas SET ${updates.join(', ')} WHERE id = $${values.length}`,
    values
  );

  const updated = await db.query(`
    SELECT ${IDEA_SELECT}, false AS has_voted
    ${IDEA_FROM} AND i.id = $1
  `, [id]);

  res.json({ data: formatIdea(updated.rows[0]), message: 'Idea updated successfully' });
});

exports.remove = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const { rows } = await db.query(
    'SELECT id, user_id FROM ideas WHERE id = $1 AND deleted_at IS NULL',
    [id]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Idea not found' });
  if (rows[0].user_id !== req.user.id && req.user.role === 'member') {
    return res.status(403).json({ error: 'You can only delete your own ideas' });
  }

  // Soft delete
  await db.query('UPDATE ideas SET deleted_at = NOW() WHERE id = $1', [id]);
  res.json({ message: 'Idea deleted successfully' });
});

exports.vote = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;

  // Verify idea exists
  const { rows: ideaRows } = await db.query(
    'SELECT id FROM ideas WHERE id = $1 AND deleted_at IS NULL',
    [id]
  );
  if (!ideaRows[0]) return res.status(404).json({ error: 'Idea not found' });

  const client = await db.getClient();
  try {
    await client.query('BEGIN');

    // Check existing vote
    const { rows: existing } = await client.query(
      'SELECT id FROM votes WHERE user_id = $1 AND idea_id = $2',
      [userId, id]
    );

    let voted;
    if (existing[0]) {
      // Toggle off
      await client.query('DELETE FROM votes WHERE user_id = $1 AND idea_id = $2', [userId, id]);
      await client.query('UPDATE ideas SET vote_count = GREATEST(vote_count - 1, 0) WHERE id = $1', [id]);
      voted = false;
    } else {
      // Toggle on
      await client.query('INSERT INTO votes (user_id, idea_id) VALUES ($1, $2)', [userId, id]);
      await client.query('UPDATE ideas SET vote_count = vote_count + 1 WHERE id = $1', [id]);
      voted = true;
    }

    await client.query('COMMIT');

    // Refresh trending score async
    refreshIdeaScore(id).catch(() => {});

    const { rows: updated } = await db.query(
      'SELECT vote_count FROM ideas WHERE id = $1',
      [id]
    );

    res.json({ voted, vote_count: Number(updated[0].vote_count) });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

exports.getVoteStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { rows } = await db.query(
    'SELECT id FROM votes WHERE user_id = $1 AND idea_id = $2',
    [req.user.id, id]
  );
  res.json({ voted: !!rows[0] });
});

exports.dashboard = asyncHandler(async (req, res) => {
  const [
    { rows: stats },
    { rows: topIdeas },
    { rows: recentActivity },
    { rows: categoryBreakdown },
    { rows: weeklyActivity },
  ] = await Promise.all([
    // Platform stats
    db.query(`
      SELECT
        (SELECT COUNT(*) FROM ideas  WHERE deleted_at IS NULL) AS total_ideas,
        (SELECT COUNT(*) FROM users  WHERE is_active = TRUE)   AS total_members,
        (SELECT COUNT(*) FROM votes)                           AS total_votes,
        (SELECT COUNT(*) FROM comments WHERE deleted_at IS NULL) AS total_comments
    `),
    // Top 5 ideas by votes
    db.query(`
      SELECT ${IDEA_SELECT}, false AS has_voted
      ${IDEA_FROM}
      ORDER BY i.vote_count DESC
      LIMIT 5
    `),
    // Recent activity (last 10 ideas/comments combined)
    db.query(`
      SELECT 'idea' AS type, i.id, i.title, u.username, i.created_at
      FROM ideas i JOIN users u ON u.id = i.user_id
      WHERE i.deleted_at IS NULL
      ORDER BY i.created_at DESC LIMIT 10
    `),
    // Ideas per category
    db.query(`
      SELECT c.name, c.slug, c.icon, c.color, COUNT(i.id) AS idea_count
      FROM categories c
      LEFT JOIN ideas i ON i.category_id = c.id AND i.deleted_at IS NULL
      GROUP BY c.id
      ORDER BY idea_count DESC
    `),
    // Weekly submissions (last 7 days)
    db.query(`
      SELECT
        TO_CHAR(d.day, 'Dy') AS day,
        COALESCE(COUNT(i.id), 0) AS ideas,
        COALESCE(SUM(i.vote_count), 0) AS votes
      FROM generate_series(
        NOW() - INTERVAL '6 days',
        NOW(),
        '1 day'::INTERVAL
      ) AS d(day)
      LEFT JOIN ideas i
        ON DATE_TRUNC('day', i.created_at) = DATE_TRUNC('day', d.day)
        AND i.deleted_at IS NULL
      GROUP BY d.day
      ORDER BY d.day
    `),
  ]);

  res.json({
    stats: {
      total_ideas:    Number(stats[0].total_ideas),
      total_members:  Number(stats[0].total_members),
      total_votes:    Number(stats[0].total_votes),
      total_comments: Number(stats[0].total_comments),
    },
    top_ideas:          topIdeas.map(formatIdea),
    recent_activity:    recentActivity,
    category_breakdown: categoryBreakdown,
    weekly_activity:    weeklyActivity,
  });
});
