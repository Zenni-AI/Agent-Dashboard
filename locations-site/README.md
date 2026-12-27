# County and town lead site

Static site with a page for every town in the live counties (Burlington County first; eight more are ready), plus one per service in each town (`/locations/<county>/<town>/<service>/`), each with a lead form. Separate from `../pristine-reviews`. Needs Node 20 or newer, nothing to install.

- `data/business.json`: business details. `quoteFormUrl` is the address of a form service that emails you each lead; send a test after setting it. `profiles` entries are `{ "name", "url" }`.
- `liveCounties` (in `business.json`): the counties to publish. Add a county here to launch it, and update `areaName` and `heroTitle` to match.
- `data/services.json`: wording and form questions (`formFields`) for each service.
- `data/locations.json`: counties and towns. A town is a name, or `{ "name", "about", "services": { "<service name>": "<a real job there>" } }`.
- `data/reviews.json`: optional real reviews, `{ "name", "rating", "date": "2026-01-31", "text", "source", "sourceUrl", "service", "city", "county" }`. `county` is needed only when two counties share the town name.
- `showsEveryReview`: `true` only if every review received, good and bad, is in the file.

```bash
node build.mjs --preview
```

builds with placeholder business details into `preview/`, hidden from search engines. `node build.mjs` builds the real site into `dist/`. Add `--missing` to list town pages with no local text.
