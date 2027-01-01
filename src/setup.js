// Creates the database tables and fills them with the website's default content.
// Safe to run more than once: it never overwrites content you have already edited.
//   npm run setup
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import bcrypt from 'bcryptjs'
import { config } from './config.js'
import { parseJson, pool, query, tbl } from './db.js'
import { ensureSchema } from './schema.js'
import { saveMenu, savePage, saveSettings, saveSocial } from './content.js'
import { createProject } from './projects.js'
import { createService } from './services.js'

// The default content lives with the website, so the site and the database start out the same.
const defaultsFile = path.join(config.frontendDir, 'src', 'content', 'defaults.js')
let defaults
try {
  defaults = await import(pathToFileURL(defaultsFile).href)
} catch (err) {
  console.error(`Could not read ${defaultsFile}. Run setup from the full project (website + backend).`)
  console.error(err.message)
  process.exit(1)
}

const count = async (table) => Number((await query(`SELECT COUNT(*) n FROM ${table}`))[0].n)

// Texts that earlier versions of the website started with. A page that still has one of them (never edited)
// gets the current default text instead (rewritten for search engines, see the SEO workbook). Texts edited in
// the admin panel are never touched.
const previousDefaults = {
  home: {
    introText: [
      'At our company, we value customer satisfaction and flexibility. That is why we offer multiple options to the client, depending on their needs, preferences and budget. We can customize our services and products to suit any situation and deliver high-quality results.',
      'Whether you are looking for a simple solution or a complex one, we have the expertise and the resources to make it happen. We invite you to explore our website and contact us for a free consultation.',
    ],
  },
  about: {
    intro: '',
    introText: [
      'At our company, we value customer satisfaction and flexibility. That is why we offer multiple options to the client, depending on their needs, preferences and budget. We can customize our services and products to suit any situation and deliver high-quality results.',
      'Whether you are looking for a simple solution or a complex one, we have the expertise and the resources to make it happen. We invite you to explore our website and contact us for a free consultation. We are confident that you will find the best option for your project with us.',
    ],
  },
  contact: {
    intro:
      'Whether you are looking for a simple solution or a complex one, we have the expertise and the resources to make it happen. Send us a message for a free consultation.',
  },
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// Built-in images live in the FTP media folder once `npm run media` has run: use those copies for new content too.
const mediaPath = (p) => (config.ftp && typeof p === 'string' && p.startsWith('/img/') ? config.ftp.publicUrl + p : p)

// A saved page gets the fields added to the website since it was saved, and unchanged old default texts are
// updated. Returns the number of fields changed.
async function upgradePage(slug, content) {
  const title = defaults.pageTitles[slug] || slug
  const [row] = await query(`SELECT content FROM ${tbl.pages} WHERE slug = ?`, [slug])
  if (!row) {
    await savePage(slug, title, content)
    return Object.keys(content).length
  }
  const saved = parseJson(row.content, {})
  const next = { ...saved }
  let changed = 0
  for (const [key, value] of Object.entries(content)) {
    const old = previousDefaults[slug]?.[key]
    if (!(key in saved) || (old !== undefined && same(saved[key], old) && !same(saved[key], value))) {
      next[key] = value
      changed++
    }
  }
  if (changed) await savePage(slug, title, next)
  return changed
}

try {
  console.log(`Connecting to ${config.db.database} on ${config.db.host} (tables "${config.tablePrefix}*")...`)
  await ensureSchema()
  console.log('✓ Tables ready')

  await saveSettings(defaults.settings, { onlyMissing: true })
  console.log('✓ Settings')

  if ((await count(tbl.menu_items)) === 0) {
    await saveMenu(defaults.menu)
    console.log('✓ Header menu added')
  }

  if ((await count(tbl.social_links)) === 0) {
    await saveSocial(defaults.social)
    console.log('✓ Social accounts added (add your links in the admin panel)')
  }

  let pageFields = 0
  for (const [slug, content] of Object.entries(defaults.pages)) pageFields += await upgradePage(slug, content)
  console.log(`✓ Page content${pageFields ? ` (${pageFields} new or updated fields, e.g. SEO)` : ''}`)

  if ((await count(tbl.services)) === 0) {
    for (const [i, service] of (defaults.services || []).entries()) {
      await createService({ position: i + 1, ...service, coverImage: mediaPath(service.coverImage) })
    }
    console.log(`✓ ${defaults.services?.length || 0} services added`)
  }

  if ((await count(tbl.projects)) === 0) {
    for (const [i, project] of (defaults.projects || []).entries()) {
      await createProject({ position: i + 1, ...project })
    }
    console.log(`✓ ${defaults.projects?.length || 0} projects added`)
  }

  if ((await count(tbl.users)) === 0) {
    const { email, password } = config.admin
    if (!email || !password || password.length < 8) {
      console.log('! No admin created: set ADMIN_EMAIL and ADMIN_PASSWORD (8+ characters) in .env, then run setup again.')
    } else {
      await query(`INSERT INTO ${tbl.users} (name, email, password_hash) VALUES (?, ?, ?)`, [
        'Admin',
        email.toLowerCase(),
        await bcrypt.hash(password, 12),
      ])
      console.log(`✓ Admin account created: ${email}`)
    }
  }

  console.log('Done.')
} catch (err) {
  console.error('Setup failed:', err.code || '', err.message)
  if (err.code === 'ETIMEDOUT' || err.code === 'ECONNREFUSED' || err.code === 'ER_ACCESS_DENIED_ERROR') {
    console.error('Check DB_HOST / DB_USER / DB_PASSWORD in .env. For Hostinger from your own computer, allow your IP under Databases > Remote MySQL.')
  }
  process.exitCode = 1
} finally {
  await pool.end()
}
