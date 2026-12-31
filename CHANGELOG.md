# Changelog

All notable changes to `@rakamin-eng/widget` are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning: [SemVer](https://semver.org/).

## [Unreleased]

### Added
- `navV1` option (default `false`; off = today's texts and Back). T-31, navigation v1 matching the server widget's `widget_nav_v1`: "Cari bantuan" becomes "Artikel", Back walks the view history (needs `uxFixes` for the header Back), no hard-coded reading time, list label stays "Artikel", document icon on the Artikel card, no in-body Back on an article (header Back only).
- With `uxFixes: true` the widget now uses the server-hosted drawer's look (measured from its CSS, spec in `artifacts/T-16/DRAWER-SPEC.md` of the rakamin-ticket repo): full-height right sheet `min(440px,100%)` with a backdrop (click closes), 780 px reading sheet for help articles, header with back/title/close, home with greeting, search, primary CTA and entry cards, help list and article view, labelled report form, drawer ticket cards with state badges, a "Laporan diterima" success screen, and the drawer palette (paper `#f7f4ee`, pine `#0f4c48`, Nunito Sans stack; the host page loads the font). Touch targets stay 44 px through a hit area, inputs stay 16 px. Drawer-only features (assistant chat, conversation replies, reopen/CSAT, unread badge, ticket detail, help categories, article feedback) are not part of this widget. Flag off is unchanged. When `uxFixes` is on, `loginV2` is ignored (the drawer look has its own sign-in).
- `uxFixes` option (default `false`; off = 0.3.0 behaviour). When `true`: widget mounts in an open Shadow DOM with `all:initial` on the host element (host CSS cannot leak in); focus trap (Tab/Shift+Tab), Escape handled on the panel, focus returns to the launcher, initial focus on the view heading; errors use a persistent `role="alert"` node (status stays `aria-live="polite"`) and submit buttons show "Memproses..." while busy; inputs are 16 px and buttons/close/launcher at least 44x44 px; visible `:focus-visible` ring; dialog uses `aria-labelledby` (the view heading) instead of a static `aria-label`; specific texts for `email_not_registered`, `origin_not_allowed`, `service_unavailable`; "Hasil yang diharapkan" is required before submitting a ticket; legacy 0.2.1 `localStorage` keys `rkm-ticket-session` / `rkm-ticket-email` are removed on init (skipped when the host passes `localStorage` as `storage`).

## [0.3.0] - 2026-12-29

Rolls up the never-published 0.2.2 (#1) and the audit hardening (#2). Last published version: 0.2.1.

### Added
- `theme` option: `"classic"` (default, unchanged look) or `"enterprise"` (cool slate + teal, Inter, radius 6/8/12). The host page loads Inter itself (#2).
- `devMode` option: fills the token field with the `devToken` echoed by the staging API. Never enable in production (#2).
- `logout()` on the returned handle, next to `destroy()` (#2).
- `loginV2` option (default `false`): redesigned sign-in form with visible labels, a two-step token flow, field-level messages and visible focus; both themes. Also fixes the missing close × button (it was dropped on every view render, so Escape was the only way to close): with `loginV2` the × stays, has `aria-label="Tutup"`, a 34px hit area and a focus ring, and returns focus to the launcher. Off renders the unchanged form and panel. Adds a `danger` colour token (#9).

### Changed
- Widget colors, radius, shadows and typography now come from the portal design tokens (`src/tokens.ts`) (#1).
- Default session storage is `sessionStorage` (was `localStorage`); falls back to in-memory when storage is missing or throws. Pass `storage` to override (#2). Upgrading from 0.2.1: sessions stored in `localStorage` by 0.2.1 are not read, so users sign in again once; pass `storage: window.localStorage` to keep the old behaviour. The old 0.2.1 `localStorage` keys `rkm-ticket-session` and `rkm-ticket-email` are not removed by 0.3.0 (`logout()`/`destroy()` clear only the active store); hosts can clear them with `localStorage.removeItem("rkm-ticket-session")` and `localStorage.removeItem("rkm-ticket-email")`.
- `devToken` autofill now requires `devMode: true` (0.2.1 filled the token field whenever the API returned `devToken`).
- Server error codes map to fixed user texts; raw server text is no longer shown (#2).
- A second `createTicketWidget` call replaces the first mount instead of duplicating the DOM id (#2).
- `destroy()` now also clears the stored session and email, not only the DOM (0.2.1 only removed the root and the key listener) (#2).
- The login and report views are real `<form>`s, so Enter submits; a busy guard ignores a second submit while a request runs (#2).
- A 401 from the API sends the user back to the login view (0.2.1 did this only for the tickets list, on any error) (#2).
- The tickets view shows the error text with a "Coba lagi" retry button for non-401 errors; 0.2.1 sent any error to the login view (#2).

### Fixed
- Requests time out after 15 s and are aborted on `destroy()`; late responses after navigation are dropped (#2).
- Accessibility: `aria-modal` on the panel, `aria-label` on inputs and on the file field, `aria-expanded` on help article titles (#2). The launcher's `aria-haspopup`/`aria-expanded` and the close button label already existed in 0.2.1.
- Client-side email and attachment (type, 10 MB) validation before calling the API (#2).

### Internal
- Fixed the `./tokens.js` import in `dist/embed.js` so it resolves under plain Node (#2). The bug existed only in the never-published 0.2.2 (introduced by the tokens change in #1); 0.2.1 had no tokens import.
- Packed-tarball smoke test (`npm run smoke`), also run in CI. Dev tooling only, not consumer-facing.

### Notes
- `/auth/verify` embed sessions require the server flag `widgetNpmEnabled`; without it the widget throws `embed_disabled` (unchanged from 0.2.1).

[0.3.0]: https://github.com/rakamindev/rakamin-ticket-widget/compare/786d6d0...v0.3.0
