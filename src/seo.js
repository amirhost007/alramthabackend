// Search-engine tags for every address of the website: title, description, keywords, canonical link, robots,
// Open Graph / Twitter cards and schema.org data, plus sitemap.xml and robots.txt.
//
// Everything comes from the admin panel: Admin > SEO (site-wide settings), the SEO tab of each page,
// service and project, and Company & contact (name, logo, phone, address for the business details).
// Empty SEO fields fall back to the content itself (page title, intro text, cover photo...).
//
// Used by:
//   GET /api/seo?path=/about          the website (to update the tags when visitors move between pages)
//                                     and public/index.php on the hosting (to put them in the HTML itself)
//   GET /sitemap.xml, /robots.txt     (server.js, and /api/seo/sitemap.xml, /api/seo/robots.txt for index.php)
//   GET /api/admin/seo/overview       Admin > SEO > Overview
import { getPages, getSettings, getSocial } from './content.js'
import { listProjects } from './projects.js'
import { listServices } from './services.js'
import { cleanSeoFields } from './util.js'

/* ---------- data ---------- */

const CACHE_MS = 60 * 1000
let cache = null

// Called after every change in the admin panel, so the new tags show straight away.
export const clearSeoCache = () => {
  cache = null
}

// Everything the tags are made from, kept for a minute.
export async function loadSeoData() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.data
  const [settings, pages, social, projects, services] = await Promise.all([
    getSettings(),
    getPages(),
    getSocial(),
    listProjects({ publishedOnly: true }),
    listServices({ publishedOnly: true }),
  ])
  const data = {
    settings,
    pages: Object.fromEntries(pages.map((p) => [p.slug, p.content])),
    pageDates: Object.fromEntries(pages.map((p) => [p.slug, p.updatedAt])),
    social: social.map((s) => ({ platform: s.platform, url: s.url })),
    projects: projects.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      sector: p.sector,
      location: p.location,
      client: p.client,
      year: p.year,
      summary: p.summary,
      body: p.body,
      coverImage: p.coverImage,
      gallery: p.gallery,
      seo: p.seo,
      updatedAt: p.updatedAt,
    })),
    services: services.map((s) => ({
      id: s.id,
      slug: s.slug,
      title: s.title,
      heading: s.heading,
      summary: s.summary,
      body: s.body,
      coverImage: s.coverImage,
      seo: s.seo,
      updatedAt: s.updatedAt,
    })),
  }
  cache = { at: Date.now(), data }
  return data
}

/* ---------- the website's pages ---------- */

// The fixed pages, in sitemap order. `name` is used when the page has no title of its own.
export const PAGES = [
  { path: '/', slug: 'home', name: 'Home', changefreq: 'weekly', priority: '1.0' },
  { path: '/about', slug: 'about', name: 'About us', changefreq: 'monthly', priority: '0.8' },
  { path: '/services', slug: 'services', name: 'Services', changefreq: 'monthly', priority: '0.9' },
  { path: '/projects', slug: 'projects', name: 'Projects', changefreq: 'weekly', priority: '0.8' },
  { path: '/partners', slug: 'partners', name: 'Partners', changefreq: 'monthly', priority: '0.5' },
  { path: '/contact', slug: 'contact', name: 'Contact', changefreq: 'yearly', priority: '0.7' },
]

// Addresses of the old static website: moved permanently (301), so search engines update their links.
const LEGACY = {
  '/index.html': '/',
  '/index.php': '/',
  '/about.html': '/about',
  '/projects.html': '/projects',
  '/clients.html': '/partners',
  '/clients': '/partners',
  '/contact.html': '/contact',
  '/services.html': '/services',
}

/* ---------- small helpers ---------- */

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const plain = (v) => (typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim()

function firstParagraph(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(/\n\s*\n/)
  return plain(list.find((p) => typeof p === 'string' && p.trim()) || '')
}

// Shortens an automatic description to about `max` characters, at a word boundary.
function clip(text, max = 158) {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`
}

function records(list) {
  return (Array.isArray(list) ? list : [])
    .map((item) => {
      if (isObject(item)) return item
      try {
        return JSON.parse(item)
      } catch {
        return null
      }
    })
    .filter(isObject)
}

const splitList = (text) =>
  String(text || '')
    .split(/[\n;,]+/)
    .map((s) => s.trim())
    .filter(Boolean)

const cleanOrigin = (v) => {
  const url = String(v || '').trim().replace(/\/+$/, '')
  return /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(url) ? url.toLowerCase() : ''
}

// The page's SEO fields, stored in the page content as seoTitle, seoDescription... (Admin > page > SEO tab).
const pageSeo = (page) =>
  cleanSeoFields({
    focusKeyword: page.seoFocusKeyword,
    title: page.seoTitle,
    description: page.seoDescription,
    keywords: page.seoKeywords,
    canonical: page.seoCanonical,
    robots: page.seoRobots,
    ogTitle: page.seoOgTitle,
    ogDescription: page.seoOgDescription,
    ogImage: page.seoOgImage,
  })

function context(data, { origin, apiOrigin } = {}) {
  const settings = isObject(data?.settings) ? data.settings : {}
  const seo = isObject(settings.seo) ? settings.seo : {}
  const company = isObject(settings.company) ? settings.company : {}
  return {
    data,
    seo,
    company,
    offices: Array.isArray(settings.offices) ? settings.offices : [],
    pages: isObject(data?.pages) ? data.pages : {},
    // The address used in canonical links: the one set in Admin > SEO, else the one the visitor used.
    origin: cleanOrigin(seo.siteUrl) || cleanOrigin(origin),
    requestOrigin: cleanOrigin(origin),
    apiOrigin: cleanOrigin(apiOrigin),
    siteName: seo.siteName || company.name || '',
  }
}

// A full web address for an image or page path.
function absolute(ctx, path) {
  if (!path) return ''
  if (/^https?:\/\//i.test(path)) return path
  if (path.startsWith('//')) return `https:${path}`
  if (path.startsWith('/uploads/')) return ctx.apiOrigin ? ctx.apiOrigin + path : ''
  if (path.startsWith('/')) return ctx.origin ? ctx.origin + path : ''
  return ''
}

function fullTitle(ctx, seoTitle, name) {
  if (seoTitle) return seoTitle
  if (!name) return ctx.seo.homeTitle || [ctx.siteName, ctx.company.tagline].filter(Boolean).join(' | ')
  const template = ctx.seo.titleTemplate || (ctx.siteName ? `%s | ${ctx.siteName}` : '%s')
  return template.replace('%s', name)
}

function robotsFor(ctx, choice) {
  if (ctx.seo.indexing === false) return 'noindex, nofollow'
  const parts = String(choice || '').split(',').map((s) => s.trim())
  const follow = parts.includes('nofollow') ? 'nofollow' : 'follow'
  if (parts.includes('noindex')) return `noindex, ${follow}`
  return `index, ${follow}, max-image-preview:large, max-snippet:-1, max-video-preview:-1`
}

/* ---------- schema.org ---------- */

const compact = (obj) =>
  Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)),
  )

const orgId = (ctx) => `${ctx.origin}/#organization`

function organization(ctx, social) {
  const { company, seo } = ctx
  if (!company.name || !ctx.origin) return null
  const office = ctx.offices.find((o) => o?.address) || null
  const areas = splitList(seo.areaServed)
  return compact({
    '@type': seo.businessType || 'ProfessionalService',
    '@id': orgId(ctx),
    name: company.name,
    legalName: company.legalName && company.legalName !== company.name ? company.legalName : undefined,
    url: `${ctx.origin}/`,
    logo: absolute(ctx, company.logo) || undefined,
    image: absolute(ctx, seo.defaultImage || company.logo) || undefined,
    description: plain(company.footerText) || seo.defaultDescription,
    telephone: company.phone,
    email: company.email,
    foundingDate: company.founded ? String(company.founded) : undefined,
    address: office
      ? compact({
          '@type': 'PostalAddress',
          streetAddress: office.address,
          addressLocality: office.city,
          postOfficeBoxNumber: office.poBox,
          addressCountry: seo.country || 'AE',
        })
      : undefined,
    geo:
      seo.latitude && seo.longitude
        ? { '@type': 'GeoCoordinates', latitude: Number(seo.latitude), longitude: Number(seo.longitude) }
        : undefined,
    hasMap: office?.mapUrl,
    areaServed: areas.length ? areas : undefined,
    // "Mo-Fr 09:00-18:00; Sa 09:00-13:00"
    openingHours: String(seo.openingHours || '')
      .split(/[\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean),
    priceRange: seo.priceRange,
    sameAs: social.map((s) => s.url).filter((url) => /^https?:\/\//i.test(url)),
  })
}

function breadcrumbs(ctx, crumbs) {
  if (!ctx.origin || crumbs.length < 2) return null
  return {
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      item: ctx.origin + (c.path === '/' ? '/' : c.path),
    })),
  }
}

/* ---------- building the tags ---------- */

const meta = (name, content) => content && { tag: 'meta', attrs: { name, content } }
const property = (name, content) => content && { tag: 'meta', attrs: { property: name, content } }

function finish(ctx, page) {
  const { path, status = 200, name, seo, description, image, type = 'website', crumbs = [], graph = [] } = page
  const title = fullTitle(ctx, seo.title, name)
  const desc = seo.description || clip(plain(description) || ctx.seo.defaultDescription || plain(ctx.company.footerText))
  let canonical = ''
  if (page.canonical !== false && ctx.origin) {
    canonical = seo.canonical ? (seo.canonical.startsWith('/') ? ctx.origin + seo.canonical : seo.canonical) : ctx.origin + path
  }
  const robots = page.robots || robotsFor(ctx, seo.robots)
  const ogImage = absolute(ctx, seo.ogImage || image || ctx.seo.defaultImage || ctx.company.logo)
  const ogTitle = seo.ogTitle || title
  const ogDescription = seo.ogDescription || desc
  const keywords = seo.keywords || ctx.seo.defaultKeywords || ''

  const tags = [
    meta('description', desc),
    meta('keywords', keywords),
    meta('robots', robots),
    canonical && { tag: 'link', attrs: { rel: 'canonical', href: canonical } },
    property('og:type', type),
    property('og:site_name', ctx.siteName),
    property('og:title', ogTitle),
    property('og:description', ogDescription),
    property('og:url', canonical),
    property('og:image', ogImage),
    property('og:image:alt', ogImage && ogTitle),
    meta('twitter:card', ogImage ? 'summary_large_image' : 'summary'),
    meta('twitter:site', ctx.seo.twitterSite),
    meta('twitter:title', ogTitle),
    meta('twitter:description', ogDescription),
    meta('twitter:image', ogImage),
    meta('google-site-verification', ctx.seo.googleVerification),
    meta('msvalidate.01', ctx.seo.bingVerification),
  ].filter(Boolean)

  const nodes =
    status === 200 ? [organization(ctx, ctx.data?.social || []), ...graph, breadcrumbs(ctx, crumbs)].filter(Boolean) : []

  return {
    status,
    path,
    title,
    description: desc,
    keywords,
    canonical,
    robots,
    image: ogImage,
    // For the checks in Admin > SEO.
    focusKeyword: seo.focusKeyword,
    h1: plain(page.h1),
    firstText: plain(page.firstText),
    custom: { title: !!seo.title, description: !!seo.description, image: !!seo.ogImage },
    tags,
    jsonLd: nodes.length ? { '@context': 'https://schema.org', '@graph': nodes } : null,
  }
}

function pageMeta(ctx, route) {
  const page = isObject(ctx.pages[route.slug]) ? ctx.pages[route.slug] : {}
  const common = isObject(ctx.pages.common) ? ctx.pages.common : {}
  const seo = pageSeo(page)
  const name = plain(page.title) || route.name
  const isHome = route.slug === 'home'
  const firstText = isHome || route.slug === 'about' ? firstParagraph(page.introText) : plain(page.intro)
  const image = isHome
    ? records(page.heroSlides).find((s) => s.image)?.image || page.introImage
    : page.bannerImage || page.image || common.pageHeaderImage
  const graph = []
  if (isHome && ctx.origin) {
    graph.push({
      '@type': 'WebSite',
      '@id': `${ctx.origin}/#website`,
      url: `${ctx.origin}/`,
      name: ctx.siteName,
      inLanguage: 'en',
      publisher: { '@id': orgId(ctx) },
    })
  }
  return finish(ctx, {
    path: route.path,
    name: isHome ? '' : name,
    seo,
    description: isHome ? firstText || ctx.company.footerText : firstText || page.mission,
    image,
    h1: isHome ? page.heroHeading || ctx.company.name : page.heading || name,
    firstText,
    crumbs: isHome ? [] : [{ name: 'Home', path: '/' }, { name, path: route.path }],
    graph,
  })
}

const listPageName = (ctx, slug, fallback) => plain(ctx.pages[slug]?.title) || fallback

function projectMeta(ctx, p) {
  const seo = cleanSeoFields(p.seo)
  const kind = [p.sector && `${p.sector} design`, p.location && `in ${p.location}`].filter(Boolean).join(' ')
  const path = `/projects/${p.slug}`
  const listName = listPageName(ctx, 'projects', 'Projects')
  const byline = `${p.title}: ${p.sector ? `${p.sector.toLowerCase()} design` : 'a project'}${p.location ? ` in ${p.location}` : ''} by ${ctx.company.name || ctx.siteName}.`
  const text = plain(p.summary) || firstParagraph(p.body)
  // A one-line summary is too short for Google (120+ characters): say what and where the project is too.
  const description = !text
    ? `${byline} See the project photos and contact our engineers to plan yours.`
    : text.length < 110
      ? `${byline} ${text}`
      : text
  const images = [p.coverImage, ...(Array.isArray(p.gallery) ? p.gallery : [])].map((src) => absolute(ctx, src)).filter(Boolean)
  return finish(ctx, {
    path,
    name: kind ? `${p.title}: ${kind}` : p.title,
    seo,
    description,
    image: p.coverImage,
    type: 'article',
    h1: p.title,
    firstText: plain(p.summary) || firstParagraph(p.body),
    crumbs: [
      { name: 'Home', path: '/' },
      { name: listName, path: '/projects' },
      { name: p.title, path },
    ],
    graph: ctx.origin
      ? [
          compact({
            '@type': 'CreativeWork',
            '@id': `${ctx.origin}${path}#project`,
            name: p.title,
            description,
            url: ctx.origin + path,
            image: images,
            genre: p.sector,
            locationCreated: p.location ? { '@type': 'Place', name: p.location } : undefined,
            dateCreated: /^\d{4}$/.test(p.year || '') ? p.year : undefined,
            creator: { '@id': orgId(ctx) },
          }),
        ]
      : [],
  })
}

function serviceMeta(ctx, s) {
  const seo = cleanSeoFields(s.seo)
  const path = `/services/${s.slug}`
  const listName = listPageName(ctx, 'services', 'Services')
  const description = plain(s.summary) || firstParagraph(s.body)
  const areas = splitList(ctx.seo.areaServed)
  return finish(ctx, {
    path,
    name: s.title,
    seo,
    description,
    image: s.coverImage,
    h1: s.heading || s.title,
    firstText: firstParagraph(s.body) || plain(s.summary),
    crumbs: [
      { name: 'Home', path: '/' },
      { name: listName, path: '/services' },
      { name: s.title, path },
    ],
    graph: ctx.origin
      ? [
          compact({
            '@type': 'Service',
            '@id': `${ctx.origin}${path}#service`,
            name: s.heading || s.title,
            serviceType: s.title,
            description: seo.description || description,
            url: ctx.origin + path,
            image: absolute(ctx, s.coverImage) || undefined,
            areaServed: areas.length ? areas : undefined,
            provider: { '@id': orgId(ctx) },
          }),
        ]
      : [],
  })
}

const notFound = (ctx, path) =>
  finish(ctx, {
    path,
    status: 404,
    name: 'Page not found',
    seo: cleanSeoFields({}),
    robots: 'noindex, follow',
    canonical: false,
  })

// www.example.com <-> example.com: visitors of the other one are sent to the address set in Admin > SEO,
// so search engines see one website, not two copies.
function hostRedirect(ctx) {
  if (!ctx.origin || !ctx.requestOrigin || ctx.origin === ctx.requestOrigin) return ''
  const host = (url) => url.replace(/^https?:\/\//, '')
  const a = host(ctx.origin)
  const b = host(ctx.requestOrigin)
  return a === `www.${b}` || b === `www.${a}` ? ctx.origin : ''
}

// The tags for one address of the website. `origin`: the website's address as the visitor used it;
// `apiOrigin`: this backend's address (for images uploaded without FTP).
export function resolveSeo(data, rawPath, options = {}) {
  const ctx = context(data, options)
  let path = `/${String(rawPath || '/').split(/[?#]/)[0].replace(/^\/+/, '')}`.replace(/\/{2,}/g, '/')
  if (path.length > 300) path = path.slice(0, 300)

  const otherHost = hostRedirect(ctx)
  if (otherHost) return { status: 301, path, redirect: otherHost + path }
  if (path.length > 1 && path.endsWith('/')) return { status: 301, path, redirect: path.replace(/\/+$/, '') }
  const oldProject = /^\/projects-([\w-]+)\.html$/.exec(path)
  const legacy = LEGACY[path] || (oldProject ? `/projects/${oldProject[1]}` : '')
  if (legacy) return { status: 301, path, redirect: legacy }

  if (path === '/admin' || path.startsWith('/admin/')) {
    return {
      status: 200,
      path,
      title: `Admin | ${ctx.siteName}`,
      robots: 'noindex, nofollow',
      tags: [meta('robots', 'noindex, nofollow')],
      jsonLd: null,
    }
  }

  const route = PAGES.find((p) => p.path === path)
  if (route) return pageMeta(ctx, route)

  let match = /^\/projects\/([^/]+)$/.exec(path)
  if (match) {
    const project = (ctx.data?.projects || []).find((p) => p.slug === match[1])
    return project ? projectMeta(ctx, project) : notFound(ctx, path)
  }
  match = /^\/services\/([^/]+)$/.exec(path)
  if (match) {
    const service = (ctx.data?.services || []).find((s) => s.slug === match[1])
    return service ? serviceMeta(ctx, service) : notFound(ctx, path)
  }
  return notFound(ctx, path)
}

/* ---------- HTML ---------- */

const escapeHtml = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const safeJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

// The tags as HTML, for the <head> of index.html. Every tag carries data-seo, so the website can replace them
// when the visitor moves to another page.
export function renderHead(info) {
  if (!info || info.redirect) return ''
  const lines = [`<title>${escapeHtml(info.title)}</title>`]
  for (const t of info.tags || []) {
    const attrs = Object.entries(t.attrs)
      .map(([k, v]) => `${k}="${escapeHtml(v)}"`)
      .join(' ')
    lines.push(`<${t.tag} ${attrs} data-seo />`)
  }
  if (info.jsonLd) lines.push(`<script type="application/ld+json" data-seo>${safeJson(info.jsonLd)}</script>`)
  // Tells the website these tags already belong to this page, so it doesn't ask for them again.
  lines.push(`<meta name="seo-path" content="${escapeHtml(info.path)}" data-seo />`)
  return lines.join('\n    ')
}

// index.html with the page's tags between its <!--seo--> and <!--/seo--> markers (the default tags).
export function injectHead(html, info) {
  const head = renderHead(info)
  if (!head) return html
  const block = /<!--seo-->[\s\S]*?<!--\/seo-->/
  if (block.test(html)) return html.replace(block, () => `<!--seo-->\n    ${head}\n    <!--/seo-->`)
  return html.replace(/<title>[\s\S]*?<\/title>/i, '').replace('</head>', () => `  ${head}\n  </head>`)
}

/* ---------- sitemap.xml and robots.txt ---------- */

const xml = (v) => escapeHtml(v).replace(/'/g, '&apos;')

const isoDate = (v) => {
  const date = v ? new Date(v) : null
  return date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : ''
}

const indexable = (info) => info.status === 200 && info.canonical && !String(info.robots).startsWith('noindex')

export function buildSitemap(data, options = {}) {
  const ctx = context(data, options)
  const entries = new Map()
  const add = (info, extra) => {
    if (!indexable(info) || !info.canonical.startsWith(ctx.origin) || entries.has(info.canonical)) return
    entries.set(info.canonical, { loc: info.canonical, ...extra })
  }

  if (ctx.origin && ctx.seo.indexing !== false) {
    for (const page of PAGES) {
      const info = resolveSeo(data, page.path, options)
      add(info, { lastmod: isoDate(data.pageDates?.[page.slug]), changefreq: page.changefreq, priority: page.priority, images: [info.image] })
    }
    for (const s of data.services || []) {
      const info = resolveSeo(data, `/services/${s.slug}`, options)
      add(info, { lastmod: isoDate(s.updatedAt), changefreq: 'monthly', priority: '0.8', images: [absolute(ctx, s.coverImage)] })
    }
    for (const p of data.projects || []) {
      const info = resolveSeo(data, `/projects/${p.slug}`, options)
      const images = [p.coverImage, ...(p.gallery || [])].map((src) => absolute(ctx, src))
      add(info, { lastmod: isoDate(p.updatedAt), changefreq: 'monthly', priority: '0.6', images })
    }
  }

  const urls = [...entries.values()].map((e) =>
    [
      '  <url>',
      `    <loc>${xml(e.loc)}</loc>`,
      e.lastmod && `    <lastmod>${e.lastmod}</lastmod>`,
      e.changefreq && `    <changefreq>${e.changefreq}</changefreq>`,
      e.priority && `    <priority>${e.priority}</priority>`,
      ...[...new Set((e.images || []).filter(Boolean))]
        .slice(0, 20)
        .map((src) => `    <image:image><image:loc>${xml(src)}</image:loc></image:image>`),
      '  </url>',
    ]
      .filter(Boolean)
      .join('\n'),
  )

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n')
}

export function buildRobots(data, options = {}) {
  const ctx = context(data, options)
  const open = ctx.seo.indexing !== false
  const lines = ['User-agent: *', open ? 'Allow: /' : 'Disallow: /', 'Disallow: /admin']
  if (open && ctx.seo.robotsExtra) lines.push('', ...String(ctx.seo.robotsExtra).split('\n'))
  if (open && ctx.origin) lines.push('', `Sitemap: ${ctx.origin}/sitemap.xml`)
  return `${lines.join('\n')}\n`
}

/* ---------- Admin > SEO > Overview ---------- */

export function seoOverview(data, options = {}) {
  const ctx = context(data, options)
  const item = (kind, key, label, edit, info) => ({
    kind,
    key,
    label,
    edit,
    path: info.path,
    status: info.status,
    title: info.title,
    description: info.description,
    focusKeyword: info.focusKeyword,
    h1: info.h1,
    firstText: info.firstText,
    robots: info.robots,
    canonical: info.canonical,
    image: info.image,
    custom: info.custom,
  })
  const items = [
    ...PAGES.map((p) =>
      item('page', p.slug, plain(ctx.pages[p.slug]?.title) || p.name, `/admin/pages/${p.slug}?part=seo`, resolveSeo(data, p.path, options)),
    ),
    ...(data.services || []).map((s) =>
      item('service', s.id, s.title, `/admin/services/${s.id}?part=seo`, resolveSeo(data, `/services/${s.slug}`, options)),
    ),
    ...(data.projects || []).map((p) =>
      item('project', p.id, p.title, `/admin/projects/${p.id}?part=seo`, resolveSeo(data, `/projects/${p.slug}`, options)),
    ),
  ]
  return { origin: ctx.origin, siteUrlSet: !!cleanOrigin(ctx.seo.siteUrl), indexing: ctx.seo.indexing !== false, items }
}
