// MCR | Website: the newest MCR | Manager, for people who are signed in
// (owner, 2026-12-23). It reads the same public update feed Manager itself
// uses, so a new release shows up here by itself. MANAGER_CHANNEL picks the
// feed: "dev" on previews for now; the live site uses "standard".
import { reply } from "./account.js";

const RELEASES = "https://github.com/MCRforOBS/MCR-Releases/releases/download/";
const CHANNELS = ["dev", "beta", "standard", "lts"];
const FRESH_MS = 5 * 60 * 1000;
const SYSTEMS = { windows: "windows-x86_64", linux: "linux-x86_64" };

let kept = null; // { channel, at, found }

export async function managerDownload(env) {
  const channel = CHANNELS.includes(env.MANAGER_CHANNEL) ? env.MANAGER_CHANNEL : "standard";
  const mine = kept?.channel === channel ? kept : null;
  if (mine && Date.now() - mine.at < FRESH_MS) return reply(200, mine.found);
  try {
    const res = await fetch(`${RELEASES}channel-${channel}/latest.json`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error("no feed");
    const found = read(channel, await res.json());
    kept = { channel, at: Date.now(), found };
    return reply(200, found);
  } catch {
    // The last one we saw still downloads.
    if (mine) return reply(200, mine.found);
    return reply(503, { error: "We couldn't find the newest version just now. Try again in a minute." });
  }
}

function read(channel, feed) {
  const files = {};
  for (const [system, key] of Object.entries(SYSTEMS)) {
    const link = feed.platforms?.[key]?.url;
    // Only ever our own releases.
    if (typeof link === "string" && link.startsWith(`${RELEASES}manager-v`)) files[system] = link;
  }
  if (!files.windows || typeof feed.version !== "string") throw new Error("not a release");
  return { channel, version: feed.version, date: feed.pub_date ?? null, files };
}
