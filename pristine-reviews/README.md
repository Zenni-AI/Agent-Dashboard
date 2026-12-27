# Pristine Home Services reviews site

Static site for pristinehomeservicesreviews.com. Needs Node 20 or newer, nothing to install.

- `data/business.json`: business details. `areasServed` is a list of towns; `profiles` entries are `{ "name", "url" }`.
- `quoteFormUrl` (in `business.json`): address of a form service that emails submissions to you. Until it is set, pages show phone and email only. Send a test request after setting it.
- `data/services.json`: the wording of each service page. General information, so check it matches how you work.
- `data/reviews.json`: real reviews. Copy the shape from `data/sample-reviews.json`. `service` must match a name in `services.json`.
- `showsEveryReview`: set to `true` only if every review received, good and bad, is in the file. It turns on average ratings and the matching statement in the footer.

```bash
node build.mjs --preview
```

builds a sample version into `preview/`.

```bash
node build.mjs
```

builds the real site into `dist/`, and stops with a list if details are missing. Upload `dist/` to any static host (`_headers` is read by Netlify and Cloudflare Pages).

Every service has its own page. Towns get one once they have 3 reviews.
