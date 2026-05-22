// Cloudflare bindings
export type Bindings = {
  DB: D1Database
}

export type SiteSetting = { key: string; value: string }
export type ImageRecord = {
  id: string
  name: string
  description: string | null
  data_url: string
  mime_type: string | null
  size_bytes: number | null
  updated_at: string
}
export type Feature = {
  id: number
  icon: string
  gradient: string
  title: string
  description: string
  sort_order: number
  is_visible: number
}
export type FutureCard = {
  id: number
  icon: string
  title: string
  description: string
  badge: string
  sort_order: number
  is_visible: number
}
export type Step = {
  id: number
  step_num: number
  icon: string
  title: string
  description: string
  sort_order: number
  is_visible: number
}
export type Faq = {
  id: number
  question: string
  answer: string
  sort_order: number
  is_visible: number
}
export type Role = {
  id: number
  group_name: string
  label: string
  color: string
  sort_order: number
  is_visible: number
}
export type Stat = {
  id: number
  icon: string
  number: string
  label: string
  sort_order: number
  is_visible: number
}
export type SafetyPoint = {
  id: number
  icon: string
  text: string
  sort_order: number
  is_visible: number
}
export type MarqueeItem = {
  id: number
  icon: string
  label: string
  sort_order: number
  is_visible: number
}
