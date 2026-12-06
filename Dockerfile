# syntax=docker/dockerfile:1.7
# Pinned base image (multi-arch manifest digest) for reproducible builds.
FROM node:24.16.0-bookworm-slim@sha256:2c87ef9bd3c6a3bd4b472b4bec2ce9d16354b0c574f736c476489d09f560a203 AS prod-deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev

# Lightweight one-command proof target: deterministic engine + CLI only.
# Only tsx + zod are installed; there is no Next.js build in this target.
#   bash scripts/run.sh        (macOS/Linux)
#   .\scripts\run.ps1          (Windows)
#   make run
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

# Production dependencies for the CLI and the standalone Next server.
COPY --from=prod-deps /app/node_modules ./node_modules
# Next standalone server files. package.json is intentionally not overwritten.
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

# Default one-command execution: sample audit + invariants + 100k benchmark.
# The UI is started explicitly with: docker run -p 3000:3000 <image> node server.js
CMD ["npm", "run", "demo", "--", "--calls", "100000"]
