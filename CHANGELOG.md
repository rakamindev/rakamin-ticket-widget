# Changelog

All notable changes to `@rakamin-eng/widget` are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning: [SemVer](https://semver.org/).

## [0.3.0] - Unreleased (release date is set when published)

Rolls up the never-published 0.2.2 (#1) and the audit hardening (#2). Last published version: 0.2.1.

### Added
- `theme` option: `"classic"` (default, unchanged look) or `"enterprise"` (cool slate + teal, Inter, radius 6/8/12). The host page loads Inter itself (#2).
- `devMode` option: fills the token field with the `devToken` echoed by the staging API. Never enable in production (#2).
- `logout()` on the returned handle, next to `destroy()` (#2).

### Changed
- Widget colors, radius, shadows and typography now come from the portal design tokens (`src/tokens.ts`) (#1).
- Default session storage is `sessionStorage` (was `localStorage`); falls back to in-memory when storage is missing or throws. Pass `storage` to override (#2). Upgrading from 0.2.1: sessions stored in `localStorage` by 0.2.1 are not read, so users sign in again once; pass `storage: window.localStorage` to keep the old behaviour. The old 0.2.1 `localStorage` keys `rkm-ticket-session` and `rkm-ticket-email` are not removed by 0.3.0 (`logout()`/`destroy()` clear only the active store); hosts can clear them with `localStorage.removeItem("rkm-ticket-session")` and `localStorage.removeItem("rkm-ticket-email")`.
- `devToken` autofill now requires `devMode: true` (0.2.1 filled the token field whenever the API returned `devToken`).
- Server error codes map to fixed user texts; raw server text is no longer shown (#2).
- A second `createTicketWidget` call replaces the first mount instead of duplicating the DOM id (#2).

### Fixed
- Requests time out after 15 s and are aborted on `destroy()`; late responses after navigation are dropped (#2).
- Accessibility: `aria-modal` on the panel, `aria-label` on inputs, `aria-haspopup`/`aria-expanded` on the launcher (#2).
- Client-side email and attachment (type, 10 MB) validation before calling the API (#2).

### Internal
- Fixed the `./tokens.js` import in `dist/embed.js` so it resolves under plain Node (#2). The bug existed only in the never-published 0.2.2 (introduced by the tokens change in #1); 0.2.1 had no tokens import.
- Packed-tarball smoke test (`npm run smoke`), also run in CI. Dev tooling only, not consumer-facing.

### Notes
- `/auth/verify` embed sessions require the server flag `widgetNpmEnabled`; without it the widget throws `embed_disabled` (unchanged from 0.2.1).

[0.3.0]: https://github.com/rakamindev/rakamin-ticket-widget/compare/786d6d0...v0.3.0
