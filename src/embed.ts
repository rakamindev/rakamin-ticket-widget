// Widget installed in each client product (npm): `import { createTicketWidget }
// from "@rakamin-eng/widget/embed"`. No Rakamin URL is resolved here — the
// host passes `apiBase` and the UI renders in the host page, with no iframe.
// Auth: magic-link token -> signed session token sent as Authorization: Bearer.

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

  const root = document.createElement("div");
  root.id = "rkm-ticket-widget";
  const side = opts.position === "left" ? "left:20px;" : "right:20px;";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = opts.label ?? "Lapor masalah";
  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-expanded", "false");
  btn.style.cssText =
    `position:fixed;bottom:20px;${side}z-index:2147483000;padding:12px 18px;border:0;border-radius:999px;` +
    "background:#0b6bcb;color:#fff;font:700 14px/1.2 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.2);cursor:pointer;";

  const panel = document.createElement("div");
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Rakamin Ticket");
  panel.style.cssText =
    `position:fixed;bottom:76px;${side}z-index:2147483001;width:min(380px,calc(100% - 40px));` +
    "max-height:70vh;overflow:auto;background:#fff;color:#111;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.25);" +
    "padding:16px;font:14px/1.45 system-ui,sans-serif;";

  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "\u00d7";
  close.setAttribute("aria-label", "Tutup");
  close.style.cssText =
    "position:absolute;top:8px;right:10px;width:34px;height:34px;border:0;border-radius:17px;" +
    "background:#f1f5f9;font:400 20px/1 sans-serif;cursor:pointer;";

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
    node.style.cssText = "display:block;width:100%;box-sizing:border-box;margin:6px 0;padding:8px;border:1px solid #ccc;border-radius:6px;";
    return node;
  };
  const note = el("p");

  function show(...nodes: Node[]) {
    panel.replaceChildren(...nodes, note);
  }
  function say(message: string) {
    note.textContent = message;
  }

  function loginView() {
    const email = input("Email");
    const remembered = store.getItem(EMAIL_KEY);
    if (remembered) email.value = remembered;
    const token = input("Token dari email");
    const send = el("button", "Kirim token");
    const go = el("button", "Masuk");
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
        await mainView();
      } catch (error) { say(messageOf(error)); }
    });
    show(
      el("h3", "Masuk"),
      el("p", "Pakai email kerja kamu. Kami kirim token ke email itu, lalu tempel di sini."),
      email,
      send,
      token,
      go,
    );
  }

  async function mainView() {
    const summary = input("Ringkasan masalah");
    const outcome = input("Hasil yang diharapkan", true);
    const submit = el("button", "Kirim tiket");
    const list = el("ul");
    submit.addEventListener("click", async () => {
      try {
        await api<unknown>("/tickets", {
          method: "POST",
          body: {
            productId: opts.productId,
            source: "widget",
            summary: summary.value,
            desiredOutcome: outcome.value,
          },
        });
        summary.value = "";
        outcome.value = "";
        say("Tiket terkirim.");
        await mainView();
      } catch (error) { say(messageOf(error)); }
    });
    try {
      const res = await api<TicketRow[]>("/tickets");
      if ((res.data ?? []).length === 0) list.appendChild(el("li", "Belum ada tiket."));
      for (const ticket of res.data ?? []) {
        list.appendChild(el("li", `${ticket.summary} (${ticket.state})`));
      }
    } catch {
      loginView();
      return;
    }
    show(el("h3", "Lapor masalah"), summary, outcome, submit, el("h4", "Tiket saya"), list);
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
    await (store.getItem(KEY) ? mainView() : loginView());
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
