# Otto

Multi-server Discord bot. pnpm workspace: `apps/bot` (discord.js), `apps/web` (Next.js dashboard), `packages/backend` (Convex).

## Convex
Before writing or reviewing anything in `packages/backend/convex`, read `packages/backend/AGENTS.md`, then these skills (this file can't load them from a subfolder):
- `packages/backend/.claude/skills/convex/SKILL.md` and `convex-expert/SKILL.md`: writing functions, schemas, indexes
- `packages/backend/.claude/skills/convex-test/SKILL.md`: convex-test tests
- `packages/backend/.claude/skills/convex-verify/SKILL.md` and `convex-reviewer/SKILL.md`: run on every backend change
- `packages/backend/.claude/skills/convex-auth/SKILL.md`: sign-in and `auth.config.ts`

The other `convex-*` folders in that directory cover one-off jobs like migrations, crons and deploys. Read one when the task matches.

## Rules
- Read `docs/design/PATTERNS.md` before UI or copy work.
- Never commit `.env` files. Never read or print them.
- Merging to `main` deploys Convex to production (README, "Deploying"). Never run `convex dev`, `convex deploy` or `convex run` unless asked.
- Work in your own worktree, off a fresh `origin/main`. Stage files by path, never `git add -A`.
- Design changes get screenshots from demo mode: `pnpm shots` (see `docs/demo-mode.md`). A new query a page uses needs a fixture: run `pnpm demo:scaffold` (it writes typed stubs), then check `pnpm shots --check`.
