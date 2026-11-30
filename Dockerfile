# ─────────────────────────────────────────────────────────────────────────────
# karrt-wrapper — Multi-stage Dockerfile
# ─────────────────────────────────────────────────────────────────────────────
# Stage 1: Build karrt CLI + install Playwright Chromium (heavy, cacheable)
# Stage 2: Runtime — minimal image, fast rebuilds for wrapper changes
# ─────────────────────────────────────────────────────────────────────────────

# ═══════════════════════════════════════════════════════════════════════════
# BUILD STAGE — Installs karrt, Playwright Chromium, 2Captcha extension
# ═══════════════════════════════════════════════════════════════════════════
FROM node:24-bookworm AS builder

# System deps for Playwright + xvfb
RUN apt-get update && apt-get install -y --no-install-recommends \
      xvfb \
      xauth \
      ca-certificates \
      git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build

# ─── karrt CLI ──────────────────────────────────────────────────────────────
# Using jmller/karrt fork with Cloudflare fallback, TOTP, OTP, session fixes
ARG KARRT_REPO=https://github.com/jmller/karrt.git
ARG KARRT_REF=main
RUN git clone --depth 1 --branch ${KARRT_REF} ${KARRT_REPO} karrt \
    && cd karrt \
    && npm install \
    && npx playwright install --with-deps chromium \
    && npm run build

# ─── 2Captcha Solver Extension ──────────────────────────────────────────────
# Mirror of archived upstream; provides browser extension for Turnstile solving
ARG CAPTCHA_REPO=https://github.com/Tobi4s1337/2captcha-solver-mirror.git
ARG CAPTCHA_REF=main
RUN git clone --depth 1 --branch ${CAPTCHA_REF} ${CAPTCHA_REPO} karrt/2captcha-solver

# ─── Chromium binary symlink ────────────────────────────────────────────────
# karrt expects chromium at /usr/bin/chromium; Playwright installs to cache.
# We'll resolve the actual path at runtime via entrypoint (see below).
# This placeholder ensures the path exists.
RUN mkdir -p /usr/local/bin && ln -sf /usr/bin/chromium /usr/local/bin/chromium || true


# ═══════════════════════════════════════════════════════════════════════════
# RUNTIME STAGE — Slim, fast, non-root
# ═══════════════════════════════════════════════════════════════════════════
FROM node:24-bookworm-slim AS runtime

# Runtime deps: xvfb + xauth for headless Chromium, ca-certificates for HTTPS, curl for healthcheck
RUN apt-get update && apt-get install -y --no-install-recommends \
      xvfb \
      xauth \
      ca-certificates \
      chromium \
      curl \
    && rm -rf /var/lib/apt/lists/*

# Create non-root user
RUN groupadd -r karrt && useradd -r -g karrt -d /home/karrt -s /bin/bash karrt \
    && mkdir -p /home/karrt/.config/karrt /app/karrt/.chrome-data \
    && chown -R karrt:karrt /home/karrt /app

WORKDIR /app

# Copy built karrt from builder
COPY --from=builder /build/karrt /app/karrt

# Ensure karrt user owns all runtime-writable directories (2Captcha config, Chrome data)
RUN chown -R karrt:karrt /app/karrt

# Copy wrapper package.json and install production deps only
COPY wrapper/package.json ./wrapper/package.json
RUN cd wrapper && npm install --omit=dev && chown -R karrt:karrt .

# Copy wrapper source
COPY wrapper/server.js ./wrapper/server.js

# Entrypoint script (resolves Chromium path, runs migrations, starts server)
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# Environment
ENV KARRT_DIR=/app/karrt \
    KARRT_CHROMIUM_PATH=/usr/bin/chromium \
    PORT=8787 \
    NODE_ENV=production

# Run as non-root
USER karrt

# Volume for persistent karrt config (session cookies, store prefs, TOTP)
VOLUME ["/home/karrt/.config/karrt"]

EXPOSE 8787

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "wrapper/server.js"]