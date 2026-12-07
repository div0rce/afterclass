# ADR-0017: Repository Structure (public platform, private ops)

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** ADR-0002, `README.md`, `docs/README.md`, `SECURITY.md`, `LICENSE`

## 1. Context

ADR-0002 put the code in one monorepo. Since then Afterclass has grown from one game (Quad) into a weekly college games platform, and the work now includes strategy, plans, metrics targets and the running execution state (milestones, checklists, what is in flight). That material is business-confidential; the code is not. The repository was still named after its first game (`quad-canvas`), and it lacked the standard top-level files a reader expects (a security policy, ownership, a licence notice, a docs index).

## 2. Decision

1. **The platform monorepo stays public.** It holds the code (`apps/`, `packages/`), deployment config (`deploy/`), scripts, product and engineering docs, and ADRs. It holds no secrets: credentials live in the hosts' environments and in GitHub or provider secret stores, and the CI secret scan (`.gitleaks.toml`) gates every PR. Public visibility gives unlimited free GitHub Actions minutes on standard runners, which the full CI (unit, integration against real Postgres and Redis, browser e2e, load gate) needs.
2. **A separate private repository, `div0rce/afterclass-ops`, holds strategy and execution state**: plans, milestones beyond the engineering ones, targets, partner and commercial notes, and the register of which repositories and docs cover what. Nothing in this repository depends on it, and this repository never copies its contents.
3. **Both repositories stay under the owner's personal GitHub account** (Student Pro). Private repositories there get enough Actions minutes for the ops repo's light checks; an organization adds cost and admin with one maintainer and no team yet.
4. **The repository is renamed from `quad-canvas` to `div0rce/afterclass`**, right after this ADR lands. GitHub redirects the old URL, clones and remotes, so nothing breaks in the gap; links in this repository already point at the new name. Deployed resource names that contain `quad-canvas` (the Vercel projects and their `*.vercel.app` hosts, archive image file names) are not repository names and stay as they are.
5. **Directory layout does not move.** `apps/`, `packages/`, `deploy/` and `scripts/` keep their paths, because production scripts and the home host use them.
6. **The code is public to read, not licensed for reuse.** `LICENSE` is an "All rights reserved" notice.

## 3. Consequences

+ Strategy is private; code review, CI and the docs stay open and free to run.
+ One name (Afterclass) across the domain, the product and the repository.
− Two repositories to keep in step. The ops repo references this one by path and commit; this one never references ops contents.
− A public repository means every commit is public: the secret scan and the "no secrets, no personal data" rule are load-bearing.

## 4. Alternatives Considered

- **Make the monorepo private:** rejected; Actions minutes on a private repository would not cover the CI, and the code has nothing confidential in it.
- **Keep strategy in this repository:** rejected; it is public.
- **Create a GitHub organization now:** rejected for now; see §6.
- **Restructure into `platform/` and `games/` directories:** rejected; it churns every path production uses for no gain.

## 5. Affected Docs / Contracts

`README.md`, `docs/README.md` (new index), `SECURITY.md`, `CONTRIBUTING.md`, `LICENSE`, `.github/CODEOWNERS`, `.github/pull_request_template.md`, root `package.json`. No API, WebSocket, event or database contract changes.

## 6. When to Revisit

- A second maintainer or contractor needs access to either repository: move both into a GitHub organization with teams.
- CI needs private runners, or the code must stop being public (for example a partner contract requires it): revisit point 1 and budget Actions minutes.
- The ops repository's checks outgrow the personal account's private minutes.

## Document Control

- **Path:** `docs/adr/0017-repository-structure.md` · **Acceptance:** ☑ public platform repo ☑ private ops repo ☑ personal account ☑ rename ☑ when to revisit.
