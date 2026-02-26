const db             = require('../config/db');
const { asyncHandler } = require('../middleware/errorHandler');

exports.list = asyncHandler(async (req, res) => {
  const { rows } = await db.query(`
    SELECT
      c.id, c.name, c.slug, c.icon, c.description,
      c.color, c.bg_color, c.sort_order,
      COUNT(i.id) AS idea_count
    FROM categories c
    LEFT JOIN ideas i ON i.category_id = c.id AND i.deleted_at IS NULL
    GROUP BY c.id
    ORDER BY c.sort_order ASC
  `);

  res.json({
    data: rows.map(r => ({
      ...r,
      idea_count: Number(r.idea_count),
    })),
  });
});

exports.getBySlug = asyncHandler(async (req, res) => {
  const { rows } = await db.query(`
    SELECT
      c.id, c.name, c.slug, c.icon, c.description,
      c.color, c.bg_color,
      COUNT(i.id) AS idea_count
    FROM categories c
    LEFT JOIN ideas i ON i.category_id = c.id AND i.deleted_at IS NULL
    WHERE c.slug = $1
    GROUP BY c.id
  `, [req.params.slug]);

  if (!rows[0]) return res.status(404).json({ error: 'Category not found' });

  res.json({ data: { ...rows[0], idea_count: Number(rows[0].idea_count) } });
});
