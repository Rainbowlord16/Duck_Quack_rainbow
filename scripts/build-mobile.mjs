import { cp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.cwd();
const output = resolve(root, "www");

await rm(output, { recursive: true, force: true });
await mkdir(resolve(output, "backend"), { recursive: true });

const rootFiles = [
  "index.html",
  "manifest.webmanifest",
  "duck-app-icon.svg",
  "pwa-register.js",
  "dq-mobile-layout.css",
  "dq-mobile-layout.js",
  "sw.js"
];

for (const file of rootFiles) {
  await cp(resolve(root, file), resolve(output, file));
}

for (const file of ["client.js", "recovery-bridge.js"]) {
  await cp(resolve(root, "backend", file), resolve(output, "backend", file));
}

console.log("Prepared Capacitor web bundle in ./www");
