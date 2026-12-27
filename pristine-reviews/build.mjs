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
const offered = JSON.parse(readFileSync(join(root, 'data', 'services.json'), 'utf8'));

// A town gets its own page only with this many reviews; near-empty pages hurt SEO.
const MIN_PAGE_REVIEWS = 3;

const isUrl = (s) => /^https?:\/\/\S+$/.test(s);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const problems = [];
for (const k of ['name', 'siteUrl', 'phone', 'summary', 'city', 'region']) if (!biz[k]) problems.push(`business.json: "${k}" is empty`);
for (const k of ['siteUrl', 'mainWebsite', 'leaveReviewUrl', 'quoteFormUrl']) if (biz[k] && !isUrl(biz[k])) problems.push(`business.json: "${k}" must start with https://`);
for (const p of biz.profiles) if (!p.name || !isUrl(p.url || '')) problems.push('business.json: each profile needs a name and a https:// url');
if (!reviews.length) problems.push('reviews.json: no reviews yet');
const serviceNames = offered.map((s) => s.name);
reviews.forEach((r, i) => {
  const at = `reviews.json, review ${i + 1}`;
  if (!r.name || !r.text || !r.source) problems.push(`${at}: needs name, text and source`);
  if (!Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5) problems.push(`${at}: rating must be a whole number from 1 to 5`);
  if (!isDate(r.date || '')) problems.push(`${at}: date must be a real date like 2026-01-31`);
  if (r.service && !serviceNames.includes(r.service)) problems.push(`${at}: service "${r.service}" is not in services.json`);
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

const services = offered.map((s) => ({ ...s, path: `/services/${slug(s.name)}/`, list: reviews.filter((r) => r.service === s.name) }));
const areas = [...new Set(reviews.map((r) => r.city).filter(Boolean))]
  .map((name) => ({ name, path: `/areas/${slug(name)}/`, list: reviews.filter((r) => r.city === name) }))
  .filter((a) => a.list.length >= MIN_PAGE_REVIEWS);

const businessLd = {
  '@type': 'LocalBusiness', '@id': `${site}/#business`, name: biz.name, url: biz.mainWebsite || site, telephone: biz.phone,
  description: biz.summary, email: biz.email || undefined,
  address: { '@type': 'PostalAddress', streetAddress: biz.street || undefined, addressLocality: biz.city, addressRegion: biz.region, postalCode: biz.postalCode || undefined, addressCountry: biz.country },
  areaServed: biz.areasServed.length ? biz.areasServed : undefined,
  sameAs: biz.profiles.map((p) => p.url),
};
// No Review/AggregateRating markup: Google does not show stars for a business's reviews on a site it controls.

const field = (name, label, attrs) => `<p><label for="${name}">${label}</label><input id="${name}" name="${name}" ${attrs}></p>`;
const quote = (path, service) => `<section class="wash" id="quote"><div class="wrap split top"><div><h2>Get a quote${service ? ` for ${esc(service.toLowerCase())}` : ''}</h2><p>Tell us about the job, or call:</p><p>${link(tel(biz.phone), biz.phone, 'phone')}</p>${biz.email ? `<p>${link('mailto:' + biz.email, biz.email)}</p>` : ''}${biz.mainWebsite ? `<p>${link(biz.mainWebsite, 'Visit our main website')}</p>` : ''}</div>${biz.quoteFormUrl ? `<div class="panel"><form method="post" action="${esc(biz.quoteFormUrl)}">
<input type="hidden" name="page" value="${esc(site + path)}">
${field('name', 'Name', 'required autocomplete="name"')}
${field('phone', 'Phone', 'type="tel" required autocomplete="tel"')}
${field('email', 'Email (optional)', 'type="email" autocomplete="email"')}
${field('address', 'Property address or town', 'required autocomplete="street-address"')}
<p class="full"><label for="service">Service</label><select id="service" name="service" required>${service ? '' : '<option value="">Choose one</option>'}${serviceNames.map((n) => `<option${n === service ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></p>
<p class="full"><label for="message">About the job</label><textarea id="message" name="message" rows="4"></textarea></p>
<p class="full"><button class="btn">Request a quote</button></p>
</form></div>` : ''}</div></section>`;
const serving = biz.areasServed.length ? `<p>Serving ${biz.areasServed.map(esc).join(', ')}.</p>` : '';
const nav = [...services.map((s) => [s.path, s.name]), ['/reviews/', 'Reviews'], ['/about/', 'About']];

const navHtml = (path) => `<nav aria-label="Main"><ul>${nav.map(([h, t]) => `<li><a href="${h}"${h === path ? ' aria-current="page"' : ''}>${esc(t)}</a></li>`).join('')}</ul></nav>`;
const art = (s) => `<img class="art" src="/${s.image}" width="540" height="338" alt="${esc(s.imageAlt)}">`;
const house = '<div class="scene"><img src="/house.svg" width="920" height="610" alt="Drawing of a house at dusk with a paver driveway and lights along the roofline"></div>';
const serviceCards = (items) => `<div class="cards">${items.map(([p, t, s]) => `<a class="card" href="${p}">${art(s)}<div><h3>${esc(t)}</h3><p>${esc(s.pitch)}</p><b>See details and get a quote</b></div></a>`).join('')}</div>`;
const townList = (items) => `<ul class="towns">${items.map(([p, t]) => `<li>${link(p, t)}</li>`).join('')}</ul>`;

const pages = [];
function page({ service, path, title, description, crumb, body, lastmod, index = true }) {
  const url = site + path;
  const graph = [businessLd];
  if (path === '/') graph.push({ '@type': 'WebSite', '@id': `${site}/#website`, url: `${site}/`, name: `${biz.name} Reviews`, publisher: { '@id': `${site}/#business` } });
  if (service) graph.push({ '@type': 'Service', name: service.name, description: service.pitch, url, provider: { '@id': `${site}/#business` }, areaServed: biz.areasServed.length ? biz.areasServed : place });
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
<link rel="icon" href="/icon.png" type="image/png">
<link rel="preload" href="/archivo.woff2" as="font" type="font/woff2" crossorigin>
<meta property="og:image" content="${esc(site)}/logo.png">
<link rel="stylesheet" href="/style.css">
<script type="application/ld+json">${ld}</script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${preview ? '<div class="notice"><div class="wrap">Preview: every review and business detail here is a sample.</div></div>' : ''}
<header class="site"><div class="wrap"><a class="brand" href="/"><img src="/logo.png" width="320" height="240" alt="${esc(biz.name)}"><span>Reviews</span></a><div class="wide">${navHtml(path)}</div><a class="btn" href="${esc(tel(biz.phone))}">${esc(biz.phone)}</a><details class="menu"><summary>Menu</summary>${navHtml(path)}</details></div></header>
<main id="main">
${body}
</main>
<footer class="site"><div class="wrap"><img src="/logo-light.png" width="160" height="120" alt="" loading="lazy"><p>This site is run by ${esc(biz.name)}, ${esc(place)}. Reviews were written by our customers. ${biz.showsEveryReview ? 'We publish every review we receive.' : 'This is a selection of the reviews we have received.'} ${link('/about/', 'How reviews are published')}${biz.leaveReviewUrl ? ` | ${link('/leave-a-review/', 'Leave a review')}` : ''}</p></div></footer>
</body>
</html>
`;
  const file = path.endsWith('/') ? join(out, path, 'index.html') : join(out, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  if (index) pages.push({ url, lastmod });
}
const top = (crumb, h1, extra, side = '') => `<div class="hero"><div class="wrap${side && ' two'}"><div>${crumb ? `<p class="crumbs"><a href="/">Home</a> / ${esc(crumb)}</p>` : ''}<h1>${esc(h1)}</h1>${extra}</div>${side}</div></div>`;
const listing = (heading, items) => items.length ? `<section><div class="wrap"><h2>${heading}</h2>${townList(items.map((g) => [g.path, `${g.name} (${g.list.length})`]))}</div></section>` : '';

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, '..', 'site-shared', 'static'), out, { recursive: true });
// The security policy only lets the form post to the configured form service.
if (biz.quoteFormUrl) writeFileSync(join(out, '_headers'), readFileSync(join(out, '_headers'), 'utf8').replace("form-action 'none'", `form-action ${new URL(biz.quoteFormUrl).origin}`));

const serviceList = serviceCards(services.map((s) => [s.path, s.name, s]));
const lead = reviews.find((r) => r.featured) || reviews[0];
const rest = reviews.filter((r) => r !== lead).slice(0, 6);
page({
  path: '/', title: `${biz.name} Reviews | ${place}`, lastmod: newest(reviews),
  description: `Customer reviews of ${biz.name} in ${place}, for ${serviceNames.map((n) => n.toLowerCase()).join(', ')}. Read them and request a quote.`,
  body: `<div class="hero"><div class="wrap two"><div><h1>${esc(biz.name)} reviews</h1><p>${esc(biz.summary)}</p>${link('/reviews/', `Read ${reviews.length === 1 ? 'the review' : `all ${reviews.length} reviews`}`, 'btn')} ${link('#quote', 'Get a quote', 'quiet')}</div><blockquote class="lead">${stars(lead.rating)}<p>${esc(lead.text)}</p>${byline(lead)}</blockquote></div></div>
<section><div class="wrap"><h2>What we do</h2>${serviceList}</div></section>
${rest.length ? `<section><div class="wrap"><h2>Recent reviews</h2>${cards(rest)}</div></section>` : ''}${listing('Reviews by town', areas)}${quote('/')}`,
});
page({
  path: '/reviews/', crumb: 'All reviews', title: `All ${biz.name} Customer Reviews`, lastmod: newest(reviews),
  description: `Every customer review on this site for ${biz.name} in ${place}, newest first, with the date and where it was posted.`,
  body: `${top('All reviews', `All ${biz.name} customer reviews`, average(reviews))}<section><div class="wrap"><h2>Newest first</h2>${cards(reviews)}</div></section>${quote('/reviews/')}`,
});
for (const s of services) page({
  path: s.path, crumb: s.name, service: s, title: `${s.name} in ${place} | ${biz.name}`, lastmod: s.list.length ? newest(s.list) : undefined,
  description: `${s.name} in ${place}. ${s.pitch}`,
  body: `${top(s.name, `${s.name} in ${place}`, `<p>${esc(s.pitch)}</p>${serving}${link('#quote', 'Get a quote', 'btn')} ${link(tel(biz.phone), `Call ${biz.phone}`, 'quiet')}`, `<div class="framed">${art(s)}</div>`)}
${s.list.length ? `<section><div class="wrap"><h2>${esc(s.name)} reviews</h2>${average(s.list)}${cards(s.list)}</div></section>` : ''}
<section><div class="wrap text">${s.sections.map((x) => `<h2>${esc(x.heading)}</h2><p>${esc(x.text)}</p>`).join('\n')}
<h2>Common questions</h2>${s.questions.map((x) => `<h3>${esc(x.q)}</h3><p>${esc(x.a)}</p>`).join('\n')}</div></section>${quote(s.path, s.name)}`,
});
for (const a of areas) page({
  path: a.path, crumb: `${a.name} reviews`, title: `${biz.name} Reviews in ${a.name}`, lastmod: newest(a.list),
  description: `${count(a.list.length)} of ${biz.name} from customers in ${a.name}.`,
  body: `${top(`${a.name} reviews`, `${biz.name} reviews in ${a.name}`, average(a.list))}<section><div class="wrap"><h2>From customers in ${esc(a.name)}</h2>${cards(a.list)}</div></section>${quote(a.path)}`,
});
page({
  path: '/about/', crumb: 'About', title: `About ${biz.name} | ${place}`,
  description: `Who ${biz.name} is, what we do in ${place}, and how reviews on this site are published.`,
  body: `${top('About', `About ${biz.name}`, `<p>${esc(biz.summary)}</p>`)}<section><div class="wrap"><h2>What we do</h2>${serviceList}${serving}</div></section>
<section><div class="wrap text"><h2>How reviews are published</h2><p>${esc(biz.name)} owns and runs this site. Each review shows its date and where it came from, in the customer's own words. ${biz.showsEveryReview ? 'We publish every review we receive, including critical ones.' : 'We show a selection, not every review we have received.'}</p>${biz.profiles.length ? `<p>You can also read our reviews on ${biz.profiles.map((p) => link(p.url, p.name)).join(', ')}.</p>` : ''}</div></section>${quote('/about/')}`,
});
if (biz.leaveReviewUrl) page({
  path: '/leave-a-review/', crumb: 'Leave a review', title: `Leave a Review for ${biz.name}`,
  description: `Had work done by ${biz.name}? Share how it went.`,
  body: `${top('Leave a review', `Leave a review for ${biz.name}`, `<p>Good or bad, an honest review helps your neighbors and helps us. It helps to say what we did, which town you are in, and how it turned out.</p>${link(biz.leaveReviewUrl, 'Write your review', 'btn')}`)}`,
});
page({ path: '/404.html', index: false, title: `Page not found | ${biz.name} Reviews`, description: 'Page not found.', body: top('', 'That page is not here', `<p>${link('/reviews/', 'Read all reviews')} instead.</p>`) });

writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `<url><loc>${esc(p.url)}</loc>${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);
writeFileSync(join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`);
if (!biz.quoteFormUrl) console.log('Note: quoteFormUrl is empty, so pages show phone and email but no quote form.');
console.log(`Built ${pages.length} pages into ${out}`);
