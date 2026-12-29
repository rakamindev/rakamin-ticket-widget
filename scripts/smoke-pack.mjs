// Packs the package, installs the tarball into a throwaway project and imports it
// the way a consumer would. Run after `npm run build` (see `npm run smoke`).
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const tmp = mkdtempSync(join(tmpdir(), "widget-smoke-"));
try {
  const out = join(tmp, "pack");
  const app = join(tmp, "app");
  mkdirSync(out);
  mkdirSync(app);
  const [pack] = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", out, "--ignore-scripts"], process.cwd()));

  const allowed = /^(dist\/.+|package\.json|README\.md|CHANGELOG\.md|LICENSE.*)$/;
  const stray = pack.files.map((f) => f.path).filter((p) => !allowed.test(p) || /\.test\./.test(p));
  assert.deepEqual(stray, [], `tarball has files outside dist/ + metadata: ${stray}`);

  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "smoke", private: true, type: "module" }));
  run("npm", ["install", join(out, pack.filename), "--ignore-scripts", "--no-audit", "--no-fund"], app);

  const pkgDir = join(app, "node_modules", "@rakamin-eng", "widget");
  assert.ok(existsSync(join(pkgDir, "dist", "embed.d.ts")), "dist/embed.d.ts missing");
  writeFileSync(join(app, "check.mjs"), `
    const mod = await import("@rakamin-eng/widget/embed");
    if (typeof mod.createTicketWidget !== "function") throw new Error("createTicketWidget is not a function");
  `);
  run("node", ["check.mjs"], app);
  console.log(`smoke ok: ${pack.filename} (${pack.files.length} files)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
