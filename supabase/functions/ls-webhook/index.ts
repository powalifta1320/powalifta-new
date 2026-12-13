// Supabase Edge Function: ls-webhook
// Receives webhook events from Lemon Squeezy and updates the matching coach's
// subscription_tier in profiles. Uses service_role to bypass RLS.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { appleLive, selectProfilesSoft, updateProfileSoft } from '../_shared/billing.ts'

// Map LS variant name → POWALIFTA tier. Falls back to fuzzy substring match
// so it doesn't matter how the coach named their variants in LS
// (e.g. "Basic Plan", "POWALIFTA Pro", "Premium Tier" all resolve correctly).
const VARIANT_TO_TIER: Record<string, 'basic' | 'pro' | 'premium'> = {
  'basic': 'basic',
  'pro': 'pro',
  'premium': 'premium'
}

function resolveTier(variantName: string, priceCents?: number, productName?: string): 'basic' | 'pro' | 'premium' | null {
  const v = (variantName || '').toLowerCase().trim()
  // Exact match first
  if (VARIANT_TO_TIER[v]) return VARIANT_TO_TIER[v]
  // Whole words only ("Pro plan", "POWALIFTA Pro"; never "Program" or "Proper").
  if (/\bpremium\b/.test(v)) return 'premium'
  if (/\bpro\b/.test(v)) return 'pro'
  if (/\b(basic|starter|lite)\b/.test(v)) return 'basic'
  // Then the product name, whole words only ("POWALIFTA Pro yearly" → pro;
  // "Coach Program" must not read as pro). Live store today: product
  // "POWALIFTA Coach Plan", variants Basic / Pro / Premium.
  const p = (productName || '').toLowerCase()
  if (/\bpremium\b/.test(p)) return 'premium'
  if (/\bpro\b/.test(p)) return 'pro'
  if (/\b(basic|starter|lite)\b/.test(p)) return 'basic'
  // Last resort: map by price ($24.99 / $49.99 / $99.99 a month; a yearly variant is read
  // as roughly ten months).
  if (typeof priceCents === 'number' && priceCents > 0) {
    const yearly = /\b(year|yearly|annual|annually)\b/.test(v + ' ' + p)
    const usd = priceCents / 100 / (yearly ? 10 : 1)
    if (usd >= 80) return 'premium'
    if (usd >= 40) return 'pro'
    if (usd >= 15) return 'basic'
  }
  return null
}

// LS keeps sending subscription_updated after a plan stops being paid for, with
// the variant still named "Pro". Only these states pay (or are in their paid-up
// grace) — anything else is the free tier, whatever the event is called.
// A pause keeps access only when the store paused it in "free" mode.
function statusKeepsPlan(status: string, pauseMode: string): boolean {
  if (['active', 'on_trial', 'past_due', 'cancelled'].includes(status)) return true
  if (status === 'paused') return pauseMode === 'free'
  return false
}

async function verifySignature(rawBody: string, signature: string, secret: string): Promise<boolean> {
  if (!signature || !secret) return false
  try {
    const enc = new TextEncoder()
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    )
    const signed = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody))
    const expected = Array.from(new Uint8Array(signed))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('')
    return await timingSafeEqual(expected, signature)
  } catch (e) {
    console.error('verifySignature crashed:', e)
    return false
  }
}

// Constant-time string compare with no length side-channel. Both inputs are
// run through HMAC with a single-use random key, so we only ever compare
// fixed-length (32-byte) digests — neither the length nor the content of the
// candidate signature affects timing.
async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder()
  const randKey = await crypto.subtle.importKey(
    'raw', crypto.getRandomValues(new Uint8Array(32)),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  )
  const da = new Uint8Array(await crypto.subtle.sign('HMAC', randKey, enc.encode(a)))
  const db = new Uint8Array(await crypto.subtle.sign('HMAC', randKey, enc.encode(b)))
  let diff = 0
  for (let i = 0; i < da.length; i++) diff |= da[i] ^ db[i]
  return diff === 0
}

function jsonResponse(status: number, body: any): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

Deno.serve(async (req) => {
  // Catch absolutely everything so we never return a bare 500
  try {
    if (req.method !== 'POST') {
      return jsonResponse(405, { error: 'Method not allowed' })
    }

    let rawBody = ''
    try { rawBody = await req.text() }
    catch (e) { console.warn('LS webhook: cannot read body', String(e)); return jsonResponse(400, { error: 'cannot read body' }) }

    const signature = req.headers.get('X-Signature') || req.headers.get('x-signature') || ''
    const secret = Deno.env.get('LEMON_SQUEEZY_WEBHOOK_SECRET') || ''

    if (!secret) {
      console.error('LEMON_SQUEEZY_WEBHOOK_SECRET env var is not set')
      return jsonResponse(500, { error: 'internal error' })
    }

    const valid = await verifySignature(rawBody, signature, secret)
    if (!valid) {
      // Return nothing beyond the verdict — body length / signature-presence /
      // hint are a free oracle for an unauthenticated caller probing the endpoint.
      return jsonResponse(401, { error: 'invalid signature' })
    }

    let payload: any
    try { payload = JSON.parse(rawBody) }
    catch (e) { console.warn('LS webhook: invalid JSON', String(e)); return jsonResponse(400, { error: 'invalid JSON' }) }

    const event = payload?.meta?.event_name as string
    const data = payload?.data
    // Test-mode events (the 4242 card) are signed exactly like live ones. They count only
    // while LS_ALLOW_TEST=1 AND the buyer is listed in LS_TEST_EMAILS. Fails closed: with no
    // list, nobody's test payment counts (otherwise anyone could take a plan with the test
    // card; security sweep 2026-10-21). Drop both secrets at go-live.
    if (payload?.meta?.test_mode === true) {
      const testers = (Deno.env.get('LS_TEST_EMAILS') || '').toLowerCase().split(',').map(t => t.trim()).filter(Boolean)
      const buyer = String(data?.attributes?.user_email || '').toLowerCase().trim()
      if (Deno.env.get('LS_ALLOW_TEST') !== '1' || !buyer || !testers.includes(buyer)) {
        return jsonResponse(200, { ignored: event, reason: 'test_mode' })
      }
    }
    if (!event || !data) {
      console.warn('LS webhook: unexpected payload shape', { hasMeta: !!payload?.meta, hasData: !!data })
      return jsonResponse(400, { error: 'unexpected payload shape' })
    }

    const attrs = data.attributes || {}
    const customerEmail = String(attrs.user_email || '').toLowerCase().trim()
    const subscriptionId = String(data.id || '')
    const customerId = attrs.customer_id != null ? String(attrs.customer_id) : null
    const variantName = String(attrs.variant_name || '').toLowerCase().trim()
    const status = String(attrs.status || '')
    // LS sends prices in cents on the first_subscription_item.price object, or
    // on the top-level attrs depending on event shape. Try both.
    const priceCents = Number(
      attrs?.first_subscription_item?.price ||
      attrs?.subtotal ||
      attrs?.total ||
      0
    )

    const customUserId =
      payload?.meta?.custom_data?.user_id ||
      attrs?.first_subscription_item?.custom_data?.user_id ||
      null

    // No PII in logs (function logs are retained) — log event shape only.
    console.log('LS webhook fired:', { event, variantName, priceCents, hasEmail: !!customerEmail, hasUserId: !!customUserId })

    const productName = String(attrs.product_name || '')
    const pauseMode = String(attrs?.pause?.mode || '')
    let tier: 'free' | 'basic' | 'pro' | 'premium' | null = null
    if (
      event === 'subscription_created' ||
      event === 'subscription_updated' ||
      event === 'subscription_resumed' ||
      event === 'subscription_unpaused' ||
      event === 'subscription_cancelled'   // still paid up until ends_at
    ) {
      tier = (!status || statusKeepsPlan(status, pauseMode)) ? resolveTier(variantName, priceCents, productName) : 'free'
    } else if (event === 'subscription_expired') {
      tier = 'free'
    } else {
      return jsonResponse(200, { ignored: event })
    }

    if (!tier) {
      console.warn('No tier match — webhook ignored', { variantName, priceCents })
      return jsonResponse(200, { ignored: event, reason: 'no tier match' })
    }

    const supaUrl = Deno.env.get('SUPABASE_URL') || ''
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
    if (!supaUrl || !serviceKey) {
      console.error('Supabase env vars missing', { hasUrl: !!supaUrl, hasServiceKey: !!serviceKey })
      return jsonResponse(500, { error: 'internal error' })
    }

    const supabase = createClient(supaUrl, serviceKey)
    const BASE_COLS = 'id, email, subscription_updated_at, subscription_status, ls_subscription_id, apple_original_transaction_id'

    // When the paid period ends: renews_at while it renews, ends_at once cancelled or expired.
    // The database treats a plan as lapsed 3 days after this (migration-payments-2026-10-22.sql),
    // so a missed expiry event can't leave a plan on forever.
    const renewsMs = Date.parse(String(attrs.renews_at || '')) || 0
    const endsMs = Date.parse(String(attrs.ends_at || '')) || 0
    let periodEnd: string | null = null
    if (event === 'subscription_expired' || status === 'expired') periodEnd = new Date(endsMs || Date.now()).toISOString()
    else if (status === 'cancelled') periodEnd = endsMs ? new Date(endsMs).toISOString() : null
    else if (renewsMs) periodEnd = new Date(renewsMs).toISOString()

    // ---- Resolve the target profile ----
    // D9 (owner, 13 Dec 2026): the plan follows the SIGNED-IN account, not the email typed at
    // checkout. Lemon Squeezy cannot lock the email box (its docs list checkout[email] as a
    // prefill only, by URL or API; read 13 Dec), so a coach who changes it must still get the
    // plan they paid for. Before this, a changed email matched no account (404, the coach paid
    // and stayed on Free) or, worse, the account that owned the typed address got the plan.
    // Order: the subscription already on file; then custom_data.user_id (the web app writes the
    // signed-in coach's id into every checkout link, buildCheckoutUrl); then, only for links
    // without an id, the checkout email.
    // What trusting the id allows: someone could pay with their own card for another account's
    // plan (a gift). The one-biller rules below still hold: an Apple-billed coach is untouched,
    // and a subscription can't push aside one that is still paid for.
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    let candidateId: string | null = customUserId && UUID_RE.test(String(customUserId)) ? String(customUserId) : null
    // deno-lint-ignore no-explicit-any
    let profileRow: any = null

    // The strongest link first: the coach this subscription is already on file for (a renewal,
    // a cancel or a plan change in the billing portal), whatever email the event carries.
    if (subscriptionId) {
      const bySub = await selectProfilesSoft(supabase, BASE_COLS, (q) => q.eq('ls_subscription_id', subscriptionId).limit(1))
      if (bySub.error) { console.error('profile lookup (subscription) failed:', bySub.error.message); return jsonResponse(500, { error: 'internal error' }) }
      profileRow = bySub.data?.[0] || null
    }
    if (!profileRow && candidateId) {
      const byId = await selectProfilesSoft(supabase, BASE_COLS, (q) => q.eq('id', candidateId).limit(1))
      if (byId.error) { console.error('profile lookup (id) failed:', byId.error.message); return jsonResponse(500, { error: 'internal error' }) }
      const row = byId.data?.[0]
      if (row) {
        profileRow = row as any
        // Logged without either address: the owner can see a mismatch happened, nothing more.
        if (customerEmail && String(row.email || '').toLowerCase().trim() !== customerEmail) {
          console.warn('LS webhook: checkout email differs from the account email; the plan follows the account id', { event })
        }
      } else {
        // No fallback to the typed email: that address may belong to someone else.
        console.warn('custom_data.user_id matches no account; not matched by email either', { event })
      }
    }
    if (!profileRow && !candidateId && customerEmail) {
      const byEmail = await selectProfilesSoft(supabase, BASE_COLS, (q) => q.eq('email', customerEmail).limit(1))
      if (byEmail.error) { console.error('profile lookup (email) failed:', byEmail.error.message); return jsonResponse(500, { error: 'internal error' }) }
      profileRow = (byEmail.data?.[0] as any) || null
    }

    if (!profileRow) {
      // Don't echo the email back (avoid confirming which addresses have accounts).
      console.warn('LS webhook: no matching user for event', { event })
      return jsonResponse(404, { error: 'no matching user' })
    }
    const userId = profileRow.id

    // One biller, one subscription (ECC security review, 2026-10-17). The
    // checkout email is typed by the buyer, so someone else's LS subscription
    // under this email must not move a coach who pays through Apple, and events
    // for an LS subscription that isn't the one on file are ignored (only a new
    // subscription_created may replace it).
    if (appleLive(profileRow)) {
      console.warn('LS webhook: coach is billed through Apple — ignored', { event })
      return jsonResponse(200, { ignored: event, reason: 'apple billing' })
    }
    // ...and a NEW subscription under this email can't push aside one that is still paid for:
    // anyone can type a coach's email at checkout (ECC security pass, 2026-10-20). Once the old
    // one has really ended (expired, unpaid), the new one's events take over.
    if (profileRow.ls_subscription_id && profileRow.ls_subscription_id !== subscriptionId) {
      const stored = String(profileRow.subscription_status || '')
      const storedPaying = ['active', 'on_trial', 'trialing', 'past_due'].includes(stored)
      const storedPaidUp = storedPaying || stored === 'cancelled' || stored === 'paused'
      if (event === 'subscription_created' ? storedPaying : storedPaidUp) {
        console.warn('LS webhook: event for a different subscription — ignored', { event })
        return jsonResponse(200, { ignored: event, reason: 'other subscription' })
      }
    }

    // ---- Replay / out-of-order guard ----
    // The subscription webhook has no idempotency key, so a captured signed body
    // could be replayed (stale re-upgrade / downgrade), and LS retries can arrive
    // out of order. LS stamps every subscription with a monotonic `updated_at`; we
    // persist it into subscription_updated_at and refuse to apply an event that is
    // OLDER than the one we last stored. (First event for a user always applies.)
    const lsUpdatedMs = Date.parse(String(attrs.updated_at || '')) || 0
    const storedMs = Date.parse(String(profileRow.subscription_updated_at || '')) || 0
    if (lsUpdatedMs && storedMs && lsUpdatedMs < storedMs) {
      console.warn('LS webhook: stale/out-of-order event ignored', { event, lsUpdatedMs, storedMs })
      return jsonResponse(200, { ignored: event, reason: 'stale event' })
    }

    const updateRes = await updateProfileSoft(supabase, userId, {
      subscription_tier: tier,
      subscription_status: status || (event === 'subscription_expired' ? 'expired' : null),
      ls_subscription_id: subscriptionId,
      ls_customer_id: customerId,
      // Store LS's authoritative event time so the guard above is monotonic.
      subscription_updated_at: lsUpdatedMs ? new Date(lsUpdatedMs).toISOString() : new Date().toISOString(),
      billing_provider: tier === 'free' ? null : 'ls',
      subscription_period_end: periodEnd,
    })

    if (updateRes.error) {
      console.error('profile update failed:', updateRes.error.message)
      return jsonResponse(500, { error: 'internal error' })
    }

    // Success: no PII echoed (user matched, that's all the caller needs).
    return jsonResponse(200, { success: true, tier, event })
  } catch (e) {
    // Keep stack/message in the logs only — never serialize internals to the caller.
    console.error('Unhandled exception:', e, (e as any)?.stack)
    return jsonResponse(500, { error: 'internal error' })
  }
})
