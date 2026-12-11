// ─────────────────────────────────────────────────────────────────────────────
// karrt-wrapper — HTTP API for REWE Basket Automation
// ─────────────────────────────────────────────────────────────────────────────
// Minimal Express wrapper around the karrt CLI. Every endpoint shells out to
// `xvfb-run node dist/cli.js <args>` and returns karrt's JSON output.
// ─────────────────────────────────────────────────────────────────────────────

import express from 'express';
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';

// ─── Configuration ──────────────────────────────────────────────────────────
const KARRT_DIR = process.env.KARRT_DIR || '/app/karrt';
const CLI = path.join(KARRT_DIR, 'dist', 'cli.js');
const PORT = Number(process.env.PORT || 8787);
const LOG_LEVEL = process.env.LOG_LEVEL || 'info';
const KARRT_TIMEOUT_MS = Number(process.env.KARRT_TIMEOUT_MS || 180000);

// ─── Logging ────────────────────────────────────────────────────────────────
const logLevels = { debug: 0, info: 1, warn: 2, error: 3 };
const currentLevel = logLevels[LOG_LEVEL] ?? 1;

function log(level, ...args) {
  if ((logLevels[level] ?? 1) >= currentLevel) {
    console[level === 'debug' ? 'log' : level](`[${new Date().toISOString()}] [${level.toUpperCase()}]`, ...args);
  }
}

// ─── Serialization Mutex ────────────────────────────────────────────────────
// Prevents concurrent Chromium profile access (SingletonLock conflicts).
let chain = Promise.resolve();
function serialize(fn) {
  const run = chain.then(fn, fn);
  chain = run.then(() => {}, () => {});
  return run;
}

// ─── Stale Lock Cleanup ─────────────────────────────────────────────────────
function clearStaleLocks() {
  const dir = path.join(KARRT_DIR, '.chrome-data');
  if (!existsSync(dir)) return;
  for (const f of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
    try { rmSync(path.join(dir, f), { force: true }); } catch { /* ignore */ }
  }
}

// ─── karrt CLI Execution ────────────────────────────────────────────────────
async function execKarrt(args, skipJsonParse = false) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'xvfb-run',
      ['-a', 'node', CLI, ...args],
      {
        cwd: KARRT_DIR,
        timeout: KARRT_TIMEOUT_MS,
        maxBuffer: 10 * 1024 * 1024,
        env: {
          ...process.env,
          KARRT_CHROMIUM_PATH: process.env.KARRT_CHROMIUM_PATH,
          // Ensure karrt uses our config directory
          HOME: process.env.HOME || '/home/karrt',
        },
      },
      (err, stdout, stderr) => {
        if (err) {
          log('debug', 'karrt error:', err.message, 'stderr:', stderr);
          return reject(new Error(String(stderr || err.message)));
        }
        if (skipJsonParse) {
          resolve({ raw: stdout });
        } else {
          try { resolve(JSON.parse(stdout)); }
          catch { resolve({ raw: stdout }); }
        }
      }
    );
  });
}

// ─── Auth/Cloudflare Error Detection ────────────────────────────────────────
// NOTE: match status codes as whole words and strip `"cloudflareChallenge":false`
// from karrt diagnostics first — a bare /challenge/ match there made *every*
// error look like an auth failure and triggered a pointless browser re-login.
function isAuthError(msg) {
  const s = String(msg || '').replace(/"cloudflareChallenge"\s*:\s*false/g, '');
  return /\b(401|403|429)\b|session (may be|is) expired|auth error|cloudflare challenge|cf-clearance|turnstile/i.test(s);
}

// ─── Stale Basket Detection ─────────────────────────────────────────────────
// REWE discards baskets (e.g. after market switch/expiry); the stored basket
// ID then 404s forever. That's not an auth problem — re-logging in and
// retrying will 404 again. Clear the stored ID instead, so subsequent calls
// hit karrt's fast "No basket yet" path until the next POST /basket/add.
function basketIdPath() {
  const base = process.env.XDG_CONFIG_HOME || path.join(process.env.HOME || '/home/karrt', '.config');
  return path.join(base, 'karrt', 'basket-id');
}
function isStaleBasketError(msg) {
  const s = String(msg || '');
  return /stored basket id/i.test(s) || (/404\b/.test(s) && /\/baskets\//.test(s));
}
function staleBasketError() {
  const e = new Error('Stored basket no longer exists at REWE (stale basket ID cleared). Add an item via POST /basket/add to create a fresh basket.');
  e.status = 404;
  e.basketStale = true;
  return e;
}
function clearStaleBasketId() {
  try {
    rmSync(basketIdPath(), { force: true });
    log('warn', 'Cleared stale basket-id; next basket add will create a fresh basket');
  } catch { /* ignore */ }
}

// ─── karrt Call with Auto-Retry on Auth Failure ─────────────────────────────
async function karrt(args, retry = true) {
  try {
    const result = await serialize(() => execKarrt(args));
    if (args[0] === 'basket' && result && result.ok === false && isStaleBasketError(result.error)) {
      clearStaleBasketId();
      throw staleBasketError();
    }
    if (retry && args[0] !== 'login' && result && result.ok === false && isAuthError(result.error)) {
      log('warn', 'Auth/Cloudflare error detected, re-logging in...', result.error);
      clearStaleLocks();
      await serialize(() => execKarrt(['login']));
      return await serialize(() => execKarrt(args));
    }
    return result;
  } catch (e) {
    if (e?.basketStale) throw e;
    const msg = String(e?.message || e);
    if (args[0] === 'basket' && isStaleBasketError(msg)) {
      clearStaleBasketId();
      throw staleBasketError();
    }
    if (retry && isAuthError(msg) && args[0] !== 'login') {
      log('warn', 'Auth/Cloudflare error (exception), re-logging in...', msg);
      clearStaleLocks();
      await serialize(() => execKarrt(['login']));
      return await serialize(() => execKarrt(args));
    }
    throw e;
  }
}

// ─── Express Error Wrapper ──────────────────────────────────────────────────
const h = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

// ─── 2Captcha Config Injection ──────────────────────────────────────────────
// The 2Captcha browser extension reads its API key from config.js (not env).
async function applyCaptchaKey() {
  const key = process.env.TWOCAPTCHA_API_KEY;
  if (!key) {
    log('warn', 'TWOCAPTCHA_API_KEY not set — CAPTCHA solving will fail');
    return;
  }
  const cfgPath = path.join(KARRT_DIR, '2captcha-solver', 'common', 'config.js');
  try {
    let src = readFileSync(cfgPath, 'utf8');
    src = src.replace(/apiKey:\s*"[^"]*"/, `apiKey: "${key}"`);
    writeFileSync(cfgPath, src);
    log('info', '2Captcha API key applied to extension config');
  } catch (e) {
    log('error', 'Failed to patch 2Captcha config:', e?.message || e);
  }
}

// ─── Store Auto-Selection ───────────────────────────────────────────────────
async function applyStore() {
  const ident = process.env.REWE_STORE_IDENT;
  const zip = process.env.REWE_ZIP;
  if (!ident || !zip) {
    if (ident || zip) log('warn', 'Set BOTH REWE_STORE_IDENT and REWE_ZIP to auto-select a store');
    return;
  }
  try {
    await karrt(['store', 'set', String(ident), String(zip)]);
    log('info', `Store set: ${ident} (${zip})`);
  } catch (e) {
    log('error', 'Store setup failed:', e?.message || e);
  }
}

// ─── TOTP Setup ─────────────────────────────────────────────────────────────
async function applyTotp(secret) {
  if (!secret) return;
  try {
    await karrt(['totp-setup', String(secret)]);
    log('info', 'TOTP secret applied');
  } catch (e) {
    log('error', 'TOTP setup failed:', e?.message || e);
  }
}

// ─── Express App ────────────────────────────────────────────────────────────
const app = express();
app.use(express.json({ limit: '1mb' }));

// Request logging
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    log('debug', `${req.method} ${req.path} ${res.statusCode} ${duration}ms`);
  });
  next();
});

// ─── Health Check ───────────────────────────────────────────────────────────
app.get('/health', (_req, res) => res.json({
  ok: true,
  service: 'karrt-wrapper',
  version: process.env.npm_package_version || '1.0.0',
  uptime: process.uptime(),
}));

// ─── Store Endpoints ────────────────────────────────────────────────────────
app.get('/store', h(async (_req, res) => res.json(await karrt(['store', 'show']))));
app.get('/store/search/:zip', h(async (req, res) => res.json(await karrt(['store', 'search', req.params.zip]))));
app.post('/store/set', h(async (req, res) => res.json(await karrt(['store', 'set', String(req.body.wwIdent), String(req.body.zip)]))));

// ─── Auth Endpoints ─────────────────────────────────────────────────────────
app.post('/login', h(async (req, res) => {
  clearStaleLocks();
  // Support optional TOTP secret in request body (for entrypoint)
  if (req.body.totpSecret) {
    await applyTotp(req.body.totpSecret);
  }
  const result = await karrt(['login']);
  res.json(result);
}));
app.post('/verify', h(async (req, res) => res.json(await karrt(['verify', String(req.body.code)]))));
app.get('/login-status', h(async (_req, res) => res.json(await karrt(['login-status']))));

// ─── Search Endpoints ───────────────────────────────────────────────────────
// GET /search?q=Vollmilch&sort=PRICE_ASC&category=milch&perPage=40&page=1
app.get('/search', h(async (req, res) => {
  clearStaleLocks();
  const { q, sort, category, perPage, page } = req.query;
  const args = ['search', String(q || '')];
  if (sort) args.push('--sort', String(sort));
  if (category) args.push('--category', String(category).split(',')[0].trim());
  if (perPage) args.push('--per-page', String(perPage));
  if (page) args.push('--page', String(page));
  res.json(await karrt(args));
}));

// ─── Basket Endpoints ───────────────────────────────────────────────────────
app.get('/basket', h(async (_req, res) => res.json(await karrt(['basket', 'show']))));
app.post('/basket/add', h(async (req, res) => {
  const { listingId, qty } = req.body;
  const args = ['basket', 'add', String(listingId)];
  if (qty) args.push('--qty', String(qty));
  res.json(await karrt(args));
}));
app.post('/basket/bulk-add', h(async (req, res) => {
  const raw = req.body.items;
  const items = typeof raw === 'string' ? raw : JSON.stringify(raw);
  res.json(await karrt(['basket', 'bulk-add', items]));
}));
app.post('/basket/update', h(async (req, res) => res.json(await karrt(['basket', 'update', String(req.body.listingId), String(req.body.qty)]))));
app.post('/basket/remove', h(async (req, res) => res.json(await karrt(['basket', 'remove', String(req.body.listingId)]))));
app.post('/basket/clear', h(async (_req, res) => res.json(await karrt(['basket', 'clear']))));

// ─── Timeslot Endpoints ─────────────────────────────────────────────────────
app.get('/timeslots', h(async (_req, res) => res.json(await karrt(['timeslots']))));
app.post('/timeslot-reserve', h(async (req, res) => res.json(await karrt(['timeslot-reserve', String(req.body.slotId)]))));

// ─── Orders Endpoints ───────────────────────────────────────────────────────
app.get('/orders', h(async (_req, res) => res.json(await karrt(['orders', 'show']))));

// ─── Error Handler ──────────────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  log('error', 'Request error:', err?.message || err);
  res.status(err.status || 502).json({ ok: false, error: String(err?.message || err) });
});

// ─── Process Safety Net ─────────────────────────────────────────────────────
process.on('unhandledRejection', (e) => log('error', 'unhandledRejection:', e?.message || e));
process.on('uncaughtException', (e) => log('error', 'uncaughtException:', e?.message || e));

// ─── Startup ────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  log('info', `karrt-wrapper listening on :${PORT}`);
  applyCaptchaKey();
  applyStore();
  // TOTP applied via /login endpoint if provided at runtime
});