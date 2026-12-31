import { describe, expect, it, vi } from "vitest";

import { createTicketWidget } from "./embed";

// AC-WIDGET-NPM-4 lives in the other repo (rakamindev/rakamin-ticket,
// docs/ac-tc/widget-npm-embed.md); no AC file exists in this package, so the tag
// is a cross-repo reference only. A tiny fake DOM tests the bundle without a
// browser; layout/pixel fidelity stays a manual staging check.

type Ev = { target: FakeEl; key?: string; shiftKey?: boolean; preventDefault?: () => void };
type Listener = (event: Ev) => void | Promise<void>;

class FakeEl {
  tagName: string;
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  listeners = new Map<string, Listener[]>();
  attrs = new Map<string, string>();
  style = { cssText: "" };
  textContent = "";
  className = "";
  innerHTML = "";
  hidden = false;
  type = "";
  placeholder = "";
  value = "";
  files: FileList | null = null;
  disabled = false;
  shadowRoot: FakeEl | null = null;
  static active: FakeEl | null = null;
  get activeElement() { return FakeEl.active; }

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
  focus() { FakeEl.active = this; this.focused++; }
  attachShadow() { this.shadowRoot = new FakeEl("#shadow"); return this.shadowRoot; }
  contains(n: FakeEl | null) { return !!n && this.all().includes(n); }
  querySelectorAll(sel: string) {
    const tags = sel.split(",").map((t) => t.replace(/\[.*\]/, ""));
    return this.all().filter((n) => n !== this && tags.includes(n.tagName));
  }
  all(): FakeEl[] { return [this, ...this.children.flatMap((c) => c.all())]; }
}

class FakeDoc {
  body = new FakeEl("body");
  get activeElement() { return FakeEl.active; }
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
  // uxFixes cards hold the title in a child <b>/<span>, so match the card by its title too.
  const found = el.all().find((n) => n.tagName === "button" && (n.textContent === text ||
    n.all().some((c) => c !== n && (c.tagName === "b" || c.tagName === "span") && c.textContent === text)));
  if (!found) throw new Error(`no button "${text}"`);
  return found;
}

async function fire(el: FakeEl, name: string, event: Partial<Ev> = {}) {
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

describe("uxFixes (T-16)", () => {
  const ok = async () => json([]);
  const mk = (uxFixes: boolean, fetcher: typeof fetch = ok, seed: Record<string, string> = {}, extra: Record<string, unknown> = {}) => {
    FakeEl.active = null;
    const doc = new FakeDoc();
    vi.stubGlobal("document", doc);
    const { items, storage } = mkStore(seed);
    const widget = createTicketWidget({ apiBase: "https://api.example", productId: "p1", fetch: fetcher, storage, uxFixes, ...extra });
    const root = childOf(doc.body, 0);
    const scope = root.shadowRoot ?? root;
    const launcher = scope.all().find((n) => n.tagName === "button")!;
    const panel = scope.all().find((n) => n.getAttribute("role") === "dialog")!;
    return { doc, items, widget, root, scope, launcher, panel };
  };
  const sheetCss = (scope: FakeEl) => scope.all().filter((n) => n.tagName === "style").map((n) => n.textContent).join("");
  const texts = (el: FakeEl) => el.all().map((n) => n.textContent).join(" ");
  const loggedIn = { "rkm-ticket-session": "s" };

  it("W-10 mounts in an open shadow root; off keeps light DOM", () => {
    const on = mk(true);
    expect(on.root.shadowRoot).not.toBeNull();
    expect(on.root.children).toHaveLength(0);
    expect(on.root.style.cssText).toContain("all:initial");
    expect(on.scope.all().some((n) => n.tagName === "style" && n.textContent.includes(":focus-visible"))).toBe(true);
    on.widget.destroy();
    expect(on.doc.body.children).toHaveLength(0);
    const off = mk(false);
    expect(off.root.shadowRoot).toBeNull();
    expect(off.root.children).toHaveLength(2);
    expect(off.scope.all().some((n) => n.tagName === "style")).toBe(false);
  });

  it("W-A2 traps Tab, closes on Escape, returns focus, focuses the heading first", async () => {
    const { panel, launcher, doc } = mk(true, ok, loggedIn);
    await fire(launcher, "click");
    expect(FakeEl.active?.tagName).toBe("h2");
    expect(doc.listeners.get("keydown") ?? []).toHaveLength(1); // Escape only, while open
    const items = panel.querySelectorAll("button,input,textarea,a[href]").filter((n) => !n.hidden); // back button is hidden on home
    const first = items[0]!, last = items[items.length - 1]!;
    let prevented = 0;
    const preventDefault = () => { prevented++; };
    last.focus();
    await fire(panel, "keydown", { key: "Tab", preventDefault });
    expect(FakeEl.active).toBe(first);
    await fire(panel, "keydown", { key: "Tab", shiftKey: true, preventDefault });
    expect(FakeEl.active).toBe(last);
    expect(prevented).toBe(2);
    await fire(panel, "keydown", { key: "Escape" }); // the panel itself ignores Escape
    expect(panel.hidden).toBe(false);
    for (const l of doc.listeners.get("keydown") ?? []) await l({ target: panel, key: "Escape" });
    expect(panel.hidden).toBe(true);
    expect(FakeEl.active).toBe(launcher);
    expect(doc.listeners.get("keydown") ?? []).toHaveLength(0); // removed on close
  });

  it("N2 Escape closes even when focus is on body; listener removed on destroy", async () => {
    const { panel, launcher, doc, widget } = mk(true, ok, loggedIn);
    await fire(launcher, "click");
    FakeEl.active = doc.body; // click on non-focusable panel text
    for (const l of doc.listeners.get("keydown") ?? []) await l({ target: doc.body, key: "Escape" });
    expect(panel.hidden).toBe(true);
    await fire(launcher, "click");
    expect(doc.listeners.get("keydown") ?? []).toHaveLength(1);
    widget.destroy();
    expect(doc.listeners.get("keydown") ?? []).toHaveLength(0);
  });

  it("W-A2 off: document-global Escape, close button focused", async () => {
    const { panel, launcher, doc } = mk(false, ok, loggedIn);
    await fire(launcher, "click");
    expect(FakeEl.active?.getAttribute("aria-label")).toBe("Tutup");
    for (const l of doc.listeners.get("keydown") ?? []) l({ target: panel, key: "Escape" });
    expect(panel.hidden).toBe(true);
  });

  it("W-A4 errors use a persistent role=alert node; status stays polite; busy shows loading text", async () => {
    let release = () => {};
    const slow: typeof fetch = async (_i, init) => {
      if (init?.method === "POST") await new Promise<void>((r) => { release = r; });
      return json({ id: "t1" }, 201);
    };
    const { panel, launcher } = mk(true, slow, loggedIn);
    await fire(launcher, "click");
    const alertNode = panel.all().find((n) => n.getAttribute("role") === "alert")!;
    const note = panel.all().find((n) => n.getAttribute("aria-live") === "polite")!;
    await fire(byText(panel, "Lapor masalah"), "click");
    expect(panel.all()).toContain(alertNode); // not removed on show()
    await fire(formOf(panel), "submit");
    expect(alertNode.textContent).toBe("Isi ringkasan masalah.");
    expect(alertNode.className).toBe("msg"); // error styling (drawer ink #8a3a27), not the muted note
    expect(note.className).toBe("msg ok");
    expect(note.textContent).toBe("");
    // N1: offending field is invalid, described by the alert, and focused
    const summaryField = panel.all().find((n) => n.tagName === "input")!;
    expect(summaryField.getAttribute("aria-invalid")).toBe("true");
    expect(summaryField.getAttribute("aria-describedby")).toBe(alertNode.id);
    expect(FakeEl.active).toBe(summaryField);
    await fire(summaryField, "input");
    expect(summaryField.getAttribute("aria-invalid")).toBeNull();
    expect(summaryField.getAttribute("aria-describedby")).toBeNull();
    const fields = panel.all().filter((n) => n.tagName === "input" || n.tagName === "textarea");
    fields[0]!.value = "x"; fields[1]!.value = "y";
    const sending = fire(formOf(panel), "submit");
    expect(byText(panel, "Memproses\u2026").disabled).toBe(true);
    release();
    await sending;
    expect(texts(panel)).toContain("Laporan diterima."); // uxFixes: drawer done view replaces the form
    expect(note.textContent).toBe("Tiket terkirim.");
    expect(alertNode.textContent).toBe("");
  });

  it("W-A4 off: no alert node, no loading text", async () => {
    const { panel, launcher } = mk(false, ok, loggedIn);
    await fire(launcher, "click");
    await fire(byText(panel, "Lapor masalah"), "click");
    await fire(formOf(panel), "submit");
    expect(panel.all().some((n) => n.getAttribute("role") === "alert")).toBe(false);
    expect(texts(panel)).toContain("Isi ringkasan masalah.");
  });

  it("W-A6/W-A7 16 px inputs and 44 px targets; off keeps 14 px and 34 px", async () => {
    const css = (ux: boolean) => {
      const { root, scope } = mk(ux);
      return scope.all().concat(root).map((n) => n.style.cssText + n.textContent).join("\n");
    };
    const on = css(true);
    expect(on).toContain("min-height:44px"); // launcher, buttons, fields
    expect(on).toContain("width:44px;height:44px"); // 32 px close/back keep a 44 px hit area
    const off = css(false);
    expect(off).not.toContain("44px");
    expect(off).toContain("width:34px;height:34px");
    for (const ux of [true, false]) {
      const { panel, launcher, scope } = mk(ux);
      await fire(launcher, "click");
      const email = panel.all().find((n) => n.tagName === "input")!;
      if (ux) expect(sheetCss(scope)).toContain("font:400 16px/1.5");
      else expect(email.style.cssText).toContain("font:14px");
    }
  });

  it("W-A9 aria-labelledby points at the view heading; off keeps the static label", async () => {
    const on = mk(true);
    await fire(on.launcher, "click");
    const id = on.panel.getAttribute("aria-labelledby");
    expect(id).toBeTruthy();
    expect(on.panel.getAttribute("aria-label")).toBeNull();
    // N3: accessible name = hidden brand + heading, so "Rakamin Ticket" is kept
    const [brandId, titleId] = id!.split(" ");
    expect(on.panel.all().find((n) => n.id === brandId)?.textContent).toBe("Rakamin Ticket");
    expect(on.panel.all().find((n) => n.tagName === "h2")?.id).toBe(titleId);
    expect(on.panel.all().some((n) => n.tagName === "h3")).toBe(false);
    expect(sheetCss(on.scope)).toContain("font-weight:600;font-size:17px;");
    const off = mk(false);
    expect(off.panel.getAttribute("aria-label")).toBe("Rakamin Ticket");
    expect(off.panel.getAttribute("aria-labelledby")).toBeNull();
    await fire(off.launcher, "click");
    expect(off.panel.all().some((n) => n.tagName === "h3")).toBe(true);
    expect(off.panel.all().some((n) => n.id === "rkm-ticket-brand")).toBe(false);
  });

  it("N4/m2 required fields are marked; file input is a 44 px target; off has none of it", async () => {
    for (const ux of [true, false]) {
      const { panel, launcher, scope } = mk(ux, ok, loggedIn);
      await fire(launcher, "click");
      await fire(byText(panel, "Lapor masalah"), "click");
      const fields = panel.all().filter((n) => n.tagName === "input" || n.tagName === "textarea");
      for (const f of fields.filter((n) => n.type !== "file")) {
        expect(f.getAttribute("aria-required")).toBe(ux ? "true" : null);
        expect(f.placeholder.endsWith(" *")).toBe(ux);
        expect(f.getAttribute("aria-label")!.endsWith("*")).toBe(false);
      }
      expect(texts(panel).includes("* wajib diisi")).toBe(ux);
      if (ux) expect(sheetCss(scope)).toContain("input,textarea{display:block;width:100%;min-height:44px");
    }
  });

  it("issue 8a: specific texts for three server codes only with uxFixes", async () => {
    const cases: [string, number, string][] = [
      ["email_not_registered", 404, "belum terdaftar"],
      ["origin_not_allowed", 403, "belum diizinkan"],
      ["service_unavailable", 503, "tidak tersedia"],
    ];
    for (const [error, status, text] of cases) {
      for (const ux of [true, false]) {
        const { panel, launcher } = mk(ux, async () => json({ error }, status));
        await fire(launcher, "click");
        panel.all().find((n) => n.tagName === "input")!.value = "a@b.co";
        await fire(byText(panel, "Kirim token"), "click");
        const out = texts(panel);
        if (ux) expect(out).toContain(text);
        else { expect(out).toContain("Terjadi kesalahan. Coba lagi."); expect(out).not.toContain(text); }
      }
    }
  });

  it("issue 8b: empty desiredOutcome is blocked client-side only with uxFixes", async () => {
    for (const ux of [true, false]) {
      let posts = 0;
      const { panel, launcher } = mk(ux, async (_i, init) => {
        if (init?.method === "POST") { posts++; return json({ id: "t1" }, 201); }
        return json([]);
      }, loggedIn);
      await fire(launcher, "click");
      await fire(byText(panel, "Lapor masalah"), "click");
      panel.all().find((n) => n.tagName === "input")!.value = "ringkas";
      await fire(formOf(panel), "submit");
      expect(posts).toBe(ux ? 0 : 1);
      if (ux) expect(texts(panel)).toContain("Isi hasil yang diharapkan.");
    }
  });

  it("issue 8c: legacy localStorage keys removed on init only with uxFixes", () => {
    for (const ux of [true, false]) {
      const legacy = mkStore({ "rkm-ticket-session": "old", "rkm-ticket-email": "a@b.co" });
      vi.stubGlobal("localStorage", legacy.storage);
      mk(ux);
      expect(legacy.items.size).toBe(ux ? 0 : 2);
    }
    vi.unstubAllGlobals();
    // A throwing localStorage must not break init.
    vi.stubGlobal("localStorage", { removeItem: () => { throw new Error("x"); } });
    expect(() => mk(true)).not.toThrow();
    vi.unstubAllGlobals();
  });

  describe("uxFixes drawer layout (T-16)", () => {
    const api: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/help/articles")) return json({ articles: [{ title: "Reset password", body: "Buka menu lupa password.\n1. Klik lupa\n2. Cek email" }] });
      if (url.endsWith("/tickets") && init?.method === "POST") return json({ id: "abcdef123456" }, 201);
      if (url.endsWith("/tickets")) return json([{ id: "1234567890", summary: "Tidak bisa login", state: "accepted" }]);
      return json([]);
    };
    const open = async (seed: Record<string, string> = loggedIn) => {
      const m = mk(true, api, seed);
      await fire(m.launcher, "click");
      return m;
    };
    const overlayOf = (m: ReturnType<typeof mk>) => m.panel.parent!;

    it("full-height right sheet min(440px,100%) with backdrop; 780 px reading mode is in the stylesheet", async () => {
      const m = mk(true, api, loggedIn);
      const css = sheetCss(m.scope);
      expect(overlayOf(m).className).toBe("overlay");
      expect(overlayOf(m).hidden).toBe(true);
      expect(css).toContain(".overlay{position:fixed;inset:0;");
      expect(css).toContain("justify-content:flex-end;background:rgba(0, 0, 0, 0.38)");
      expect(css).toContain(".sheet{position:relative;width:min(440px,100%);height:100%;background:#f7f4ee");
      expect(css).toContain("border-radius:12px 0 0 12px");
      expect(css).toContain(".sheet.reading{width:min(780px,100%)}");
      expect(css).toContain("@media(max-width:520px){.sheet,.sheet.reading{width:100%}}");
      await fire(m.launcher, "click");
      expect(overlayOf(m).hidden).toBe(false);
      await fire(overlayOf(m), "click", { target: overlayOf(m) } as never); // backdrop click closes
      expect(overlayOf(m).hidden).toBe(true);
      expect(m.panel.hidden).toBe(true);
    });

    it("measured drawer tokens: header, fields, buttons, entries, ticket cards", async () => {
      const css = sheetCss((await open()).scope);
      for (const rule of [
        ".head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #e5dfd4;background:#f7f4ee}",
        ".head h2{margin:0;font-family:'Nunito Sans', 'Nunito-Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;font-weight:600;font-size:17px;",
        "padding:10px 12px;border:1px solid #8a8378;border-radius:8px",
        "padding:11px 14px;border:0;border-radius:8px;background:#0f4c48;color:#ffffff;font:500 14px/1.2",
        ".home-hi{margin:0 0 6px;font-family:'Nunito Sans', 'Nunito-Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;font-weight:600;font-size:22px;",
        "gap:11px;width:100%;padding:12px;border:1px solid #e5dfd4;border-radius:12px",
        ".entry-ic,.h-icon{display:grid;place-items:center;flex:0 0 auto;width:34px;height:34px;border-radius:8px;background:#e5f1ef",
        ".ticket{padding:20px;margin-bottom:8px;border:1px solid #e5dfd4;border-radius:12px",
        ".b-accepted{background:#e7eef7;color:#3f6b9e}",
        "color:#8a3a27;white-space:pre-wrap",
        "outline:2px solid #0f4c48;outline-offset:2px",
      ]) expect(css).toContain(rule);
    });

    it("home: drawer greeting, search, primary CTA and entry cards with the 44 px floor kept", async () => {
      const { panel, scope } = await open({ ...loggedIn, "rkm-ticket-email": "qa@example.test" });
      const out = texts(panel);
      for (const s of ["Bantuan", "Ada yang bisa kami bantu?", "Cari bantuan", "Tiket saya", "Masuk sebagai", "qa@example.test"]) expect(out).toContain(s);
      expect(byText(panel, "Lapor masalah").className).toBe("primary home-cta");
      expect(panel.all().find((n) => n.className === "entry")).toBeDefined();
      expect(sheetCss(scope)).toContain(".primary::after,.secondary::after,.link::after,.back::after,.who-out::after{content:'';position:absolute;top:50%;left:50%;width:max(100%,44px);height:max(100%,44px)");
    });

    it("help list -> article switches to the 780 px reading sheet and back", async () => {
      const { panel } = await open();
      await fire(byText(panel, "Cari bantuan"), "click");
      await new Promise((r) => setTimeout(r));
      expect(panel.className).toBe("sheet");
      await fire(byText(panel, "Reset password"), "click");
      expect(panel.className).toBe("sheet reading");
      expect(texts(panel)).toContain("Klik lupa");
      expect(panel.all().filter((n) => n.tagName === "li")).toHaveLength(2);
      await fire(byText(panel, "Semua bantuan"), "click");
      await new Promise((r) => setTimeout(r));
      expect(panel.className).toBe("sheet");
    });

    it("report form is centred with labels; success shows the drawer done view with the ticket number", async () => {
      const { panel } = await open();
      await fire(byText(panel, "Lapor masalah"), "click");
      expect(panel.all().filter((n) => n.tagName === "label").map((n) => n.textContent)).toContain("Ringkasan masalah *");
      const [summary, outcome] = panel.all().filter((n) => n.tagName === "input" || n.tagName === "textarea");
      summary!.value = "Tidak bisa login";
      outcome!.value = "Bisa login";
      await fire(formOf(panel), "submit");
      const out = texts(panel);
      expect(out).toContain("Laporan diterima.");
      expect(out).toContain("#abcdef12");
      expect(panel.all().find((n) => n.getAttribute("aria-live") === "polite")?.textContent).toBe("Tiket terkirim.");
    });

    it("ticket list renders drawer cards with state badges; flag off keeps the plain list", async () => {
      const { panel } = await open();
      await fire(byText(panel, "Tiket saya"), "click");
      await new Promise((r) => setTimeout(r));
      expect(panel.all().find((n) => n.className === "ticket")).toBeDefined();
      expect(panel.all().find((n) => n.className === "badge b-accepted")?.textContent).toBe("Diproses");
      expect(texts(panel)).toContain("#12345678");
      const off = mk(false, api, loggedIn);
      await fire(off.launcher, "click");
      await fire(byText(off.panel, "Tiket saya"), "click");
      expect(off.panel.all().some((n) => n.className === "ticket")).toBe(false);
      expect(off.panel.className).toBe("");
      expect(off.scope.all().some((n) => n.tagName === "style")).toBe(false);
    });

    it("round 2: no invented meta, neutral list label, no duplicate home note", async () => {
      const { panel } = await open();
      expect(texts(panel)).not.toContain("Laporan dan balasan tim tersimpan");
      await fire(byText(panel, "Cari bantuan"), "click");
      await new Promise((r) => setTimeout(r));
      expect(texts(panel)).not.toContain("menit baca");
      expect(panel.all().find((n) => n.className === "h-label")?.textContent).toBe("Artikel");
      expect(texts(panel)).not.toContain("populer");
      const q = panel.all().find((n) => n.tagName === "input")!;
      q.value = "reset";
      await fire(formOf(panel), "submit");
      await new Promise((r) => setTimeout(r));
      expect(panel.all().find((n) => n.className === "h-label")?.textContent).toBe("Hasil pencarian");
      await fire(byText(panel, "Reset password"), "click");
      expect(texts(panel)).not.toContain("menit baca");
    });

    it("round 2: invalid field keeps the error border while focused; user-action chips are distinct; file control is styled", async () => {
      const css = sheetCss((await open()).scope);
      const focusedInvalid = css.indexOf("input[aria-invalid=true]:focus-visible");
      expect(focusedInvalid).toBeGreaterThan(css.indexOf("input:focus-visible,textarea:focus-visible{border-color:transparent}")); // later rule wins
      expect(css).toContain("border-color:#8a3a27;outline-color:#8a3a27");
      expect(css).toContain(".b-needs_info{background:#e5f1ef;color:#0f4c48}.b-completed{background:#0f4c48;color:#ffffff}");
      const pairs = [...css.matchAll(/\.b-(\w+)\{background:(#\w+);color:(#\w+)\}/g)].map((m) => `${m[2]}/${m[3]}`);
      expect(new Set(pairs).size).toBeGreaterThanOrEqual(5); // new, accepted-group, closed, rejected-group, needs_info, completed
      expect(pairs.filter((p) => p === "#f7eedc/#5e4218")).toHaveLength(1); // needs_info no longer shares "new"
      expect(css).toContain("input[type=file]::file-selector-button{min-height:calc(44px - 2px)");
    });

    it("round 2: enterprise theme gets hover, paper and error ink from the theme, not the classic palette", async () => {
      const m = mk(true, api, loggedIn, { theme: "enterprise" });
      const css = sheetCss(m.scope);
      expect(css).toContain("#115e59"); // accentDark
      expect(css).toContain("#f8fafc"); // paper
      for (const classic of ["#0a3a37", "#b7d8d3", "#f7f4ee", "#efe9df"]) expect(css).not.toContain(classic);
    });
  });

  describe("navV1 (T-31)", () => {
    const api: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/help/articles")) return json({ articles: [{ title: "Reset password", body: "Buka menu." }] });
      if (url.endsWith("/tickets")) return json([{ id: "1234567890", summary: "Tidak bisa login", state: "accepted" }]);
      return json([]);
    };
    const open = async (navV1: boolean, ux = true) => {
      const m = mk(ux, api, loggedIn, { navV1 });
      await fire(m.launcher, "click");
      return m;
    };
    const tick = () => new Promise((r) => setTimeout(r));
    const backBtn = (p: FakeEl) => p.all().find((n) => n.className === "back-btn")!;
    const title = (p: FakeEl) => p.all().find((n) => n.tagName === "h2")!.textContent;
    const body = (p: FakeEl) => p.all().find((n) => n.className === "body") as FakeEl & { scrollTop: number };

    it("T-31 on: Artikel replaces Cari bantuan everywhere; no assistant entry", async () => {
      const { panel } = await open(true);
      expect(texts(panel)).not.toContain("Cari bantuan");
      expect(texts(panel)).not.toContain("Tanya asisten");
      await fire(byText(panel, "Artikel"), "click");
      await tick();
      expect(title(panel)).toBe("Artikel");
      expect(panel.all().find((n) => n.tagName === "input" && n.type === "search" && n.placeholder === "Cari artikel…")).toBeDefined();
      await fire(byText(panel, "Reset password"), "click");
      expect(title(panel)).toBe("Artikel");
      // server parity: no in-body back, no invented meta, no "populer" label
      for (const gone of ["Semua artikel", "Semua bantuan", "menit baca", "populer", "Populer"]) expect(texts(panel)).not.toContain(gone);
      expect(backBtn(panel).hidden).toBe(false);
    });

    it("T-31 on: Artikel home card uses the document icon; off keeps the book icon", async () => {
      const iconOf = (p: FakeEl) => byText(p, "Artikel").all().find((n) => n.innerHTML.includes("<svg"))!.innerHTML;
      const on = await open(true);
      expect(iconOf(on.panel)).toContain("M14 3v5h5");
      const off = await open(false);
      const offIcon = byText(off.panel, "Cari bantuan").all().find((n) => n.innerHTML.includes("<svg"))!.innerHTML;
      expect(offIcon).not.toContain("M14 3v5h5");
      expect(offIcon).toContain("M4 5.5A2.5");
    });

    it("T-31 on: Back walks the history (article -> Artikel with query + scroll -> home); Tiket saya -> home", async () => {
      const { panel } = await open(true);
      await fire(byText(panel, "Artikel"), "click");
      await tick();
      panel.all().find((n) => n.tagName === "input")!.value = "reset";
      await fire(formOf(panel), "submit");
      await tick();
      body(panel).scrollTop = 120;
      await fire(byText(panel, "Reset password"), "click");
      body(panel).scrollTop = 0;
      await fire(backBtn(panel), "click");
      await tick();
      expect(title(panel)).toBe("Artikel");
      expect(panel.all().find((n) => n.tagName === "input")!.value).toBe("reset");
      expect(panel.all().find((n) => n.className === "h-label")?.textContent).toBe("Hasil pencarian");
      expect(body(panel).scrollTop).toBe(120);
      await fire(backBtn(panel), "click"); // first view after home -> home
      await tick();
      expect(title(panel)).toBe("Bantuan");
      await fire(byText(panel, "Tiket saya"), "click");
      await tick();
      expect(title(panel)).toBe("Tiket saya");
      await fire(backBtn(panel), "click");
      await tick();
      expect(title(panel)).toBe("Bantuan");
    });

    it("T-31 on: a slow search resolving after Back to home does not re-enter the list in the history", async () => {
      let release!: () => void;
      const gate = new Promise<void>((r) => { release = r; });
      const slow: typeof fetch = async (input) => {
        if (String(input).includes("search=")) { await gate; return json({ articles: [{ title: "Hasil cari", body: "x" }] }); }
        return api(input);
      };
      const { panel, launcher } = mk(true, slow, loggedIn, { navV1: true });
      await fire(launcher, "click");
      await fire(byText(panel, "Artikel"), "click");
      await tick();
      panel.all().find((n) => n.tagName === "input")!.value = "reset";
      void fire(formOf(panel), "submit"); // search starts, stays pending
      await tick();
      await fire(backBtn(panel), "click"); // leave the list before it resolves
      await tick();
      expect(title(panel)).toBe("Bantuan");
      release();
      await tick();
      await fire(byText(panel, "Tiket saya"), "click"); // would push the stale list if current was clobbered
      await tick();
      await fire(backBtn(panel), "click");
      await tick();
      expect(title(panel)).toBe("Bantuan");
    });

    it("T-31 on: Back from Laporan terkirim goes home and clears the history", async () => {
      const post: typeof fetch = async (input, init) => (init?.method === "POST" ? json({ id: "t1234567890" }, 201) : api(input));
      const { panel, launcher } = mk(true, post, loggedIn, { navV1: true });
      await fire(launcher, "click");
      await fire(byText(panel, "Artikel"), "click");
      await tick();
      await fire(byText(panel, "Lapor masalah"), "click"); // help -> report
      const fields = panel.all().filter((n) => n.tagName === "input" || n.tagName === "textarea");
      fields[0]!.value = "x"; fields[1]!.value = "y";
      await fire(formOf(panel), "submit");
      await tick();
      expect(texts(panel)).toContain("Laporan diterima.");
      await fire(backBtn(panel), "click");
      await tick();
      expect(title(panel)).toBe("Bantuan");
    });

    it("T-31 on: done -> Lapor masalah lain -> report -> Back = home (done is never on the stack)", async () => {
      const post: typeof fetch = async (input, init) => (init?.method === "POST" ? json({ id: "t1234567890" }, 201) : api(input));
      const { panel, launcher } = mk(true, post, loggedIn, { navV1: true });
      await fire(launcher, "click");
      await fire(byText(panel, "Artikel"), "click");
      await tick();
      await fire(byText(panel, "Lapor masalah"), "click");
      const fields = panel.all().filter((n) => n.tagName === "input" || n.tagName === "textarea");
      fields[0]!.value = "x"; fields[1]!.value = "y";
      await fire(formOf(panel), "submit");
      await tick();
      await fire(byText(panel, "Lapor masalah lain"), "click");
      expect(texts(panel)).not.toContain("Laporan diterima.");
      await fire(backBtn(panel), "click");
      await tick();
      expect(title(panel)).toBe("Bantuan");
    });

    it("T-31 on: a 401 shows login, which has no Back and is never in the history", async () => {
      const f: typeof fetch = async (input, init) => (init?.method === "POST" ? json({}, 401) : api(input));
      const { panel, launcher } = mk(true, f, loggedIn, { navV1: true });
      await fire(launcher, "click");
      await fire(byText(panel, "Artikel"), "click");
      await tick();
      await fire(byText(panel, "Lapor masalah"), "click");
      const fields = panel.all().filter((n) => n.tagName === "input" || n.tagName === "textarea");
      fields[0]!.value = "x"; fields[1]!.value = "y";
      await fire(formOf(panel), "submit");
      await tick();
      expect(texts(panel)).toContain("Masuk dengan email");
      expect(backBtn(panel).hidden).toBe(true);
    });

    it("T-31 on: Escape still closes the widget", async () => {
      const { panel, doc } = await open(true);
      await fire(byText(panel, "Artikel"), "click");
      await tick();
      for (const l of doc.listeners.get("keydown") ?? []) l({ target: panel, key: "Escape" });
      expect(panel.hidden).toBe(true);
    });

    it("T-31 off: old texts and old back behaviour (back goes home)", async () => {
      const { panel } = await open(false);
      expect(texts(panel)).toContain("Cari bantuan");
      expect(backBtn(panel).getAttribute("aria-label")).toBe("Kembali ke Bantuan");
      await fire(byText(panel, "Cari bantuan"), "click");
      await tick();
      expect(title(panel)).toBe("Cari bantuan");
      await fire(byText(panel, "Reset password"), "click");
      expect(texts(panel)).toContain("Semua bantuan");
      await fire(backBtn(panel), "click");
      await tick();
      expect(title(panel)).toBe("Bantuan"); // old: straight home, no Artikel list in between
    });

    it("T-31 navV1 without uxFixes: labels only", async () => {
      const { panel } = await open(true, false);
      await fire(byText(panel, "Bantuan"), "click");
      await tick();
      expect(panel.all().some((n) => n.tagName === "input" && n.placeholder === "Cari artikel")).toBe(true);
    });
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
  it("uxFixes on + loginV2 on: the drawer sign-in wins, no loginV2 styles, no crash, sending still works", async () => {
    const doc = new FakeDoc();
    vi.stubGlobal("document", doc);
    const { storage } = mkStore();
    const calls: string[] = [];
    const spy: typeof fetch = async (input) => { calls.push(String(input)); return json({}); };
    createTicketWidget({ apiBase: "https://api.example", productId: "p1", fetch: spy, storage, uxFixes: true, loginV2: true });
    const scope = childOf(doc.body, 0).shadowRoot!;
    await fire(scope.all().find((n) => n.tagName === "button")!, "click");
    const panel = scope.all().find((n) => n.getAttribute("role") === "dialog")!;
    expect(panel.all().some((n) => n.className === "rkm-l" || n.className === "rkm-x")).toBe(false);
    expect(scope.all().filter((n) => n.tagName === "style").every((n) => !n.textContent.includes(".rkm-x"))).toBe(true);
    expect(panel.all().find((n) => n.tagName === "h2")?.textContent).toBe("Masuk");
    expect(panel.all().some((n) => n.className === "auth-title")).toBe(true);
    panel.all().find((n) => n.tagName === "input")!.value = "a@b.co";
    await fire(byText(panel, "Kirim token"), "click");
    expect(calls).toEqual(["https://api.example/auth/request-link"]);
    expect(panel.all().find((n) => n.getAttribute("aria-live") === "polite")?.textContent).toContain("Token dikirim");
  });
});

