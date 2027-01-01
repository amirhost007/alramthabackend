import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import cors from 'cors'
import { config } from './config.js'
import { pool } from './db.js'
import { ensureSchema } from './schema.js'
import { buildRobots, buildSitemap, injectHead, loadSeoData, resolveSeo } from './seo.js'
import { withFallback } from './fallback.js'
import publicRoutes, { seoOptions } from './routes/public.js'
import authRoutes from './routes/auth.js'
import adminRoutes from './routes/admin.js'
import { keepAliveStatus, startKeepAlive } from './keep-alive.js'

const app = express()
app.disable('x-powered-by')
app.set('trust proxy', 1)

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
  })
  next()
})

// Only needed when the website and the API are on different domains.
if (config.corsOrigins.length) app.use('/api', cors({ origin: config.corsOrigins }))

app.use(express.json({ limit: '1mb' }))

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1')
    res.json({ ok: true, database: 'connected', keepAlive: keepAliveStatus() })
  } catch (err) {
    res.status(503).json({ ok: false, database: err.code || 'error', keepAlive: keepAliveStatus() })
  }
})

app.use('/api', publicRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }))

app.use('/uploads', express.static(config.uploadsDir, { maxAge: '30d', fallthrough: false }))

// robots.txt and sitemap.xml are made from the admin panel's SEO settings and the published pages (seo.js).
const siteOrigin = (req) => `${req.protocol}://${req.get('host')}`
app.get('/robots.txt', async (req, res) => {
  const data = await withFallback('seo-data', res, loadSeoData)
  res.type('text/plain').set('Cache-Control', 'public, max-age=600').send(buildRobots(data, seoOptions(req, siteOrigin(req))))
})
app.get('/sitemap.xml', async (req, res) => {
  const data = await withFallback('seo-data', res, loadSeoData)
  res.type('application/xml').set('Cache-Control', 'public, max-age=600').send(buildSitemap(data, seoOptions(req, siteOrigin(req))))
})

// Serve the built React app (frontend/dist) if it exists, so one Node app runs the whole site.
// Each page's HTML gets its own title, description, canonical link, Open Graph and schema.org tags,
// so search engines and link previews see them without running JavaScript.
const indexFile = path.join(config.frontendDist, 'index.html')
if (fs.existsSync(indexFile)) {
  app.get('/index.html', (req, res) => res.redirect(301, '/'))
  app.use(express.static(config.frontendDist, { index: false, maxAge: '1h' }))
  app.use(async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    let html
    try {
      html = await fs.promises.readFile(indexFile, 'utf8')
    } catch (err) {
      return next(err)
    }
    try {
      const data = await withFallback('seo-data', res, loadSeoData)
      const info = resolveSeo(data, req.path, seoOptions(req, siteOrigin(req)))
      if (info.redirect) return res.redirect(301, info.redirect + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''))
      res.status(info.status || 200)
      html = injectHead(html, info)
    } catch (err) {
      console.error('SEO tags left out:', err.code || err.message) // the page still works with the default tags
    }
    res.set('Cache-Control', 'no-cache').type('html').send(html)
  })
}

// Errors: send a short message, never a stack trace.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  let status = err.status || err.statusCode || 500
  let message = status < 500 ? err.message : 'Something went wrong. Please try again.'
  if (err.code === 'LIMIT_FILE_SIZE') [status, message] = [400, 'That image is too large (max 8 MB).']
  else if (err.type === 'entity.parse.failed') [status, message] = [400, 'Invalid request.']
  else if (err.code === 'ENOENT' && req.path.startsWith('/uploads')) [status, message] = [404, 'Not found.']
  else if (err.code === 'ECONNREFUSED' || err.code === 'ETIMEDOUT' || err.code === 'ER_ACCESS_DENIED_ERROR') {
    status = 503
    message = 'The database is not reachable right now.'
  }
  if (status >= 500) console.error(err)
  res.status(status).json({ error: message })
})

app.listen(config.port, () => {
  console.log(`Backend running on http://localhost:${config.port} (tables "${config.tablePrefix}*")`)
  startKeepAlive()
  // Adds tables and columns that newer versions need (e.g. services, SEO fields). Never changes content.
  ensureSchema().catch((err) => console.error('Could not check the database tables:', err.code || err.message))
})
