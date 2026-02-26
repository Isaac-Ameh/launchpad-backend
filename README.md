# Launchpad API

Backend for Launchpad — a platform where people submit startup ideas, vote on them, and leave feedback. Built with Express and PostgreSQL for the Launchpad backend challenge.

**Live:** `https://your-deployment.up.railway.app`
**Docs:** `GET /api`

---

## Stack

- Node.js + Express
- PostgreSQL (pg driver, raw SQL)
- JWT auth with refresh token rotation
- Zod for request validation
- pnpm for package management

---

## Running locally

```bash
pnpm install

# copy and fill in your env vars
cp .env.example .env

# run migrations (creates all tables + seeds categories)
pnpm migrate

pnpm dev
```

The server starts on `http://localhost:3000`. Hit `/health` to confirm it's up.

You'll need a local Postgres instance running. If you don't have one, the quickest option is:
```bash
docker run -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres
```

Then set `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/launchpad` in your `.env`.

---

## Environment variables

See `.env.example`. The required ones are:

```
DATABASE_URL=        # postgres connection string
JWT_SECRET=          # random 64-byte hex string
NODE_ENV=development
```

Generate a JWT secret with:
```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

---

## API

All endpoints are listed at `GET /api`. A few highlights:

| Method | Path | Auth |
|--------|------|------|
| POST | `/api/auth/register` | — |
| POST | `/api/auth/login` | — |
| GET | `/api/ideas` | optional |
| POST | `/api/ideas` | required |
| POST | `/api/ideas/:id/vote` | required |
| GET | `/api/ideas/:id/comments` | optional |
| POST | `/api/ideas/:id/comments` | required |
| GET | `/api/ideas/trending` | optional |
| GET | `/api/ideas/dashboard` | optional |

Query params on `GET /api/ideas`: `sort` (newest/votes/trending), `stage`, `category` (slug), `search`, `page`, `limit`.

---

## Auth flow

Register or login to get an `access_token` (15 min) and a `refresh_token` (30 days). Pass the access token as `Authorization: Bearer <token>`. When it expires, call `POST /api/auth/refresh` with the refresh token to get a new pair.

---

## Trending logic

Score is computed as `(votes * 3 + comments) / (age_hours + 2)^1.5`. Refreshed on every vote/comment interaction, and bulk-recalculated every 15 minutes in the background to account for time decay.

---

## Deploying to Railway

1. Push repo to GitHub
2. New project → Deploy from GitHub repo
3. Add a PostgreSQL service (Railway injects `DATABASE_URL` automatically)
4. Set `JWT_SECRET`, `NODE_ENV=production` in Variables
5. Set start command: `node migrations/run.js && node src/app.js`

---

## Notes

- Votes are enforced at DB level with a `UNIQUE (user_id, idea_id)` constraint — not just app-level checks
- Soft deletes on ideas and comments (deleted_at field) — nothing is hard deleted
- Passwords are bcrypt hashed (cost 12), refresh tokens stored as SHA-256 hashes
- All ideas/comments queries filter `WHERE deleted_at IS NULL` using partial indexes

