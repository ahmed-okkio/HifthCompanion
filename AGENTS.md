<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
`
# Project Instructions

## Development Workflow
- **No pull requests.** When work is verified and the user wants it shipped, merge the branch into `master` and push. `master` deploys to production.
- **Package manager: pnpm.** In a fresh git worktree run `pnpm install` (seconds, from the shared store; it also copies `.env.local` from the main checkout).
- **Verify Build and Test:** After any code change, perform the following:
  1. `pnpm exec tsc --noEmit` (Type Check)
  2. `pnpm build:check` (Build Verification). Skip it when you are about to run e2e, which builds anyway.
  3. `pnpm test` (Unit/Component Tests via Vitest). While iterating, scope it: `pnpm exec vitest related <changed files> --run` (tests importing them) or `pnpm exec vitest run <name filter>` (e.g. `wird`). Run the full suite once at the end.
  4. `pnpm test:e2e` (E2E Tests via Playwright). Runs against a production build on a port unique to the checkout (override: `E2E_PORT`), so different worktrees can run it in parallel. Only one e2e run at a time *within* a checkout: runs share the port, the `.next` build and the server-side mock store. Scale the run to the change:
     - **Skip** for purely cosmetic changes that alter no behaviour, layout or test-referenced selectors: icon/SVG swaps, copy tweaks, colour or token values, comments. Say so in the handoff.
     - **Area only** (`pnpm test:e2e:<area>`, where area is `annotations` | `reader` | `sets` | `tracker` | `wird` | `auth` | `mobile`) for behaviour or layout changes confined to one area. Also use this while iterating, together with `-g <test name>`; never loop the full suite to debug.
     - **Full suite** before finishing new features, route changes, or changes to shared components, services or the mock store, or anything spanning more than one area. Run it **once**, at the end, before committing.
- **Optimistic UI (MANDATORY):** All UI components that mutate data must update the UI immediately on user action, before the server responds, and roll back with a visible error if the request fails. Never block the UI on a spinner waiting for a write.
- **Manual/Exploratory Verification:** For hands-on checking of the running app in a real browser (poking at a change, reproducing a bug, confirming a fix before writing the E2E), agents drive Chrome with **chrome-agent** (`chrome-agent launch` / `status` / `attach`). See `docs/tools/chrome-agent.md`. This is the preferred manual-testing tool; Playwright below remains the automated regression gate — chrome-agent does not replace `pnpm test:e2e`.
- **High-Signal Testing Policy (MANDATORY):**
  - **Assert on Functionality:** E2E tests must verify the *outcome* of an action (e.g., "the drawing is restored"), not just the *presence* of a UI component.
  - **Strict Error Handling:** All E2E tests must explicitly listen for and fail on browser console errors (e.g., `page.on('console', msg => { if (msg.type() === 'error') throw new Error(msg.text()); });`).
  - **Regression Prevention:** Do not accept test failures, even if deemed "minor". The test suite must be green before the agent considers the task finalized.

Utilize ask_user where possible and try to close alignment gaps

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
