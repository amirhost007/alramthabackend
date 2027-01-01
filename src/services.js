// The company's services (Civil, Architectural, Mechanical, Electrical engineering, Project management...).
// Each published service has its own page at /services/<slug>, with its own SEO settings.
import { parseJson, query, tbl } from './db.js'
import { imagePath, uniqueSlug } from './projects.js'
import { bool, cleanSeoFields, int, str, strList, HttpError } from './util.js'

const toService = (r) => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  heading: r.heading || '',
  summary: r.summary,
  body: r.body || '',
  features: parseJson(r.features, []),
  icon: r.icon || '',
  coverImage: r.cover_image,
  seo: cleanSeoFields(parseJson(r.seo, {})),
  published: !!r.is_published,
  position: r.position,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const ORDER = 'ORDER BY position ASC, id ASC'

export async function listServices({ publishedOnly = true } = {}) {
  const rows = await query(`SELECT * FROM ${tbl.services} ${publishedOnly ? 'WHERE is_published = 1' : ''} ${ORDER}`)
  return rows.map(toService)
}

export async function getServiceBySlug(slug) {
  const [row] = await query(`SELECT * FROM ${tbl.services} WHERE slug = ? AND is_published = 1`, [str(slug, 160)])
  return row ? toService(row) : null
}

export async function getService(id) {
  const [row] = await query(`SELECT * FROM ${tbl.services} WHERE id = ?`, [int(id)])
  return row ? toService(row) : null
}

function clean(data) {
  const title = str(data.title, 200)
  if (!title) throw new HttpError(400, 'Please give the service a name.')
  const icon = str(data.icon, 40)
  return {
    title,
    heading: str(data.heading, 200),
    summary: str(data.summary, 500),
    body: str(data.body, 20000),
    features: JSON.stringify(strList(data.features, 300).slice(0, 30)),
    icon: /^[a-zA-Z]+$/.test(icon) ? icon : '',
    cover_image: imagePath(data.coverImage),
    seo: JSON.stringify(cleanSeoFields(data.seo)),
    is_published: bool(data.published) ? 1 : 0,
    position: int(data.position, 0),
  }
}

export async function createService(data) {
  const row = clean(data)
  row.slug = await uniqueSlug(data.slug || row.title, 0, tbl.services)
  const res = await query(`INSERT INTO ${tbl.services} SET ?`, [row])
  return getService(res.insertId)
}

export async function updateService(id, data) {
  const existing = await getService(id)
  if (!existing) throw new HttpError(404, 'Service not found.')
  const row = clean(data)
  row.slug = await uniqueSlug(data.slug || existing.slug || row.title, existing.id, tbl.services)
  await query(`UPDATE ${tbl.services} SET ? WHERE id = ?`, [row, existing.id])
  return getService(existing.id)
}

export async function deleteService(id) {
  const res = await query(`DELETE FROM ${tbl.services} WHERE id = ?`, [int(id)])
  if (!res.affectedRows) throw new HttpError(404, 'Service not found.')
}
