import { execSync } from "node:child_process";
import { describe, expect, it } from "vitest";

// The published ESM must resolve its own imports under plain Node (finding 4).
describe("built bundle", () => {
  it("imports dist/embed.js after npm run build", async () => {
    execSync("npm run build", { stdio: "ignore" });
    const mod = await import(/* @vite-ignore */ new URL("../dist/embed.js", import.meta.url).href);
    expect(typeof mod.createTicketWidget).toBe("function");
  }, 60_000);
});
