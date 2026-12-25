// Serves the app to this PC only, for trying it out:  node serve.mjs [port]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const TYPES = { html: "text/html", css: "text/css", js: "text/javascript", json: "application/json", webmanifest: "application/manifest+json", png: "image/png" };
const FILES = new Set([
  "index.html", "app.css", "app.js", "core.js", "i18n.js", "invest.js", "recur.js", "store.js", "sw.js", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png",
  ...["cs", "da", "de", "el", "es", "fi", "fr", "hu", "it", "nl", "no", "pl", "pt", "ro", "sv", "tr", "uk"].map(c => `locales/${c}.json`),
]);
const port = Number(process.argv[2] ?? 8080);

createServer(async (req, res) => {
  const name = new URL(req.url, "http://localhost").pathname.slice(1) || "index.html";
  if (!FILES.has(name)) { res.writeHead(404).end(); return; } // only the app's own files
  try {
    const body = await readFile(new URL(name, import.meta.url));
    res.writeHead(200, { "Content-Type": TYPES[name.split(".").pop()] + "; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" }).end(body);
  } catch { res.writeHead(500).end(); }
}).listen(port, "127.0.0.1", () => console.log(`Open http://localhost:${port} (close this window to stop)`));
