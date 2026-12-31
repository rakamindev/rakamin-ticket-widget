# @rakamin-eng/widget

Installable Rakamin Ticket widget for client products. It renders the launcher and
ticket panel inside the host page with **no iframe** and no Rakamin script URL: the
host passes the API base and product id, and the widget talks to the Worker API
directly.

## Install

```bash
npm install @rakamin-eng/widget
```

## Usage

```js
import { createTicketWidget } from "@rakamin-eng/widget/embed";

const widget = createTicketWidget({
  apiBase: "https://rakamin-ticket-staging.engineer-dc9.workers.dev",
  productId: "prd_demo",
});

// later
widget.logout();  // clears the stored session and email
widget.destroy(); // aborts requests, clears the session, removes the widget
```

### Options

| Option | Required | Description |
|:--|:--|:--|
| `apiBase` | yes | Base URL of the Rakamin Ticket Worker API. |
| `productId` | yes | Product id the ticket is reported against. |
| `label` | no | Launcher label (default `"Lapor masalah"`). |
| `position` | no | `"left"` or `"right"` (default `"right"`). |
| `storage` | no | Storage implementation (default `window.sessionStorage`, in-memory when unavailable). |
| `devMode` | no | Fill the token field from the `devToken` a staging API echoes. Off by default; never enable in production. |
| `theme` | no | `"classic"` (default, unchanged look) or `"enterprise"` (cool slate + teal `#0f766e`, Inter, radius 6/8/12, soft borders). The widget does not load fonts: for `"enterprise"` the host page should load Inter itself (e.g. its own `<link>` or self-hosted `@font-face`); without it the widget falls back to `system-ui`. |
| `loginV2` | no | Opt-in redesigned sign-in form: visible labels, one primary action per step (the token field appears after "Kirim token" or "Sudah punya token?"), field-level error and status text, visible focus ring, full-width 40px controls. Off by default; when off the form is the form from before this option. Also keeps the close × button (labelled "Tutup", 34px, focus ring) that the default panel drops after the first view. Works with both themes. Ignored when `uxFixes` is on. |
| `uxFixes` | no | Opt-in UX/a11y fixes, off by default (off = 0.3.0 behaviour). On: drawer layout (right-hand full-height sheet `min(440px,100%)`, 780 px reading mode for help articles, backdrop, header with back/close, home entry cards, help list/article, labelled form, ticket cards, success screen; same measurements as the server-hosted widget, the host page loads the Nunito Sans font), Shadow DOM mount (host CSS cannot leak in), focus trap + Escape on the panel + focus return, `role="alert"` errors and "Memproses..." on busy buttons, 16 px inputs and 44 px tap targets, `:focus-visible` ring, `aria-labelledby` on the dialog, specific texts for `email_not_registered` / `origin_not_allowed` / `service_unavailable`, required "Hasil yang diharapkan", and removal of the legacy 0.2.1 `localStorage` keys on init. |
| `navV1` | no | Opt-in navigation v1, off by default (off = today's texts and Back). On: "Cari bantuan" becomes "Artikel" (search placeholder "Cari artikel…"), and with `uxFixes` also on the header Back button / "Semua bantuan" returns to the previous view through a view history (home → Artikel → article → Back = the Artikel list with the same search and scroll; Back on the first view after home = home; Escape still closes). Without `uxFixes` there is no header Back, so only the labels change and "Kembali" still goes home. |
| `fetch` | no | Fetch implementation (default `window.fetch`). |
| `mount` | no | Mount element (default `document.body`). |

## Features

Home menu, magic-link login, report form with an optional attachment, my-tickets list
and the help/FAQ browser (search + expandable articles). The widget inbox is not part of
this package: authenticated users read and reply from "Tiket saya" / the Worker portal.

## Auth

Magic-link token -> signed session token returned by `/auth/verify` with
`embed: true`. The session is stored under `rkm-ticket-session` and sent as
`Authorization: Bearer <session>` on every API call. It lives in `sessionStorage` (cleared with the tab) and is removed by `logout()` and `destroy()`. Calls time out after 15 s. The Worker should only issue sessions to known origins (server side, see the core audit).

The Worker must have `widget_embed_v3` enabled and the host page's exact origin in
`WIDGET_ALLOWED_ORIGINS`; otherwise the browser blocks the cross-origin calls.

## Development

```bash
npm ci
npm run typecheck
npm test
npm run build
```

`dist/embed.js` and `dist/embed.d.ts` are built by `prepare` (also on git installs
and before publish).

## License

Proprietary, all rights reserved (see `LICENSE`).
