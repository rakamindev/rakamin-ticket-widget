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
  appendChild(child: FakeEl) { child.parent = this; this.children.push(child); }
  append(...children: FakeEl[]) { for (const child of children) this.appendChild(child); }
  replaceChildren(...children: FakeEl[]) { this.children = []; this.append(...children); }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
  }
  addEventListener(name: string, listener: Listener) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  focus() {}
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
