// Data access layer — pulls all dynamic content from D1
import type {
  Bindings,
  Feature,
  FutureCard,
  Step,
  Faq,
  Role,
  Stat,
  SafetyPoint,
  MarqueeItem,
  ImageRecord,
} from './types'

export async function getAllSettings(db: D1Database): Promise<Record<string, string>> {
  const res = await db.prepare('SELECT key, value FROM site_settings').all<{ key: string; value: string }>()
  const out: Record<string, string> = {}
  for (const row of res.results || []) out[row.key] = row.value
  return out
}

export async function getSetting(db: D1Database, key: string, fallback = ''): Promise<string> {
  const row = await db.prepare('SELECT value FROM site_settings WHERE key = ?').bind(key).first<{ value: string }>()
  return row?.value ?? fallback
}

export async function setSetting(db: D1Database, key: string, value: string) {
  await db
    .prepare(
      `INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    )
    .bind(key, value)
    .run()
}

export async function listVisible<T>(db: D1Database, table: string): Promise<T[]> {
  const res = await db.prepare(`SELECT * FROM ${table} WHERE is_visible = 1 ORDER BY sort_order ASC, id ASC`).all<T>()
  return (res.results || []) as T[]
}

export async function listAll<T>(db: D1Database, table: string): Promise<T[]> {
  const res = await db.prepare(`SELECT * FROM ${table} ORDER BY sort_order ASC, id ASC`).all<T>()
  return (res.results || []) as T[]
}

export async function getFeatures(db: D1Database, onlyVisible = true) {
  return onlyVisible ? listVisible<Feature>(db, 'features') : listAll<Feature>(db, 'features')
}

export async function getFutureCards(db: D1Database, onlyVisible = true) {
  return onlyVisible ? listVisible<FutureCard>(db, 'future_cards') : listAll<FutureCard>(db, 'future_cards')
}

export async function getSteps(db: D1Database, onlyVisible = true) {
  return onlyVisible ? listVisible<Step>(db, 'steps') : listAll<Step>(db, 'steps')
}

export async function getFaqs(db: D1Database, onlyVisible = true) {
  return onlyVisible ? listVisible<Faq>(db, 'faqs') : listAll<Faq>(db, 'faqs')
}

export async function getRoles(db: D1Database, onlyVisible = true) {
  return onlyVisible ? listVisible<Role>(db, 'roles') : listAll<Role>(db, 'roles')
}

export async function getStats(db: D1Database, onlyVisible = true) {
  return onlyVisible ? listVisible<Stat>(db, 'stats') : listAll<Stat>(db, 'stats')
}

export async function getSafetyPoints(db: D1Database, onlyVisible = true) {
  return onlyVisible
    ? listVisible<SafetyPoint>(db, 'safety_points')
    : listAll<SafetyPoint>(db, 'safety_points')
}

export async function getMarqueeItems(db: D1Database, onlyVisible = true) {
  return onlyVisible
    ? listVisible<MarqueeItem>(db, 'marquee_items')
    : listAll<MarqueeItem>(db, 'marquee_items')
}

export async function getImage(db: D1Database, id: string): Promise<ImageRecord | null> {
  return (
    (await db.prepare('SELECT * FROM images WHERE id = ?').bind(id).first<ImageRecord>()) || null
  )
}

export async function getImageOrDefault(db: D1Database, id: string, fallback: string): Promise<string> {
  const img = await getImage(db, id)
  return img?.data_url || fallback
}

export async function listImages(db: D1Database): Promise<ImageRecord[]> {
  const res = await db.prepare('SELECT id, name, description, mime_type, size_bytes, updated_at FROM images ORDER BY id').all<ImageRecord>()
  return (res.results || []) as ImageRecord[]
}

export async function saveImage(
  db: D1Database,
  id: string,
  name: string,
  description: string | null,
  dataUrl: string,
  mimeType: string | null,
  sizeBytes: number
) {
  await db
    .prepare(
      `INSERT INTO images (id, name, description, data_url, mime_type, size_bytes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         description = excluded.description,
         data_url = excluded.data_url,
         mime_type = excluded.mime_type,
         size_bytes = excluded.size_bytes,
         updated_at = datetime('now')`
    )
    .bind(id, name, description, dataUrl, mimeType, sizeBytes)
    .run()
}

export async function deleteImageRow(db: D1Database, id: string) {
  await db.prepare('DELETE FROM images WHERE id = ?').bind(id).run()
}

// Convenience: collect everything needed to render the homepage
export async function getPageData(db: D1Database) {
  const [settings, features, future, steps, faqs, roles, stats, safety, marquee] = await Promise.all([
    getAllSettings(db),
    getFeatures(db),
    getFutureCards(db),
    getSteps(db),
    getFaqs(db),
    getRoles(db),
    getStats(db),
    getSafetyPoints(db),
    getMarqueeItems(db),
  ])
  // Group roles
  const rolesByGroup: Record<string, Role[]> = {}
  for (const r of roles) {
    if (!rolesByGroup[r.group_name]) rolesByGroup[r.group_name] = []
    rolesByGroup[r.group_name].push(r)
  }
  return { settings, features, future, steps, faqs, rolesByGroup, stats, safety, marquee }
}
