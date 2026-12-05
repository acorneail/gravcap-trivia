// Test-only module hooks: lets node import src/room.js (a Cloudflare Durable Object) by stubbing "cloudflare:workers" and JSON imports.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
export async function resolve(spec, ctx, next) { if (spec === "cloudflare:workers") return { url: "stub:cf", shortCircuit: true }; return next(spec, ctx); }
export async function load(url, ctx, next) {
  if (url === "stub:cf") return { format: "module", source: "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }", shortCircuit: true };
  if (url.endsWith(".json")) return { format: "module", source: `export default ${readFileSync(fileURLToPath(url), "utf8")};`, shortCircuit: true };
  return next(url, ctx);
}
