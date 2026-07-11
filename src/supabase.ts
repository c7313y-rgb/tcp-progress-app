import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isSupabaseConfigured = Boolean(url && key)

// Only reject obviously wrong values here. Publishable keys are opaque and
// their exact length can vary; validity is ultimately determined by Supabase.
export const supabaseKeyLooksValid = Boolean(
  key &&
    (key.startsWith('eyJ') || key.startsWith('sb_publishable_')),
)

export const supabaseUrl = url ?? ''
export const supabase = isSupabaseConfigured ? createClient(url!, key!) : null
