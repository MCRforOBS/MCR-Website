// Tries the site on this computer: node tests/serve.mjs, then open
// http://localhost:8788/account/. Everything is forgotten when it stops;
// emails are printed here instead of sent.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, normalize } from "node:path";
import { env, handle, mails } from "./site.mjs";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const root = new URL("../public", import.meta.url).pathname;
env.ASSETS.fetch = async (req) => {
  let path = normalize(new URL(req.url).pathname);
  if (path.endsWith("/")) path += "index.html";
  try {
    return new Response(await readFile(root + path), { headers: { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
};
const port = Number(process.env.PORT ?? 8788);
createServer(async (q, r) => {
  const chunks = [];
  for await (const c of q) chunks.push(c);
  const had = mails.length;
  const res = await handle(new Request(`http://localhost:${port}${q.url}`, {
    method: q.method, headers: q.headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
  }));
  for (const m of mails.slice(had)) console.log(`\nEmail to ${m.to[0]}: ${m.subject}\n${m.text}\n`);
  r.writeHead(res.status, Object.fromEntries(res.headers));
  r.end(Buffer.from(await res.arrayBuffer()));
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}/account/`));
