// The Worker in Node, with SQLite standing in for D1, for tests and for
// trying the pages (node tests/serve.mjs). Emails are kept, never sent.
import { DatabaseSync } from "node:sqlite";
import worker from "../src/worker.js";

function d1() {
  const db = new DatabaseSync(":memory:");
  const statement = (sql, args = []) => {
    // D1 takes ?1, ?2…; SQLite reads the same as named parameters.
    const go = (how) => {
      const s = db.prepare(sql);
      const used = [...new Set([...sql.matchAll(/\?(\d+)/g)].map((m) => Number(m[1])))];
      const top = used.length ? Math.max(...used) : 0;
      if (args.length !== top) throw new Error(`${args.length} values for ${top} places: ${sql}`);
      return s[how](...args);
    };
    return {
      bind: (...a) => statement(sql, a),
      first: async () => go("get") ?? null,
      all: async () => ({ results: go("all") }),
      run: async () => ({ meta: { changes: Number(go("run").changes) } }),
      _any: () => (/^\s*SELECT/i.test(sql) ? { results: go("all") } : { meta: { changes: Number(go("run").changes) } }),
    };
  };
  return {
    prepare: (sql) => statement(sql),
    batch: async (list) => {
      db.exec("BEGIN");
      try {
        const out = list.map((s) => s._any());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

export const mails = [];
const realFetch = globalThis.fetch;
export const feed = { down: false, body: null };
globalThis.fetch = async (to, init) => {
  if (feed.body && String(to).endsWith("/latest.json")) return new Response(JSON.stringify(feed.body), { status: feed.down ? 500 : 200 });
  if (String(to) !== "https://api.resend.com/emails") return realFetch(to, init);
  mails.push(JSON.parse(init.body));
  return new Response("{}");
};
/** The token in the newest email to someone. */
export const tokenFor = (email, kind) =>
  mails.filter((m) => m.to[0] === email).map((m) => m.text.match(new RegExp(`\\?${kind}=([\\w-]+)`))?.[1]).filter(Boolean).at(-1);

export const env = { ACCOUNTS: "on", MANAGER_CHANNEL: "dev", SIGNUP: "open", ACCOUNTS_DB: d1(), RESEND_API_KEY: "test", ASSETS: { fetch: async () => new Response("page") } };
export const handle = (request) => worker.fetch(request, env);
