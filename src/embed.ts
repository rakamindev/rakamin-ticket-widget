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
    panel.replaceChildren(...nodes, note);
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

  function loginView(): void {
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
    const sendLink = act([send, go], async () => {
      const address = email.value.trim();
      if (!EMAIL_RE.test(address)) return say("Isi alamat email yang valid.");
      try {
        const res = await api<{ devToken?: string }>("/auth/request-link", {
          method: "POST",
          body: { email: address },
        });
        store.setItem(EMAIL_KEY, address);
        if (opts.devMode === true && res.data?.devToken) token.value = res.data.devToken;
        say("Token dikirim ke email (berlaku 15 menit).");
      } catch (error) { say(messageOf(error)); }
    });
    const verify = act([send, go], async () => {
      if (!token.value.trim()) return say("Isi token dari email.");
      try {
        const res = await api<SessionData>("/auth/verify", {
          method: "POST",
          body: { token: token.value.trim(), embed: true },
        });
        if (!res.data?.session) throw new Error("embed_disabled");
        store.setItem(KEY, res.data.session);
        homeView();
      } catch (error) { say(messageOf(error)); }
    });
    send.addEventListener("click", sendLink);
    // Enter in the form: no token typed yet means "send me a token".
    show(
      heading("Masuk"),
      el("p", "Pakai email kerja kamu. Kami kirim token ke email itu, lalu tempel di sini."),
      form(() => (token.value.trim() ? verify() : sendLink()), email, send, token, go),
    );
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
