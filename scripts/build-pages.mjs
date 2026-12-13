import { cp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.cwd();
const output = resolve(root, "dist");

await rm(output, { recursive: true, force: true });
await mkdir(resolve(output, "backend"), { recursive: true });

const publicFiles = [
  "index.html",
  "manifest.webmanifest",
  "duck-app-icon.svg",
  "icon-transparent.png",
  "jumpscare.png",
  "pwa-register.js",
  "dq-mobile-layout.css",
  "dq-mobile-layout.js",
  "sw.js",
  "_headers"
];

for (const file of publicFiles) {
  await cp(resolve(root, file), resolve(output, file));
}

for (const file of ["client.js", "recovery-bridge.js"]) {
  await cp(resolve(root, "backend", file), resolve(output, "backend", file));
}

console.log("Prepared Cloudflare Pages static bundle in ./dist");
