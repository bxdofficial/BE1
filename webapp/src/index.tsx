import { Hono } from 'hono'
import { logger } from 'hono/logger'
import type { Bindings } from './lib/types'
import { getCurrentUser, login, logout, requireAuth, changePassword } from './lib/auth'
import { renderLogin, renderDashboard } from './lib/admin-html'
import { renderHome } from './lib/render'
import * as data from './lib/data'

const app = new Hono<{ Bindings: Bindings }>()
app.use('*', logger())

// =========================================================================
// PUBLIC HOMEPAGE
// =========================================================================
app.get('/', async (c) => {
  const pageData = await data.getPageData(c.env.DB)
  // resolve logo
  const logo = await data.getImage(c.env.DB, 'logo')
  const logoUrl = logo?.data_url || '/static/logo.svg'
  return c.html(renderHome({ ...pageData, logoUrl }))
})

// Public image endpoint: serve image content by id (so frontend can use a URL)
app.get('/images/:id', async (c) => {
  const id = c.req.param('id')
  const img = await data.getImage(c.env.DB, id)
  if (!img) return c.notFound()
  // Redirect to data URL OR if it's already a URL just redirect
  if (img.data_url.startsWith('data:')) {
    // parse data URL
    const match = img.data_url.match(/^data:([^;]+);base64,(.+)$/)
    if (match) {
      const mime = match[1]
      const b64 = match[2]
      const binary = atob(b64)
      const len = binary.length
      const bytes = new Uint8Array(len)
      for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i)
      return new Response(bytes, {
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'public, max-age=300',
        },
      })
    }
  }
  return c.redirect(img.data_url)
})

// =========================================================================
// ADMIN AUTH
// =========================================================================
app.get('/admin/login', async (c) => {
  const u = await getCurrentUser(c)
  if (u) return c.redirect('/admin')
  return c.html(renderLogin())
})

app.post('/admin/login', async (c) => {
  const form = await c.req.parseBody()
  const username = String(form.username || '')
  const password = String(form.password || '')
  if (!username || !password) {
    return c.html(renderLogin('من فضلك أدخل اسم المستخدم وكلمة المرور'))
  }
  const result = await login(c, username, password)
  if (!result) {
    return c.html(renderLogin('اسم المستخدم أو كلمة المرور غير صحيحة'))
  }
  return c.redirect('/admin')
})

app.post('/admin/logout', async (c) => {
  await logout(c)
  return c.redirect('/admin/login')
})

// =========================================================================
// ADMIN DASHBOARD
// =========================================================================
app.get('/admin', requireAuth, async (c) => {
  const user = await getCurrentUser(c)
  return c.html(renderDashboard(user!.username))
})

// =========================================================================
// API: All admin APIs require auth
// =========================================================================
const api = new Hono<{ Bindings: Bindings }>()
api.use('*', requireAuth)

// --- Settings ---
api.get('/settings', async (c) => {
  const all = await data.getAllSettings(c.env.DB)
  return c.json({ settings: all })
})
api.put('/settings', async (c) => {
  const body = await c.req.json<{ settings: Record<string, string> }>()
  if (!body?.settings) return c.json({ error: 'missing settings' }, 400)
  const stmts = Object.entries(body.settings).map(([k, v]) =>
    c.env.DB.prepare(
      `INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    ).bind(k, v ?? '')
  )
  if (stmts.length > 0) await c.env.DB.batch(stmts)
  return c.json({ ok: true, count: stmts.length })
})

// --- Generic CRUD for list-style sections ---
const listTables = {
  features: ['icon', 'gradient', 'title', 'description', 'sort_order', 'is_visible'],
  future_cards: ['icon', 'title', 'description', 'badge', 'sort_order', 'is_visible'],
  steps: ['step_num', 'icon', 'title', 'description', 'sort_order', 'is_visible'],
  faqs: ['question', 'answer', 'sort_order', 'is_visible'],
  roles: ['group_name', 'label', 'color', 'sort_order', 'is_visible'],
  stats: ['icon', 'number', 'label', 'sort_order', 'is_visible'],
  safety_points: ['icon', 'text', 'sort_order', 'is_visible'],
  marquee_items: ['icon', 'label', 'sort_order', 'is_visible'],
} as const

type TableName = keyof typeof listTables

function isTable(x: string): x is TableName {
  return x in listTables
}

api.get('/list/:table', async (c) => {
  const t = c.req.param('table')
  if (!isTable(t)) return c.json({ error: 'unknown table' }, 404)
  const rows = await data.listAll<any>(c.env.DB, t)
  return c.json({ items: rows })
})

api.post('/list/:table', async (c) => {
  const t = c.req.param('table')
  if (!isTable(t)) return c.json({ error: 'unknown table' }, 404)
  const fields = listTables[t]
  const body = await c.req.json<Record<string, any>>()
  const cols = fields.filter((f) => body[f] !== undefined)
  if (cols.length === 0) return c.json({ error: 'no fields' }, 400)
  const placeholders = cols.map(() => '?').join(',')
  const values = cols.map((f) => body[f])
  const res = await c.env.DB.prepare(
    `INSERT INTO ${t} (${cols.join(',')}) VALUES (${placeholders})`
  )
    .bind(...values)
    .run()
  return c.json({ ok: true, id: res.meta?.last_row_id })
})

api.put('/list/:table/:id', async (c) => {
  const t = c.req.param('table')
  const id = c.req.param('id')
  if (!isTable(t)) return c.json({ error: 'unknown table' }, 404)
  const fields = listTables[t]
  const body = await c.req.json<Record<string, any>>()
  const cols = fields.filter((f) => body[f] !== undefined)
  if (cols.length === 0) return c.json({ error: 'no fields' }, 400)
  const setClause = cols.map((c) => `${c} = ?`).join(',')
  const values = cols.map((f) => body[f])
  await c.env.DB.prepare(`UPDATE ${t} SET ${setClause} WHERE id = ?`)
    .bind(...values, id)
    .run()
  return c.json({ ok: true })
})

api.delete('/list/:table/:id', async (c) => {
  const t = c.req.param('table')
  const id = c.req.param('id')
  if (!isTable(t)) return c.json({ error: 'unknown table' }, 404)
  await c.env.DB.prepare(`DELETE FROM ${t} WHERE id = ?`).bind(id).run()
  return c.json({ ok: true })
})

// Reorder endpoint
api.post('/list/:table/reorder', async (c) => {
  const t = c.req.param('table')
  if (!isTable(t)) return c.json({ error: 'unknown table' }, 404)
  const body = await c.req.json<{ order: number[] }>()
  if (!Array.isArray(body.order)) return c.json({ error: 'bad order' }, 400)
  const stmts = body.order.map((id, idx) =>
    c.env.DB.prepare(`UPDATE ${t} SET sort_order = ? WHERE id = ?`).bind(idx + 1, id)
  )
  if (stmts.length) await c.env.DB.batch(stmts)
  return c.json({ ok: true })
})

// --- Images ---
api.get('/images', async (c) => {
  const list = await data.listImages(c.env.DB)
  return c.json({ items: list })
})

api.get('/images/:id', async (c) => {
  const img = await data.getImage(c.env.DB, c.req.param('id'))
  if (!img) return c.json({ error: 'not found' }, 404)
  return c.json({ item: img })
})

api.put('/images/:id', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json<{
    name?: string
    description?: string
    data_url?: string
    mime_type?: string
    size_bytes?: number
  }>()
  // Get existing or default
  const existing = await data.getImage(c.env.DB, id)
  const name = body.name ?? existing?.name ?? id
  const description = body.description ?? existing?.description ?? null
  const dataUrl = body.data_url ?? existing?.data_url ?? ''
  if (!dataUrl) return c.json({ error: 'data_url required' }, 400)
  // Limit data URL size (~ 2MB after base64 = 1.5MB binary)
  if (dataUrl.length > 2_500_000) {
    return c.json({ error: 'image too large (max ~1.5MB)' }, 413)
  }
  const mime = body.mime_type ?? existing?.mime_type ?? null
  const size = body.size_bytes ?? existing?.size_bytes ?? dataUrl.length
  await data.saveImage(c.env.DB, id, name, description, dataUrl, mime, size)
  return c.json({ ok: true })
})

api.delete('/images/:id', async (c) => {
  await data.deleteImageRow(c.env.DB, c.req.param('id'))
  return c.json({ ok: true })
})

// --- Change password ---
api.post('/account/password', async (c) => {
  const body = await c.req.json<{ current: string; next: string }>()
  if (!body?.current || !body?.next || body.next.length < 6) {
    return c.json({ error: 'كلمة السر الجديدة لازم 6 أحرف على الأقل' }, 400)
  }
  const user = await getCurrentUser(c)
  if (!user) return c.json({ error: 'unauthorized' }, 401)
  // verify current
  const check = await login(c, user.username, body.current)
  if (!check) return c.json({ error: 'كلمة السر الحالية غير صحيحة' }, 400)
  await changePassword(c, user.username, body.next)
  return c.json({ ok: true })
})

// --- Stats summary for overview tab ---
api.get('/overview', async (c) => {
  const [features, future, steps, faqs, roles, images, marquee] = await Promise.all([
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM features').first<{ n: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM future_cards').first<{ n: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM steps').first<{ n: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM faqs').first<{ n: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM roles').first<{ n: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM images').first<{ n: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM marquee_items').first<{ n: number }>(),
  ])
  return c.json({
    features: features?.n || 0,
    future: future?.n || 0,
    steps: steps?.n || 0,
    faqs: faqs?.n || 0,
    roles: roles?.n || 0,
    images: images?.n || 0,
    marquee: marquee?.n || 0,
  })
})

app.route('/api', api)

// 404 fallback
app.notFound((c) => c.text('Not found', 404))

export default app
