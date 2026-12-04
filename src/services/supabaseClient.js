import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

const urlValid = !!supabaseUrl && !supabaseUrl.includes('your-')
const keyValid =
  !!supabaseKey &&
  !String(supabaseKey).includes('your-') &&
  supabaseKey !== 'your-publishable-key'

if (!urlValid || !keyValid) {
  console.warn('[Supabase] 环境变量未配置，云端功能不可用。请填写 .env')
}

export const supabase = createClient(supabaseUrl ?? '', supabaseKey ?? '')

/** true = 环境变量已填写真实值，云端功能可用 */
export const isSupabaseConfigured = urlValid && keyValid
