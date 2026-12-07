# Contributing to Afterclass

The docs are the source of truth: if code and a doc disagree, the doc wins until a PR changes it. The full model is in [`docs/ENGINEERING_WORKFLOW.md`](docs/ENGINEERING_WORKFLOW.md) and [`docs/REVIEW_PROCESS.md`](docs/REVIEW_PROCESS.md); this is the short version.

## Workflow

1. **Branch** from `main`. Never commit to `main` directly; it is protected.
2. **Read** the owning doc(s) in [`docs/`](docs/README.md) and any spec in `specs/`.
3. **Change** one thing per branch, within package boundaries ([`docs/CODE_QUALITY.md`](docs/CODE_QUALITY.md)). Shared contracts change in `@quad/core`.
4. **Test** it: add the tests [`docs/TESTING.md`](docs/TESTING.md) requires and run them. Locally: `pnpm check`, plus `pnpm --filter api test:integration` against `docker compose up -d --wait postgres redis` when the database or realtime path is touched.
5. **Update docs in the same PR** for any contract or behaviour change; add an ADR in `docs/adr/` for an architectural one, and list any new doc in `docs/README.md`.
6. **Open a PR** using the template: what, why, how it was tested (commands and real results), docs updated.

## Merge rules

- CI `verify` is green and the branch is up to date with `main`.
- Commits are signed; `main` rejects unsigned commits.
- Squash merge only. The title says what the change does; no task or milestone labels.
- Commit messages, PR text and files carry no tool or authorship attribution and no co-author trailers.
- Review threads are resolved.

## Hard rules

- No secrets, credentials or production data anywhere in the repository, including tests and logs. This repository is public.
- No hardcoded tenant: every campus lives in configuration.
- Player-facing copy follows ADR-0015 (`pnpm check:copy`).
- Claims need evidence; never report a result that was not run.

## Security and licence

Report vulnerabilities privately as described in [`SECURITY.md`](SECURITY.md). The code is public to read but not licensed for reuse ([`LICENSE`](LICENSE)); contributions are accepted by invitation.
