# MCR | Website

The public website for **Master Control Room Suite** at `mcrsuite.app`.
Suite-wide decisions live in the MCR-Manager repo (`docs/DESIGN.md`, §13.1
"MCR domain"); read them before starting work.

## Working with the product owner
- The owner does not code. Explain in plain language; Claude does the implementation.
- Ask before major choices; record answers in MCR-Manager `docs/DESIGN.md`.
- When the owner has to run commands or click through steps, give **one step at
  a time** and wait for the result before the next.

## Rules
- Plain static files (HTML, CSS, images, fonts) in `public/`; no build step.
  Cloudflare Workers serves that folder as it is (`wrangler.jsonc`).
- `src/worker.js` handles only the beta sign-up (`/beta/`, `/api/beta`):
  sign-ups go to the D1 database `mcr-beta` in the owner's Cloudflare
  (`mcr-beta-preview` on previews). `BETA_SIGNUP` keeps it hidden on the
  live site until the owner says go. Never log sign-up details.
- Look follows the MCR component system (MCR-Manager `brand/`, tokens in
  `src/app.css`): Inter, square corners with the one bevelled corner,
  MCR red for the brand, tally red only for on-air.
- American English. Say only what's true today: no features, dates or
  prices the owner hasn't cleared.
- No trackers, no third-party scripts or fonts from other sites, no
  secrets. Fonts are self-hosted with their licence beside them.
- Naming: `MCR | <Name>`.

## Branches
- `main` is the live site; `dev` gets a Cloudflare preview address.
  Ongoing work goes on `dev`: branch from it and open pull requests
  against it; `main` moves when the owner clears it.
- Merge pull requests with a merge commit (not squash).

## Checks
- `node --test tests/` (accounts, organizations, signing in to Manager).
- Open `public/index.html` in a browser at desktop and phone widths; no console
  errors, no missing files.
