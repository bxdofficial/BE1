// Simple auth using Web Crypto (works in Cloudflare Workers)
import type { Context, Next } from 'hono'
import { getCookie, deleteCookie, setCookie } from 'hono/cookie'
import type { Bindings } from './types'

const SALT = 'byteegypt-salt-2026'
export const SESSION_COOKIE = 'be_session'
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7 // 7 days

export async function hashPassword(password: string): Promise<string> {
  const data = new TextEncoder().encode(password + SALT)
  const buf = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function generateToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function login(c: Context<{ Bindings: Bindings }>, username: string, password: string) {
  const hash = await hashPassword(password)
  const user = await c.env.DB.prepare(
    'SELECT id, username FROM admin_users WHERE username = ? AND password_hash = ?'
  )
    .bind(username, hash)
    .first<{ id: number; username: string }>()
  if (!user) return null
  const token = generateToken()
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString()
  await c.env.DB.prepare(
    'INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)'
  )
    .bind(token, user.id, expiresAt)
    .run()
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: false,
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  })
  return { user, token }
}

export async function logout(c: Context<{ Bindings: Bindings }>) {
  const token = getCookie(c, SESSION_COOKIE)
  if (token) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run()
  }
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
}

export async function getCurrentUser(c: Context<{ Bindings: Bindings }>) {
  const token = getCookie(c, SESSION_COOKIE)
  if (!token) return null
  const row = await c.env.DB.prepare(
    `SELECT s.token, s.expires_at, u.id AS user_id, u.username
     FROM sessions s
     INNER JOIN admin_users u ON u.id = s.user_id
     WHERE s.token = ? AND datetime(s.expires_at) > datetime('now')`
  )
    .bind(token)
    .first<{ token: string; expires_at: string; user_id: number; username: string }>()
  if (!row) return null
  return { id: row.user_id, username: row.username }
}

export async function requireAuth(c: Context<{ Bindings: Bindings }>, next: Next) {
  const user = await getCurrentUser(c)
  if (!user) {
    // For API requests return JSON; for pages redirect
    const accept = c.req.header('accept') || ''
    if (accept.includes('application/json') || c.req.path.startsWith('/api/')) {
      return c.json({ error: 'unauthorized' }, 401)
    }
    return c.redirect('/admin/login')
  }
  c.set('user' as never, user)
  await next()
}

export async function changePassword(
  c: Context<{ Bindings: Bindings }>,
  username: string,
  newPassword: string
) {
  const hash = await hashPassword(newPassword)
  await c.env.DB.prepare('UPDATE admin_users SET password_hash = ? WHERE username = ?')
    .bind(hash, username)
    .run()
}
