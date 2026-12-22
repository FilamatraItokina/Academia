FROM oven/bun:1.4.5-slim AS build
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
ARG VITE_API_BASE_URL=
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
RUN bun run build

FROM oven/bun:1.4.5-slim AS prod-deps
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM node:24.22.1-bookworm-slim AS runtime
ENV NODE_ENV=production
ENV PORT=3000
ENV SQLITE_DB_PATH=/var/lib/academia/academia.db
WORKDIR /app

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./package.json
COPY --from=build --chown=node:node /app/server.ts ./server.ts
COPY --from=build --chown=node:node /app/src ./src
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/scripts/preflight-prod.mjs ./scripts/preflight-prod.mjs
COPY --from=build --chown=node:node /app/scripts/reset-admin-password.mjs ./scripts/reset-admin-password.mjs

RUN mkdir -p /var/lib/academia && chown node:node /var/lib/academia && chmod 0700 /var/lib/academia
VOLUME ["/var/lib/academia"]

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "const fs = require('node:fs'); const http = require('node:http'); const https = require('node:https'); const port = process.env.PORT || 3000; const cert = process.env.ACADEMIA_TLS_CERT_PATH; const key = process.env.ACADEMIA_TLS_KEY_PATH; const useTls = Boolean(cert && key); const req = (useTls ? https : http).request({ host: '127.0.0.1', port, path: '/healthz', ...(useTls ? { ca: fs.readFileSync(cert), checkServerIdentity: () => undefined } : {}) }, (r) => process.exit(r.statusCode >= 200 && r.statusCode < 300 ? 0 : 1)); req.on('error', () => process.exit(1)); req.end();"
CMD ["node", "server.ts"]
