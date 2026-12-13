// Supabase Edge Function: ls-marketplace-webhook
// Receives Lemon Squeezy `order_created` + `order_refunded` events for marketplace program purchases.
//
// On order_created (paid) this function:
//   1) Finds the buyer without trusting anything forgeable, in this order (13 Dec 2026, purchase safety):
//      a) custom_data.checkout: the token program_checkout_start() made for the signed-in account that tapped Buy
//         (sql/migration-purchase-safety-2026-12-13.sql). The program reaches THAT account whatever email was typed
//         at checkout. A token only ever points at the account that made it, so passing one gives nobody else anything.
//      b) custom_data.user_id, only when that account's email is the signed checkout email (the 13 Jul rule);
//      c) the signed checkout email.
//   2) Records a row in program_sales: a coach's listing 80/20 coach/platform; a platform ("Train like") listing by the
//      listing's lifter_share_pct to the featured lifter (paid by hand), the rest to POWALIFTA; sold_count + 1.
//   3) Sends the buyer "You bought <program>" (_shared/purchase-email.ts), once per sale.
//   A paid order that can't become a sale is NEVER dropped: no account for the email, the listing gone or not on sale,
//   a checkout that failed its checks, another variant, a lower amount. It is written to program_sale_holds (admin.html,
//   Payouts, "Paid, not delivered"; the hourly owner alert) and to the error log (admin.html, Logs) with what to do,
//   and answered 200 so Lemon Squeezy stops retrying a delivery that will never change. A buyer with no account yet is
//   emailed how to get it, and gets it the moment they sign in with that email (claim_held_purchases). A listing taken
//   off sale after the buyer tapped Buy (their token says when) is still delivered. An order without our custom data
//   (someone opened the Lemon Squeezy link directly) is matched to its listing by the variant.
//   A database or network error is a 500: Lemon Squeezy retries, and every write is idempotent (ls_event_id, ls_order_id).
//   (It does NOT clone the program: owning is the sale row; the buyer starts it from My programs.)
//
// On order_refunded it:
//   1) Voids the matching sale (payout_status='cancelled') so the coach isn't
//      paid out for it and it stops counting as revenue
//   2) Decrements sold_count on the listing
//   (An already-claimed program is left in place — a refund stops billing +
//    payout + future claims, not a training block already in progress.) No email.
//
// Deploy via Supabase dashboard → Edge Functions → Deploy new function "ls-marketplace-webhook".
// Toggle "Verify JWT" OFF (Lemon Squeezy doesn't pass a JWT).
// Set secrets:
//   LEMON_SQUEEZY_WEBHOOK_SECRET = (the signing secret you put on this webhook in LS)
//   RESEND_API_KEY = the purchase email (without it the sale is recorded and no email goes)
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY = auto-injected
//
// Then in Lemon Squeezy → Settings → Webhooks:
//   - Enable events: order_created AND order_refunded
//   - URL: https://<your-project>.supabase.co/functions/v1/ls-marketplace-webhook

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { sendHeldEmail, sendPurchaseEmail } from '../_shared/purchase-email.ts'

const PLATFORM_FEE_BPS = 2000 // 20% = 2000 basis points

async function verifySignature(rawBody: string, signature: string, secret: string): Promise<boolean> {
  if (!signature || !secret) return false
  try {
    const enc = new TextEncoder()
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const signed = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody))
    const expected = Array.from(new Uint8Array(signed)).map(b => b.toString(16).padStart(2, '0')).join('')
    return await timingSafeEqual(expected, signature)
  } catch (e) {
    console.error('verifySignature error', e)
    return false
  }
}

// Constant-time string compare with no length side-channel. Both inputs are
// run through HMAC with a single-use random key, so we only ever compare
// fixed-length (32-byte) digests — neither length nor content affects timing.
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

// Who gets what from one sale, in USD cents (TLX-02). A coach's listing: the coach 80%, POWALIFTA 20%, as always.
// A platform listing ("Train like", seller = 'platform'): POWALIFTA sold it, so no coach is paid; the featured lifter's
// share is the listing's lifter_share_pct, typed per listing by the admin, and the rest stays with POWALIFTA. The
// owner pays the lifter by hand (program_sales.lifter_payout_cents, payout_status as for a coach). A platform listing
// without a share returns null: it cannot be sold (the database refuses to publish one, this is the second lock).
// The same rule is in train-like.js (TrainLike.saleSplit) for the admin's manual delivery.
export function saleSplit(totalCents: number, program: any): { seller: string, featuredLifterId: string | null, platformFeeCents: number, coachPayoutCents: number, lifterPayoutCents: number } | null {
  const total = Math.max(0, Math.round(Number(totalCents) || 0))
  if (program && program.seller === 'platform') {
    const pct = program.lifter_share_pct
    if (pct === null || pct === undefined || pct === '' || !Number.isFinite(Number(pct)) || Number(pct) < 0 || Number(pct) > 100) return null
    const lifter = Math.round(total * Number(pct) / 100)
    return { seller: 'platform', featuredLifterId: program.featured_lifter_id || null, platformFeeCents: total - lifter, coachPayoutCents: 0, lifterPayoutCents: lifter }
  }
  const fee = Math.round((total * PLATFORM_FEE_BPS) / 10000)
  return { seller: 'coach', featuredLifterId: null, platformFeeCents: fee, coachPayoutCents: total - fee, lifterPayoutCents: 0 }
}

// Why a paid order must not become a sale even though it is signed and paid (TLX-02), or null when it may: the
// listing is not on sale, or its checkout was not checked live at its own price (migration-marketplace-checkout-
// check-2026-12-09.sql, the rule marketCheckoutState applies in the shop before showing Buy). Before that migration
// runs the two columns are absent from the row and only the status counts. A tester's test-mode order may use a
// checkout recorded as a test one.
// opts.startedOnSale: the buyer's checkout token was made while the listing was on sale (program_checkout_start refuses
// otherwise), so a listing taken off sale between the tap and the payment is still delivered; the checks on the
// checkout itself still apply.
export function checkoutRefusal(program: any, testOrder: boolean, opts?: { startedOnSale?: boolean }): string | null {
  if (!program) return 'no listing'
  if (program.status !== 'published' && !(opts && opts.startedOnSale)) return 'listing not on sale'
  if (Object.prototype.hasOwnProperty.call(program, 'ls_test_mode')) {
    const price = Number(program.price_cents)
    if (program.ls_price_cents !== null && program.ls_price_cents !== undefined && Number(program.ls_price_cents) !== price) return 'checkout price differs from the listing'
    if (!testOrder && (program.ls_test_mode !== false || program.ls_price_cents === null || program.ls_price_cents === undefined)) return 'checkout not checked live'
  }
  return null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function jsonResponse(status: number, body: any): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed' })

    const rawBody = await req.text()
    const signature = req.headers.get('X-Signature') || req.headers.get('x-signature') || ''
    const secret = Deno.env.get('LEMON_SQUEEZY_WEBHOOK_SECRET') || ''
    if (!secret) return jsonResponse(500, { error: 'webhook secret not configured' })
    if (!await verifySignature(rawBody, signature, secret)) {
      return jsonResponse(401, { error: 'invalid signature' })
    }

    let payload: any
    try { payload = JSON.parse(rawBody) }
    catch (e) { return jsonResponse(400, { error: 'invalid JSON' }) }

    const event = payload?.meta?.event_name as string
    // Test-mode events (the 4242 card) are signed exactly like live ones. They count only
    // while LS_ALLOW_TEST=1 AND the buyer is in LS_TEST_EMAILS (fails closed with no list):
    // a test order would otherwise release a paid program and add a payout row. Drop both
    // secrets at go-live.
    if (payload?.meta?.test_mode === true) {
      const testers = (Deno.env.get('LS_TEST_EMAILS') || '').toLowerCase().split(',').map(t => t.trim()).filter(Boolean)
      const buyer = String(payload?.data?.attributes?.user_email || '').toLowerCase().trim()
      if (Deno.env.get('LS_ALLOW_TEST') !== '1' || !buyer || !testers.includes(buyer)) {
        return jsonResponse(200, { ignored: event, reason: 'test_mode' })
      }
    }
    // We handle one-time order creation + refunds here. Subscription events go to ls-webhook.
    if (event !== 'order_created' && event !== 'order_refunded') {
      return jsonResponse(200, { ignored: event })
    }

    const data = payload?.data
    const attrs = data?.attributes || {}
    const lsOrderId = String(data?.id || '')
    const lsEventId = String(payload?.meta?.event_id || lsOrderId) // idempotency key
    // What the program sold for, in USD cents, before tax and after any discount: the coach's 80%
    // is worked out on it (attrs.total includes sales tax, which isn't revenue, and is in the
    // buyer's currency). The price check uses the pre-discount USD subtotal.
    const cents = (v: unknown): number | null => (v === undefined || v === null || v === '') ? null : (Number(v) || 0)
    const subtotalUsdCents = cents(attrs.subtotal_usd) ?? cents(attrs.subtotal) ?? (Number(attrs.total) || 0)
    const discountUsdCents = cents(attrs.discount_total_usd) ?? cents(attrs.discount_total) ?? 0
    const totalCents = Math.max(0, subtotalUsdCents - discountUsdCents)
    const buyerEmail = String(attrs.user_email || '').toLowerCase().trim()
    // Pull custom_data — we passed user_id + marketplace_program_id in the checkout URL
    const custom = payload?.meta?.custom_data
                   || attrs?.first_order_item?.custom_data
                   || {}
    const buyerUserId = custom?.user_id || null
    let programId: string | null = custom?.marketplace_program_id ? String(custom.marketplace_program_id) : null
    const checkoutToken = UUID_RE.test(String(custom?.checkout || '')) ? String(custom.checkout).toLowerCase() : null

    const supaUrl = Deno.env.get('SUPABASE_URL') || ''
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
    if (!supaUrl || !serviceKey) return jsonResponse(500, { error: 'Supabase env vars missing' })
    const supabase = createClient(supaUrl, serviceKey)

    // ---- Refund path -------------------------------------------------------
    // order_refunded fires when a buyer is refunded (by the coach or support).
    // We VOID the sale (payout_status='cancelled') so the coach isn't paid out
    // for it and it stops counting as revenue, and we decrement the listing's
    // sold_count. We deliberately do NOT rip an already-claimed program out of
    // the buyer's dashboard — a refund stops billing + payout + future claims,
    // it isn't a clawback of a training block already in progress. The sale is
    // matched by ls_order_id (always present on the order object), so refunds
    // work even when the refund event carries no checkout custom_data.
    if (event === 'order_refunded') {
      if (!lsOrderId) return jsonResponse(400, { error: 'refund has no order id' })
      // '*': test_mode and refunded_at only exist once migration-review-fixes-2026-12-10.sql has run.
      const { data: saleRows, error: findErr } = await supabase.from('program_sales')
        .select('*')
        .eq('ls_order_id', lsOrderId).limit(1)
      if (findErr) { console.error('mkt-webhook: sale lookup failed', findErr.message); return jsonResponse(500, { error: 'internal error' }) }
      const sale = saleRows?.[0]
      if (!sale) return jsonResponse(200, { refund: true, note: 'no matching sale on file', lsOrderId })
      if (sale.payout_status === 'cancelled') {
        return jsonResponse(200, { refund: true, alreadyVoided: true, sale_id: sale.id })
      }
      // REV-S08 (review 10 Dec): paid_at is never cleared, and refunded_at says when, so a sale refunded after its
      // payout stays in the books as money to recover (admin Payouts); before the migration only paid_at keeps it.
      const now = new Date().toISOString()
      let { error: voidErr } = await supabase.from('program_sales')
        .update({ payout_status: 'cancelled', refunded_at: now }).eq('id', sale.id)
      if (voidErr && /refunded_at/.test(String(voidErr.message || ''))) {
        ({ error: voidErr } = await supabase.from('program_sales').update({ payout_status: 'cancelled' }).eq('id', sale.id))
      }
      if (voidErr) { console.error('mkt-webhook: void failed', voidErr.message); return jsonResponse(500, { error: 'internal error' }) }
      const afterPayout = sale.payout_status === 'paid'
      if (afterPayout) {
        const owed = (Number(sale.coach_payout_cents) || 0) + (Number(sale.lifter_payout_cents) || 0)
        try {
          await supabase.from('client_errors').insert({
            kind: 'mkt-refund-after-payout', ts: now, url: 'ls-marketplace-webhook',
            msg: ('Order ' + lsOrderId + ' was refunded after its payout of $' + (owed / 100).toFixed(2) + ' was sent (sale ' + sale.id + '): recover it from the ' +
              (sale.seller === 'platform' ? 'featured lifter' : 'coach') + '. Admin, Payouts lists it.').slice(0, 2000)
          })
        } catch (e) { console.error('mkt-webhook: could not record the refund after payout', (e as any)?.message) }
      }
      // Decrement sold_count (floor at 0) so the listing's social proof stays honest. A test sale never counted.
      if (sale.test_mode !== true) {
        const { data: progRow } = await supabase.from('marketplace_programs')
          .select('sold_count').eq('id', sale.marketplace_program_id).limit(1)
        const cur = Number(progRow?.[0]?.sold_count) || 0
        await supabase.from('marketplace_programs')
          .update({ sold_count: Math.max(0, cur - 1), updated_at: now })
          .eq('id', sale.marketplace_program_id)
      }
      return jsonResponse(200, { refund: true, voided_sale_id: sale.id, ...(afterPayout ? { refundedAfterPayout: true } : {}) })
    }
    // ---- Purchase path (order_created) ------------------------------------
    if (String(attrs.status || '') !== 'paid') return jsonResponse(200, { ignored: event, reason: 'not paid' })
    const paidVariant = String(attrs?.first_order_item?.variant_id ?? '')
    if (!programId && paidVariant) {
      // No custom data: someone opened the Lemon Squeezy checkout link directly (shared, bookmarked). The listing
      // whose variant was paid, if any; a coach-plan variant is on no listing and stays ignored below.
      const { data: byVariant, error: vErr } = await supabase.from('marketplace_programs').select('id').eq('ls_variant_id', paidVariant).limit(1)
      if (vErr) { console.error('mkt-webhook: variant lookup failed', vErr.message); return jsonResponse(500, { error: 'internal error' }) }
      programId = byVariant?.[0]?.id || null
    }
    if (!programId) {
      // A coach-plan order from the same store (ls-webhook handles those) or a stray one:
      // acknowledge it, so Lemon Squeezy's delivery log only shows real failures.
      return jsonResponse(200, { ignored: event, reason: 'not a marketplace order' })
    }
    const apiKey = Deno.env.get('RESEND_API_KEY') || ''
    const testOrder = payload?.meta?.test_mode === true

    // Idempotency: this event or this order already recorded (a retry, a second delivery). The purchase email is
    // tried again (it goes once: purchase_email_at), in case the first try failed.
    const { data: existingSale, error: exErr } = await supabase.from('program_sales')
      .select('id').eq('ls_event_id', lsEventId).limit(1)
    if (exErr) { console.error('mkt-webhook: idempotency read failed', exErr.message); return jsonResponse(500, { error: 'internal error' }) }
    let dupId = existingSale?.[0]?.id || null
    if (!dupId && lsOrderId) {
      const { data: byOrder } = await supabase.from('program_sales').select('id').eq('ls_order_id', lsOrderId).limit(1)
      dupId = byOrder?.[0]?.id || null
    }
    if (dupId) {
      await sendPurchaseEmail(supabase, dupId, { apiKey })
      return jsonResponse(200, { duplicate: true, sale_id: dupId })
    }
    // Already held (a retry of an order that could not become a sale): the same answer, nothing new.
    if (lsOrderId) {
      const { data: heldRows, error: heldErr } = await supabase.from('program_sale_holds').select('id, reason').eq('ls_order_id', lsOrderId).limit(1)
      if (!heldErr && heldRows && heldRows.length) return jsonResponse(200, { held: true, duplicate: true, reason: heldRows[0].reason, hold_id: heldRows[0].id })
    }

    // Load the marketplace program
    const { data: progRows, error: progErr } = await supabase.from('marketplace_programs')
      .select('*').eq('id', programId).limit(1)
    if (progErr) { console.error('mkt-webhook: listing read failed', progErr.message); return jsonResponse(500, { error: 'internal error' }) }
    const program = progRows?.[0] || null

    // ---- who paid ---------------------------------------------------------------------------------------------------
    let buyerId: string | null = null
    let buyerEmailOnFile = ''
    let startedOnSale = false
    // a) The checkout token: made for the signed-in account that tapped Buy, for this listing, in the last 7 days.
    if (checkoutToken && program) {
      const { data: tokRows, error: tokErr } = await supabase.from('program_checkouts')
        .select('token, user_id, marketplace_program_id, created_at').eq('token', checkoutToken).limit(1)
      const tok = tokErr ? null : tokRows?.[0]
      if (tok && tok.marketplace_program_id === program.id && Date.now() - Date.parse(tok.created_at) < 7 * 86400000) {
        buyerId = tok.user_id
        startedOnSale = true
        await supabase.from('program_checkouts').update({ used_at: new Date().toISOString() }).eq('token', checkoutToken)
      } else if (tok) console.warn('mkt-webhook: checkout token for another listing or too old: ignored')
    }
    // b) custom_data.user_id rides the checkout URL and is client-controlled, so it must NEVER decide the entitled
    // account on its own: it counts only when THAT profile's email equals the HMAC-signed checkout email (13 Jul).
    if (!buyerId && buyerUserId) {
      const { data: byId } = await supabase.from('profiles')
        .select('id, email').eq('id', String(buyerUserId)).limit(1)
      const row = byId?.[0]
      if (row && buyerEmail && String(row.email || '').toLowerCase().trim() === buyerEmail) {
        buyerId = row.id
      } else {
        console.warn('mkt-webhook: custom_data.user_id did not match signed checkout email — falling back to email lookup')
      }
    }
    // c) The signed checkout email.
    if (!buyerId && buyerEmail) {
      const { data: lookup, error: lookErr } = await supabase.from('profiles').select('id').ilike('email', buyerEmail.replace(/[\\%_]/g, '\\$&')).limit(1)
      if (lookErr) { console.error('mkt-webhook: buyer lookup failed', lookErr.message); return jsonResponse(500, { error: 'internal error' }) }
      buyerId = lookup?.[0]?.id || null
    }
    if (buyerId) {
      const { data: me } = await supabase.from('profiles').select('email').eq('id', buyerId).limit(1)
      buyerEmailOnFile = String(me?.[0]?.email || '').toLowerCase().trim()
    }

    // ---- what the sale would be (also kept on a hold, so the admin or the buyer can deliver it later) -------------
    const split = program ? saleSplit(totalCents, program) : null
    const saleRow: any = program && split ? {
      marketplace_program_id: program.id,
      buyer_id: buyerId,
      coach_id: program.coach_id,
      amount_cents: totalCents,
      platform_fee_cents: split.platformFeeCents,
      coach_payout_cents: split.coachPayoutCents,
      payout_status: 'pending',
      ls_order_id: lsOrderId,
      ls_event_id: lsEventId,
      // The Train like columns (migration-train-like-2026-12-10.sql) only on a platform sale: a coach sale inserts
      // exactly what it did before, so it works whether or not that file has run.
      ...(split.seller === 'platform' ? { seller: 'platform', featured_lifter_id: split.featuredLifterId, lifter_payout_cents: split.lifterPayoutCents } : {}),
      ...(testOrder ? { test_mode: true } : {})
    } : null

    // A paid order that can't be a sale: kept (never lost), told to the owner, answered 200.
    const hold = async (reason: string, detail: string, todo: string) => {
      console.warn('mkt-webhook: paid order held', { lsOrderId, programId, reason })
      const h: any = {
        provider: 'lemonsqueezy', ls_order_id: lsOrderId || null, marketplace_program_id: program ? program.id : null, buyer_id: buyerId,
        checkout_email: buyerEmail || null, amount_cents: totalCents, reason, detail: detail.slice(0, 500), test_mode: testOrder,
        sale: saleRow ? { amount_cents: saleRow.amount_cents, platform_fee_cents: saleRow.platform_fee_cents, coach_payout_cents: saleRow.coach_payout_cents,
          lifter_payout_cents: split ? split.lifterPayoutCents : 0, ls_event_id: lsEventId } : null,
      }
      const { data: hRows, error: hErr } = await supabase.from('program_sale_holds').insert(h).select('id')
      if (hErr && !/duplicate key/.test(String(hErr.message || '')) && !/program_sale_holds|schema cache|does not exist/.test(String(hErr.message || ''))) {
        console.error('mkt-webhook: could not hold the order', hErr.message)
        return jsonResponse(500, { error: 'internal error' })   // Lemon Squeezy retries: it must not be lost
      }
      const holdId = hRows?.[0]?.id || null
      try {
        await supabase.from('client_errors').insert({
          kind: reason === 'no_account' ? 'mkt-unmatched' : 'mkt-refused', ts: new Date().toISOString(), url: 'ls-marketplace-webhook',
          msg: ('Paid order ' + lsOrderId + ' for listing ' + (program ? program.id : programId) + ' was not delivered: ' + detail + '. ' + todo +
            (holdId ? ' It is in admin, Payouts, Paid not delivered.' : ' (Run migration-purchase-safety-2026-12-13.sql to keep these as holds.)')).slice(0, 2000)
        })
      } catch (e) { console.error('mkt-webhook: could not record the hold', (e as any)?.message) }
      if (reason === 'no_account' && holdId && buyerEmail) await sendHeldEmail(supabase, holdId, { apiKey, title: program?.title, email: buyerEmail })
      return jsonResponse(200, { ignored: event, held: true, reason: reason === 'no_account' ? 'buyer not found' : detail, hold_id: holdId, lsOrderId })
    }

    if (!program) return await hold('no_listing', 'no listing ' + programId, 'Refund it in Lemon Squeezy, or deliver the program by hand.')
    // The program id can come from the checkout URL (editable), so the paid variant and the amount must match it.
    if (program.ls_variant_id && paidVariant !== String(program.ls_variant_id)) return await hold('variant', 'variant ' + paidVariant + ' is not this listing\'s', 'Check the order in Lemon Squeezy: deliver it from the hold, or refund it.')
    if (subtotalUsdCents < Number(program.price_cents || 0)) return await hold('amount', 'paid ' + subtotalUsdCents + ' cents, the listing costs ' + program.price_cents, 'Check the order in Lemon Squeezy: deliver it from the hold, or refund the difference.')
    // Not on sale, or sold through a checkout nobody checked (TLX-02): nobody to pay without the owner's word.
    const refusal = checkoutRefusal(program, testOrder, { startedOnSale }) || (split ? null : 'platform listing has no lifter share')
    if (refusal) return await hold(refusal === 'listing not on sale' ? 'not_on_sale' : 'checkout_check', refusal, 'Refund it in Lemon Squeezy, or deliver it from the hold.')
    if (!buyerId) return await hold('no_account', 'no account for the checkout email', 'The buyer was emailed to sign up with that email; it becomes theirs when they do. If they use another email, deliver it from the hold.')

    // Insert the sale row (idempotent via the ls_event_id / ls_order_id unique constraints)
    if (buyerEmail && buyerEmailOnFile && buyerEmail !== buyerEmailOnFile) saleRow.checkout_email = buyerEmail
    let { data: saleRows, error: saleErr } = await supabase.from('program_sales').insert(saleRow).select('id')
    if (saleErr && saleRow.checkout_email && /checkout_email/.test(String(saleErr.message || ''))) {
      delete saleRow.checkout_email;
      ({ data: saleRows, error: saleErr } = await supabase.from('program_sales').insert(saleRow).select('id'))
    }
    // REV-S07 (review 10 Dec): a tester's test-mode order (allowed while LS_ALLOW_TEST is set) is marked test_mode:
    // the buyer gets the program, nobody is owed a payout, and it is not counted as a sale. Before
    // migration-review-fixes-2026-12-10.sql runs there is no column: the row goes in as before and a line in the error
    // log tells the owner not to pay it.
    let testUnmarked = false
    if (saleErr && testOrder && /test_mode/.test(String(saleErr.message || ''))) {
      delete saleRow.test_mode
      testUnmarked = true;
      ({ data: saleRows, error: saleErr } = await supabase.from('program_sales').insert(saleRow).select('id'))
    }
    if (saleErr) {
      // If we hit a UNIQUE violation, treat as already-processed (idempotent)
      if (String(saleErr.message || '').includes('duplicate key')) {
        return jsonResponse(200, { duplicate: true })
      }
      console.error('mkt-webhook: record sale failed', saleErr.message); return jsonResponse(500, { error: 'internal error' })
    }
    const saleId = saleRows?.[0]?.id
    if (testUnmarked) {
      try {
        await supabase.from('client_errors').insert({
          kind: 'mkt-test-sale', ts: new Date().toISOString(), url: 'ls-marketplace-webhook',
          msg: ('Test-mode order ' + lsOrderId + ' was recorded as sale ' + saleId + ' without a test mark (run migration-review-fixes-2026-12-10.sql). It is NOT owed to anyone: do not pay it out.').slice(0, 2000)
        })
      } catch (e) { console.error('mkt-webhook: could not record the test sale', (e as any)?.message) }
    }

    // Bump sold_count on the listing (a test order is not a sale)
    if (!testOrder) {
      await supabase.from('marketplace_programs').update({
        sold_count: (program.sold_count || 0) + 1,
        updated_at: new Date().toISOString()
      }).eq('id', program.id)
    }

    // "You bought <program>", once (never fails the webhook: the hourly job retries an email that didn't go).
    const mail = await sendPurchaseEmail(supabase, saleId, { apiKey, fresh: true })

    return jsonResponse(200, {
      success: true,
      sale_id: saleId,
      buyer_id: buyerId,
      program_id: program.id,
      amount_cents: totalCents,
      coach_payout_cents: split!.coachPayoutCents,
      platform_fee_cents: split!.platformFeeCents,
      lifter_payout_cents: split!.lifterPayoutCents,
      email_sent: mail.sent,
      ...(testOrder ? { test_mode: true } : {})
    })
  } catch (e) {
    // Keep stack/message in the logs only — never serialize internals to the caller.
    console.error('Unhandled exception:', e, (e as any)?.stack)
    return jsonResponse(500, { error: 'internal error' })
  }
})
