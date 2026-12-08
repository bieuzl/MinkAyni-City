# syntax=docker/dockerfile:1

FROM node:22-slim AS builder
WORKDIR /app
COPY package.json package-lock.json tsconfig.json tsconfig.preload.json ./
COPY src ./src
COPY electron/preload.ts ./electron/preload.ts
RUN npm ci --ignore-scripts && npm run build:ts

FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    AYLLU_HOST=0.0.0.0 \
    AYLLU_PORT=4760 \
    AYLLU_DATA_DIR=/data \
    AYLLU_PACKAGED=1

RUN mkdir -p /data && chown -R node:node /data /app

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/build-ts ./build-ts
COPY --chown=node:node package.json server.js ./
COPY --chown=node:node db ./db
COPY --chown=node:node public ./public

USER node
EXPOSE 4760
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.AYLLU_PORT || 4760) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
