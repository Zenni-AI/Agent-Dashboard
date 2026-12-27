// Static site builder, no dependencies.
//   node build.mjs            real data -> dist/ (stops if anything required is missing)
//   node build.mjs --preview  sample data -> preview/ (marked as samples, hidden from search engines)
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const preview = process.argv.includes('--preview');
const out = join(root, preview ? 'preview' : 'dist');
const load = (f) => JSON.parse(readFileSync(join(root, 'data', (preview ? 'sample-' : '') + f), 'utf8'));
const biz = load('business.json');
const reviews = load('reviews.json');

// A service or town gets its own page only with this many reviews; near-empty pages hurt SEO.
const MIN_PAGE_REVIEWS = 3;

const isUrl = (s) => /^https?:\/\/\S+$/.test(s);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const problems = [];
for (const k of ['name', 'siteUrl', 'phone', 'summary', 'city', 'region']) if (!biz[k]) problems.push(`business.json: "${k}" is empty`);
for (const k of ['siteUrl', 'mainWebsite', 'leaveReviewUrl']) if (biz[k] && !isUrl(biz[k])) problems.push(`business.json: "${k}" must start with https://`);
for (const p of biz.profiles) if (!p.name || !isUrl(p.url || '')) problems.push('business.json: each profile needs a name and a https:// url');
if (!biz.services.length) problems.push('business.json: list at least one service');
if (!reviews.length) problems.push('reviews.json: no reviews yet');
const serviceNames = biz.services.map((s) => s.name);
reviews.forEach((r, i) => {
  const at = `reviews.json, review ${i + 1}`;
  if (!r.name || !r.text || !r.source) problems.push(`${at}: needs name, text and source`);
  if (!Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5) problems.push(`${at}: rating must be a whole number from 1 to 5`);
  if (!isDate(r.date || '')) problems.push(`${at}: date must be a real date like 2026-01-31`);
  if (r.service && !serviceNames.includes(r.service)) problems.push(`${at}: service "${r.service}" is not in business.json`);
  if (r.sourceUrl && !isUrl(r.sourceUrl)) problems.push(`${at}: sourceUrl must start with https://`);
});
if (problems.length) {
  console.error('Not built. Fix these first:\n- ' + problems.join('\n- '));
  process.exit(1);
}

const site = biz.siteUrl.replace(/\/+$/, '');
const place = `${biz.city}, ${biz.region}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const link = (url, text, cls = '') => `<a href="${esc(url)}"${cls && ` class="${cls}"`}>${esc(text)}</a>`;
const count = (n) => `${n} review${n === 1 ? '' : 's'}`;
const niceDate = (d) => new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'long', timeZone: 'UTC' });
const stars = (n) => `<span class="stars" role="img" aria-label="${n} out of 5 stars">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;
const tel = (p) => 'tel:' + p.replace(/[^\d+]/g, '');

reviews.sort((a, b) => b.date.localeCompare(a.date));
const newest = (list) => list[0].date;

const byline = (r) => `<footer><strong>${esc(r.name)}</strong>${[r.service, r.city].filter(Boolean).map(esc).join(', ')}${r.service || r.city ? '<br>' : ''}<time datetime="${r.date}">${niceDate(r.date)}</time>, via ${r.sourceUrl ? link(r.sourceUrl, r.source) : esc(r.source)}</footer>`;
const card = (r) => `<article class="review">${stars(r.rating)}<p>${esc(r.text)}</p>${byline(r)}</article>`;
const cards = (list) => `<div class="reviews">${list.map(card).join('\n')}</div>`;

// An average is only honest when every review is on the site, good and bad.
const average = (list) => biz.showsEveryReview
  ? `<p>${(list.reduce((t, r) => t + r.rating, 0) / list.length).toFixed(1)} out of 5, averaged across the ${count(list.length)} on this page.</p>` : '';

const group = (key, names, base) => names.map((name) => ({ name, list: reviews.filter((r) => r[key] === name), path: `/${base}/${slug(name)}/` }))
  .filter((g) => g.list.length >= MIN_PAGE_REVIEWS);
const services = group('service', serviceNames, 'services').map((g) => ({ ...g, ...biz.services.find((s) => s.name === g.name) }));
const areas = group('city', [...new Set(reviews.map((r) => r.city).filter(Boolean))], 'areas');

const businessLd = {
  '@type': 'LocalBusiness', '@id': `${site}/#business`, name: biz.name, url: biz.mainWebsite || site, telephone: biz.phone,
  description: biz.summary, email: biz.email || undefined,
  address: { '@type': 'PostalAddress', streetAddress: biz.street || undefined, addressLocality: biz.city, addressRegion: biz.region, postalCode: biz.postalCode || undefined, addressCountry: biz.country },
  sameAs: biz.profiles.map((p) => p.url),
};
// No Review/AggregateRating markup: Google does not show stars for a business's reviews on a site it controls.

const cta = `<section class="wash"><div class="wrap"><h2>Talk to ${esc(biz.name)}</h2><p>Call ${link(tel(biz.phone), biz.phone)}${biz.email ? ` or email ${link('mailto:' + biz.email, biz.email)}` : ''}.</p>${biz.mainWebsite ? link(biz.mainWebsite, 'Visit our main website', 'btn') : ''}</div></section>`;
const nav = [['/', 'Home'], ['/reviews/', 'All reviews'], ['/about/', 'About'], ...(biz.leaveReviewUrl ? [['/leave-a-review/', 'Leave a review']] : [])];

const pages = [];
function page({ path, title, description, crumb, body, lastmod, index = true }) {
  const url = site + path;
  const graph = [businessLd];
  if (path === '/') graph.push({ '@type': 'WebSite', '@id': `${site}/#website`, url: `${site}/`, name: `${biz.name} Reviews`, publisher: { '@id': `${site}/#business` } });
  if (crumb) graph.push({ '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${site}/` }, { '@type': 'ListItem', position: 2, name: crumb, item: url }] });
  const ld = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${preview || !index ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(url)}">`}
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css">
<script type="application/ld+json">${ld}</script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${preview ? '<div class="notice"><div class="wrap">Preview: every review and business detail here is a sample.</div></div>' : ''}
<header class="site"><div class="wrap"><a class="brand" href="/">${esc(biz.name)} Reviews</a><nav aria-label="Main"><ul>${nav.map(([h, t]) => `<li><a href="${h}"${h === path ? ' aria-current="page"' : ''}>${t}</a></li>`).join('')}</ul></nav></div></header>
<main id="main">
${body}
</main>
<footer class="site"><div class="wrap">This site is run by ${esc(biz.name)}, ${esc(place)}. Reviews were written by our customers. ${biz.showsEveryReview ? 'We publish every review we receive.' : 'This is a selection of the reviews we have received.'} ${link('/about/', 'How reviews are published')}</div></footer>
</body>
</html>
`;
  const file = path.endsWith('/') ? join(out, path, 'index.html') : join(out, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  if (index) pages.push({ url, lastmod });
}
const top = (crumb, h1, extra) => `<div class="hero"><div class="wrap"><div>${crumb ? `<p class="crumbs"><a href="/">Home</a> / ${esc(crumb)}</p>` : ''}<h1>${esc(h1)}</h1>${extra}</div></div></div>`;
const listing = (heading, items) => items.length ? `<section><div class="wrap"><h2>${heading}</h2><ul class="links">${items.map((g) => `<li>${link(g.path, `${g.name} reviews`)} (${g.list.length})${g.description ? `<p>${esc(g.description)}</p>` : ''}</li>`).join('')}</ul></div></section>` : '';

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, 'static'), out, { recursive: true });

const lead = reviews.find((r) => r.featured) || reviews[0];
const rest = reviews.filter((r) => r !== lead).slice(0, 6);
page({
  path: '/', title: `${biz.name} Reviews | ${place}`, lastmod: newest(reviews),
  description: `Read ${count(reviews.length)} of ${biz.name} from customers in and around ${place}.`,
  body: `<div class="hero"><div class="wrap two"><div><h1>${esc(biz.name)} reviews</h1><p>${esc(biz.summary)}</p>${link('/reviews/', `Read ${reviews.length === 1 ? 'the review' : `all ${reviews.length} reviews`}`, 'btn')}</div><blockquote>${stars(lead.rating)}<p>${esc(lead.text)}</p>${byline(lead)}</blockquote></div></div>
${rest.length ? `<section><div class="wrap"><h2>Recent reviews</h2>${cards(rest)}</div></section>` : ''}${listing('Reviews by service', services)}${listing('Reviews by town', areas)}${cta}`,
});
page({
  path: '/reviews/', crumb: 'All reviews', title: `All ${biz.name} Customer Reviews`, lastmod: newest(reviews),
  description: `Every customer review on this site for ${biz.name} in ${place}, newest first, with the date and where it was posted.`,
  body: `${top('All reviews', `All ${biz.name} customer reviews`, average(reviews))}<section><div class="wrap"><h2>Newest first</h2>${cards(reviews)}</div></section>${cta}`,
});
for (const s of services) page({
  path: s.path, crumb: `${s.name} reviews`, title: `${s.name} Reviews in ${place} | ${biz.name}`, lastmod: newest(s.list),
  description: `${count(s.list.length)} from ${biz.name} customers about ${s.name} in and around ${place}.`,
  body: `${top(`${s.name} reviews`, `${s.name} reviews`, `<p>${esc(s.description || '')}</p>${average(s.list)}`)}<section><div class="wrap"><h2>What customers said</h2>${cards(s.list)}</div></section>${cta}`,
});
for (const a of areas) page({
  path: a.path, crumb: `${a.name} reviews`, title: `${biz.name} Reviews in ${a.name}`, lastmod: newest(a.list),
  description: `${count(a.list.length)} of ${biz.name} from customers in ${a.name}.`,
  body: `${top(`${a.name} reviews`, `${biz.name} reviews in ${a.name}`, average(a.list))}<section><div class="wrap"><h2>From customers in ${esc(a.name)}</h2>${cards(a.list)}</div></section>${cta}`,
});
page({
  path: '/about/', crumb: 'About', title: `About ${biz.name} | ${place}`,
  description: `Who ${biz.name} is, what we do in ${place}, and how reviews on this site are published.`,
  body: `${top('About', `About ${biz.name}`, `<p>${esc(biz.summary)}</p>`)}<section><div class="wrap text"><h2>What we do</h2><ul class="links">${biz.services.map((s) => `<li><strong>${esc(s.name)}</strong>${s.description ? `<p>${esc(s.description)}</p>` : ''}</li>`).join('')}</ul></div></section>
<section class="wash"><div class="wrap text"><h2>How reviews are published</h2><p>${esc(biz.name)} owns and runs this site. Each review shows its date and where it came from, in the customer's own words. ${biz.showsEveryReview ? 'We publish every review we receive, including critical ones.' : 'We show a selection, not every review we have received.'}</p>${biz.profiles.length ? `<p>You can also read our reviews on ${biz.profiles.map((p) => link(p.url, p.name)).join(', ')}.</p>` : ''}</div></section>${cta.replace('class="wash"', '')}`,
});
if (biz.leaveReviewUrl) page({
  path: '/leave-a-review/', crumb: 'Leave a review', title: `Leave a Review for ${biz.name}`,
  description: `Had work done by ${biz.name}? Share how it went.`,
  body: `${top('Leave a review', `Leave a review for ${biz.name}`, `<p>Good or bad, an honest review helps your neighbors and helps us. It helps to say what we did, which town you are in, and how it turned out.</p>${link(biz.leaveReviewUrl, 'Write your review', 'btn')}`)}`,
});
page({ path: '/404.html', index: false, title: `Page not found | ${biz.name} Reviews`, description: 'Page not found.', body: top('', 'That page is not here', `<p>${link('/reviews/', 'Read all reviews')} instead.</p>`) });

writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `<url><loc>${esc(p.url)}</loc>${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);
writeFileSync(join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`);
console.log(`Built ${pages.length} pages into ${out}`);
