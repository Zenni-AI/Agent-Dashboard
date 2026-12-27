// Static site builder, no dependencies.
//   node build.mjs            real data -> dist/ (stops if anything required is missing)
//   node build.mjs --preview  sample business details -> preview/ (marked as such, hidden from search engines)
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const preview = process.argv.includes('--preview');
const out = join(root, preview ? 'preview' : 'dist');
const load = (f) => JSON.parse(readFileSync(join(root, 'data', f), 'utf8'));
const biz = load(preview ? 'sample-business.json' : 'business.json');
const reviews = load('reviews.json');
const offered = load('services.json');

// Only the counties named in liveCounties are published; the rest wait in locations.json.
const allCounties = load('locations.json');
const counties = allCounties.filter((c) => biz.liveCounties.includes(c.county)).map((c) => ({ ...c, towns: (c.towns || []).map((t) => (typeof t === 'string' ? { name: t } : t)) }));

const isUrl = (s) => /^https?:\/\/\S+$/.test(s);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const problems = [];
for (const k of ['name', 'siteUrl', 'phone', 'summary', 'city', 'region', 'headline', 'heroTitle', 'areaName', 'quoteFormUrl']) if (!biz[k]) problems.push(`business.json: "${k}" is empty`);
for (const k of ['siteUrl', 'mainWebsite', 'leaveReviewUrl', 'quoteFormUrl']) if (biz[k] && !isUrl(biz[k])) problems.push(`business.json: "${k}" must start with https://`);
for (const p of biz.profiles) if (!p.name || !isUrl(p.url || '')) problems.push('business.json: each profile needs a name and a https:// url');
const serviceNames = offered.map((s) => s.name);
reviews.forEach((r, i) => {
  const at = `reviews.json, review ${i + 1}`;
  if (!r.name || !r.text || !r.source) problems.push(`${at}: needs name, text and source`);
  if (!Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5) problems.push(`${at}: rating must be a whole number from 1 to 5`);
  if (!isDate(r.date || '')) problems.push(`${at}: date must be a real date like 2026-01-31`);
  if (r.service && !serviceNames.includes(r.service)) problems.push(`${at}: service "${r.service}" is not in services.json`);
  if (r.sourceUrl && !isUrl(r.sourceUrl)) problems.push(`${at}: sourceUrl must start with https://`);
});
if (!counties.length) problems.push('business.json: liveCounties is empty');
for (const n of biz.liveCounties) if (!allCounties.some((c) => c.county === n)) problems.push(`business.json: liveCounties has "${n}", which is not in locations.json`);
const townCount = {};
for (const t of counties.flatMap((c) => c.towns)) townCount[t.name] = (townCount[t.name] || 0) + 1;
const seen = new Set();
for (const c of counties) {
  if (!c.county || !c.towns.length) problems.push(`locations.json: "${c.county || 'unnamed county'}" needs a name and at least one town`);
  for (const t of c.towns) {
    const key = `${slug(c.county || '')}/${slug(t.name || '')}`;
    if (!t.name) problems.push(`locations.json: a town in ${c.county} has no name`);
    else if (seen.has(key)) problems.push(`locations.json: ${t.name} is listed twice in ${c.county}`);
    seen.add(key);
    for (const n of Object.keys(t.services || {})) if (!serviceNames.includes(n)) problems.push(`locations.json, ${t.name}: service "${n}" is not in services.json`);
  }
}
reviews.forEach((r, i) => {
  if (townCount[r.city] > 1 && !r.county) problems.push(`reviews.json, review ${i + 1}: more than one county has a ${r.city}, so add "county"`);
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
for (const c of counties) {
  c.region ||= biz.region;
  c.path = `/locations/${slug(c.county)}/`;
  for (const t of c.towns) {
    t.path = `${c.path}${slug(t.name)}/`;
    // Two counties can share a town name, so those pages also name the county.
    t.label = `${t.name}${townCount[t.name] > 1 ? `, ${c.county}` : ''}, ${c.region}`;
    t.list = reviews.filter((r) => r.city === t.name && (!r.county || r.county === c.county));
    t.ld = { '@type': 'City', name: t.name, containedInPlace: { '@type': 'AdministrativeArea', name: `${c.county}, ${c.region}` } };
  }
}
const countyNames = counties.map((c) => c.county);

const businessLd = {
  '@type': 'LocalBusiness', '@id': `${site}/#business`, name: biz.name, url: biz.mainWebsite || site, telephone: biz.phone,
  description: biz.summary, email: biz.email || undefined,
  address: { '@type': 'PostalAddress', streetAddress: biz.street || undefined, addressLocality: biz.city, addressRegion: biz.region, postalCode: biz.postalCode || undefined, addressCountry: biz.country },
  areaServed: counties.map((c) => ({ '@type': 'AdministrativeArea', name: `${c.county}, ${c.region}` })),
  sameAs: biz.profiles.map((p) => p.url),
};
// No Review/AggregateRating markup: Google does not show stars for a business's reviews on a site it controls.

const contact = `Call ${link(tel(biz.phone), biz.phone)}${biz.email ? ` or email ${link('mailto:' + biz.email, biz.email)}` : ''}`;
const field = (name, label, attrs) => `<p><label for="${name}">${esc(label)}</label><input id="${name}" name="${name}" ${attrs}></p>`;
const select = (name, label, options, cls = '') => `<p${cls && ` class="${cls}"`}><label for="${name}">${esc(label)}</label><select id="${name}" name="${name}" required><option value="">Choose one</option>${options.map((o) => `<option>${esc(o)}</option>`).join('')}</select></p>`;
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
// Each service asks its own questions (formFields in services.json). Town pages send the town along.
const form = ({ path, service, town, county }) => `<form method="post" action="${esc(biz.quoteFormUrl)}">
${hidden('page', site + path)}${service ? hidden('service', service.name) : ''}${town ? hidden('town', town.label) + hidden('county', county.county) : ''}
${field('name', 'Name', 'required autocomplete="name"')}
${field('phone', 'Phone', 'type="tel" required autocomplete="tel"')}
${town ? '' : field('address', 'Property address or town', 'required autocomplete="street-address"')}
${service ? service.formFields.map((f) => (f.options ? select(f.name, f.label, f.options) : field(f.name, f.label, ''))).join('\n') : select('service', 'Service', serviceNames, town ? 'full' : '')}
<p class="full"><label for="message">Anything else? (optional)</label><textarea id="message" name="message" rows="3"></textarea></p>
<p class="full"><button class="btn">${service ? `Get my ${esc(service.name.toLowerCase())} quote` : 'Request a quote'}</button></p>
</form>`;
const quote = (ctx) => `<section class="wash" id="quote"><div class="wrap split top"><div><h2>Get a quote${ctx.service ? ` for ${esc(ctx.service.name.toLowerCase())}` : ''}${ctx.town ? ` in ${esc(ctx.town.name)}` : ''}</h2><p>Tell us about the job, or call:</p><p>${link(tel(biz.phone), biz.phone, 'phone')}</p>${biz.email ? `<p>${link('mailto:' + biz.email, biz.email)}</p>` : ''}${biz.mainWebsite ? `<p>${link(biz.mainWebsite, 'Visit our main website')}</p>` : ''}</div><div class="panel">${form(ctx)}</div></div></section>`;
const serving = `<p>Serving ${countyNames.map(esc).join(', ')}.</p>`;
const nav = [...services.map((s) => [s.path, s.name]), ['/locations/', 'Locations'], ...(reviews.length ? [['/reviews/', 'Reviews']] : []), ['/about/', 'About']];

const navHtml = (path) => `<nav aria-label="Main"><ul>${nav.map(([h, t]) => `<li><a href="${h}"${h === path ? ' aria-current="page"' : ''}>${esc(t)}</a></li>`).join('')}</ul></nav>`;
const art = (s) => `<img class="art" src="/${s.image}" width="540" height="338" alt="${esc(s.imageAlt)}">`;
const house = '<div class="scene"><img src="/house.svg" width="920" height="610" alt="Drawing of a house at dusk with a paver driveway and lights along the roofline"></div>';
const serviceCards = (items) => `<div class="cards">${items.map(([p, t, s]) => `<a class="card" href="${p}">${art(s)}<div><h3>${esc(t)}</h3><p>${esc(s.pitch)}</p><b>See details and get a quote</b></div></a>`).join('')}</div>`;
const townList = (items) => `<ul class="towns">${items.map(([p, t]) => `<li>${link(p, t)}</li>`).join('')}</ul>`;

const pages = [];
// crumbs: [[text, path], ...] from the level below Home down to this page.
function page({ service, town, path, title, description, crumbs, body, lastmod, index = true }) {
  const url = site + path;
  const graph = [businessLd];
  if (path === '/') graph.push({ '@type': 'WebSite', '@id': `${site}/#website`, url: `${site}/`, name: biz.name, publisher: { '@id': `${site}/#business` } });
  if (service) graph.push({ '@type': 'Service', name: service.name, description: service.pitch, url, provider: { '@id': `${site}/#business` }, areaServed: town ? town.ld : businessLd.areaServed });
  if (crumbs) graph.push({ '@type': 'BreadcrumbList', itemListElement: [['Home', '/'], ...crumbs].map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: site + p })) });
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
${preview ? '<div class="notice"><div class="wrap">Preview: the contact details and summary here are placeholders.</div></div>' : ''}
<header class="site"><div class="wrap"><a class="brand" href="/"><img src="/logo.png" width="320" height="240" alt="${esc(biz.name)}"></a><div class="wide">${navHtml(path)}</div><a class="btn" href="${esc(tel(biz.phone))}">${esc(biz.phone)}</a><details class="menu"><summary>Menu</summary>${navHtml(path)}</details></div></header>
<main id="main">
${body}
</main>
<footer class="site"><div class="wrap"><img src="/logo-light.png" width="160" height="120" alt="" loading="lazy"><p>This site is run by ${esc(biz.name)}, ${esc(place)}. ${reviews.length ? `Reviews were written by our customers. ${biz.showsEveryReview ? 'We publish every review we receive.' : 'This is a selection of the reviews we have received.'} ${link('/about/', 'How reviews are published')}` : link('/about/', 'About us')}${biz.leaveReviewUrl ? ` | ${link('/leave-a-review/', 'Leave a review')}` : ''}</p></div></footer>
</body>
</html>
`;
  const file = path.endsWith('/') ? join(out, path, 'index.html') : join(out, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  if (index) pages.push({ url, lastmod });
}
const trail = (crumbs) => crumbs ? `<p class="crumbs"><a href="/">Home</a> / ${crumbs.map(([t, p], i) => (i < crumbs.length - 1 ? link(p, t) : esc(t))).join(' / ')}</p>` : '';
const top = (crumbs, h1, extra, side = '') => `<div class="hero"><div class="wrap${side && ' two'}${side === house ? ' scene-row' : ''}"><div>${trail(crumbs)}<h1>${esc(h1)}</h1>${extra}</div>${side}</div></div>`;
const section = (heading, body, cls = '') => `<section><div class="wrap${cls}"><h2>${esc(heading)}</h2>${body}</div></section>`;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, '..', 'site-shared', 'static'), out, { recursive: true });
// The security policy only lets the form post to the configured form service.
writeFileSync(join(out, '_headers'), readFileSync(join(out, '_headers'), 'utf8').replace("form-action 'none'", `form-action ${new URL(biz.quoteFormUrl).origin}`));

const serviceList = serviceCards(services.map((s) => [s.path, s.name, s]));
const lead = reviews.find((r) => r.featured) || reviews[0];
const rest = reviews.filter((r) => r !== lead).slice(0, 6);
page({
  path: '/', title: `${biz.headline} | ${biz.name}`, lastmod: lead && newest(reviews),
  description: `${biz.headline} in ${biz.areaName}. Find your town and request a quote from ${biz.name}.`,
  body: `${top(null, biz.heroTitle, `<p><strong>${esc(biz.headline)}.</strong></p><p>${esc(biz.summary)}</p>${link('#quote', 'Get a quote', 'btn')} ${link(tel(biz.phone), `Call ${biz.phone}`, 'quiet')}`, lead ? `<blockquote class="lead">${stars(lead.rating)}<p>${esc(lead.text)}</p>${byline(lead)}</blockquote>` : house)}
${section('What we do', serviceList)}${rest.length ? section('Recent reviews', cards(rest)) : ''}${counties.map((c) => section(`Towns we cover in ${c.county}`, townList(c.towns.map((t) => [t.path, t.name])))).join('')}${quote({ path: '/' })}`,
});
if (reviews.length) page({
  path: '/reviews/', crumbs: [['All reviews', '/reviews/']], title: `All ${biz.name} Customer Reviews`, lastmod: newest(reviews),
  description: `Every customer review on this site for ${biz.name} in ${place}, newest first, with the date and where it was posted.`,
  body: `${top([['All reviews', '/reviews/']], `All ${biz.name} customer reviews`, average(reviews))}<section><div class="wrap"><h2>Newest first</h2>${cards(reviews)}</div></section>${quote({ path: '/reviews/' })}`,
});
for (const s of services) page({
  path: s.path, crumbs: [[s.name, s.path]], service: s, title: `${s.name} in ${biz.areaName} | ${biz.name}`, lastmod: s.list.length ? newest(s.list) : undefined,
  description: `${s.name} in ${biz.areaName}. ${s.pitch}`,
  body: `${top([[s.name, s.path]], `${s.name} in ${biz.areaName}`, `<p>${esc(s.pitch)}</p>${serving}${link('#quote', 'Get a quote', 'btn')} ${link(tel(biz.phone), `Call ${biz.phone}`, 'quiet')}`, `<div class="framed">${art(s)}</div>`)}
${s.list.length ? `<section><div class="wrap"><h2>${esc(s.name)} reviews</h2>${average(s.list)}${cards(s.list)}</div></section>` : ''}
<section><div class="wrap text">${s.sections.map((x) => `<h2>${esc(x.heading)}</h2><p>${esc(x.text)}</p>`).join('\n')}
<h2>Common questions</h2>${s.questions.map((x) => `<h3>${esc(x.q)}</h3><p>${esc(x.a)}</p>`).join('\n')}</div></section>
${counties.map((c) => section(`${s.name} in ${c.county}`, townList(c.towns.map((t) => [`${t.path}${slug(s.name)}/`, t.name])))).join('')}${quote({ path: s.path, service: s })}`,
});

const L = ['Locations', '/locations/'];
page({
  path: L[1], crumbs: [L], title: `Service Areas | ${biz.name}`,
  description: `Every county and town where ${biz.name} works, with the services available in each.`,
  body: `${top([L], 'Where we work', serving)}${counties.map((c) => section(c.county, townList(c.towns.map((t) => [t.path, t.name])))).join('')}${quote({ path: L[1] })}`,
});
const noLocalText = [];
for (const c of counties) {
  const cCrumb = [c.county, c.path];
  const inCounty = c.towns.flatMap((t) => t.list);
  page({
    path: c.path, crumbs: [L, cCrumb], title: `${c.county}, ${c.region} Service Area | ${biz.name}`,
    description: `${serviceNames.join(', ')} in ${c.county}, ${c.region}. Find your town.`,
    body: `${top([L, cCrumb], `${biz.name} in ${c.county}`, c.about ? `<p>${esc(c.about)}</p>` : '')}${section(`Towns in ${c.county}`, townList(c.towns.map((t) => [t.path, t.name])))}${section('What we do', serviceList)}${quote({ path: c.path })}`,
  });
  for (const t of c.towns) {
    const crumbs = [L, cCrumb, [t.name, t.path]];
    const servicePath = (s) => `${t.path}${slug(s.name)}/`;
    if (!t.about && !t.list.length) noLocalText.push(t.path);
    page({
      path: t.path, crumbs, title: `${biz.name} in ${t.label}`, lastmod: t.list.length ? newest(t.list) : undefined,
      description: `${serviceNames.join(', ')} in ${t.label}. See what ${biz.name} does and request a quote.`,
      body: `${top(crumbs, `${biz.name} in ${t.label}`, `${t.about ? `<p>${esc(t.about)}</p>` : ''}${link('#quote', 'Get a quote', 'btn')} ${link(tel(biz.phone), `Call ${biz.phone}`, 'quiet')}`, house)}
${section(`Services in ${t.name}`, serviceCards(services.map((s) => [servicePath(s), `${s.name} in ${t.name}`, s])))}${t.list.length ? section(`Reviews from ${t.name}`, average(t.list) + cards(t.list)) : ''}${quote({ path: t.path, town: t, county: c })}`,
    });
    for (const s of services) {
      const path = servicePath(s);
      const note = t.services?.[s.name];
      const local = t.list.filter((r) => r.service === s.name);
      const nearby = inCounty.filter((r) => r.service === s.name);
      // Say plainly where reviews come from: this town, else the county, else everywhere.
      const [heading, list] = local.length ? [`${s.name} reviews from ${t.name}`, local] : nearby.length ? [`${s.name} reviews from elsewhere in ${c.county}`, nearby] : [`${s.name} reviews from other towns`, s.list];
      const price = s.sections.find((x) => /price/i.test(x.heading));
      if (!note && !local.length) noLocalText.push(path);
      const pc = [...crumbs, [s.name, path]];
      page({
        path, crumbs: pc, service: s, town: t, title: `${s.name} in ${t.label} | ${biz.name}`, lastmod: local.length ? newest(local) : undefined,
        description: `${s.name} in ${t.label}. ${s.pitch}`,
        body: `${top(pc, `${s.name} in ${t.label}`, `<p>${esc(s.pitch)}</p><p>${contact}, or fill in the form.</p>`, `<div class="panel" id="quote"><h2>Get a ${esc(t.name)} quote</h2>${form({ path, service: s, town: t, county: c })}</div>`)}
${note ? section(`Our work in ${t.name}`, `<p>${esc(note)}</p>`, ' text') : ''}${list.length ? section(heading, cards(list.slice(0, 6))) : ''}
${price ? `<section><div class="wrap split">${art(s)}<div><h2>${esc(price.heading)}</h2><p>${esc(price.text)}</p><p>${link(s.path, `More about ${s.name.toLowerCase()}`)}</p></div></div></section>` : ''}${section(`Also in ${t.name}`, serviceCards(services.filter((x) => x !== s).map((x) => [servicePath(x), x.name, x])))}${c.towns.length > 1 ? section(`${s.name} elsewhere in ${c.county}`, townList(c.towns.filter((x) => x !== t).map((x) => [`${x.path}${slug(s.name)}/`, x.name]))) : ''}`,
      });
    }
  }
}
page({
  path: '/about/', crumbs: [['About', '/about/']], title: `About ${biz.name} | ${place}`,
  description: `Who ${biz.name} is, what we do in ${biz.areaName}.`,
  body: `${top([['About', '/about/']], `About ${biz.name}`, `<p>${esc(biz.summary)}</p>`)}<section><div class="wrap"><h2>What we do</h2>${serviceList}${serving}</div></section>
${reviews.length ? `<section><div class="wrap text"><h2>How reviews are published</h2><p>${esc(biz.name)} owns and runs this site. Each review shows its date and where it came from, in the customer's own words. ${biz.showsEveryReview ? 'We publish every review we receive, including critical ones.' : 'We show a selection, not every review we have received.'}</p>${biz.profiles.length ? `<p>You can also read our reviews on ${biz.profiles.map((p) => link(p.url, p.name)).join(', ')}.</p>` : ''}</div></section>` : ''}${quote({ path: '/about/' })}`,
});
if (biz.leaveReviewUrl) page({
  path: '/leave-a-review/', crumbs: [['Leave a review', '/leave-a-review/']], title: `Leave a Review for ${biz.name}`,
  description: `Had work done by ${biz.name}? Share how it went.`,
  body: `${top([['Leave a review', '/leave-a-review/']], `Leave a review for ${biz.name}`, `<p>Good or bad, an honest review helps your neighbors and helps us. It helps to say what we did, which town you are in, and how it turned out.</p>${link(biz.leaveReviewUrl, 'Write your review', 'btn')}`)}`,
});
page({ path: '/404.html', index: false, title: `Page not found | ${biz.name}`, description: 'Page not found.', body: top(null, 'That page is not here', `<p>${link('/locations/', 'Find your town')} or ${link('/', 'go to the home page')}.</p>`) });

writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `<url><loc>${esc(p.url)}</loc>${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);
writeFileSync(join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`);
if (noLocalText.length) console.log(`${noLocalText.length} town pages have no local text or review yet. Google may ignore pages that differ only by town name.${process.argv.includes('--missing') ? '\n- ' + noLocalText.join('\n- ') : ' Add --missing to list them.'}`);
console.log(`Built ${pages.length} pages into ${out}`);
