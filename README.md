# karrt-wrapper

> **HTTP API wrapper for [karrt](https://github.com/jmller/karrt) — REWE basket automation via REST**

[![Docker](https://img.shields.io/badge/docker-ready-blue)](https://hub.docker.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20-green)](https://nodejs.org)

Run the `karrt` REWE CLI as a containerized HTTP service. Add items to your REWE pickup basket, search products, manage timeslots — all via a simple REST API. Designed for integration with n8n, Home Assistant, custom scripts, or any HTTP client.

> ⚠️ **Unofficial project.** Drives REWE's undocumented web APIs; may break without notice. Use at your own risk.

---

## Features

| Feature | Description |
|---------|-------------|
| 🔐 **Automated Login** | Handles REWE login, Turnstile CAPTCHA (via 2Captcha), and 2FA/TOTP |
| 🔄 **Auto-Recovery** | Detects expired sessions, Cloudflare challenges (403/429), and re-logs in automatically |
| 🛒 **Basket Management** | Add, update, remove, bulk-add, clear — full CRUD for your pickup basket |
| 🔍 **Product Search** | Search REWE catalog with filters (category, sort, pagination) |
| 🏪 **Store Selection** | Search and set pickup store via API |
| ⏰ **Timeslots** | List and reserve pickup timeslots |
| 📦 **Orders** | View order history |
| 🐳 **Container-Native** | Multi-stage Docker build, non-root user, health checks, persistent volumes |
| 🔧 **Production-Ready** | Serialization mutex (prevents Chromium crashes), structured logging, resource limits |

---

## Quick Start

### Prerequisites

- **Docker** + **Docker Compose** (v2+)
- **REWE account** with pickup enabled
- **2Captcha account** + API key (solves Turnstile CAPTCHA on login) — [get one here](https://2captcha.com)
- **Optional:** TOTP secret for hands-free 2FA (from REWE authenticator app setup → "manual entry")

### 1. Clone & Configure

```bash
git clone https://github.com/<your-org>/karrt-wrapper.git
cd karrt-wrapper
cp .env.example .env
# Edit .env with your credentials
```

### 2. Start the Service

```bash
docker compose up -d --build
```

API available at: **http://localhost:8787**

### 3. Verify It Works

```bash
# Health check
curl http://localhost:8787/health

# Search products
curl "http://localhost:8787/search?q=Vollmilch&perPage=5"

# Show current basket
curl http://localhost:8787/basket
```

---

## Configuration

All configuration via environment variables (`.env` file):

| Variable | Required | Description |
|----------|----------|-------------|
| `REWE_EMAIL` | ✅ | Your REWE login email |
| `REWE_PASSWORD` | ✅ | Your REWE password |
| `TWOCAPTCHA_API_KEY` | ✅ | 2Captcha API key for Turnstile solving |
| `REWE_TOTP_SECRET` | ❌ | Base32 TOTP secret for 2FA (from REWE app setup) |
| `REWE_STORE_IDENT` | ❌ | Pickup store `wwIdent` (set once via API or here) |
| `REWE_ZIP` | ❌ | Postal code for store (required with `REWE_STORE_IDENT`) |
| `PORT` | ❌ | HTTP port (default: `8787`) |
| `LOG_LEVEL` | ❌ | `debug`, `info`, `warn`, `error` (default: `info`) |
| `KARRT_TIMEOUT_MS` | ❌ | CLI timeout in ms (default: `180000` = 3 min) |

### Finding Your Store

```bash
# Search stores by ZIP
curl "http://localhost:8787/store/search/10115"

# Set store (use wwIdent from search results)
curl -X POST http://localhost:8787/store/set \
  -H "Content-Type: application/json" \
  -d '{"wwIdent": "1234567", "zip": "10115"}'
```

---

## API Reference

Base URL: `http://localhost:8787` (or `http://karrt-wrapper:8787` in Docker network)

### Health
| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/health` | Service health check |

### Store
| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/store` | Show current store |
| `GET` | `/store/search/:zip` | Search stores by postal code |
| `POST` | `/store/set` | Set pickup store (`{ "wwIdent": "...", "zip": "..." }`) |

### Authentication
| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/login` | Perform login (auto-retries on failure) |
| `POST` | `/verify` | Verify 2FA code (`{ "code": "123456" }`) |
| `GET` | `/login-status` | Check login/session status |

### Search
| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/search` | Search products |

**Query Parameters:**
- `q` (string, required): Search query
- `sort` (string): `PRICE_ASC`, `PRICE_DESC`, `RELEVANCE`, `NEWEST`
- `category` (string): Category slug (e.g., `milch`, `obst-gemuese`)
- `perPage` (number): Results per page (default: 40)
- `page` (number): Page number (default: 1)

### Basket
| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/basket` | Show current basket |
| `POST` | `/basket/add` | Add item (`{ "listingId": "...", "qty": 1 }`) |
| `POST` | `/basket/bulk-add` | Bulk add (`{ "items": [{ "listingId": "...", "qty": 2 }, ...] }`) |
| `POST` | `/basket/update` | Update quantity (`{ "listingId": "...", "qty": 3 }`) |
| `POST` | `/basket/remove` | Remove item (`{ "listingId": "..." }`) |
| `POST` | `/basket/clear` | Clear entire basket |

### Timeslots
| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/timeslots` | List available pickup timeslots |
| `POST` | `/timeslot-reserve` | Reserve slot (`{ "slotId": "..." }`) |

### Orders
| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/orders` | Show order history |

---

## Integration Examples

### n8n (HTTP Request Node)

```json
{
  "method": "POST",
  "url": "http://karrt-wrapper:8787/basket/bulk-add",
  "headers": { "Content-Type": "application/json" },
  "body": {
    "items": [
      { "listingId": "123456", "qty": 2 },
      { "listingId": "789012", "qty": 1 }
    ]
  }
}
```

### Home Assistant (REST Command)

```yaml
# configuration.yaml
rest_command:
  rewe_add_to_basket:
    url: "http://karrt-wrapper:8787/basket/bulk-add"
    method: POST
    headers:
      Content-Type: "application/json"
    payload: '{"items": {{ items | tojson }}}'
```

```yaml
# automation example
action:
  - service: rest_command.rewe_add_to_basket
    data:
      items:
        - listingId: "123456"
          qty: 2
```

### cURL / Shell Scripts

```bash
# Add items from a shopping list
curl -X POST http://localhost:8787/basket/bulk-add \
  -H "Content-Type: application/json" \
  -d @shopping-list.json

# shopping-list.json
{
  "items": [
    { "listingId": "123456", "qty": 2 },
    { "listingId": "789012", "qty": 1 }
  ]
}
```

### Python

```python
import requests

BASE = "http://localhost:8787"

def add_to_basket(items):
    return requests.post(f"{BASE}/basket/bulk-add", json={"items": items}).json()

add_to_basket([
    {"listingId": "123456", "qty": 2},
    {"listingId": "789012", "qty": 1},
])
```

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                      Docker Container                        │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐   │
│  │  Express     │───▶│  Serializer  │───▶│  karrt CLI   │   │
│  │  (server.js) │    │  (mutex)     │    │  (Node.js)   │   │
│  └──────────────┘    └──────────────┘    └──────┬───────┘   │
│                                                  │           │
│                    ┌──────────────┐              │           │
│                    │  xvfb-run    │◀─────────────┘           │
│                    │  (virtual    │                          │
│                    │   display)   │                          │
│                    └──────┬───────┘                          │
│                           │                                  │
│                    ┌──────▼───────┐                          │
│                    │  Chromium    │                          │
│                    │  (Playwright)│                          │
│                    └──────────────┘                          │
└─────────────────────────────────────────────────────────────┘
                              │
                    ┌─────────▼─────────┐
                    │  Persistent Volume │
                    │  (/home/karrt/     │
                    │   .config/karrt)   │
                    └───────────────────┘
```

### Key Design Decisions

1. **Serialization Mutex** — All karrt calls run sequentially to prevent Chromium `SingletonLock` conflicts (Chrome crashes if multiple processes access the same profile).

2. **Auto-Recovery** — On 401/403/429 or Cloudflare "lost clearance" errors, the wrapper automatically re-logs in and reloads the session jar.

3. **Multi-Stage Build** — Builder stage (heavy: karrt + Playwright + Chromium) is cached; runtime stage is slim (~200 MB) and rebuilds in seconds for wrapper changes.

4. **Non-Root User** — Runs as `karrt` user (UID 999), not root.

5. **Runtime Chromium Resolution** — Entrypoint finds the actual Chromium binary at container start (Playwright cache paths vary).

---

## Development

### Local Development (without Docker)

```bash
# Requires: Node 20+, Playwright Chromium, xvfb
cd wrapper
npm install
npm run dev
```

### Running Tests

```bash
# TODO: Add test suite
```

### Building the Image

```bash
docker build -t karrt-wrapper:local .
```

---

## Troubleshooting

### "SingletonLock: File exists" / Chromium Crashes
- Ensure only **one** container instance runs per config volume
- The serialization mutex handles concurrent *requests*, but not concurrent *containers*
- Stale locks are cleaned on startup via entrypoint

### Login Fails / CAPTCHA Not Solved
- Verify `TWOCAPTCHA_API_KEY` is correct and has balance
- Check logs: `docker compose logs -f karrt-wrapper`
- 2Captcha key is injected into the browser extension at runtime

### Session Expires Frequently
- REWE sessions last ~10 minutes of inactivity
- Wrapper auto-re-logs on next request (transparent to caller)
- Increase `KARRT_TIMEOUT_MS` if login takes longer

### Container OOM Killed
- Chromium + Playwright can use 1–2 GB RAM
- Adjust `deploy.resources.limits.memory` in `compose.yaml`

---

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/amazing-feature`
3. Commit changes: `git commit -m 'Add amazing feature'`
4. Push to branch: `git push origin feature/amazing-feature`
5. Open a Pull Request

Please read [CONTRIBUTING.md](CONTRIBUTING.md) for details on code style, testing, and the release process.

---

## License

MIT License — see [LICENSE](LICENSE) for details.

---

## Acknowledgments

- **[Tobi4s1337](https://github.com/Tobi4s1337)** — Creator of **[karrt](https://github.com/Tobi4s1337/karrt)**, the original REWE CLI this wrapper builds upon
- **[Jan Müller](https://github.com/jmller)** — Maintainer of the **[karrt fork](https://github.com/jmller/karrt)** used here (Cloudflare fallback, TOTP, OTP, session fixes)
- **[Tobi4s1337](https://github.com/Tobi4s1337)** — Maintainer of the **[2captcha-solver-mirror](https://github.com/Tobi4s1337/2captcha-solver-mirror)** browser extension for Turnstile solving
- **[Microsoft Playwright](https://playwright.dev/)** — Browser automation framework powering the CLI

---

## Disclaimer

This project is **not affiliated with, endorsed by, or connected to REWE Group** in any way. It uses undocumented internal APIs which may change without notice. Use responsibly and at your own risk.