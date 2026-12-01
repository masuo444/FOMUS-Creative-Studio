import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { pick } from '@/lib/security'

// Fields a facility owner/admin may edit. Billing (plan, stripe_*), ownership and
// activation flags are managed server-side only (Stripe webhook / service role).
const EDITABLE_FIELDS = [
  'name', 'description', 'timezone', 'default_language', 'supported_languages',
  'address', 'phone', 'website_url', 'logo_url', 'business_hours',
  'line_channel_secret', 'line_channel_access_token', 'line_bot_active',
  'ai_tone', 'ai_greeting_ja', 'ai_greeting_en', 'settings',
] as const

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: facility, error } = await supabase
    .from('facilities')
    .select('*')
    .eq('id', id)
    .single()

  if (error || !facility) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  return NextResponse.json(facility)
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await request.json()
  const updates = pick(body ?? {}, EDITABLE_FIELDS)

  const { data, error } = await supabase
    .from('facilities')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()

  if (error) {
    console.error('Facility update error:', error)
    return NextResponse.json({ error: 'Update failed' }, { status: 500 })
  }

  return NextResponse.json(data)
}
