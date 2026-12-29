// Widget installed in each client product (npm): `import { createTicketWidget }
// from "@rakamin-eng/widget/embed"`. No Rakamin URL is resolved here — the
// host passes `apiBase` and the UI renders in the host page, with no iframe.
// Auth: magic-link token -> signed session token sent as Authorization: Bearer.

import { themeTokens, type Theme } from "./tokens.js";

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
   */
  loginV2?: boolean;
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

function messageOf(error: unknown): string {
  return (error instanceof Error && MESSAGES[error.message]) || GENERIC;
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
    } catch (error) {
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
  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-expanded", "false");
  btn.style.cssText =
    `position:fixed;bottom:20px;${side}z-index:2147483000;padding:12px 18px;border:0;border-radius:${T.radius.md}px;` +
    `background:${T.colors.accent};color:${T.colors.buttonInk};` +
    `font:${T.typography.weight.bold} ${T.typography.size.md}px/${T.typography.lineHeight.tight} ${T.typography.fontFamily};` +
    `box-shadow:${T.shadows.sm};cursor:pointer;`;

  const panel = document.createElement("div");
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", "Rakamin Ticket");
  panel.style.cssText =
    `position:fixed;bottom:76px;${side}z-index:2147483001;width:min(380px,calc(100% - 40px));` +
    `max-height:70vh;overflow:auto;background:${T.colors.card};color:${T.colors.ink};` +
    `border:1px solid ${T.colors.hairline};border-radius:${T.radius.lg}px;box-shadow:${T.shadows.sm};` +
    `padding:16px;font:${T.typography.size.md}px/${T.typography.lineHeight.normal} ${T.typography.fontFamily};`;

  // loginV2 only: the default panel is content-box, so on narrow screens it overflows the viewport by 34px.
  if (opts.loginV2 === true) panel.style.cssText += "box-sizing:border-box;width:min(414px,calc(100% - 40px));";

  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "\u00d7";
  close.setAttribute("aria-label", "Tutup");
  close.style.cssText =
    `position:absolute;top:8px;right:10px;width:34px;height:34px;border:0;border-radius:${T.radius.md}px;` +
    `background:${T.colors.accentTint};color:${T.colors.ink};` +
    `font:${T.typography.weight.regular} 20px/1 ${T.typography.fontFamily};cursor:pointer;`;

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
  host.appendChild(root);

  const el = (tag: string, text?: string) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text; // textContent only: ticket text is untrusted
    return node;
  };
  const input = (placeholder: string, multi = false) => {
    const node = el(multi ? "textarea" : "input") as HTMLInputElement;
    node.placeholder = placeholder;
    node.setAttribute("aria-label", placeholder);
    node.style.cssText =
      `display:block;width:100%;box-sizing:border-box;margin:6px 0;padding:8px;` +
      `border:1px solid ${T.colors.inputBorder};border-radius:${T.radius.md}px;` +
      `background:${T.colors.card};color:${T.colors.ink};` +
      `font:${T.typography.size.md}px/${T.typography.lineHeight.normal} ${T.typography.fontFamily};`;
    return node;
  };
  const button = (text: string) => {
    const node = el("button", text) as HTMLButtonElement;
    node.style.cssText =
      `margin:4px 6px 4px 0;padding:8px 12px;border:1px solid ${T.colors.accent};` +
      `border-radius:${T.radius.md}px;background:${T.colors.accent};color:${T.colors.buttonInk};` +
      `font:${T.typography.weight.medium} ${T.typography.size.md}px/${T.typography.lineHeight.normal} ${T.typography.fontFamily};` +
      "cursor:pointer;";
    return node;
  };
  const quietButton = (text: string) => {
    const node = el("button", text);
    node.style.cssText =
      `margin:4px 6px 4px 0;padding:8px 12px;border:1px solid ${T.colors.line};` +
      `border-radius:${T.radius.md}px;background:${T.colors.card};color:${T.colors.ink};` +
      `font:${T.typography.weight.medium} ${T.typography.size.md}px/${T.typography.lineHeight.normal} ${T.typography.fontFamily};` +
      "cursor:pointer;";
    return node;
  };
  const note = el("p");
  note.setAttribute("aria-live", "polite");
  note.style.cssText =
    `margin:8px 0 0;color:${T.colors.muted};` +
    `font:${T.typography.size.sm}px/${T.typography.lineHeight.normal} ${T.typography.fontFamily};`;

  // Disables the given buttons while `fn` runs; a second click is ignored.
  const act = (buttons: HTMLElement[], fn: () => Promise<void>) => async () => {
    if (busy) return;
    busy = true;
    for (const b of buttons) (b as HTMLButtonElement).disabled = true;
    try { await fn(); } finally {
      busy = false;
      for (const b of buttons) (b as HTMLButtonElement).disabled = false;
    }
  };
  const form = (onSubmit: () => Promise<void>, ...nodes: Node[]) => {
    const node = el("form");
    node.addEventListener("submit", (event) => { (event as Event).preventDefault?.(); return onSubmit(); });
    node.append(...nodes);
    return node;
  };

  function show(...nodes: Node[]) {
    view++;
    // A message from the previous view (e.g. "Token dikirim") must not leak
    // into the next one.
    note.textContent = "";
    // Root cause of the missing ×: close lives inside panel, so replaceChildren dropped it on every view.
    // loginV2 keeps it; flag off stays byte-identical.
    panel.replaceChildren(...(opts.loginV2 === true ? [close] : []), ...nodes, note);
  }
  function say(message: string) {
    note.textContent = message;
  }
  function heading(text: string) {
    return el("h3", text);
  }
  function backToHome(): HTMLElement {
    const back = quietButton("Kembali");
    back.addEventListener("click", () => homeView());
    return back;
  }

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
    if (opts.loginV2 === true) return loginViewV2();
    const email = input("Email") as HTMLInputElement;
    email.type = "email";
    email.setAttribute("autocomplete", "email");
    const remembered = store.getItem(EMAIL_KEY);
    if (remembered) email.value = remembered;
    const token = input("Token dari email") as HTMLInputElement;
    token.setAttribute("autocomplete", "one-time-code");
    const send = button("Kirim token");
    send.type = "button";
    const go = button("Masuk");
    go.type = "submit";
    const { sendLink, verify } = loginActions(email, token, [send, go], (message) => say(message));
    send.addEventListener("click", sendLink);
    // Enter in the form: no token typed yet means "send me a token".
    show(
      heading("Masuk"),
      el("p", "Pakai email kerja kamu. Kami kirim token ke email itu, lalu tempel di sini."),
      form(() => (token.value.trim() ? verify() : sendLink()), email, send, token, go),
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
    const report = button("Lapor masalah");
    report.addEventListener("click", () => reportView());
    const list = quietButton("Tiket saya");
    list.addEventListener("click", () => ticketsView());
    const help = quietButton("Bantuan");
    help.addEventListener("click", () => helpView());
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
    const summary = input("Ringkasan masalah");
    const outcome = input("Hasil yang diharapkan", true);
    const file = el("input") as HTMLInputElement;
    file.type = "file";
    file.accept = "image/*,.pdf,.txt,.csv";
    file.style.cssText =
      `display:block;margin:6px 0;color:${T.colors.inkSecondary};` +
      `font:${T.typography.size.sm}px/${T.typography.lineHeight.normal} ${T.typography.fontFamily};`;
    file.setAttribute("aria-label", "Lampiran (opsional)");
    const submit = button("Kirim tiket");
    submit.type = "submit";
    const send = act([submit], async () => {
      if (!summary.value.trim()) return say("Isi ringkasan masalah.");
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
        if (chosen && created.data?.id) {
          try {
            await upload(created.data.id, chosen);
            say(`Tiket terkirim (#${created.data.id.slice(0, 8)}) dengan lampiran.`);
          } catch {
            say(`Tiket terkirim (#${created.data.id.slice(0, 8)}), tapi lampiran gagal diunggah.`);
          }
        } else {
          say("Tiket terkirim.");
        }
        summary.value = "";
        outcome.value = "";
        file.value = "";
      } catch (error) { handleError(error); }
    });
    show(
      heading("Lapor masalah"),
      form(send, summary, outcome, el("label", "Lampiran (opsional)"), file, submit),
      backToHome(),
    );
  }

  async function ticketsView(): Promise<void> {
    const v = ++view;
    const list = el("ul");
    const back = backToHome();
    try {
      const res = await api<TicketRow[]>("/tickets");
      if (v !== view || dead) return;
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
      show(heading("Tiket saya"), el("p", messageOf(error)), retry, back);
    }
  }

  async function helpView(): Promise<void> {
    const search = input("Cari bantuan");
    const list = el("ul");
    const back = backToHome();
    const load = async () => {
      const v = view;
      list.replaceChildren();
      try {
        const query = search.value.trim() ? `?search=${encodeURIComponent(search.value.trim())}` : "";
        const res = await api<{ articles: HelpArticle[] }>(`/help/articles${query}`);
        if (v !== view || dead) return;
        const articles = res.data?.articles ?? [];
        if (articles.length === 0) list.appendChild(el("li", "Belum ada artikel bantuan."));
        for (const article of articles) {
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
        list.appendChild(el("li", messageOf(error)));
      }
    };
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
    btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("keydown", onKey);
    btn.focus();
  }
  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") shut();
  }

  btn.addEventListener("click", async () => {
    panel.hidden = !panel.hidden;
    btn.setAttribute("aria-expanded", String(!panel.hidden));
    if (panel.hidden) {
      document.removeEventListener("keydown", onKey);
      return;
    }
    document.addEventListener("keydown", onKey);
    close.focus();
    await (store.getItem(KEY) ? homeView() : loginView());
  });
  close.addEventListener("click", shut);
  panel.addEventListener("click", (event) => {
    if (event.target === panel) shut();
  });

  const handle = {
    logout,
    destroy() {
      dead = true;
      view++;
      for (const ctl of pending) ctl.abort();
      document.removeEventListener("keydown", onKey);
      store.removeItem(KEY);
      store.removeItem(EMAIL_KEY);
      root.remove();
      if (active === handle) active = null;
    },
  };
  active = handle;
  return handle;
}
