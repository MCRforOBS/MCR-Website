// MCR | Website: account email, sent through Resend (owner, 2026-12-20).
//
// The Resend key lives only in Cloudflare, as the secret RESEND_API_KEY.
// Without it nothing is sent and the pages say email isn't set up yet.
// Never log addresses, links or the key.

const FROM = "MCR | Master Control Room Suite <account@mcrsuite.app>";

/**
 * Sends one email. Returns true when Resend took it. `key` makes a retry
 * of the same email count once (Resend idempotency keys). Network errors,
 * 429 and 5xx are tried again twice, a moment apart; other refusals aren't.
 */
export async function sendEmail(env, { to, subject, text, html, key }) {
  if (!env.RESEND_API_KEY) return false;
  const headers = { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" };
  if (key) headers["Idempotency-Key"] = key;
  const body = JSON.stringify({ from: env.EMAIL_FROM || FROM, to: [to], subject, text, html });
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 400 * attempt));
    try {
      const res = await fetch("https://api.resend.com/emails", { method: "POST", headers, body });
      if (res.ok) return true;
      if (res.status !== 429 && res.status < 500) return false;
    } catch {
      // try again
    }
  }
  return false;
}

export function emailReady(env) {
  return !!env.RESEND_API_KEY;
}

/** The email that checks a new account's address. */
export function verifyEmail(name, link) {
  return message({
    subject: "Confirm your email for MCR",
    hello: name,
    lines: ["Thanks for making an MCR account. Confirm this is your email address so we can help you get back in if you ever lose your password."],
    button: "Confirm my email",
    link,
    after: "This link works for 2 days. If you didn't make an MCR account, ignore this email and nothing happens.",
  });
}

/** The email with a password-reset link. */
export function resetEmail(name, link) {
  return message({
    subject: "Reset your MCR password",
    hello: name,
    lines: ["Someone (hopefully you) asked to reset the password for your MCR account."],
    button: "Choose a new password",
    link,
    after: "This link works for 1 hour and only once. If you didn't ask, ignore this email: your password stays the same.",
  });
}

/** The email that invites someone to an organization. */
export function inviteEmail(from, org, roles, link) {
  return message({
    subject: `${from} invited you to ${org}`.replace(/[\r\n]+/g, " ").slice(0, 150),
    hello: "there",
    lines: [`${from} invited you to join ${org} on MCR | Master Control Room Suite.`, `Your roles there: ${roles}.`],
    button: "See the invitation",
    link,
    after: "This invitation works for 14 days and only for this email address. If you don't know who sent it, ignore this email and nothing happens.",
  });
}

function message({ subject, hello, lines, button, link, after }) {
  const first = hello.split(" ")[0];
  const text = [`Hi ${first},`, "", ...lines, "", `${button}: ${link}`, "", after, "", "MCR | Master Control Room Suite", "mcrsuite.app"].join("\n");
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#10151b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#10151b;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#161d25;border:1px solid #232d39;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif;color:#f0f4fa">
<tr><td style="padding:28px 28px 0;font:600 13px/1 Helvetica,Arial,sans-serif;letter-spacing:.12em;color:#9aa8b8;text-transform:uppercase"><span style="display:inline-block;width:18px;height:2px;background:#e01b2f;vertical-align:middle;margin-right:10px"></span>MCR | Master Control Room Suite</td></tr>
<tr><td style="padding:22px 28px 0;font-size:16px;line-height:1.55">
<p style="margin:0 0 14px">Hi ${esc(first)},</p>
${lines.map((l) => `<p style="margin:0 0 14px">${esc(l)}</p>`).join("")}
<p style="margin:22px 0"><a href="${esc(link)}" style="display:inline-block;background:#e01b2f;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px">${esc(button)}</a></p>
<p style="margin:0 0 14px;font-size:14px;color:#9aa8b8">${esc(after)}</p>
<p style="margin:0 0 24px;font-size:13px;color:#9aa8b8;word-break:break-all">If the button doesn't work, open this address: ${esc(link)}</p>
</td></tr></table>
<p style="font:12px Helvetica,Arial,sans-serif;color:#5b6b7f;margin:16px 0 0">mcrsuite.app</p>
</td></tr></table></body></html>`;
  return { subject, text, html };
}
