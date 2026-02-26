const { z } = require('zod');

// ── AUTH ──────────────────────────────────────────────────────────────────────

const registerSchema = z.object({
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(30, 'Username must be at most 30 characters')
    .regex(/^[a-zA-Z0-9_]+$/, 'Username can only contain letters, numbers, and underscores'),
  email: z.string().email('Invalid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  bio: z.string().max(300).optional(),
});

const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

// ── IDEAS ─────────────────────────────────────────────────────────────────────

const createIdeaSchema = z.object({
  title: z
    .string()
    .min(10, 'Title must be at least 10 characters')
    .max(120, 'Title must be at most 120 characters'),
  description: z
    .string()
    .min(30, 'Description must be at least 30 characters')
    .max(5000, 'Description must be at most 5000 characters'),
  problem: z.string().max(2000).optional(),
  solution: z.string().max(2000).optional(),
  stage: z.enum(['idea', 'seed', 'growth'], {
    errorMap: () => ({ message: 'Stage must be one of: idea, seed, growth' }),
  }),
  category_id: z.string().uuid('Invalid category ID'),
});

const updateIdeaSchema = createIdeaSchema.partial();

const ideaQuerySchema = z.object({
  page:        z.coerce.number().int().min(1).default(1),
  limit:       z.coerce.number().int().min(1).max(50).default(10),
  sort:        z.enum(['newest', 'votes', 'trending', 'comments']).default('newest'),
  stage:       z.enum(['idea', 'seed', 'growth']).optional(),
  category:    z.string().optional(),  // slug
  search:      z.string().max(100).optional(),
  my_ideas:    z.coerce.boolean().optional(),
});

// ── COMMENTS ──────────────────────────────────────────────────────────────────

const createCommentSchema = z.object({
  content:   z.string().min(1, 'Comment cannot be empty').max(2000, 'Comment too long'),
  parent_id: z.string().uuid('Invalid parent comment ID').optional(),
});

const updateCommentSchema = z.object({
  content: z.string().min(1).max(2000),
});

// ── USERS ─────────────────────────────────────────────────────────────────────

const updateProfileSchema = z.object({
  username: z
    .string()
    .min(3).max(30)
    .regex(/^[a-zA-Z0-9_]+$/)
    .optional(),
  bio: z.string().max(300).optional(),
  avatar_color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Invalid hex color')
    .optional(),
});

module.exports = {
  registerSchema,
  loginSchema,
  createIdeaSchema,
  updateIdeaSchema,
  ideaQuerySchema,
  createCommentSchema,
  updateCommentSchema,
  updateProfileSchema,
};
