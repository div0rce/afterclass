# syntax=docker/dockerfile:1
# Production image for apps/web (Next.js standalone). Multi-stage: build the web + its @quad/* workspace
# deps, then ship a node:22-slim runtime with only the traced standalone output. The browser reaches
# the API same-origin via the edge proxy (DEPLOYMENT.md §9); NEXT_PUBLIC_API_BASE defaults to ''.

FROM node:22-slim AS build
RUN corepack enable
WORKDIR /app
# Keep dependency installation cacheable across source-only edits. pnpm needs every workspace
# manifest to resolve workspace links, while application/config sources are copied afterward.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY --parents apps/*/package.json packages/*/package.json ./
# Fixes to dependencies, applied as they are installed.
COPY patches ./patches
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile
COPY . .
# Build only web + its workspace deps (it doesn't depend on @quad/db, so no Prisma generate needed).
RUN pnpm exec turbo run build --filter=web

FROM node:22-slim AS runtime
ENV NODE_ENV=production
# Next standalone server honours HOSTNAME/PORT.
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
WORKDIR /app
# Standalone output (monorepo-rooted): the server + traced node_modules, plus static assets which Next
# requires be copied separately, and public/ (the email art in public/mail).
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
EXPOSE 3000
USER node
# Liveness: the server answers the root page (no curl in slim — use node's fetch). Honours $PORT.
# Any non-5xx answer counts: 127.0.0.1 is no tenant's host, so the root answers 404 there.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/',{redirect:'manual'}).then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
