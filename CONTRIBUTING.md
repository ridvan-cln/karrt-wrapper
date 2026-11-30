# Contributing to karrt-wrapper

Thank you for your interest in contributing! This document outlines the process and guidelines for contributing to this project.

## Code of Conduct

By participating, you agree to abide by our [Code of Conduct](CODE_OF_CONDUCT.md). Please read it before contributing.

## How to Contribute

### Reporting Bugs

1. Check if the issue already exists in [Issues](https://github.com/<your-org>/karrt-wrapper/issues)
2. If not, create a new issue with:
   - Clear title and description
   - Steps to reproduce
   - Expected vs actual behavior
   - Environment (OS, Docker version, karrt-wrapper version)
   - Relevant logs (sanitized — no credentials!)

### Suggesting Features

Open an issue with the `enhancement` label describing:
- The problem you're trying to solve
- Proposed solution
- Alternatives considered
- Any relevant context

### Pull Requests

1. **Fork** the repository
2. **Create a branch** from `main`: `git checkout -b feature/your-feature-name`
3. **Make your changes** following the guidelines below
4. **Test** your changes (see Testing section)
5. **Commit** with clear, atomic commits
6. **Push** to your fork
7. **Open a PR** against `main`

## Development Setup

### Prerequisites

- Node.js 20+
- Docker & Docker Compose v2+
- Git

### Local Development

```bash
# Clone your fork
git clone https://github.com/<your-username>/karrt-wrapper.git
cd karrt-wrapper

# Install wrapper dependencies
cd wrapper && npm install

# Start in dev mode (requires local karrt + Playwright setup)
npm run dev
```

### Docker Development

```bash
# Build and start with live reload (mounts wrapper source)
docker compose up -d --build

# View logs
docker compose logs -f karrt-wrapper

# Rebuild after Dockerfile changes
docker compose build --no-cache karrt-wrapper
```

## Code Style

### JavaScript/Node.js

- **ES Modules** (`type: "module"` in package.json)
- **ESLint** (run `npm run lint` if available)
- **Prettier** for formatting
- **Async/await** over callbacks
- **Structured logging** via the `log()` utility in `server.js`

### Dockerfile

- Multi-stage builds (builder → runtime)
- Non-root user in runtime stage
- Minimal base images (`-slim` variants)
- Explicit version pinning for base images
- Build args for version pinning (karrt, captcha solver)

### Commit Messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <description>

[optional body]

[optional footer]
```

Types: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `build`, `ci`

Examples:
```
feat(api): add bulk-remove endpoint for basket
fix(docker): resolve chromium path on arm64
docs(readme): update API reference for timeslots
chore(deps): update express to 4.19.2
```

## Testing

### Manual Testing Checklist

Before submitting a PR, verify:

- [ ] Service starts: `docker compose up -d --build`
- [ ] Health check passes: `curl localhost:8787/health`
- [ ] Login works: `curl -X POST localhost:8787/login`
- [ ] Search works: `curl "localhost:8787/search?q=test"`
- [ ] Basket operations work (add, update, remove, clear)
- [ ] Auto-recovery triggers on auth error (simulate by clearing cookies)
- [ ] Volume persistence works (restart container, session persists)
- [ ] Non-root user: `docker compose exec karrt-wrapper whoami` → `karrt`

### Automated Tests

> TODO: Add GitHub Actions workflow for:
> - Linting
> - Unit tests (wrapper logic)
> - Integration tests (full container lifecycle)
> - Multi-arch builds (amd64, arm64)

## Documentation

- Update `README.md` for any user-facing changes
- Update `CHANGELOG.md` for releases
- Add JSDoc comments for new functions in `server.js`
- Update API reference table in README for new endpoints

## Release Process

1. Maintainer updates `CHANGELOG.md` and version in `wrapper/package.json`
2. Create git tag: `git tag -a v1.2.3 -m "Release v1.2.3"`
3. Push tag: `git push origin v1.2.3`
4. GitHub Actions builds and publishes Docker image
5. GitHub Release created automatically

## Questions?

Open a [Discussion](https://github.com/<your-org>/karrt-wrapper/discussions) or ask in the PR.