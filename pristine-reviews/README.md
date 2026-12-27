# Pristine Home Services reviews site

Static site for pristinehomeservicesreviews.com. Needs Node 20 or newer, nothing to install.

- `data/business.json`: business details. `services` entries are `{ "name", "description" }`; `profiles` entries are `{ "name", "url" }`.
- `data/reviews.json`: real reviews. Copy the shape from `data/sample-reviews.json`. `service` must match a name in `business.json`.
- `showsEveryReview`: set to `true` only if every review received, good and bad, is in the file. It turns on average ratings and the matching statement in the footer.

```bash
node build.mjs --preview
```

builds a sample version into `preview/`.

```bash
node build.mjs
```

builds the real site into `dist/`, and stops with a list if details are missing. Upload `dist/` to any static host (`_headers` is read by Netlify and Cloudflare Pages).

Services and towns get their own page once they have 3 reviews.
