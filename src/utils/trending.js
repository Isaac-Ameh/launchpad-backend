const db = require('../config/db');

// score = (votes * 3 + comments) / (age_hours + 2)^1.5
// votes weighted higher than comments; +2 offset stops brand-new ideas dominating
const computeTrendingScore = (voteCount, commentCount, createdAt) => {
  const ageHours = (Date.now() - new Date(createdAt).getTime()) / 3600000;
  const score = (voteCount * 3 + commentCount) / Math.pow(ageHours + 2, 1.5);
  return parseFloat(score.toFixed(6));
};

const refreshIdeaScore = async (ideaId) => {
  const { rows } = await db.query(
    'SELECT vote_count, comment_count, created_at FROM ideas WHERE id = $1',
    [ideaId]
  );
  if (!rows[0]) return;

  const score = computeTrendingScore(
    rows[0].vote_count,
    rows[0].comment_count,
    rows[0].created_at
  );

  await db.query(
    'UPDATE ideas SET trending_score = $1 WHERE id = $2',
    [score, ideaId]
  );
};

const refreshAllScores = async () => {
  const { rows } = await db.query(
    'SELECT id, vote_count, comment_count, created_at FROM ideas WHERE deleted_at IS NULL'
  );

  const updates = rows.map(r => ({
    id:    r.id,
    score: computeTrendingScore(r.vote_count, r.comment_count, r.created_at),
  }));

  const ids = updates.map(u => u.id);
  const scores = updates.map(u => u.score);

  await db.query(
    `UPDATE ideas SET trending_score = data.score
     FROM (SELECT unnest($1::uuid[]) AS id, unnest($2::float[]) AS score) AS data
     WHERE ideas.id = data.id`,
    [ids, scores]
  );

  console.log(`[Trending] Refreshed scores for ${updates.length} ideas`);
};

module.exports = { computeTrendingScore, refreshIdeaScore, refreshAllScores };
