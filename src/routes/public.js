import { Router } from 'express'
import { getMenu, getPages, getSettings, getSocial } from '../content.js'
import { getProjectBySlug, listProjects } from '../projects.js'
import { getServiceBySlug, listServices } from '../services.js'
import { buildRobots, buildSitemap, loadSeoData, renderHead, resolveSeo } from '../seo.js'
import { query, tbl } from '../db.js'
import { rateLimit } from '../auth.js'
import { withFallback } from '../fallback.js'
import { str } from '../util.js'

const router = Router()

// The website's address as the visitor used it (sent by the website and by index.php), and this backend's own.
export const seoOptions = (req, origin = req.query.origin) => ({
  origin: str(origin, 200),
  apiOrigin: `${req.protocol}://${req.get('host')}`,
})

// The website's content requests answer with the last good copy if the database has a problem (fallback.js).

// Everything the website needs on first load, in one request.
router.get('/site', async (req, res) => {
  const site = await withFallback('site', res, async () => {
    const [settings, menu, social, pages] = await Promise.all([getSettings(), getMenu(), getSocial(), getPages()])
    return { settings, menu, social, pages: Object.fromEntries(pages.map((p) => [p.slug, p.content])) }
  })
  res.set('Cache-Control', 'no-cache')
  res.json(site)
})

router.get('/projects', async (req, res) => {
  const projects = await withFallback('projects', res, async () =>
    (await listProjects({ publishedOnly: true })).map(({ body, gallery, seo, ...p }) => p),
  )
  res.json(projects)
})

router.get('/projects/:slug', async (req, res) => {
  const slug = str(req.params.slug, 160)
  const project = await withFallback(`project-${slug}`, res, () => getProjectBySlug(slug))
  if (!project) return res.status(404).json({ error: 'Project not found.' })
  res.json(project)
})

router.get('/services', async (req, res) => {
  const services = await withFallback('services', res, async () =>
    (await listServices({ publishedOnly: true })).map(({ body, features, seo, ...s }) => s),
  )
  res.json(services)
})

router.get('/services/:slug', async (req, res) => {
  const slug = str(req.params.slug, 160)
  const service = await withFallback(`service-${slug}`, res, () => getServiceBySlug(slug))
  if (!service) return res.status(404).json({ error: 'Service not found.' })
  res.json(service)
})

/* ---------- SEO (see seo.js) ---------- */

// Title, description, canonical, Open Graph and schema.org tags for one address of the website.
// With html=1 (index.php on the hosting) also as ready HTML for the <head>.
router.get('/seo', async (req, res) => {
  const data = await withFallback('seo-data', res, loadSeoData)
  const info = resolveSeo(data, str(req.query.path, 300) || '/', seoOptions(req))
  res.set('Cache-Control', 'no-cache')
  res.json(req.query.html ? { ...info, head: renderHead(info) } : info)
})

router.get('/seo/sitemap.xml', async (req, res) => {
  const data = await withFallback('seo-data', res, loadSeoData)
  res.type('application/xml').set('Cache-Control', 'public, max-age=600').send(buildSitemap(data, seoOptions(req)))
})

router.get('/seo/robots.txt', async (req, res) => {
  const data = await withFallback('seo-data', res, loadSeoData)
  res.type('text/plain').set('Cache-Control', 'public, max-age=600').send(buildRobots(data, seoOptions(req)))
})

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

router.post(
  '/enquiries',
  rateLimit({ windowMs: 10 * 60 * 1000, max: 5, message: 'Too many messages. Please try again in a few minutes.' }),
  async (req, res) => {
    const b = req.body || {}
    // Hidden "website" field: real visitors leave it empty, bots fill it in.
    if (str(b.website)) return res.status(201).json({ ok: true })
    const data = {
      name: str(b.name, 160),
      email: str(b.email, 190),
      phone: str(b.phone, 60),
      company: str(b.company, 160),
      service: str(b.service, 160),
      message: str(b.message, 5000),
    }
    if (!data.name || !EMAIL_RE.test(data.email) || !data.message) {
      return res.status(400).json({ error: 'Please fill in your name, a valid email and a message.' })
    }
    await query(`INSERT INTO ${tbl.enquiries} SET ?`, [data])
    res.status(201).json({ ok: true })
  },
)

export default router
