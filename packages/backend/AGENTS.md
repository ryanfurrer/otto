<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

`node_modules/convex/docs/index.md` lists every page.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->

## Convex skills

Before writing or reviewing any code under `packages/backend/convex`, read the Convex skills in
`.claude/skills` (`convex`, `convex-expert`, `convex-reviewer`, `convex-test`, and others that fit).
Use `convex-verify` and `convex-reviewer` on backend changes. Refresh them with
`npx convex ai-files update` (from `packages/backend`) and commit what changes.
