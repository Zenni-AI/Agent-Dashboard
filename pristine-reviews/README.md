# Pristine Home Services reviews site

Static site for pristinehomeservicesreviews.com. Needs Node 20 or newer, nothing to install.

- `data/business.json`: business details. `profiles` entries are `{ "name", "url" }`.
- `quoteFormUrl` (in `business.json`): address of a form service that emails submissions to you. Required. Send a test request after setting it.
- `data/services.json`: the wording of each service page. General information, so check it matches how you work.
- `data/locations.json`: counties and their towns; copy the shape from `data/sample-locations.json`. A town can be just a name, or have an `about` text and a note per service. Local text makes the pages worth ranking, and the build lists the pages that have none.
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

Pages: one per service, county and town, plus one per service in every town (`/locations/<county>/<town>/<service>/`). The questions on each service's form are `formFields` in `data/services.json`.
