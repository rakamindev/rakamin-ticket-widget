// Widget installed in each client product (npm): `import { createTicketWidget }
// from "@rakamin-eng/widget/embed"`. No Rakamin URL is resolved here — the
// host passes `apiBase` and the UI renders in the host page, with no iframe.
// Auth: magic-link token -> signed session token sent as Authorization: Bearer.

import { drawerCss, icon } from "./drawer.js";
import { drawer, themeTokens, type Theme } from "./tokens.js";

export type EmbedOptions = {
  apiBase: string;
  productId: string;
  label?: string;
  position?: "left" | "right";
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  fetch?: typeof fetch;
  mount?: HTMLElement;
  /** Fills the token field with the `devToken` the staging API echoes. Never enable in production. */
  devMode?: boolean;
  /**
   * "classic" (default) keeps today's look. "enterprise" = cool slate + teal, Inter,
   * radius 6/8/12. The host page must load Inter itself; no font is injected, and the
   * stack falls back to system-ui.
   */
  theme?: Theme;
  /**
   * Opt-in redesigned sign-in form (labelled fields, one primary action per step,
   * field-level messages, visible focus). Default false: the form is unchanged.
   * Ignored when `uxFixes` is on (the drawer look has its own sign-in).
   */
  loginV2?: boolean;
  /**
   * Opt-in UX/a11y fixes, default false (off = 0.3.0 behaviour): Shadow DOM mount, focus
   * trap, role="alert" errors, 16 px inputs and 44 px targets, focus ring, aria-labelledby,
   * specific texts for email_not_registered / origin_not_allowed / service_unavailable,
   * required "Hasil yang diharapkan", and removal of legacy 0.2.1 localStorage keys.
   */
  uxFixes?: boolean;
  /**
   * Opt-in navigation v1, default false (off = today's texts and back behaviour). Renames
   * "Cari bantuan" to "Artikel" (search placeholder "Cari artikel…"). With `uxFixes` also on,
   * the header back button (and "Semua bantuan") returns to the previous view through a view
   * history, keeping the Artikel search query and scroll position. Without `uxFixes` there is
   * no header back button; only the labels change and "Kembali" still goes home.
   */
  navV1?: boolean;
};

type Envelope<T> = { data?: T; error?: string };
type SessionData = { session: string };
type TicketRow = { id: string; summary: string; state: string };
type HelpArticle = { title: string; body: string };

const KEY = "rkm-ticket-session";
const EMAIL_KEY = "rkm-ticket-email";

const GENERIC = "Terjadi kesalahan. Coba lagi.";
const DISABLED = "Widget belum diaktifkan untuk produk ini.";
// Server error codes -> user text. Raw server text is never shown.
const MESSAGES: Record<string, string> = {
  invalid_or_expired_token: "Token tidak valid atau sudah lewat 15 menit.",
  invalid_input: "Data belum lengkap atau tidak valid.",
  rate_limited: "Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.",
  embed_disabled: DISABLED,
  widget_disabled: DISABLED,
  forbidden: DISABLED,
  timeout: "Server tidak merespons. Coba lagi.",
  http_429: "Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.",
  http_413: "Lampiran terlalu besar.",
};
// Only used with uxFixes; without it these codes keep the generic text.
const UX_MESSAGES: Record<string, string> = {
  email_not_registered: "Email ini belum terdaftar. Hubungi admin produk kamu.",
  origin_not_allowed: "Situs ini belum diizinkan memakai widget. Hubungi admin produk kamu.",
  service_unavailable: "Layanan sedang tidak tersedia. Coba lagi sebentar lagi.",
};
const STATES: Record<string, string> = {
  new: "Baru",
  needs_info: "Butuh info",
  accepted: "Diterima",
  scheduled: "Dijadwalkan",
  executing: "Dikerjakan",
  completed: "Selesai",
  closed: "Ditutup",
  rejected: "Ditolak",
  converted: "Dikonversi",
};
const TIMEOUT_MS = 15_000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const FILE_TYPE = /^image\/|^application\/pdf$|^text\/(plain|csv)$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class ApiError extends Error {
  constructor(message: string, readonly status = 0) { super(message); }
}

function lookup(error: unknown, ux: boolean): string {
  const code = error instanceof Error ? error.message : "";
  return MESSAGES[code] || (ux && UX_MESSAGES[code]) || GENERIC;
}

// sessionStorage by default (cleared with the tab); in-memory when storage is
// missing or throws (SSR, blocked cookies, private mode).
function safeStorage(preferred?: EmbedOptions["storage"]): NonNullable<EmbedOptions["storage"]> {
  const memory = new Map<string, string>();
  let backing = preferred;
  if (!backing) {
    try { backing = window.sessionStorage; } catch { backing = undefined; }
  }
  return {
    getItem: (k) => { try { return backing ? backing.getItem(k) : (memory.get(k) ?? null); } catch { return memory.get(k) ?? null; } },
    setItem: (k, v) => { try { if (!backing) throw 0; backing.setItem(k, v); } catch { memory.set(k, v); } },
    removeItem: (k) => { memory.delete(k); try { backing?.removeItem(k); } catch { /* ignore */ } },
  };
}

// One widget per page: a second mount replaces the first instead of duplicating the id.
let active: { destroy(): void } | null = null;

export function createTicketWidget(opts: EmbedOptions): { destroy(): void; logout(): void } {
  const T = themeTokens(opts.theme);
  if (!opts.apiBase) throw new Error("apiBase is required");
  if (!opts.productId) throw new Error("productId is required");

  const base = opts.apiBase.replace(/\/+$/, "");
  active?.destroy();
  const store = safeStorage(opts.storage);
  const doFetch = opts.fetch ?? window.fetch.bind(window);
  const host = opts.mount ?? document.body;
  const ux = opts.uxFixes === true;
  const navV1 = opts.navV1 === true;
  const nav = navV1 && ux; // view history needs the uxFixes chrome
  const artikel = navV1 ? "Artikel" : "Cari bantuan";
  // navV1 history: `current` re-opens the shown view, `stack` holds the views left behind (+ scroll).
  let current: (() => unknown) | null = null;
  const stack: { open: () => unknown; scroll: number }[] = [];
  const messageOf = (error: unknown) => lookup(error, ux);
  if (ux) {
    // Legacy 0.2.1 keys; skipped when the host itself uses localStorage as the store.
    try {
      if (opts.storage !== localStorage) { localStorage.removeItem(KEY); localStorage.removeItem(EMAIL_KEY); }
    } catch { /* ignore */ }
  }
  const pending = new Set<AbortController>();
  let view = 0; // bumped on every navigation so late responses are dropped
  let busy = false;
  let dead = false;

  async function request(url: string, init: RequestInit): Promise<Response> {
    const ctl = new AbortController();
    pending.add(ctl);
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      return await doFetch(url, { ...init, signal: ctl.signal });
    } catch {
      throw new ApiError(ctl.signal.aborted ? "timeout" : "network_error");
    } finally {
      clearTimeout(timer);
      pending.delete(ctl);
    }
  }

  async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<Envelope<T>> {
    const session = store.getItem(KEY);
    const res = await request(base + path, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(session ? { authorization: `Bearer ${session}` } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    if (res.status === 401) store.removeItem(KEY);
    const json = (await res.json().catch(() => ({}))) as Envelope<T>;
    if (!res.ok) throw new ApiError(typeof json.error === "string" ? json.error : `http_${res.status}`, res.status);
    return json;
  }

  async function upload(ticketId: string, file: File): Promise<void> {
    const session = store.getItem(KEY);
    const form = new FormData();
    form.append("file", file);
    const res = await request(`${base}/tickets/${ticketId}/attachments`, {
      method: "POST",
      headers: session ? { authorization: `Bearer ${session}` } : {},
      body: form,
    });
    if (!res.ok) throw new ApiError(`http_${res.status}`, res.status);
  }

  const root = document.createElement("div");
  root.id = "rkm-ticket-widget";
  const side = opts.position === "left" ? "left:20px;" : "right:20px;";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = opts.label ?? "Lapor masalah";
  const make = (tag: string, cls = "", text?: string) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text; // textContent only: ticket text is untrusted
    return node;
  };
  const withIcon = (name: string, size?: number) => {
    const node = make("span");
    node.innerHTML = icon(name, size); // static SVG strings from drawer.ts only
    return node;
  };
  if (ux) {
    btn.className = "launcher";
    btn.replaceChildren(withIcon("help", drawer.launcher.size + 5), make("span", "", opts.label ?? "Lapor masalah"));
  }
  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-expanded", "false");
  if (!ux) btn.style.cssText =
    `position:fixed;bottom:20px;${side}z-index:2147483000;padding:12px 18px;border:0;border-radius:${T.radius.md}px;` +
    `background:${T.colors.accent};color:${T.colors.buttonInk};` +
    `font:${T.typography.weight.bold} ${T.typography.size.md}px/${T.typography.lineHeight.tight} ${T.typography.fontFamily};` +
    `box-shadow:${T.shadows.sm};cursor:pointer;`;

  const panel = document.createElement("div");
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  // Name = hidden brand + the view's heading ("Rakamin Ticket Halo").
  if (ux) panel.setAttribute("aria-labelledby", "rkm-ticket-brand rkm-ticket-title");
  else panel.setAttribute("aria-label", "Rakamin Ticket");
  if (!ux) panel.style.cssText =
    `position:fixed;bottom:76px;${side}z-index:2147483001;width:min(380px,calc(100% - 40px));` +
    `max-height:70vh;overflow:auto;background:${T.colors.card};color:${T.colors.ink};` +
    `border:1px solid ${T.colors.hairline};border-radius:${T.radius.lg}px;box-shadow:${T.shadows.sm};` +
    `padding:16px;` +
    `font:${T.typography.size.md}px/${T.typography.lineHeight.normal} ${T.typography.fontFamily};`;

  // loginV2 only: the default panel is content-box, so on narrow screens it overflows the viewport by 34px.
  if (opts.loginV2 === true && !ux) panel.style.cssText += "box-sizing:border-box;width:min(414px,calc(100% - 40px));";

  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "\u00d7";
  close.setAttribute("aria-label", "Tutup");
  if (!ux) close.style.cssText =
    `position:absolute;top:8px;right:10px;width:34px;height:34px;border:0;border-radius:${T.radius.md}px;` +
    `background:${T.colors.accentTint};color:${T.colors.ink};` +
    `font:${T.typography.weight.regular} 20px/1 ${T.typography.fontFamily};cursor:pointer;`;
  if (ux) { close.className = "x"; close.textContent = ""; close.innerHTML = icon("close", 16); }

  const el = (tag: string, text?: string) => make(tag, "", text);
  // uxFixes: content swaps inside `content`; the header, close button and live regions persist.
  const content = el("div");
  const overlay = make("div", "overlay");
  const titleEl = make("h2");
  titleEl.id = "rkm-ticket-title";
  titleEl.setAttribute("tabindex", "-1");
  const backBtn = make("button", "back-btn");
  backBtn.setAttribute("type", "button");
  backBtn.setAttribute("aria-label", navV1 ? "Kembali" : "Kembali ke Bantuan");
  backBtn.innerHTML = icon("back", 16);
  const brand = el("span", "Rakamin Ticket");
  brand.id = "rkm-ticket-brand";
  brand.className = "sr"; // hidden brand: part of the dialog's accessible name
  let shadow: ShadowRoot | null = null;
  let panelBody = content; // uxFixes: the scrolling .body
  if (ux) {
    root.style.cssText = "all:initial!important"; // host CSS cannot restyle the root
    shadow = root.attachShadow({ mode: "open" });
    const css = el("style");
    css.textContent = drawerCss(T, opts.position === "left" ? "left" : "right");
    const head = make("div", "head"), brandBox = make("div", "brand");
    panelBody = make("div", "body");
    panel.className = "sheet";
    brandBox.append(backBtn, titleEl);
    head.append(brandBox, close);
    panel.append(head, brand, panelBody);
    overlay.hidden = true;
    overlay.appendChild(panel);
    shadow.append(css, btn, overlay);
  } else {
    panel.appendChild(close);
    root.append(btn, panel);
    if (opts.loginV2 === true) {
      close.className = "rkm-x";
      const ring = document.createElement("style");
      ring.textContent =
        `.rkm-x{min-width:32px;min-height:32px;cursor:pointer;}` +
        `.rkm-x:focus-visible{outline:2px solid ${T.colors.accent};outline-offset:2px;}` +
        `.rkm-x:hover{filter:brightness(.94);}`;
      root.appendChild(ring);
    }
  }
  host.appendChild(root);

  const input = (placeholder: string, multi = false, required = false) => {
    const node = el(multi ? "textarea" : "input") as HTMLInputElement;
    node.placeholder = ux && required ? `${placeholder} *` : placeholder; // visible required marker
    node.setAttribute("aria-label", placeholder);
    if (ux && required) node.setAttribute("aria-required", "true"); // not `required`: native bubbles would bypass our inline errors
    if (ux) node.addEventListener("input", () => clearInvalid());
    else node.style.cssText =
      `display:block;width:100%;box-sizing:border-box;margin:6px 0;padding:8px;` +
      `border:1px solid ${T.colors.inputBorder};border-radius:${T.radius.md}px;` +
      `background:${T.colors.card};color:${T.colors.ink};` +
      `font:${T.typography.size.md}px/${T.typography.lineHeight.normal} ${T.typography.fontFamily};`;
    return node;
  };
  // uxFixes: visible <label> above a field (the drawer's label + field pattern).
  let uid = 0;
  const field = (node: HTMLElement): HTMLElement[] => {
    if (!ux) return [node];
    node.id = node.id || `rkm-f${++uid}`;
    const mark = node.getAttribute("aria-required") ? " *" : "";
    const label = el("label", (node.getAttribute("aria-label") ?? "") + mark);
    label.setAttribute("for", node.id);
    return [label, node];
  };
  const button = (text: string) => {
    const node = el("button", text) as HTMLButtonElement;
    if (ux) node.className = "primary";
    else node.style.cssText =
      `margin:4px 6px 4px 0;padding:8px 12px;border:1px solid ${T.colors.accent};` +
      `border-radius:${T.radius.md}px;background:${T.colors.accent};color:${T.colors.buttonInk};` +
      `font:${T.typography.weight.medium} ${T.typography.size.md}px/${T.typography.lineHeight.normal} ${T.typography.fontFamily};` +
      `cursor:pointer;`;
    return node;
  };
  const quietButton = (text: string) => {
    const node = el("button", text);
    if (ux) node.className = "secondary";
    else node.style.cssText =
      `margin:4px 6px 4px 0;padding:8px 12px;border:1px solid ${T.colors.line};` +
      `border-radius:${T.radius.md}px;background:${T.colors.card};color:${T.colors.ink};` +
      `font:${T.typography.weight.medium} ${T.typography.size.md}px/${T.typography.lineHeight.normal} ${T.typography.fontFamily};` +
      `cursor:pointer;`;
    return node;
  };
  const note = el("p");
  note.setAttribute("aria-live", "polite");
  const msgCss = (color: string, weight = "") =>
    `margin:8px 0 0;color:${color};font:${weight}${T.typography.size.sm}px/${T.typography.lineHeight.normal} ${T.typography.fontFamily};`;
  // uxFixes: errors go to a persistent role="alert" node, status stays in the polite note.
  const alertNode = el("p");
  alertNode.id = "rkm-ticket-alert";
  alertNode.setAttribute("role", "alert");
  if (ux) { note.className = "msg ok"; alertNode.className = "msg"; panelBody.append(content, note, alertNode); }
  else {
    note.style.cssText = msgCss(T.colors.muted);
    alertNode.style.cssText = msgCss(T.colors.danger, `${T.typography.weight.medium} `);
  }
  let invalid: HTMLElement | null = null;
  function clearInvalid() {
    invalid?.removeAttribute("aria-invalid");
    invalid?.removeAttribute("aria-describedby");
    invalid = null;
  }

  // Disables the given buttons while `fn` runs; a second click is ignored.
  const act = (buttons: HTMLElement[], fn: () => Promise<void>) => async () => {
    if (busy) return;
    busy = true;
    clearInvalid();
    const labels = buttons.map((b) => b.textContent);
    for (const b of buttons) (b as HTMLButtonElement).disabled = true;
    if (ux) for (const b of buttons) b.textContent = "Memproses\u2026";
    try { await fn(); } finally {
      busy = false;
      for (const [i, b] of buttons.entries()) {
        (b as HTMLButtonElement).disabled = false;
        if (ux) b.textContent = labels[i] ?? "";
      }
    }
  };
  const form = (onSubmit: () => Promise<void>, ...nodes: Node[]) => {
    const node = el("form");
    node.addEventListener("submit", (event) => { (event as Event).preventDefault?.(); return onSubmit(); });
    node.append(...nodes);
    return node;
  };

  // uxFixes: per-view chrome (back button, 780 px reading sheet, vertically centred form), consumed by show().
  let chrome: { back?: boolean; reading?: boolean; center?: boolean } = {};
  function show(...nodes: Node[]) {
    view++;
    // A message from the previous view (e.g. "Token dikirim") must not leak
    // into the next one.
    note.textContent = "";
    // Root cause of the missing ×: close lives inside panel, so replaceChildren dropped it on every view.
    // loginV2 keeps it; flag off stays byte-identical.
    if (!ux) return panel.replaceChildren(...(opts.loginV2 === true ? [close] : []), ...nodes, note);
    alertNode.textContent = "";
    note.className = "msg ok";
    backBtn.hidden = !chrome.back;
    panel.className = chrome.reading ? "sheet reading" : "sheet";
    content.className = chrome.center ? "form-center" : "";
    panelBody.className = chrome.center ? "body centered" : "body";
    chrome = {};
    content.replaceChildren(...nodes.filter((n) => n !== titleEl));
    if (!panel.hidden) titleEl.focus(); // heading, not the close button
  }
  // `field`: the offending input; it is flagged invalid, linked to the alert and focused.
  function say(message: string, status = false, target?: HTMLElement) {
    if (!ux) return void (note.textContent = message);
    clearInvalid();
    note.textContent = status ? message : "";
    alertNode.textContent = status ? "" : message;
    if (target && !status) {
      target.setAttribute("aria-invalid", "true");
      target.setAttribute("aria-describedby", "rkm-ticket-alert");
      target.focus();
      invalid = target;
    }
  }
  function heading(text: string) {
    if (ux) { titleEl.textContent = text; return titleEl; }
    return el("h3", text);
  }
  // navV1: open a view from the current one, remembering where we were. Off: just open it.
  function go(open: () => unknown): unknown {
    if (nav) {
      if (current) stack.push({ open: current, scroll: panelBody.scrollTop });
      if (stack.length > 20) stack.shift(); // keep only the last 20 views
      current = open;
    }
    return open();
  }
  async function back(): Promise<void> {
    const prev = stack.pop();
    if (!prev) return homeView();
    current = prev.open;
    await prev.open();
    panelBody.scrollTop = prev.scroll;
  }
  function backToHome(): HTMLElement {
    const back = quietButton("Kembali");
    back.addEventListener("click", () => homeView());
    return back;
  }
  const linkTo = (text: string, go: () => void) => {
    const node = el("button", text);
    node.className = "link";
    node.addEventListener("click", go);
    return node;
  };
  // uxFixes: tappable card (home entry / help article) with icon, title and optional subtitle.
  const card = (cls: string, ic: string, title: string, sub: string | undefined, go: () => void) => {
    const node = el("button");
    node.className = cls;
    const main = make("span", cls === "entry" ? "entry-main" : "h-main");
    main.append(make(cls === "entry" ? "b" : "span", cls === "entry" ? "" : "h-title", title), ...(sub ? [make(cls === "entry" ? "small" : "span", cls === "entry" ? "" : "h-meta", sub)] : []));
    const chev = withIcon("chev", 16);
    chev.className = cls === "entry" ? "chev" : "h-chev";
    const lead = withIcon(ic, cls === "entry" ? 17 : 16);
    lead.className = cls === "entry" ? "entry-ic" : "h-icon";
    node.append(lead, main, chev);
    node.addEventListener("click", go);
    return node;
  };
  const searchBox = (inputNode: HTMLElement) => {
    const wrap = make("div", "search");
    const ic = withIcon("search");
    wrap.append(inputNode, ic);
    return wrap;
  };

  type Field = "email" | "token";
  type Tell = (message: string, kind: "error" | "ok", field: Field) => void;

  // Request/verify logic shared by both login layouts; only the messaging differs.
  function loginActions(
    email: HTMLInputElement, token: HTMLInputElement, buttons: HTMLElement[], tell: Tell,
    hooks: { busy?: (running: "send" | "verify" | null) => void; sent?: () => void } = {},
  ) {
    const sendLink = act(buttons, async () => {
      const address = email.value.trim();
      if (!EMAIL_RE.test(address)) return tell("Isi alamat email yang valid.", "error", "email");
      hooks.busy?.("send");
      try {
        const res = await api<{ devToken?: string }>("/auth/request-link", {
          method: "POST",
          body: { email: address },
        });
        store.setItem(EMAIL_KEY, address);
        if (opts.devMode === true && res.data?.devToken) token.value = res.data.devToken;
        tell("Token dikirim ke email (berlaku 15 menit).", "ok", "token");
        hooks.sent?.();
      } catch (error) { tell(messageOf(error), "error", "email"); }
      finally { hooks.busy?.(null); }
    });
    const verify = act(buttons, async () => {
      if (!token.value.trim()) return tell("Isi token dari email.", "error", "token");
      hooks.busy?.("verify");
      try {
        const res = await api<SessionData>("/auth/verify", {
          method: "POST",
          body: { token: token.value.trim(), embed: true },
        });
        if (!res.data?.session) throw new Error("embed_disabled");
        store.setItem(KEY, res.data.session);
        homeView();
      } catch (error) { tell(messageOf(error), "error", "token"); }
      finally { hooks.busy?.(null); }
    });
    return { sendLink, verify };
  }

  function loginView(): void {
    if (nav) { stack.length = 0; current = null; } // auth views are never part of the history
    if (opts.loginV2 === true && !ux) return loginViewV2(); // uxFixes drawer look wins over loginV2
    const email = input("Email") as HTMLInputElement;
    email.type = "email";
    email.setAttribute("autocomplete", "email");
    const remembered = store.getItem(EMAIL_KEY);
    if (remembered) email.value = remembered;
    const token = input("Token dari email") as HTMLInputElement;
    token.setAttribute("autocomplete", "one-time-code");
    const send = ux ? quietButton("Kirim token") : button("Kirim token");
    (send as HTMLButtonElement).type = "button";
    const go = button("Masuk");
    go.type = "submit";
    const { sendLink, verify } = loginActions(email, token, [send, go], (message, kind, name) =>
      say(message, kind === "ok", name === "email" ? email : token));
    send.addEventListener("click", sendLink);
    // Enter in the form: no token typed yet means "send me a token".
    const intro = el("p", "Pakai email kerja kamu. Kami kirim token ke email itu, lalu tempel di sini.");
    if (ux) intro.className = "auth-sub";
    show(
      heading("Masuk"),
      ...(ux ? [make("p", "auth-title", "Masuk dengan email")] : []),
      intro,
      form(() => (token.value.trim() ? verify() : sendLink()), ...field(email), send, ...field(token), go),
    );
  }

  // loginV2: labelled fields, one primary action per step, field-level messages.
  function loginViewV2(): void {
    const C = T.colors;
    const font = T.typography.fontFamily;
    const css =
      `.rkm-l input{display:block;width:100%;box-sizing:border-box;height:40px;margin:0;padding:0 12px;` +
      `border:1px solid ${C.inputBorder};border-radius:${T.radius.md}px;background:${C.card};color:${C.ink};` +
      `font:${T.typography.size.md}px/${T.typography.lineHeight.normal} ${font};}` +
      `.rkm-l input::placeholder{color:${C.muted};opacity:1;}` +
      `.rkm-l input:focus-visible{outline:2px solid ${C.accent};outline-offset:1px;border-color:${C.accent};}` +
      `.rkm-l input[aria-invalid="true"]{border-color:${C.danger};}` +
      `.rkm-l input[aria-invalid="true"]:focus-visible{outline-color:${C.danger};}` +
      `.rkm-l button{cursor:pointer;}.rkm-l button:disabled{cursor:progress;opacity:.7;}` +
      `.rkm-l button:focus-visible{outline:2px solid ${C.accent};outline-offset:2px;}` +
      `.rkm-l button:hover:not(:disabled){filter:brightness(.94);}`;
    const styleEl = el("style", css);

    const text = (tag: string, content: string | undefined, style: string) => {
      const node = el(tag, content);
      node.style.cssText = `margin:0;font-family:${font};${style}`;
      return node;
    };
    const title = text("h2", "Masuk",
      `font-size:20px;font-weight:${T.typography.weight.bold};line-height:${T.typography.lineHeight.tight};color:${C.ink};`);
    const intro = text("p", "Masuk dengan email kerja kamu. Kami kirim token sekali pakai ke email itu.",
      `margin-top:6px;font-size:${T.typography.size.md}px;line-height:${T.typography.lineHeight.normal};color:${C.inkSecondary};`);

    const fieldId = (name: Field) => `rkm-login-${name}`;
    const label = (name: Field, content: string) => {
      const node = text("label", content,
        `display:block;margin-bottom:6px;font-size:${T.typography.size.sm}px;font-weight:${T.typography.weight.medium};line-height:${T.typography.lineHeight.tight};color:${C.ink};`);
      node.setAttribute("for", fieldId(name));
      return node;
    };
    const helper = (name: Field, content: string) => {
      const node = text("p", content,
        `margin-top:6px;font-size:${T.typography.size.sm}px;line-height:${T.typography.lineHeight.normal};color:${C.muted};`);
      node.setAttribute("id", `${fieldId(name)}-help`);
      node.setAttribute("aria-live", "polite");
      return node;
    };
    const field = (name: Field, placeholder: string) => {
      const node = el("input") as HTMLInputElement;
      node.setAttribute("id", fieldId(name));
      node.placeholder = placeholder;
      node.setAttribute("aria-describedby", `${fieldId(name)}-help`);
      return node;
    };

    const email = field("email", "nama@perusahaan.com");
    email.type = "email";
    email.setAttribute("autocomplete", "email");
    const remembered = store.getItem(EMAIL_KEY);
    if (remembered) email.value = remembered;
    const token = field("token", "Tempel token di sini");
    token.setAttribute("autocomplete", "one-time-code");
    const emailHelp = helper("email", "Token dikirim ke alamat ini.");
    const tokenHelp = helper("token", "Berlaku 15 menit sejak dikirim.");

    const primaryCss =
      `display:block;width:100%;height:40px;margin:16px 0 0;padding:0 16px;border:1px solid ${C.accent};` +
      `border-radius:${T.radius.md}px;background:${C.accent};color:${C.buttonInk};` +
      `font:${T.typography.weight.medium} ${T.typography.size.md}px/${T.typography.lineHeight.tight} ${font};`;
    const quietCss =
      `display:block;width:100%;height:40px;margin:16px 0 0;padding:0 16px;border:1px solid ${C.line};` +
      `border-radius:${T.radius.md}px;background:${C.card};color:${C.ink};` +
      `font:${T.typography.weight.medium} ${T.typography.size.md}px/${T.typography.lineHeight.tight} ${font};`;
    const send = el("button", "Kirim token") as HTMLButtonElement;
    send.type = "button";
    send.style.cssText = primaryCss;
    const go = el("button", "Masuk") as HTMLButtonElement;
    go.type = "submit";
    go.style.cssText = primaryCss;
    const have = el("button", "Sudah punya token?") as HTMLButtonElement;
    have.type = "button";
    have.style.cssText =
      `display:block;margin:12px 0 0;padding:6px 0;border:0;background:transparent;color:${C.accent};` +
      `font:${T.typography.weight.medium} ${T.typography.size.sm}px/${T.typography.lineHeight.normal} ${font};` +
      "text-decoration:underline;text-underline-offset:2px;";

    const tokenGroup = el("div");
    tokenGroup.style.cssText = "margin-top:16px;";
    tokenGroup.hidden = true;
    tokenGroup.append(label("token", "Token dari email"), token, tokenHelp, go);

    const revealToken = () => {
      tokenGroup.hidden = false;
      have.style.display = "none"; // `hidden` loses to the display:block above
    };
    // "Kirim token" stays the only primary action until a token is really sent.
    let sentOnce = false;
    have.addEventListener("click", () => { revealToken(); send.style.cssText = quietCss; token.focus(); });

    const parts = { email: { input: email, help: emailHelp, idle: "Token dikirim ke alamat ini." },
      token: { input: token, help: tokenHelp, idle: "Berlaku 15 menit sejak dikirim." } };
    const paint = (name: Field, message: string, kind: "error" | "ok" | "idle") => {
      const p = parts[name];
      p.help.textContent = message;
      p.help.style.cssText += `color:${kind === "error" ? C.danger : kind === "ok" ? C.accent : C.muted};` +
        `font-weight:${kind === "idle" ? T.typography.weight.regular : T.typography.weight.medium};`;
      if (kind === "error") p.input.setAttribute("aria-invalid", "true");
      else p.input.removeAttribute("aria-invalid");
    };
    const tell: Tell = (message, kind, name) => {
      for (const other of ["email", "token"] as const) paint(other, parts[other].idle, "idle");
      paint(name, message, kind);
    };
    for (const name of ["email", "token"] as const) {
      parts[name].input.addEventListener("input", () => paint(name, parts[name].idle, "idle"));
    }

    const { sendLink, verify } = loginActions(email, token, [send, go, have], tell, {
      busy: (running) => {
        send.textContent = running === "send" ? "Mengirim\u2026" : sentOnce ? "Kirim ulang token" : "Kirim token";
        go.textContent = running === "verify" ? "Memeriksa\u2026" : "Masuk";
      },
      sent: () => {
        sentOnce = true;
        revealToken();
        send.textContent = "Kirim ulang token";
        send.style.cssText = quietCss;
        token.focus();
      },
    });
    send.addEventListener("click", sendLink);

    const emailGroup = el("div");
    emailGroup.append(label("email", "Email kerja"), email, emailHelp);
    const wrap = el("div");
    wrap.className = "rkm-l";
    wrap.style.cssText = "padding:8px 8px 4px;";
    wrap.append(
      title, intro,
      form(() => (token.value.trim() ? verify() : sendLink()),
        ((emailGroup.style.cssText = "margin-top:20px;"), emailGroup), send, tokenGroup, have),
    );
    show(styleEl, wrap);
  }

  function homeView(): void {
    if (nav) { stack.length = 0; current = null; }
    const report = button("Lapor masalah");
    report.addEventListener("click", () => go(reportView));
    if (ux) {
      const q = input("Cari jawaban, misalnya reset password") as HTMLInputElement;
      q.type = "search";
      q.setAttribute("autocomplete", "off");
      const name = store.getItem(EMAIL_KEY);
      const out = linkTo("Keluar", () => logout());
      out.className = "link who-out";
      const who = make("p", "who", name ? "Masuk sebagai " : "");
      if (name) who.append(make("strong", "", name));
      who.append(out);
      report.className = "primary home-cta";
      const sub = make("p", "home-sub", "Cari solusi cepat dulu, atau langsung hubungi tim kami.");
      const hi = make("p", "home-hi", "Ada yang bisa kami bantu?");
      const entries = make("div", "home-entries");
      entries.append(
        card("entry", navV1 ? "doc" : "book", artikel, "Panduan dan jawaban untuk masalah umum", () => go(() => helpView())),
        card("entry", "ticket", "Tiket saya", "Lihat status laporan kamu", () => go(() => ticketsView())),
      );
      const home = make("div", "home");
      home.append(hi, sub, form(async () => { await go(() => helpView(q.value.trim())); }, searchBox(q)), report, entries,
        who);
      return show(heading("Bantuan"), home);
    }
    const list = quietButton("Tiket saya");
    list.addEventListener("click", () => go(() => ticketsView()));
    const help = quietButton("Bantuan");
    help.addEventListener("click", () => go(() => helpView()));
    const out = quietButton("Keluar");
    out.addEventListener("click", () => logout());
    const name = store.getItem(EMAIL_KEY);
    show(
      heading("Halo"),
      el("p", name ? `Masuk sebagai ${name}. Ada yang bisa dibantu?` : "Ada yang bisa dibantu?"),
      report,
      list,
      help,
      out,
    );
  }

  function reportView(): void {
    const summary = input("Ringkasan masalah", false, true);
    const outcome = input("Hasil yang diharapkan", true, true);
    const legend = el("p", "* wajib diisi");
    legend.className = "hint";
    const file = el("input") as HTMLInputElement;
    file.type = "file";
    file.accept = "image/*,.pdf,.txt,.csv";
    if (!ux) file.style.cssText =
      `display:block;margin:6px 0;color:${T.colors.inkSecondary};` +
      `font:${T.typography.size.sm}px/${T.typography.lineHeight.normal} ${T.typography.fontFamily};`;
    file.setAttribute("aria-label", "Lampiran (opsional)");
    const submit = button("Kirim tiket");
    submit.type = "submit";
    const send = act([submit], async () => {
      if (!summary.value.trim()) return say("Isi ringkasan masalah.", false, summary);
      if (ux && !outcome.value.trim()) return say("Isi hasil yang diharapkan.", false, outcome);
      const chosen = file.files?.[0];
      if (chosen && (chosen.size > MAX_FILE_BYTES || (chosen.type && !FILE_TYPE.test(chosen.type)))) {
        return say("Lampiran harus gambar, PDF, TXT atau CSV, maksimal 10 MB.");
      }
      try {
        const created = await api<TicketRow>("/tickets", {
          method: "POST",
          body: {
            productId: opts.productId,
            source: "widget",
            summary: summary.value.trim(),
            desiredOutcome: outcome.value,
          },
        });
        if (dead) return;
        const id = created.data?.id;
        let message = "Tiket terkirim.", ok = true;
        if (chosen && id) {
          try {
            await upload(id, chosen);
            message = `Tiket terkirim (#${id.slice(0, 8)}) dengan lampiran.`;
          } catch {
            message = `Tiket terkirim (#${id.slice(0, 8)}), tapi lampiran gagal diunggah.`;
            ok = false;
          }
        }
        if (ux) doneView(id);
        say(message, ok);
        if (ux && ok) note.className = "sr"; // the done view already shows the result; keep it for screen readers
        summary.value = "";
        outcome.value = "";
        file.value = "";
      } catch (error) { handleError(error); }
    });
    const fields = [...(ux ? [legend] : []), ...field(summary), ...field(outcome), ...(ux ? field(file) : [el("label", "Lampiran (opsional)"), file]), submit];
    if (ux) {
      chrome = { back: true, center: true };
      const inner = make("div", "form-center-inner");
      inner.append(form(send, ...fields), linkTo("Lihat tiket saya", () => go(() => ticketsView())));
      return show(heading("Lapor masalah"), inner);
    }
    show(heading("Lapor masalah"), form(send, ...fields), backToHome());
  }

  // uxFixes: success screen (drawer "Laporan diterima" + ticket number).
  function doneView(id?: string): void {
    if (nav) { stack.length = 0; current = null; } // Back from "Laporan terkirim" goes home
    chrome = { back: true };
    const again = button("Lapor masalah lain");
    again.addEventListener("click", () => go(reportView));
    show(
      heading("Laporan terkirim"),
      make("p", "muted", "Laporan diterima."),
      make("p", "big", id ? `#${id.slice(0, 8)}` : ""),
      make("p", "muted", "Tim akan membalas lewat email yang kamu berikan. Simpan nomor ini."),
      again,
      linkTo("Lihat tiket saya", () => go(() => ticketsView())),
    );
  }

  async function ticketsView(): Promise<void> {
    const v = ++view;
    const list = el("ul");
    const back = backToHome();
    try {
      const res = await api<TicketRow[]>("/tickets");
      if (v !== view || dead) return;
      if (ux) {
        const fresh = button("Lapor masalah baru");
        fresh.addEventListener("click", () => go(reportView));
        const rows = make("div", "list");
        if ((res.data ?? []).length === 0) rows.appendChild(make("p", "muted", "Belum ada tiket."));
        for (const ticket of res.data ?? []) {
          const top = make("div", "ticket-top");
          const state = drawer.stateLabels[ticket.state] ? ticket.state : "closed";
          top.append(make("span", "num", `#${ticket.id.slice(0, 8)}`), make("span", `badge b-${state}`, drawer.stateLabels[ticket.state] ?? ticket.state));
          const row = make("article", "ticket");
          row.append(top, make("p", "ticket-sum", ticket.summary));
          rows.appendChild(row);
        }
        chrome = { back: true };
        return show(heading("Tiket saya"), fresh, rows);
      }
      if ((res.data ?? []).length === 0) list.appendChild(el("li", "Belum ada tiket."));
      for (const ticket of res.data ?? []) {
        list.appendChild(el("li", `${ticket.summary} (${STATES[ticket.state] ?? ticket.state})`));
      }
      show(heading("Tiket saya"), list, back);
    } catch (error) {
      if (v !== view || dead) return;
      if (error instanceof ApiError && error.status === 401) return loginView();
      const retry = button("Coba lagi");
      retry.addEventListener("click", () => void ticketsView());
      chrome = { back: true };
      const text = el("p", messageOf(error));
      if (ux) text.className = "msg";
      show(heading("Tiket saya"), text, retry, ...(ux ? [] : [back]));
    }
  }

  // Article text: blank-line separated paragraphs, "1." / "-" lists (same rules as the drawer, minus inline markup).
  function articleBody(text: string): HTMLElement {
    const out = make("div", "h-body");
    let list: HTMLElement | null = null;
    for (const raw of text.split(/\r?\n/)) {
      const item = /^\s*(\d+\.|[-•])\s+(.*)$/.exec(raw);
      if (item) {
        const kind = /\d/.test(item[1] ?? "") ? "ol" : "ul";
        if (!list || list.tagName.toLowerCase() !== kind) { list = make(kind); out.appendChild(list); }
        list.appendChild(make("li", "", item[2]));
      } else if (raw.trim()) { list = null; out.appendChild(make("p", "", raw.trim())); } else list = null;
    }
    return out;
  }

  function articleView(article: HelpArticle, search: string): void {
    chrome = { back: true, reading: true };
    const toList = make("button", "link back");
    toList.append(withIcon("back", 14), make("span", "", "Semua bantuan"));
    toList.addEventListener("click", () => void (nav ? back() : helpView(search)));
    const cta = make("div", "h-cta", "");
    const report = button("Lapor masalah");
    report.addEventListener("click", () => go(reportView));
    cta.append(make("p", "", "Belum ketemu jawabannya?"), report);
    show(
      heading(artikel),
      ...(nav ? [] : [toList]), // navV1: the header Back is the only Back
      make("h3", "h-title-big", article.title),
      articleBody(article.body),
      cta,
    );
  }

  async function helpView(initial = ""): Promise<void> {
    const search = input(navV1 ? (ux ? "Cari artikel…" : "Cari artikel") : ux ? "Cari bantuan…" : "Cari bantuan");
    if (ux) { search.type = "search"; search.value = initial; }
    const list = ux ? make("div", "h-list") : el("ul");
    const back = backToHome();
    const label = make("div", "h-label"); // uxFixes: no popularity data, so a neutral list label
    const load = async () => {
      const v = view;
      list.replaceChildren();
      label.textContent = search.value.trim() ? "Hasil pencarian" : "Artikel";
      try {
        const query = search.value.trim() ? `?search=${encodeURIComponent(search.value.trim())}` : "";
        const res = await api<{ articles: HelpArticle[] }>(`/help/articles${query}`);
        if (v !== view || dead) return;
        if (nav) { const q = search.value.trim(); current = () => helpView(q); } // only while the list is still the active view
        const articles = res.data?.articles ?? [];
        if (articles.length === 0) list.appendChild(ux ? make("p", "h-empty", "Belum ada artikel bantuan.") : el("li", "Belum ada artikel bantuan."));
        for (const article of articles) {
          if (ux) {
            list.appendChild(card("h-article", "book", article.title, undefined, () => go(() => articleView(article, search.value.trim()))));
            continue;
          }
          const item = el("li");
          const title = quietButton(article.title);
          const body = el("p", article.body);
          body.hidden = true;
          title.setAttribute("aria-expanded", "false");
          title.addEventListener("click", () => {
            body.hidden = !body.hidden;
            title.setAttribute("aria-expanded", String(!body.hidden));
          });
          item.append(title, body);
          list.appendChild(item);
        }
      } catch (error) {
        if (v !== view || dead) return;
        list.appendChild(ux ? make("p", "msg", messageOf(error)) : el("li", messageOf(error)));
      }
    };
    if (ux) {
      const hero = make("div", "help-hero");
      hero.append(
        make("p", "hero-t", "Ada yang bisa kami bantu?"),
        make("p", "", "Cari solusi cepat dulu, kalau belum ketemu, langsung lapor ke tim."),
        form(load, searchBox(search)),
      );
      const cta = make("div", "h-cta");
      const report = button("Lapor masalah");
      report.addEventListener("click", () => go(reportView));
      cta.append(make("p", "", "Belum ketemu jawabannya?"), report);
      chrome = { back: true };
      show(heading(artikel), hero, label, list, cta);
      return load();
    }
    const find = button("Cari");
    find.addEventListener("click", () => void load());
    show(heading("Bantuan"), search, find, list, back);
    await load();
  }

  // A 401 means the session is gone: back to login, otherwise show the message.
  function handleError(error: unknown) {
    if (dead) return;
    if (error instanceof ApiError && error.status === 401) loginView();
    else say(messageOf(error));
  }
  function logout() {
    store.removeItem(KEY);
    store.removeItem(EMAIL_KEY);
    if (!panel.hidden) loginView();
  }

  function shut() {
    panel.hidden = true;
    overlay.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("keydown", esc);
    btn.focus();
  }
  // uxFixes: document-level Escape only while open (focus may be on <body> after a click in the panel).
  function onEsc(event: KeyboardEvent) {
    if (event.key === "Escape") shut();
  }
  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") return ux ? undefined : shut();
    if (!ux || event.key !== "Tab") return;
    // Focus trap: Tab / Shift+Tab cycle inside the open panel.
    const items = Array.from(panel.querySelectorAll<HTMLElement>("button,input,textarea,a[href]"))
      .filter((n) => !(n as HTMLButtonElement).disabled && !n.hidden);
    const first = items[0], last = items[items.length - 1];
    const at = (shadow ?? document).activeElement;
    if (!first || !last) return;
    if (event.shiftKey && (at === first || !at || !panel.contains(at))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (at === last || !at || !panel.contains(at))) { event.preventDefault(); first.focus(); }
  }
  if (ux) panel.addEventListener("keydown", onKey as EventListener); // Tab trap stays on the panel
  const esc = ux ? onEsc : onKey;

  btn.addEventListener("click", async () => {
    panel.hidden = !panel.hidden;
    overlay.hidden = panel.hidden;
    btn.setAttribute("aria-expanded", String(!panel.hidden));
    if (panel.hidden) {
      document.removeEventListener("keydown", esc);
      return;
    }
    document.addEventListener("keydown", esc);
    if (!ux) close.focus();
    await (store.getItem(KEY) ? homeView() : loginView());
  });
  close.addEventListener("click", shut);
  backBtn.addEventListener("click", () => void (nav ? back() : homeView()));
  const scrim = ux ? overlay : panel; // uxFixes: a click on the backdrop closes the sheet
  scrim.addEventListener("click", (event) => {
    if (event.target === scrim) shut();
  });

  const handle = {
    logout,
    destroy() {
      dead = true;
      view++;
      for (const ctl of pending) ctl.abort();
      document.removeEventListener("keydown", esc);
      store.removeItem(KEY);
      store.removeItem(EMAIL_KEY);
      root.remove();
      if (active === handle) active = null;
    },
  };
  active = handle;
  return handle;
}
