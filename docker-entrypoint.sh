#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# karrt-wrapper — Docker Entrypoint
# ─────────────────────────────────────────────────────────────────────────────
# Resolves Chromium binary path at runtime (Playwright cache location varies).
# Applies runtime configuration (2Captcha key, store, TOTP) via wrapper API.
# ─────────────────────────────────────────────────────────────────────────────

set -euo pipefail

# ─── Resolve Chromium path ──────────────────────────────────────────────────
# Playwright installs Chromium under ~/.cache/ms-playwright/chromium-<version>/
# Find the actual chrome binary and update KARRT_CHROMIUM_PATH.
resolve_chromium() {
  local chrome_path
  chrome_path=$(find /home/karrt/.cache/ms-playwright -name 'chrome' -type f 2>/dev/null | head -1) \
           || chrome_path=$(find /root/.cache/ms-playwright -name 'chrome' -type f 2>/dev/null | head -1) \
           || chrome_path=$(which chromium 2>/dev/null) \
           || chrome_path="/usr/bin/chromium"

  if [[ -x "$chrome_path" ]]; then
    export KARRT_CHROMIUM_PATH="$chrome_path"
    echo "[entrypoint] Using Chromium at: $KARRT_CHROMIUM_PATH"
  else
    echo "[entrypoint] WARNING: Chromium not found, falling back to $KARRT_CHROMIUM_PATH" >&2
  fi
}

# ─── Clean stale Chrome locks ───────────────────────────────────────────────
# Prevents "SingletonLock: File exists" errors from unclean shutdowns.
clean_stale_locks() {
  local chrome_data_dir="${KARRT_DIR}/.chrome-data"
  if [[ -d "$chrome_data_dir" ]]; then
    for lock in SingletonLock SingletonCookie SingletonSocket; do
      rm -f "${chrome_data_dir}/${lock}" 2>/dev/null || true
    done
    echo "[entrypoint] Cleaned stale Chrome locks"
  fi
}

# ─── Wait for wrapper to be ready ───────────────────────────────────────────
wait_for_health() {
  local max_attempts=30
  local attempt=1
  while [[ $attempt -le $max_attempts ]]; do
    if curl -sf "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
      echo "[entrypoint] Wrapper is healthy"
      return 0
    fi
    echo "[entrypoint] Waiting for wrapper... (attempt $attempt/$max_attempts)"
    sleep 2
    ((attempt++))
  done
  echo "[entrypoint] ERROR: Wrapper health check failed after $max_attempts attempts" >&2
  return 1
}

# ─── Apply runtime config via wrapper API ───────────────────────────────────
apply_runtime_config() {
  # 2Captcha key is patched directly in extension config.js by wrapper on startup
  # (see server.js applyCaptchaKey()) — no API call needed.

  # Store selection
  if [[ -n "${REWE_STORE_IDENT:-}" && -n "${REWE_ZIP:-}" ]]; then
    echo "[entrypoint] Configuring store: ${REWE_STORE_IDENT} (${REWE_ZIP})"
    curl -sf -X POST "http://127.0.0.1:${PORT}/store/set" \
      -H "Content-Type: application/json" \
      -d "{\"wwIdent\":\"${REWE_STORE_IDENT}\",\"zip\":\"${REWE_ZIP}\"}" >/dev/null \
      && echo "[entrypoint] Store configured" \
      || echo "[entrypoint] WARNING: Store configuration failed" >&2
  fi

  # TOTP secret
  if [[ -n "${REWE_TOTP_SECRET:-}" ]]; then
    echo "[entrypoint] Configuring TOTP"
    curl -sf -X POST "http://127.0.0.1:${PORT}/login" \
      -H "Content-Type: application/json" \
      -d "{\"totpSecret\":\"${REWE_TOTP_SECRET}\"}" >/dev/null \
      && echo "[entrypoint] TOTP configured" \
      || echo "[entrypoint] WARNING: TOTP configuration failed" >&2
  fi
}

# ─── Main ───────────────────────────────────────────────────────────────────
main() {
  echo "[entrypoint] Starting karrt-wrapper..."

  resolve_chromium
  clean_stale_locks

  # Start wrapper in background
  node wrapper/server.js &
  WRAPPER_PID=$!

  # Wait for it to be ready
  if wait_for_health; then
    apply_runtime_config
  fi

  # Forward signals to wrapper
  trap 'kill -TERM $WRAPPER_PID 2>/dev/null; wait $WRAPPER_PID' TERM INT
  wait $WRAPPER_PID
}

main "$@"