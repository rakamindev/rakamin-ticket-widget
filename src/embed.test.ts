import { describe, expect, it, vi } from "vitest";

import { createTicketWidget } from "./embed";

// AC-WIDGET-NPM-4 lives in the other repo (rakamindev/rakamin-ticket,
// docs/ac-tc/widget-npm-embed.md); no AC file exists in this package, so the tag
// is a cross-repo reference only. A tiny fake DOM tests the bundle without a
// browser; layout/pixel fidelity stays a manual staging check.

type Listener = (event: { target: FakeEl; key?: string }) => void | Promise<void>;

class FakeEl {
  tagName: string;
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  listeners = new Map<string, Listener[]>();
  attrs = new Map<string, string>();
  style = { cssText: "" };
  textContent = "";
  hidden = false;
  type = "";
  placeholder = "";
  value = "";
  files: FileList | null = null;

  constructor(tag: string) { this.tagName = tag; }
  get id() { return this.getAttribute("id") ?? ""; }
  set id(value: string) { this.setAttribute("id", value); }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  removeAttribute(name: string) { this.attrs.delete(name); }
  appendChild(child: FakeEl) { child.parent = this; this.children.push(child); }
  append(...children: FakeEl[]) { for (const child of children) this.appendChild(child); }
  replaceChildren(...children: FakeEl[]) { this.children = []; this.append(...children); }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
  }
  addEventListener(name: string, listener: Listener) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  focused = 0;
  focus() { this.focused++; }
  all(): FakeEl[] { return [this, ...this.children.flatMap((c) => c.all())]; }
}

class FakeDoc {
  body = new FakeEl("body");
  listeners = new Map<string, Listener[]>();
  createElement(tag: string) { return new FakeEl(tag); }
  addEventListener(name: string, listener: Listener) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  removeEventListener(name: string, listener: Listener) {
    this.listeners.set(name, (this.listeners.get(name) ?? []).filter((l) => l !== listener));
  }
}

function childOf(el: FakeEl, index: number): FakeEl {
  const child = el.children[index];
  if (!child) throw new Error(`missing child ${index} of ${el.tagName}`);
  return child;
}

function formOf(el: FakeEl): FakeEl {
  const found = el.all().find((n) => n.tagName === "form");
  if (!found) throw new Error("no form");
  return found;
}

function byText(el: FakeEl, text: string): FakeEl {
  const found = el.all().find((n) => n.tagName === "button" && n.textContent === text);
  if (!found) throw new Error(`no button "${text}"`);
  return found;
}

async function fire(el: FakeEl, name: string, event: { key?: string } = {}) {
  for (const listener of el.listeners.get(name) ?? []) await listener({ target: el, ...event });
}

function mkStore(seed: Record<string, string> = {}) {
  const items = new Map(Object.entries(seed));
  return {
    items,
    storage: {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => { items.set(k, v); },
      removeItem: (k: string) => { items.delete(k); },
    },
  };
}
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(typeof data === "object" && data && "error" in data ? data : { data }), {
    status, headers: { "content-type": "application/json" },
  });

type Call = { url: string; method: string; authorization: string | null; body: string | FormData | undefined };

describe("npm-installed widget bundle", () => {
  it("[AC-WIDGET-NPM-4] renders in the host page with no iframe and no Rakamin URL", async () => {
    const doc = new FakeDoc();
    vi.stubGlobal("document", doc);
    const calls: Call[] = [];
    const doFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method: init?.method ?? "GET",
        authorization: headers.get("authorization"),
        body: typeof init?.body === "string" ? init.body : init?.body instanceof FormData ? init.body : undefined,
      });
      if (url.endsWith("/auth/verify")) {
        return new Response(JSON.stringify({ data: { ok: true, session: "signed.session" } }), {
          status: 200, headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/tickets") && init?.method === "POST") {
        return new Response(JSON.stringify({ data: { id: "t1" } }), {
          status: 201, headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/help/articles")) {
        return new Response(JSON.stringify({ data: { articles: [{ id: "h1", title: "Reset password", body: "Buka menu lupa password." }] } }), {
          status: 200, headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ data: [{ id: "t1", summary: "Tiket lama", state: "new" }] }), { status: 200, headers: { "content-type": "application/json" } });
    };
    const items = new Map<string, string>();
    const storage = {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => { items.set(k, v); },
      removeItem: (k: string) => { items.delete(k); },
    };

    const widget = createTicketWidget({ apiBase: "https://api.example/support/", productId: "p1", fetch: doFetch, storage });
    const root = childOf(doc.body, 0);
    expect(root.getAttribute("id")).toBe("rkm-ticket-widget");
    expect(root.all().some((n) => n.tagName === "iframe")).toBe(false);
    expect(calls).toHaveLength(0);

    const launcher = childOf(root, 0);
    const panel = childOf(root, 1);
    await fire(launcher, "click");
    expect(panel.hidden).toBe(false);
    expect(byText(panel, "Kirim token")).toBeDefined();

    const inputs = panel.all().filter((n) => n.tagName === "input");
    expect(panel.all().some((n) => n.textContent.includes("Pakai email kerja kamu"))).toBe(true);
    const tokenField = inputs[1];
    if (!tokenField) throw new Error("token input missing");
    tokenField.value = "magic-token";
    await fire(formOf(panel), "submit");
    expect(items.get("rkm-ticket-session")).toBe("signed.session");
    const verify = calls.find((c) => c.url.endsWith("/auth/verify"));
    expect(verify?.body).toContain("embed");
    expect(verify?.url.startsWith("https://api.example/support/")).toBe(true);

    // Home menu: my tickets, help, then the report form.
    await fire(byText(panel, "Tiket saya"), "click");
    expect(panel.all().find((n) => n.tagName === "li")?.textContent).toBe("Tiket lama (Baru)");
    await fire(byText(panel, "Kembali"), "click");
    await fire(byText(panel, "Bantuan"), "click");
    expect(byText(panel, "Reset password")).toBeDefined();
    await fire(byText(panel, "Kembali"), "click");
    await fire(byText(panel, "Lapor masalah"), "click");

    const summaryField = panel.all().find((n) => n.tagName === "input");
    if (!summaryField) throw new Error("summary input missing");
    summaryField.value = "Tidak bisa login";
    const fileField = panel.all().find((n) => n.tagName === "input" && n.type === "file");
    if (!fileField) throw new Error("file input missing");
    fileField.files = [new File(["proof"], "proof.png", { type: "image/png" })] as unknown as FileList;
    await fire(formOf(panel), "submit");
    const submit = calls.find((c) => c.method === "POST" && c.url.endsWith("/tickets"));
    expect(String(submit?.body)).toContain("p1");
    expect(submit?.authorization).toBe("Bearer signed.session");
    const uploaded = calls.find((c) => c.url.endsWith("/tickets/t1/attachments"));
    expect(uploaded?.method).toBe("POST");
    expect(uploaded?.body instanceof FormData).toBe(true);

    widget.destroy();
    expect(doc.body.children).toHaveLength(0);
  });
});

describe("hardening", () => {
  const setup = (doFetch: typeof fetch, seed: Record<string, string> = {}, extra: Record<string, unknown> = {}) => {
    const doc = new FakeDoc();
    vi.stubGlobal("document", doc);
    const { items, storage } = mkStore(seed);
    const widget = createTicketWidget({ apiBase: "https://api.example", productId: "p1", fetch: doFetch, storage, ...extra });
    const root = childOf(doc.body, 0);
    return { doc, items, widget, root, launcher: childOf(root, 0), panel: childOf(root, 1) };
  };

  it("sets dialog/accordion aria and wraps forms in a form element", async () => {
    const { panel, launcher } = setup(async () => json([]));
    expect(panel.getAttribute("aria-modal")).toBe("true");
    await fire(launcher, "click");
    expect(formOf(panel)).toBeDefined();
    const email = panel.all().find((n) => n.tagName === "input");
    expect(email?.type).toBe("email");
    expect(email?.getAttribute("aria-label")).toBe("Email");
  });

  it("fills devToken only with devMode", async () => {
    const fetcher: typeof fetch = async () => json({ devToken: "dev-123" });
    for (const devMode of [false, true]) {
      const { panel, launcher } = setup(fetcher, {}, { devMode });
      await fire(launcher, "click");
      const [email, token] = panel.all().filter((n) => n.tagName === "input");
      email!.value = "a@b.co";
      await fire(byText(panel, "Kirim token"), "click");
      expect(token!.value).toBe(devMode ? "dev-123" : "");
    }
  });

  it("clears session on logout and on destroy", async () => {
    const { panel, launcher, items, widget } = setup(async () => json([]), { "rkm-ticket-session": "s", "rkm-ticket-email": "a@b.co" });
    await fire(launcher, "click");
    await fire(byText(panel, "Keluar"), "click");
    expect(items.size).toBe(0);
    expect(byText(panel, "Kirim token")).toBeDefined();
    items.set("rkm-ticket-session", "s");
    widget.destroy();
    expect(items.size).toBe(0);
  });

  it("falls back to memory when storage throws", async () => {
    const boom = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
    const doc = new FakeDoc();
    vi.stubGlobal("document", doc);
    const fetcher: typeof fetch = async () => json({ session: "s" });
    createTicketWidget({ apiBase: "https://api.example", productId: "p1", fetch: fetcher, storage: boom });
    const root = childOf(doc.body, 0);
    await fire(childOf(root, 0), "click");
    const panel = childOf(root, 1);
    panel.all().filter((n) => n.tagName === "input")[1]!.value = "tok";
    await fire(formOf(panel), "submit");
    expect(byText(panel, "Tiket saya")).toBeDefined();
  });

  it("401 on tickets goes to login", async () => {
    const status = 401;
    const { panel, launcher } = setup(async (input) =>
      String(input).endsWith("/tickets") ? json({ error: "x" }, status) : json([]), { "rkm-ticket-session": "s" });
    await fire(launcher, "click");
    await fire(byText(panel, "Tiket saya"), "click");
    expect(byText(panel, "Kirim token")).toBeDefined();
  });

  it("500 on tickets shows an error with retry, never the raw server text", async () => {
    const { panel, launcher } = setup(async () => json({ error: "SQLITE_ERROR secret detail" }, 500), { "rkm-ticket-session": "s" });
    await fire(launcher, "click");
    await fire(byText(panel, "Tiket saya"), "click");
    expect(byText(panel, "Coba lagi")).toBeDefined();
    const text = panel.all().map((n) => n.textContent).join(" ");
    expect(text).not.toContain("SQLITE");
  });

  it("Escape closes the panel; ticket text is rendered as text", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    const { panel, launcher, doc } = setup(async () => json([{ id: "1", summary: evil, state: "weird" }]), { "rkm-ticket-session": "s" });
    await fire(launcher, "click");
    await fire(byText(panel, "Tiket saya"), "click");
    expect(panel.all().find((n) => n.tagName === "li")?.textContent).toBe(`${evil} (weird)`);
    for (const l of doc.listeners.get("keydown") ?? []) l({ target: panel as FakeEl, key: "Escape" });
    expect(panel.hidden).toBe(true);
  });

  it("ignores a double submit and rejects an empty summary", async () => {
    let posts = 0;
    const { panel, launcher } = setup(async (_i, init) => {
      if (init?.method === "POST") { posts++; await new Promise((r) => setTimeout(r, 10)); return json({ id: "t9" }, 201); }
      return json([]);
    }, { "rkm-ticket-session": "s" });
    await fire(launcher, "click");
    await fire(byText(panel, "Lapor masalah"), "click");
    await fire(formOf(panel), "submit");
    expect(posts).toBe(0);
    panel.all().find((n) => n.tagName === "input")!.value = "x";
    await Promise.all([fire(formOf(panel), "submit"), fire(formOf(panel), "submit")]);
    expect(posts).toBe(1);
  });

  it("a second mount replaces the first", () => {
    const doc = new FakeDoc();
    vi.stubGlobal("document", doc);
    const opts = { apiBase: "https://api.example", productId: "p1", fetch: (async () => json([])) as typeof fetch, storage: mkStore().storage };
    createTicketWidget(opts);
    createTicketWidget(opts);
    expect(doc.body.children).toHaveLength(1);
  });
});

describe("theme option", () => {
  async function mounted(theme?: "classic" | "enterprise") {
    const doc = new FakeDoc();
    vi.stubGlobal("document", doc);
    const { storage } = mkStore();
    const doFetch: typeof fetch = async () => json([]);
    createTicketWidget({ apiBase: "https://api.test", productId: "p", storage, fetch: doFetch, ...(theme ? { theme } : {}) } as never);
    const root = doc.body.children[0]!;
    return root.all().map((n) => n.style.cssText).join("\n");
  }

  it("defaults to classic: warm accent, no Inter", async () => {
    const css = await mounted();
    expect(css).toContain("#0f4c48");
    expect(css).toContain("Instrument Sans");
    expect(css).not.toContain("#0f766e");
    expect(await mounted("classic")).toBe(css);
  });

  it("enterprise: teal accent, Inter with system-ui fallback, no classic colours", async () => {
    const css = await mounted("enterprise");
    expect(css).toContain("#0f766e");
    expect(css).toContain("Inter, system-ui");
    expect(css).toContain("rgba(16, 24, 40, 0.08)");
    for (const warm of ["#0f4c48", "#1f1b16", "#e5dfd4", "Instrument Sans", "fonts.googleapis"]) expect(css).not.toContain(warm);
  });
});

describe("loginV2 sign-in form", () => {
  const open = async (extra: Record<string, unknown>, doFetch: typeof fetch = async () => json({}), seed: Record<string, string> = {}) => {
    const doc = new FakeDoc();
    vi.stubGlobal("document", doc);
    const { items, storage } = mkStore(seed);
    const calls: string[] = [];
    const bodies: string[] = [];
    const spy: typeof fetch = async (input, init) => {
      calls.push(`${init?.method} ${String(input)}`);
      bodies.push(String(init?.body));
      return doFetch(input, init);
    };
    createTicketWidget({ apiBase: "https://api.example", productId: "p1", fetch: spy, storage, ...extra });
    const panel = childOf(childOf(doc.body, 0), 1);
    await fire(childOf(childOf(doc.body, 0), 0), "click");
    return { panel, calls, bodies, items };
  };
  const inputs = (panel: FakeEl) => panel.all().filter((n) => n.tagName === "input");
  const shape = (panel: FakeEl) => panel.all().map((n) => `${n.tagName}:${n.textContent}:${n.style.cssText}`).join("\n");

  it("flag off (default and explicit false) renders the same markup as today", async () => {
    const a = await open({});
    const b = await open({ loginV2: false });
    expect(shape(b.panel)).toBe(shape(a.panel));
    expect(shape(a.panel)).toMatchInlineSnapshot(`
      "div::position:fixed;bottom:76px;right:20px;z-index:2147483001;width:min(380px,calc(100% - 40px));max-height:70vh;overflow:auto;background:#ffffff;color:#1f1b16;border:1px solid rgba(31, 27, 22, 0.10);border-radius:12px;box-shadow:0 1px 2px rgba(31, 27, 22, 0.06);padding:16px;font:14px/1.5 "Instrument Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      h3:Masuk:
      p:Pakai email kerja kamu. Kami kirim token ke email itu, lalu tempel di sini.:
      form::
      input::display:block;width:100%;box-sizing:border-box;margin:6px 0;padding:8px;border:1px solid #8a8378;border-radius:8px;background:#ffffff;color:#1f1b16;font:14px/1.5 "Instrument Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      button:Kirim token:margin:4px 6px 4px 0;padding:8px 12px;border:1px solid #0f4c48;border-radius:8px;background:#0f4c48;color:#ffffff;font:500 14px/1.5 "Instrument Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;cursor:pointer;
      input::display:block;width:100%;box-sizing:border-box;margin:6px 0;padding:8px;border:1px solid #8a8378;border-radius:8px;background:#ffffff;color:#1f1b16;font:14px/1.5 "Instrument Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      button:Masuk:margin:4px 6px 4px 0;padding:8px 12px;border:1px solid #0f4c48;border-radius:8px;background:#0f4c48;color:#ffffff;font:500 14px/1.5 "Instrument Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;cursor:pointer;
      p::margin:8px 0 0;color:#6b6257;font:13px/1.5 "Instrument Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;"
    `);
    expect(a.panel.all().some((n) => n.tagName === "style" || n.tagName === "label")).toBe(false);
    expect(inputs(a.panel)[0]?.getAttribute("aria-label")).toBe("Email");
    expect(a.panel.all().find((n) => n.tagName === "h3")?.textContent).toBe("Masuk");
  });

  it("flag on: labelled fields, described by helper text, token step hidden until needed", async () => {
    const { panel } = await open({ loginV2: true });
    const [email, token] = inputs(panel);
    const labels = panel.all().filter((n) => n.tagName === "label");
    expect(labels.map((l) => [l.textContent, l.getAttribute("for")])).toEqual([
      ["Email kerja", email!.getAttribute("id")],
      ["Token dari email", token!.getAttribute("id")],
    ]);
    expect(email!.type).toBe("email");
    expect(email!.getAttribute("autocomplete")).toBe("email");
    expect(token!.getAttribute("autocomplete")).toBe("one-time-code");
    for (const f of [email!, token!]) {
      const help = panel.all().find((n) => n.getAttribute("id") === f.getAttribute("aria-describedby"));
      expect(help?.getAttribute("aria-live")).toBe("polite");
    }
    expect(token!.parent?.hidden).toBe(true);
    expect(panel.all().find((n) => n.tagName === "h2")?.textContent).toBe("Masuk");
    expect(panel.all().find((n) => n.tagName === "style")?.textContent).toContain(":focus-visible");
  });

  it("flag on: invalid email shows a field error and makes no request", async () => {
    const { panel, calls } = await open({ loginV2: true });
    const [email] = inputs(panel);
    email!.value = "nope";
    await fire(byText(panel, "Kirim token"), "click");
    expect(calls).toHaveLength(0);
    expect(email!.getAttribute("aria-invalid")).toBe("true");
    const help = panel.all().find((n) => n.getAttribute("id") === email!.getAttribute("aria-describedby"));
    expect(help?.textContent).toBe("Isi alamat email yang valid.");
    email!.value = "a@b.co";
    await fire(email!, "input");
    expect(help?.textContent).toBe("Token dikirim ke alamat ini.");
    expect(email!.getAttribute("aria-invalid")).toBeNull();
  });

  it("flag on: send calls /auth/request-link, reveals the token step, then verify signs in", async () => {
    const fetcher: typeof fetch = async (input) =>
      String(input).endsWith("/auth/verify") ? json({ session: "s" }) : json({});
    const { panel, calls, items } = await open({ loginV2: true }, fetcher);
    const [email, token] = inputs(panel);
    email!.value = " a@b.co ";
    await fire(byText(panel, "Kirim token"), "click");
    expect(calls).toEqual(["POST https://api.example/auth/request-link"]);
    expect(items.get("rkm-ticket-email")).toBe("a@b.co");
    expect(token!.parent?.hidden).toBe(false);
    expect(byText(panel, "Kirim ulang token")).toBeDefined();
    token!.value = "abc";
    await fire(formOf(panel), "submit");
    expect(calls[1]).toBe("POST https://api.example/auth/verify");
    expect(items.get("rkm-ticket-session")).toBe("s");
    expect(byText(panel, "Tiket saya")).toBeDefined();
  });

  it("flag on: server error is mapped to fixed text on the email field; works in enterprise", async () => {
    const { panel } = await open({ loginV2: true, theme: "enterprise" }, async () => json({ error: "rate_limited" }, 429));
    const [email] = inputs(panel);
    email!.value = "a@b.co";
    await fire(byText(panel, "Kirim token"), "click");
    const help = panel.all().find((n) => n.getAttribute("id") === email!.getAttribute("aria-describedby"));
    expect(help?.textContent).toBe("Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.");
    expect(shape(panel)).toContain("#0f766e");
    expect(shape(panel)).not.toContain("#0f4c48");
  });

  it("flag on: × survives the first show (and later views), is labelled, sized, themed; click closes and refocuses the launcher", async () => {
    const doc = new FakeDoc();
    vi.stubGlobal("document", doc);
    const { storage } = mkStore();
    createTicketWidget({ apiBase: "https://api.example", productId: "p1", fetch: async () => json({}), storage, loginV2: true, theme: "enterprise" });
    const root = childOf(doc.body, 0);
    const launcher = childOf(root, 0);
    const panel = childOf(root, 1);
    await fire(launcher, "click");
    const x = panel.children.find((n) => n.getAttribute("aria-label") === "Tutup");
    expect(x).toBeDefined();
    expect(x!.textContent).toBe("\u00d7");
    expect(x!.style.cssText).toContain("width:34px;height:34px");
    expect(root.all().find((n) => n.tagName === "style" && n.textContent.includes(".rkm-x:focus-visible"))).toBeDefined();
    const before = launcher.focused;
    await fire(x!, "click");
    expect(panel.hidden).toBe(true);
    expect(launcher.focused).toBe(before + 1);
  });

  it("request/verify bodies are identical on both flag paths", async () => {
    const fetcher: typeof fetch = async (input) =>
      String(input).endsWith("/auth/verify") ? json({ session: "s" }) : json({});
    for (const extra of [{}, { loginV2: true }]) {
      const { panel, bodies } = await open(extra, fetcher);
      const [email, token] = inputs(panel);
      email!.value = " a@b.co ";
      await fire(byText(panel, "Kirim token"), "click");
      token!.value = " abc ";
      await fire(formOf(panel), "submit");
      expect(bodies.slice(-2)).toEqual(['{"email":"a@b.co"}', '{"token":"abc","embed":true}']);
    }
  });

  it("flag on: after \"Sudah punya token?\" only Masuk is primary and send keeps its label until a token is sent", async () => {
    const { panel } = await open({ loginV2: true });
    const [email] = inputs(panel);
    const send = byText(panel, "Kirim token");
    const primary = send.style.cssText;
    await fire(byText(panel, "Sudah punya token?"), "click");
    expect(send.style.cssText).not.toBe(primary);
    expect(send.style.cssText).toContain("background:#ffffff");
    email!.value = "a@b.co";
    await fire(send, "click");
    expect(send.textContent).toBe("Kirim ulang token");
  });

  it("flag off: panel has no × after the first show and no extra style node (unchanged)", async () => {
    const { panel } = await open({});
    expect(panel.all().some((n) => n.getAttribute("aria-label") === "Tutup")).toBe(false);
    expect(panel.parent?.children).toHaveLength(2);
  });
});
