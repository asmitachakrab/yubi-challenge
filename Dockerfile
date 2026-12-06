# syntax=docker/dockerfile:1.7
# Pinned base image (multi-arch manifest digest) for reproducible builds.
FROM node:24.16.0-bookworm-slim@sha256:2c87ef9bd3c6a3bd4b472b4bec2ce9d16354b0c574f736c476489d09f560a203 AS prod-deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev

FROM node:24.16.0-bookworm-slim@sha256:2c87ef9bd3c6a3bd4b472b4bec2ce9d16354b0c574f736c476489d09f560a203 AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24.16.0-bookworm-slim@sha256:2c87ef9bd3c6a3bd4b472b4bec2ce9d16354b0c574f736c476489d09f560a203 AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    PRAMAAN_POLICY=/app/policies/collections-in.v1.json \
    PRAMAAN_DB_PATH=/app/data/db.json \
    PRAMAAN_EVIDENCE_LOG=/app/data/evidence.jsonl \
    PRAMAAN_JUDGE=null

# Full production image: Next.js console + CLI.
# Build with: docker build --target runner -t pramaan-yubi .
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/.next/standalone/server.js ./server.js
COPY --from=builder /app/.next/standalone/.next ./.next
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY --from=builder /app/src/core ./src/core
COPY --from=builder /app/src/adapters ./src/adapters
COPY --from=builder /app/src/cli ./src/cli
COPY --from=builder /app/policies ./policies
COPY --from=builder /app/benchmarks ./benchmarks
COPY package.json package-lock.json tsconfig.json ./

RUN mkdir -p /app/data /app/benchmarks/results \
    && chown -R node:node /app/data /app/benchmarks

USER node
EXPOSE 3000
CMD ["npm", "run", "demo", "--", "--calls", "100000"]

# Lightweight one-command proof target: deterministic engine + CLI only.
# Only tsx + zod are installed; there is no Next.js build in this target.
# The demo stage is last, so a plain `docker build .` builds this fast target.
#   docker build -t pramaan-yubi-demo .
#   docker run --rm pramaan-yubi-demo
#   bash scripts/run.sh / .\scripts\run.ps1 / make run
FROM node:24.16.0-bookworm-slim@sha256:2c87ef9bd3c6a3bd4b472b4bec2ce9d16354b0c574f736c476489d09f560a203 AS demo-deps
WORKDIR /app
COPY demo-package.json ./package.json
COPY demo-package-lock.json ./package-lock.json
COPY .npmrc ./
RUN npm ci --no-audit --no-fund

FROM node:24.16.0-bookworm-slim@sha256:2c87ef9bd3c6a3bd4b472b4bec2ce9d16354b0c574f736c476489d09f560a203 AS demo
WORKDIR /app
ENV NODE_ENV=production
COPY --from=demo-deps /app/node_modules ./node_modules
COPY src/core ./src/core
COPY src/adapters ./src/adapters
COPY src/cli ./src/cli
COPY policies ./policies
COPY benchmarks ./benchmarks
COPY tsconfig.json ./
COPY demo-package.json ./package.json
RUN mkdir -p /app/data /app/benchmarks/results \
    && chown -R node:node /app/data /app/benchmarks
USER node
CMD ["npm", "run", "demo", "--", "--calls", "100000"]
