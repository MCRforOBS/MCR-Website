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
