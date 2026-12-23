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
widget.destroy();
```

### Options

| Option | Required | Description |
|:--|:--|:--|
| `apiBase` | yes | Base URL of the Rakamin Ticket Worker API. |
| `productId` | yes | Product id the ticket is reported against. |
| `label` | no | Launcher label (default `"Lapor masalah"`). |
| `position` | no | `"left"` or `"right"` (default `"right"`). |
| `storage` | no | Storage implementation (default `window.localStorage`). |
| `fetch` | no | Fetch implementation (default `window.fetch`). |
| `mount` | no | Mount element (default `document.body`). |

## Scope in the pilot

This package is the lightweight embed (launcher, login, my-tickets list, report form).
The fuller widget experience (home, help/FAQ, inbox, attachments) is served by the
Worker's inline widget (`widget.js`); client products that need those features use
that surface until the npm package reaches parity.

## Auth

Magic-link token -> signed session token returned by `/auth/verify` with
`embed: true`. The session is stored under `rkm-ticket-session` and sent as
`Authorization: Bearer <session>` on every API call.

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
