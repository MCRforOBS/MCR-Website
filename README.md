# MCR | Website

The website for MCR | Master Control Room Suite, served at mcrsuite.app by
Cloudflare Workers straight from this repository: the files in `public/`, no build step.

## What's where
- `public/index.html` and `public/style.css`: the page.
- `public/apps.js`: every app's tile and details window (words, what it
  needs, what it works with). `public/site.js` draws them.
- `public/img/apps/`: app icons, the same ones Manager uses.

## Beta sign-up
`/beta/` collects beta sign-ups (name and email required, the rest
optional) into a D1 database in the owner's Cloudflare account: `mcr-beta`
for the live site, `mcr-beta-preview` for previews. On the live site it is
switched off (`"BETA_SIGNUP": "off"` in `wrangler.jsonc`) and answers "not
found"; previews have it on. To open it, change that to `"on"`. Sign-ups
can be read in Cloudflare: Storage & databases, D1, the database, table
`signups`.

## Online accounts
`/account/` is the optional online account for studio Owners,
Administrators and the people they invite (MCR-Manager `docs/LICENSING.md` §10a): create an account,
sign in and out, change details and password, download "my data", and
delete the account (everything goes at once). No marketing email; product
updates only if ticked. Passwords are kept only as salted PBKDF2 hashes,
sign-ins as a hash of a random cookie token (HttpOnly, SameSite=Strict, 30
days); five wrong passwords make that email wait 15 minutes. The code is
`src/account.js`.

Accounts live in their own D1 databases, bound as `ACCOUNTS_DB`:
`mcr-accounts` (live) and `mcr-accounts-preview` (previews), both in
Eastern North America. Accounts can be read in Cloudflare: Storage &
databases, D1, the database, table `accounts`. Like the beta
sign-up it has a switch, `"ACCOUNTS"`, on everywhere now. `"SIGNUP"` says who may make one: `"open"` (previews) is
anyone; otherwise (live, owner 2026-12-23) it takes an emailed invitation to
an organization, or the invite code kept as the Cloudflare secret
`SIGNUP_CODE` (10 characters or more; without it only invitations work).
Ten wrong codes an hour per address, then it waits. Open it to everyone only
once the privacy policy and terms are up.

Linked studios (`src/studio.js`): MCR | Manager on a studio's Primary
Core asks `/api/core/start` for a short code, the Owner approves it on
`/account/?code=…`, and Manager collects the answer (same `ACCOUNTS`
switch). Only the Core ID, the studio's name and a link secret Manager
made are kept. If the Owner password is lost, recovery comes back as a
15-minute grant signed with that secret, or as a 7-day reset file for
studios that stay offline; Manager checks both. Either side can unlink.

Organizations (`src/org.js`, page side `public/account/orgs.js`): an Owner
or Administrator makes one, invites people by email (14 days to accept;
never students) and sets their roles, which stay the same on every computer
until changed. MCR | Manager signs people in with a code approved on
`/account/?computer=…` (`/api/computer/start` and `poll`), then checks back
(`check`) for role changes and people taken out. An Owner's or
Administrator's new computer joins at once; anyone else's waits for Allow.
Kept: organization, members and roles, invitations, computer names and when
each last checked in. Nothing about shows.
Signing in on a computer also signs the person in to their organization's
studios: `/api/computer/studio` answers with a proof for one studio computer
and one connection, which that studio's Core checks without asking the site.

Getting Manager (`src/download.js`): signed-in people see a link to the
newest MCR | Manager, read from the same public update feed Manager uses
(`MCR-Releases`, `channel-<name>/latest.json`), so new builds show up by
themselves. `"MANAGER_CHANNEL"` picks the feed: `dev`
everywhere for now (owner, 2026-12-23); the live site moves to `standard`
once that channel holds a version with online sign-in.

The home and help pages show **Sign in** and **Create account** in the header
(`public/account-links.js`) only where `ACCOUNTS` is on.

Tests: `node --test` (Node 22 or newer; SQLite stands in for D1). To try the
pages, `node tests/serve.mjs`: emails are printed there, never sent.

Email goes through Resend (`src/email.js`) from `account@mcrsuite.app`:
a link to confirm the address after sign-up (works 2 days) and a link to
reset a password (1 hour, once). Links are single-use and kept only as
hashes; at most 3 of each kind an hour per account. "Forgot password"
answers the same whether or not the account exists. The Resend key is the
Cloudflare secret `RESEND_API_KEY` (Worker, Settings, Variables and
Secrets), never in this repository; without it the pages say email isn't
set up yet. Previews have their own list there ("Previews Base"), so the
key is saved in both, named exactly `RESEND_API_KEY`. Previews Base is
copied only when a preview is first made: a preview that already exists
(such as `dev`'s) never picks up a later change there, so add the key to
that preview itself (pick it in the dashboard's Production menu).

Not yet: changing the email address, Google / Microsoft / GitHub sign-in.

## Adding screenshots
Put the pictures in `public/img/screens/<app id>/` (for example
`public/img/screens/omni/matrix.png`) and list each one in that app's `shots`
in `apps.js` with a short description. The details window shows a
Screenshots strip only for apps that have some.

## Help guides
`/help/` lists step-by-step guides; each guide's words live in
`public/help/guides.js`, and each app's "Guides and tips" lists the guides
that name it. Every step with a screenshot spot shows a dashed "Screenshot
to come" box naming its file, `public/img/help/<guide id>/<step>.png`. Save
the picture there and add `img: true` to that step to show it.

## Licences
Inter and IBM Plex Mono are licensed under the SIL Open Font License 1.1
(`public/fonts/LICENSE-Inter.txt`, `public/fonts/LICENSE-IBM-Plex-Mono.txt`).
