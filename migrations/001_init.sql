-- ============================================================
-- Launchpad Database Schema
-- ============================================================
-- Design decisions:
--   • UUID primary keys for all tables (security + distributed-ready)
--   • Soft deletes on ideas and comments (deleted_at IS NULL)
--   • Composite unique constraint on votes enforces 1-vote-per-user rule at DB level
--   • category slug is URL-safe unique identifier
--   • trending_score is a materialized float, refreshed async
--   • created_at / updated_at auto-managed via triggers
-- ============================================================

-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── USERS ────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  username      VARCHAR(30) NOT NULL UNIQUE,
  email         VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT        NOT NULL,
  avatar_color  VARCHAR(7)  NOT NULL DEFAULT '#4f6ef7',
  role          VARCHAR(20) NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'moderator', 'admin')),
  bio           TEXT,
  is_active     BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── CATEGORIES ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(80) NOT NULL UNIQUE,
  slug        VARCHAR(80) NOT NULL UNIQUE,
  icon        VARCHAR(10) NOT NULL DEFAULT '💡',
  description TEXT,
  color       VARCHAR(7)  NOT NULL DEFAULT '#4f6ef7',
  bg_color    VARCHAR(7)  NOT NULL DEFAULT '#eef1fe',
  sort_order  INTEGER     NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── IDEAS ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ideas (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  title           VARCHAR(120) NOT NULL,
  description     TEXT        NOT NULL,
  problem         TEXT,
  solution        TEXT,
  stage           VARCHAR(20) NOT NULL DEFAULT 'idea'
                    CHECK (stage IN ('idea', 'seed', 'growth')),
  user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id     UUID        NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  vote_count      INTEGER     NOT NULL DEFAULT 0,
  comment_count   INTEGER     NOT NULL DEFAULT 0,
  view_count      INTEGER     NOT NULL DEFAULT 0,
  trending_score  FLOAT       NOT NULL DEFAULT 0,
  is_featured     BOOLEAN     NOT NULL DEFAULT FALSE,
  deleted_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── VOTES ─────────────────────────────────────────────────────────────────────
-- Composite unique ensures one vote per user per idea at DB level
CREATE TABLE IF NOT EXISTS votes (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idea_id    UUID        NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT votes_user_idea_unique UNIQUE (user_id, idea_id)
);

-- ── COMMENTS ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS comments (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  content    TEXT        NOT NULL,
  user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idea_id    UUID        NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
  parent_id  UUID        REFERENCES comments(id) ON DELETE CASCADE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── REFRESH TOKENS ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT        NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── INDEXES ───────────────────────────────────────────────────────────────────

-- Ideas: common query patterns
CREATE INDEX IF NOT EXISTS idx_ideas_user_id       ON ideas(user_id)       WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ideas_category_id   ON ideas(category_id)   WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ideas_stage         ON ideas(stage)         WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ideas_trending      ON ideas(trending_score DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ideas_created_at    ON ideas(created_at DESC)    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ideas_vote_count    ON ideas(vote_count DESC)    WHERE deleted_at IS NULL;

-- Full-text search on title + description
CREATE INDEX IF NOT EXISTS idx_ideas_fts ON ideas
  USING GIN(to_tsvector('english', title || ' ' || COALESCE(description, '')))
  WHERE deleted_at IS NULL;

-- Votes
CREATE INDEX IF NOT EXISTS idx_votes_idea_id ON votes(idea_id);
CREATE INDEX IF NOT EXISTS idx_votes_user_id ON votes(user_id);

-- Comments
CREATE INDEX IF NOT EXISTS idx_comments_idea_id   ON comments(idea_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_comments_parent_id ON comments(parent_id);

-- Refresh tokens
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id);

-- ── AUTO-UPDATE updated_at TRIGGER ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER ideas_updated_at
  BEFORE UPDATE ON ideas
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER comments_updated_at
  BEFORE UPDATE ON comments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── SEED CATEGORIES ───────────────────────────────────────────────────────────
INSERT INTO categories (name, slug, icon, description, color, bg_color, sort_order) VALUES
  ('AI & Automation', 'ai-automation',  '🤖', 'Machine learning tools, AI agents, and workflow automation.', '#ea580c', '#fff1eb', 1),
  ('FinTech',         'fintech',         '💰', 'Banking, payments, investments, and financial innovation.',  '#16a34a', '#dcfce7', 2),
  ('HealthTech',      'healthtech',      '🧬', 'Healthcare, diagnostics, wellness, and biotech solutions.',  '#7c3aed', '#f3f0ff', 3),
  ('EdTech',          'edtech',          '📚', 'Learning platforms, tutoring, and education tools.',          '#2563eb', '#eff6ff', 4),
  ('Climate Tech',    'climate-tech',    '🌱', 'Sustainability, clean energy, and environmental solutions.', '#059669', '#ecfdf5', 5),
  ('B2B SaaS',        'b2b-saas',        '⚙️',  'Productivity tools, developer tools, and business software.','#db2777', '#fdf2f8', 6),
  ('Marketplaces',    'marketplaces',    '🛒', 'Two-sided platforms connecting buyers and sellers.',          '#d97706', '#fffbeb', 7),
  ('Web3 & Crypto',   'web3-crypto',     '⛓️',  'DeFi, DAOs, NFTs, and decentralized applications.',          '#6366f1', '#eef2ff', 8)
ON CONFLICT (slug) DO NOTHING;
