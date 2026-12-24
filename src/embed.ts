// Widget installed in each client product (npm): `import { createTicketWidget }
// from "@rakamin-eng/widget/embed"`. No Rakamin URL is resolved here — the
// host passes `apiBase` and the UI renders in the host page, with no iframe.
// Auth: magic-link token -> signed session token sent as Authorization: Bearer.

import { colors, radius, shadows, typography } from "./tokens";

export type EmbedOptions = {
  apiBase: string;
  productId: string;
  label?: string;
  position?: "left" | "right";
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  fetch?: typeof fetch;
  mount?: HTMLElement;
};

type Envelope<T> = { data?: T; error?: string };
type SessionData = { ok: boolean; session: string };
type TicketRow = { id: string; summary: string; state: string };
type HelpArticle = { id: string; title: string; body: string; category?: string | null };

const KEY = "rkm-ticket-session";
const EMAIL_KEY = "rkm-ticket-email";

function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return "Terjadi kesalahan. Coba lagi.";
  if (/invalid_or_expired_token/i.test(error.message)) return "Token tidak valid atau sudah lewat 15 menit.";
  if (/embed|flag|disabled/i.test(error.message)) return "Widget belum diaktifkan untuk produk ini.";
  return error.message;
}

export function createTicketWidget(opts: EmbedOptions): { destroy(): void } {
  if (!opts.apiBase) throw new Error("apiBase is required");
  if (!opts.productId) throw new Error("productId is required");

  const base = opts.apiBase.replace(/\/+$/, "");
  const store = opts.storage ?? window.localStorage;
  const doFetch = opts.fetch ?? window.fetch.bind(window);
  const host = opts.mount ?? document.body;

  async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<Envelope<T>> {
    const session = store.getItem(KEY);
    const res = await doFetch(base + path, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(session ? { authorization: `Bearer ${session}` } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    if (res.status === 401) store.removeItem(KEY);
    const json = (await res.json().catch(() => ({}))) as Envelope<T>;
    if (!res.ok) throw new Error(json.error ?? `http_${res.status}`);
    return json;
  }

  async function upload(ticketId: string, file: File): Promise<void> {
    const session = store.getItem(KEY);
    const form = new FormData();
    form.append("file", file);
    const res = await doFetch(`${base}/tickets/${ticketId}/attachments`, {
      method: "POST",
      headers: session ? { authorization: `Bearer ${session}` } : {},
      body: form,
    });
    if (!res.ok) throw new Error(`upload_${res.status}`);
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
    `position:fixed;bottom:20px;${side}z-index:2147483000;padding:12px 18px;border:0;border-radius:${radius.md}px;` +
    `background:${colors.accent};color:${colors.buttonInk};` +
    `font:${typography.weight.bold} ${typography.size.md}px/${typography.lineHeight.tight} ${typography.fontFamily};` +
    `box-shadow:${shadows.sm};cursor:pointer;`;

  const panel = document.createElement("div");
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Rakamin Ticket");
  panel.style.cssText =
    `position:fixed;bottom:76px;${side}z-index:2147483001;width:min(380px,calc(100% - 40px));` +
    `max-height:70vh;overflow:auto;background:${colors.card};color:${colors.ink};` +
    `border:1px solid ${colors.hairline};border-radius:${radius.lg}px;box-shadow:${shadows.sm};` +
    `padding:16px;font:${typography.size.md}px/${typography.lineHeight.normal} ${typography.fontFamily};`;

  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "\u00d7";
  close.setAttribute("aria-label", "Tutup");
  close.style.cssText =
    `position:absolute;top:8px;right:10px;width:34px;height:34px;border:0;border-radius:${radius.md}px;` +
    `background:${colors.accentTint};color:${colors.ink};` +
    `font:${typography.weight.regular} 20px/1 ${typography.fontFamily};cursor:pointer;`;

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
    node.style.cssText =
      `display:block;width:100%;box-sizing:border-box;margin:6px 0;padding:8px;` +
      `border:1px solid ${colors.inputBorder};border-radius:${radius.md}px;` +
      `background:${colors.card};color:${colors.ink};` +
      `font:${typography.size.md}px/${typography.lineHeight.normal} ${typography.fontFamily};`;
    return node;
  };
  const button = (text: string) => {
    const node = el("button", text);
    node.style.cssText =
      `margin:4px 6px 4px 0;padding:8px 12px;border:1px solid ${colors.accent};` +
      `border-radius:${radius.md}px;background:${colors.accent};color:${colors.buttonInk};` +
      `font:${typography.weight.medium} ${typography.size.md}px/${typography.lineHeight.normal} ${typography.fontFamily};` +
      "cursor:pointer;";
    return node;
  };
  const quietButton = (text: string) => {
    const node = el("button", text);
    node.style.cssText =
      `margin:4px 6px 4px 0;padding:8px 12px;border:1px solid ${colors.line};` +
      `border-radius:${radius.md}px;background:${colors.card};color:${colors.ink};` +
      `font:${typography.weight.medium} ${typography.size.md}px/${typography.lineHeight.normal} ${typography.fontFamily};` +
      "cursor:pointer;";
    return node;
  };
  const note = el("p");
  note.setAttribute("aria-live", "polite");
  note.style.cssText =
    `margin:8px 0 0;color:${colors.muted};` +
    `font:${typography.size.sm}px/${typography.lineHeight.normal} ${typography.fontFamily};`;

  function show(...nodes: Node[]) {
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
    const email = input("Email");
    const remembered = store.getItem(EMAIL_KEY);
    if (remembered) email.value = remembered;
    const token = input("Token dari email");
    const send = button("Kirim token");
    const go = button("Masuk");
    send.addEventListener("click", async () => {
      try {
        const res = await api<{ devToken?: string }>("/auth/request-link", {
          method: "POST",
          body: { email: email.value },
        });
        store.setItem(EMAIL_KEY, email.value.trim());
        if (res.data?.devToken) token.value = res.data.devToken;
        say("Token dikirim ke email (berlaku 15 menit).");
      } catch (error) { say(messageOf(error)); }
    });
    go.addEventListener("click", async () => {
      try {
        const res = await api<SessionData>("/auth/verify", {
          method: "POST",
          body: { token: token.value, embed: true },
        });
        if (!res.data?.session) throw new Error("embed_disabled");
        store.setItem(KEY, res.data.session);
        await homeView();
      } catch (error) { say(messageOf(error)); }
    });
    show(
      heading("Masuk"),
      el("p", "Pakai email kerja kamu. Kami kirim token ke email itu, lalu tempel di sini."),
      email,
      send,
      token,
      go,
    );
  }

  function homeView(): void {
    const report = button("Lapor masalah");
    report.addEventListener("click", () => reportView());
    const list = quietButton("Tiket saya");
    list.addEventListener("click", () => ticketsView());
    const help = quietButton("Bantuan");
    help.addEventListener("click", () => helpView());
    const name = store.getItem(EMAIL_KEY);
    show(
      heading("Halo"),
      el("p", name ? `Masuk sebagai ${name}. Ada yang bisa dibantu?` : "Ada yang bisa dibantu?"),
      report,
      list,
      help,
    );
  }

  function reportView(): void {
    const summary = input("Ringkasan masalah");
    const outcome = input("Hasil yang diharapkan", true);
    const file = el("input") as HTMLInputElement;
    file.type = "file";
    file.accept = "image/*,.pdf,.txt,.csv";
    file.style.cssText =
      `display:block;margin:6px 0;color:${colors.inkSecondary};` +
      `font:${typography.size.sm}px/${typography.lineHeight.normal} ${typography.fontFamily};`;
    const submit = button("Kirim tiket");
    submit.addEventListener("click", async () => {
      try {
        const created = await api<TicketRow>("/tickets", {
          method: "POST",
          body: {
            productId: opts.productId,
            source: "widget",
            summary: summary.value,
            desiredOutcome: outcome.value,
          },
        });
        const chosen = file.files?.[0];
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
      } catch (error) { say(messageOf(error)); }
    });
    show(heading("Lapor masalah"), summary, outcome, el("label", "Lampiran (opsional)"), file, submit, backToHome());
  }

  async function ticketsView(): Promise<void> {
    const list = el("ul");
    const back = backToHome();
    try {
      const res = await api<TicketRow[]>("/tickets");
      if ((res.data ?? []).length === 0) list.appendChild(el("li", "Belum ada tiket."));
      for (const ticket of res.data ?? []) {
        list.appendChild(el("li", `${ticket.summary} (${ticket.state})`));
      }
      show(heading("Tiket saya"), list, back);
    } catch {
      loginView();
    }
  }

  async function helpView(): Promise<void> {
    const search = input("Cari bantuan");
    const list = el("ul");
    const back = backToHome();
    const load = async () => {
      list.replaceChildren();
      try {
        const query = search.value.trim() ? `?search=${encodeURIComponent(search.value.trim())}` : "";
        const res = await api<{ articles: HelpArticle[] }>(`/help/articles${query}`);
        const articles = res.data?.articles ?? [];
        if (articles.length === 0) list.appendChild(el("li", "Belum ada artikel bantuan."));
        for (const article of articles) {
          const item = el("li");
          const title = quietButton(article.title);
          const body = el("p", article.body);
          body.hidden = true;
          title.addEventListener("click", () => { body.hidden = !body.hidden; });
          item.append(title, body);
          list.appendChild(item);
        }
      } catch (error) {
        list.appendChild(el("li", messageOf(error)));
      }
    };
    const find = button("Cari");
    find.addEventListener("click", () => void load());
    show(heading("Bantuan"), search, find, list, back);
    await load();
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

  return {
    destroy() {
      document.removeEventListener("keydown", onKey);
      root.remove();
    },
  };
}
