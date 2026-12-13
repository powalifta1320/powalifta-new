// apple-iap — POWALIFTA edge function
//
// Verifies a StoreKit 2 signed transaction (JWS) and writes the caller's
// subscription_tier. This is the ONLY writer for Apple-billed coach plans; the
// browser/webview never touches tier (profiles privilege guard blocks it anyway).
//
//   POST { signedTransaction: "<jws>" }   -> verify + upgrade -> { ok, tier, expiresAt }
//   (There is no client "clear": an Apple plan ends through apple-notifications — REFUND,
//   EXPIRED... — and the stored period end. The unused { action: "clear" } branch was removed in
//   the 2026-10-22 security pass so nobody assumes a client downgrade exists.)
//
// Security model:
//   - Verify JWT ON: the caller is identified ONLY from their session JWT.
//   - The JWS is checked by _shared/apple-jws.ts (shared with apple-notifications):
//     three-certificate x5c chain to Apple Root CA - G3, Apple's marker
//     extensions on the intermediate and leaf, ES256 signature.
//   - A refunded / revoked transaction (revocationDate) never grants a plan, and a
//     transaction signed before the last Apple event we stored (e.g. a REFUND
//     notification) can't be replayed to win the plan back.
//   - payload.appAccountToken must equal the caller's uid (StoreKitPlugin sets it
//     at purchase time), so a JWS replayed from another account is rejected.
//   - bundleId + productId are allowlisted; only user_type='coach' rows are written.
//   - A live Lemon Squeezy subscription blocks an Apple write (409) — one biller. A web plan
//     that's cancelled (still paid up) doesn't: the coach is moving to the App Store, and
//     billing_provider then says Apple, so the old web plan's expiry can't take this one away.
//   - The period end (expiresDate) is stored: the database treats the plan as lapsed 3 days
//     after it unless a renewal moves it on (migration-payments-2026-10-22.sql).
//   - The app sends the HIGHEST current entitlement, not the purchase it just made: a
//     downgrade only takes effect at renewal, so the tier must not drop the moment it's bought.
//   - A Sandbox transaction (TestFlight, App Review, Xcode) is free to make, so it only grants a
//     plan to the accounts listed in APPLE_SANDBOX_UIDS (2026-10-22 security pass: before, any
//     TestFlight tester got a real paid plan on the production database for nothing). Unset or
//     empty = nobody (D8, 13 Dec 2026: _shared/billing.ts sandboxAllowed; until then an unset list
//     let everyone through). Each Sandbox grant is logged in apple_sandbox_grants (admin sees it).
//
// Env: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (auto-injected). Optional:
//   APPLE_ROOT_CA_B64 — base64 DER of Apple Root CA - G3 to pin the root offline.
//   APPLE_SANDBOX_UIDS — comma-separated POWALIFTA user ids a Sandbox purchase may upgrade:
//     the App Review demo coach and the owner's own test accounts. SET IT BEFORE DEPLOYING,
//     or App Review's sandbox purchase won't unlock the plan (unset = no Sandbox purchase does).
//   APPLE_COMMISSION_PCT — Apple's cut on a marketplace program sold in the app, in percent: 30 (the default) or 15
//     on the App Store Small Business Program. Stored on each sale (store_fee_bps); the coach's 80 % / the featured
//     lifter's share is worked out on what is left.
//
// Marketplace programs (13 Dec 2026, migration-apple-programs-2026-12-13.sql): a product id com.powalifta.app.program.*
// is a one-off (non-consumable) purchase of the listing whose apple_product_id it is: programPurchase() below, with the
// same verification, records the sale (idempotent on Apple's original transaction id) instead of a plan.
//
// Deploy: WITH_JWT group in deploy.sh. Rate-limited via the #26 shared helper.

import { createClient } from "npm:@supabase/supabase-js@2";
import { rateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { verifyAppleJws } from "../_shared/apple-jws.ts";
import { lsLive, missingColumn, sandboxAllowed, selectProfilesSoft, updateProfileSoft } from "../_shared/billing.ts";
import { owesSecondFactor, SECOND_FACTOR } from "../_shared/aal.ts";
import { appleAmountCents, appleSaleSplit, commissionBps, isProgramProduct, programTxnRefusal, saleKey } from "../_shared/apple-programs.ts";
import { sendPurchaseEmail } from "../_shared/purchase-email.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUNDLE_ID = "com.powalifta.app";
// Keep in sync with StoreKitPlugin.productIds + the App Store Connect products.
const PRODUCT_TIERS: Record<string, string> = {
  "com.powalifta.app.coach.basic": "basic",
  "com.powalifta.app.coach.pro": "pro",
  "com.powalifta.app.coach.premium": "premium",
  // Yearly (2026-10-22): the same plans billed once a year, same subscription group.
  "com.powalifta.app.coach.basic.yearly": "basic",
  "com.powalifta.app.coach.pro.yearly": "pro",
  "com.powalifta.app.coach.premium.yearly": "premium",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

// A purchase the server refuses after Apple charged is logged with its reason (never the user, the email or the
// transaction): the app records it in client_errors too, but this is the server's side (9 Dec audit PAY-15).
function refuse(status: number, reason: string, extra: Record<string, unknown> = {}): Response {
  console.warn("apple-iap: refused", { reason, status, ...extra });
  return json(status, { error: reason });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, serviceKey);

  // Caller identity from their own JWT (Verify JWT is ON for this function).
  const authed = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? serviceKey, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: userData, error: userErr } = await authed.auth.getUser();
  const uid = userData?.user?.id;
  if (userErr || !uid) return json(401, { error: "unauthorized" });
  // Two-factor (migration-mfa-aal2): an account with an authenticator acts here only at aal2 (_shared/aal.ts).
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (owesSecondFactor(jwt, userData.user)) return json(403, SECOND_FACTOR);

  const rl = await rateLimit(admin, { bucket: "apple-iap", identity: uid, limit: 60, windowSecs: 3600 });
  if (!rl.ok) return rateLimitResponse(rl, CORS);

  let body: { signedTransaction?: string };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "bad_json" });
  }

  const { data: rows, error: profErr } = await selectProfilesSoft(admin,
    "id, user_type, subscription_tier, subscription_status, ls_subscription_id, apple_original_transaction_id, subscription_updated_at",
    (q) => q.eq("id", uid).limit(1));
  const profile = rows?.[0];
  if (profErr || !profile) return json(404, { error: "profile_not_found" });

  // ---- purchase / restore / renewal sync ---------------------------------------
  const jws = body.signedTransaction;
  if (!jws || typeof jws !== "string" || jws.length > 20000) {
    return json(400, { error: "signedTransaction required" });
  }

  let payload: Record<string, unknown>;
  try {
    payload = await verifyAppleJws(jws);
  } catch (_e) {
    return refuse(400, "invalid_transaction", { why: String((_e as Error)?.message ?? _e).slice(0, 120) });
  }

  const productId = String(payload.productId ?? "");
  // A marketplace program (a non-consumable, com.powalifta.app.program.*): its own path below, any account may buy.
  if (isProgramProduct(productId)) return await programPurchase(admin, uid, payload);
  const tier = PRODUCT_TIERS[productId];
  if (payload.bundleId !== BUNDLE_ID || !tier) return refuse(400, "unknown_product", { productId });

  // Sandbox purchases cost nothing: only the allowlisted test / App Review accounts get a plan.
  const env = String(payload.environment ?? "Production");
  if (env !== "Production" && !sandboxAllowed(uid)) {
    console.warn("apple-iap: sandbox transaction for a non-allowlisted account ignored", { env });
    return json(200, { ok: false, reason: "sandbox_not_allowed" });
  }

  const token = String(payload.appAccountToken ?? "").toLowerCase();
  if (!token || token !== uid.toLowerCase()) {
    // Signed for a different POWALIFTA account (or an old purchase without a
    // token) — refuse rather than let a JWS be replayed across accounts.
    return refuse(403, "account_mismatch", { hasToken: !!token });
  }

  const expiresMs = Number(payload.expiresDate ?? 0);
  if (!expiresMs || expiresMs < Date.now()) return refuse(400, "expired", { productId, env });
  if (payload.revocationDate) return refuse(400, "revoked", { productId, env });

  // Apple's clock orders events: a transaction signed before the last Apple event
  // we stored (a REFUND / EXPIRED notification) is old news, not a new grant.
  const signedMs = Number(payload.signedDate ?? 0) || Date.now();
  const storedMs = Date.parse(String(profile.subscription_updated_at ?? "")) || 0;
  // ...whatever the stored id says: clearing it must not reopen the door to a replayed JWS.
  if (storedMs && signedMs < storedMs) {
    console.warn("apple-iap: unchanged, older than the last event", { productId, env, signedMs, storedMs });
    return json(200, { ok: true, tier: profile.subscription_tier, unchanged: "older_than_last_event" });
  }

  if (profile.user_type !== "coach") return refuse(403, "coach_only");

  if (lsLive(profile)) return refuse(409, "web_billing_active", { productId });

  // D8 (13 Dec 2026): a Sandbox grant (only ever an APPLE_SANDBOX_UIDS account, checked above) is logged by its
  // original transaction id, so admin.html can say this plan came from a free test purchase: the plan is "Sandbox"
  // while profiles.apple_original_transaction_id is one of these ids. Before the plan write, so a plan never sits
  // unmarked; a failure to log (the table not there yet) is a warning, the purchase still counts.
  if (env !== "Production") {
    const { error: logErr } = await admin.from("apple_sandbox_grants").upsert({
      original_transaction_id: String(payload.originalTransactionId ?? ""),
      user_id: uid,
      product_id: productId,
      environment: env.slice(0, 20),
      granted_at: new Date().toISOString(),
    }, { onConflict: "original_transaction_id" });
    if (logErr) console.warn("apple-iap: sandbox grant not logged", { code: (logErr as { code?: string }).code ?? null });
  }

  const { error: upErr } = await updateProfileSoft(admin, uid, {
    subscription_tier: tier,
    subscription_status: "active",
    apple_original_transaction_id: String(payload.originalTransactionId ?? ""),
    subscription_updated_at: new Date(signedMs).toISOString(),
    billing_provider: "apple",
    subscription_period_end: new Date(expiresMs).toISOString(),
  });
  if (upErr) return refuse(500, "update_failed", { code: (upErr as { code?: string }).code ?? null });

  return json(200, { ok: true, tier, expiresAt: new Date(expiresMs).toISOString() });
});

// ---- a marketplace program bought (or restored) in the iPhone app -------------------------------------------------
// The JWS is already verified (Apple's chain + signature, verifyAppleJws above). Then, as the subscription path does:
// the bundle and a program product id, the account (appAccountToken = the caller's uid, from the JWT only), not revoked,
// Sandbox only for APPLE_SANDBOX_UIDS (and then marked test_mode: the tester owns it, nobody is paid, it isn't counted).
// The listing is the one whose apple_product_id is this product, and it must be on sale; the sale is recorded once per
// Apple purchase (its original transaction id) by apple_program_sale_record, which also counts it. Owning is that sale
// row, as on the web: the app's My programs reads it and nothing the lifter runs now is touched.
// Answers (the app's words follow them, apple-programs.js afterServer):
//   200 { ok: true, kind: 'program', programId, saleId, duplicate? }   recorded, or already (a retry or a restore)
//   200 { ok: false, reason: 'refunded' }                               this purchase was refunded: nothing re-granted
//   200 { ok: false, reason: 'listing_not_on_sale' | 'sandbox_not_allowed' }   final; the first is logged for the owner
//   4xx { error: 'unknown_product' | 'account_mismatch' | 'family_shared' | 'revoked' }
//   503 { error: 'not_ready' } before migration-apple-programs-2026-12-13.sql; 500 { error: 'record_failed' }: try again
// deno-lint-ignore no-explicit-any
async function programPurchase(admin: any, uid: string, txn: Record<string, unknown>): Promise<Response> {
  const productId = String(txn.productId ?? "");
  const why = programTxnRefusal(txn, uid, BUNDLE_ID);
  if (why) return refuse(why === "account_mismatch" ? 403 : 400, why, { productId, kind: "program" });
  const env = String(txn.environment ?? "Production");
  const test = env !== "Production";
  if (test && !sandboxAllowed(uid)) {
    console.warn("apple-iap: sandbox program purchase for a non-allowlisted account ignored", { env, productId });
    return json(200, { ok: false, reason: "sandbox_not_allowed" });
  }
  const key = saleKey(txn);
  if (!key) return refuse(400, "invalid_transaction", { productId, kind: "program", why: "no transaction id" });

  // Already recorded (a retry, a restore on another iPhone, the listener and the purchase both sending it).
  const prior = await admin.from("program_sales").select("id, buyer_id, marketplace_program_id, payout_status").eq("apple_transaction_id", key).limit(1);
  if (prior.error) {
    if (missingColumn(prior.error)) return refuse(503, "not_ready", { productId });
    return refuse(500, "record_failed", { code: prior.error.code ?? null });
  }
  const had = prior.data?.[0];
  if (had) return priorAnswer(had, uid);

  const found = await admin.from("marketplace_programs").select("*").eq("apple_product_id", productId).limit(1);
  if (found.error) {
    if (missingColumn(found.error)) return refuse(503, "not_ready", { productId });
    return refuse(500, "record_failed", { code: found.error.code ?? null });
  }
  const listing = found.data?.[0];
  const amount = appleAmountCents(txn, listing);
  const split = listing ? appleSaleSplit(amount, listing, commissionBps(Deno.env.get("APPLE_COMMISSION_PCT"))) : null;
  if (!listing || listing.status !== "published" || !split) {
    return await notOnSale(admin, productId, key, !listing ? "no listing has this product id" : !split ? "platform listing has no lifter share" : "listing not on sale",
      { uid, listing, amount, split, test });
  }
  const { data, error } = await admin.rpc("apple_program_sale_record", { p: {
    buyer_id: uid, listing_id: listing.id, product_id: productId, transaction_id: key, environment: env,
    currency: txn.currency ?? null, price_milli: Number.isFinite(Number(txn.price)) ? Math.round(Number(txn.price)) : null,
    amount_cents: amount, store_fee_bps: split.storeFeeBps, store_fee_cents: split.storeFeeCents, platform_fee_cents: split.platformFeeCents,
    coach_payout_cents: split.coachPayoutCents, lifter_payout_cents: split.lifterPayoutCents, test_mode: test,
  } });
  if (error) {
    if (/PGRST202|42883|does not exist|Could not find the function/i.test(`${error.code ?? ""} ${error.message ?? ""}`)) return refuse(503, "not_ready", { productId });
    return refuse(500, "record_failed", { code: error.code ?? null });
  }
  if (data?.status === "recorded") {
    // "You bought <program>", once per sale (13 Dec; _shared/purchase-email.ts). Never changes the answer.
    await sendPurchaseEmail(admin, data.sale_id, { apiKey: Deno.env.get("RESEND_API_KEY") || "", fresh: true });
    return json(200, { ok: true, kind: "program", programId: listing.id, saleId: data.sale_id });
  }
  if (data?.status === "duplicate") return priorAnswer({ id: data.sale_id, buyer_id: data.buyer_id, marketplace_program_id: listing.id, payout_status: data.cancelled ? "cancelled" : "pending" }, uid);
  return await notOnSale(admin, productId, key, "listing taken off sale", { uid, listing, amount, split, test });
}

// deno-lint-ignore no-explicit-any
function priorAnswer(sale: any, uid: string): Response {
  if (String(sale.buyer_id).toLowerCase() !== uid.toLowerCase()) return refuse(403, "account_mismatch", { kind: "program" });
  if (sale.payout_status === "cancelled") return json(200, { ok: false, reason: "refunded" });
  return json(200, { ok: true, kind: "program", programId: sale.marketplace_program_id, saleId: sale.id, duplicate: true });
}

// Apple charged for a listing that isn't on sale (unpublished since, or a product id typed on no listing): nothing to
// record, nobody to pay. A line in the error log (admin.html, Logs) lets the owner deliver it by hand (Deliver
// manually) or tell the buyer to ask Apple for a refund (reportaproblem.apple.com). Final: the app stops sending it.
// Since 13 Dec it is also kept as a hold (program_sale_holds, admin.html Payouts "Paid, not delivered"; the hourly owner
// alert), with the buyer known (the JWT) and the sale worked out, so the admin delivers it with one tap.
// deno-lint-ignore no-explicit-any
async function notOnSale(admin: any, productId: string, key: string, why: string, ctx?: { uid: string; listing: any; amount: number; split: any; test: boolean }): Promise<Response> {
  console.warn("apple-iap: paid program not recorded", { productId, why });
  if (ctx) {
    try {
      const sp = ctx.split;
      const ins = await admin.from("program_sale_holds").insert({
        provider: "apple", apple_transaction_id: key, marketplace_program_id: ctx.listing ? ctx.listing.id : null, buyer_id: ctx.uid,
        amount_cents: ctx.amount, reason: ctx.listing ? (sp ? "not_on_sale" : "checkout_check") : "no_listing", detail: (why + " (" + productId + ")").slice(0, 500), test_mode: ctx.test,
        sale: ctx.listing && sp ? { amount_cents: ctx.amount, platform_fee_cents: sp.platformFeeCents, coach_payout_cents: sp.coachPayoutCents,
          lifter_payout_cents: sp.lifterPayoutCents, store_fee_bps: sp.storeFeeBps, store_fee_cents: sp.storeFeeCents } : null,
      });
      if (ins.error && !/duplicate key|program_sale_holds|schema cache|does not exist/i.test(String(ins.error.message || ""))) console.error("apple-iap: could not hold", ins.error.message);
    } catch (e) { console.error("apple-iap: could not hold", (e as Error)?.message); }
  }
  try {
    await admin.from("client_errors").insert({
      kind: "apple-program-refused", ts: new Date().toISOString(), url: "apple-iap",
      msg: ("App Store purchase " + key + " of " + productId + " was not recorded: " + why + ". Deliver it from admin (Marketplace, Deliver manually) or ask the buyer to request a refund from Apple.").slice(0, 2000),
    });
  } catch (e) { console.error("apple-iap: could not record the refusal", (e as Error)?.message); }
  return json(200, { ok: false, reason: "listing_not_on_sale" });
}
