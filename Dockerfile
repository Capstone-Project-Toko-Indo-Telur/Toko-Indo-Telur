FROM node:24-bookworm-slim AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY frontend/index.html frontend/vite.config.js ./
COPY frontend/public ./public
COPY frontend/src ./src
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app/backend
ENV NODE_ENV=production SERVE_FRONTEND=true BIND_HOST=0.0.0.0
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY backend/src ./src
COPY backend/scripts/run-migrations.js ./scripts/run-migrations.js
COPY --from=web /app/frontend/dist /app/frontend/dist
USER node
CMD ["sh", "-c", "node scripts/run-migrations.js && exec node src/server.js"]
