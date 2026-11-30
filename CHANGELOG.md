# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Initial release of karrt-wrapper
- HTTP API for REWE basket automation
- Multi-stage Docker build with non-root user
- Auto-recovery for expired sessions and Cloudflare challenges
- Serialization mutex to prevent Chromium SingletonLock conflicts
- 2Captcha integration for Turnstile solving
- TOTP/2FA support for hands-free login
- Persistent volume for session/config storage
- Health check endpoint
- Structured logging with configurable log levels

### Changed
- N/A

### Fixed
- N/A

### Security
- Runs as non-root user (UID 999)
- Secrets via environment variables only
- No credentials baked into image

## [1.0.0] - 2026-11-30

### Added
- First stable release
- Full API coverage: store, auth, search, basket, timeslots, orders
- Docker Compose with health checks and resource limits
- GitHub Actions CI/CD pipeline
- Dependabot configuration
- Comprehensive documentation

---

## Release Types

- **Major** (X.0.0): Breaking API changes, major architecture changes
- **Minor** (X.Y.0): New features, new endpoints, backward compatible
- **Patch** (X.Y.Z): Bug fixes, security patches, documentation updates

## Links

- [GitHub Releases](https://github.com/<your-org>/karrt-wrapper/releases)
- [Docker Images (GHCR)](https://github.com/<your-org>/karrt-wrapper/pkgs/container/karrt-wrapper)