FROM node:22-alpine AS builder

WORKDIR /app
COPY package.json package-lock.json* ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci --workspace=apps/api --include-workspace-root=false || npm install --workspace=apps/api

COPY apps/api ./apps/api
RUN npm --workspace=apps/api run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json* ./
COPY apps/api/package.json ./apps/api/package.json
RUN npm ci --omit=dev --workspace=apps/api --include-workspace-root=false || npm install --omit=dev --workspace=apps/api

COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/.sequelizerc ./apps/api/.sequelizerc
COPY --from=builder /app/apps/api/src/database/cli-config.js ./apps/api/src/database/cli-config.js
COPY --from=builder /app/apps/api/src/database/migrations ./apps/api/src/database/migrations
COPY --from=builder /app/apps/api/src/database/seeders ./apps/api/src/database/seeders

EXPOSE 4000
# Default command runs the HTTP API server.
# Override command with ["node", "apps/api/dist/worker.js"] for the separate worker process.
CMD ["node", "apps/api/dist/server.js"]
