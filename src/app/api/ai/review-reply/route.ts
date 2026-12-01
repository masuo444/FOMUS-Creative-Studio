import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { generateReviewReply } from '@/lib/ai/review-reply-generator'
import { rateLimit } from '@/lib/rate-limit'
import { isUuid } from '@/lib/security'

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY || '' })

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { success } = rateLimit(`review-reply:${user.id}`, 10, 60000)
  if (!success) {
    return NextResponse.json({ error: 'Rate limited' }, { status: 429 })
  }

  try {
    const { reviewId } = await request.json()
    if (!isUuid(reviewId)) {
      return NextResponse.json({ error: 'Missing reviewId' }, { status: 400 })
    }

    // Verify the review belongs to a facility the user can access (RLS)
    const { data: allowed } = await supabase
      .from('reviews')
      .select('id')
      .eq('id', reviewId)
      .maybeSingle()
    if (!allowed) {
      return NextResponse.json({ error: 'Review not found' }, { status: 404 })
    }

    const admin = createAdminClient()

    const { data: review } = await admin
      .from('reviews')
      .select('*, facility:facilities(name, industry_type_id, ai_tone)')
      .eq('id', reviewId)
      .single()

    if (!review || !review.facility) {
      return NextResponse.json({ error: 'Review not found' }, { status: 404 })
    }

    const reply = await generateReviewReply(anthropic, {
      facilityName: review.facility.name,
      industryType: review.facility.industry_type_id,
      reviewerName: review.reviewer_name || '',
      rating: review.rating || 3,
      reviewBody: review.body || '',
      reviewLanguage: review.original_language || 'ja',
      aiTone: review.facility.ai_tone,
    })

    // Save draft reply
    const { data: savedReply } = await admin
      .from('review_replies')
      .insert({
        review_id: reviewId,
        draft_content: reply,
        language: review.original_language || 'ja',
        status: 'draft',
        model_used: 'claude-sonnet-4-6',
      })
      .select()
      .single()

    // Update review status
    await admin
      .from('reviews')
      .update({ reply_status: 'ai_drafted' })
      .eq('id', reviewId)

    return NextResponse.json({ reply: savedReply })
  } catch (error) {
    console.error('Review reply error:', error)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
