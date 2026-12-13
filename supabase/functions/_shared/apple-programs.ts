// Shared by apple-iap (a program bought in the iPhone app) and apple-notifications (its refund): the pure rules for a
// marketplace program sold as an App Store non-consumable (sql/migration-apple-programs-2026-12-13.sql). No Deno, no
// network: test/apple-programs.test.mjs runs these under Node.
//
// Money: every amount is in USD cents. Apple keeps its commission first (store_fee_bps on the sale row: 3000 = 30 %,
// 1500 = 15 % for a developer on the App Store Small Business Program; one setting, APPLE_COMMISSION_PCT). What is
// left is split as on the web (ls-marketplace-webhook saleSplit): a coach's listing 80 % coach / 20 % POWALIFTA, a
// platform ("Train like") listing the featured lifter's lifter_share_pct and the rest to POWALIFTA. The four parts
// always add up to the amount (the database refuses a row where they don't).

export const PROGRAM_PRODUCT_RE = /^com\.powalifta\.app\.program\.[a-z0-9]+([._-][a-z0-9]+)*$/;
export const DEFAULT_COMMISSION_BPS = 3000;
const PLATFORM_FEE_BPS = 2000;

export function isProgramProduct(id: unknown): boolean {
  return typeof id === "string" && id.length <= 100 && PROGRAM_PRODUCT_RE.test(id);
}

// APPLE_COMMISSION_PCT: "30" (the default) or "15" (Small Business Program). Anything else unreadable falls back to 30,
// the higher cut, so a typo can never make the app promise a coach more than is actually left after Apple.
export function commissionBps(pct: unknown): number {
  const s = pct === undefined || pct === null ? "" : String(pct).trim().replace(/%$/, "");
  if (s === "") return DEFAULT_COMMISSION_BPS;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 100) return DEFAULT_COMMISSION_BPS;
  return Math.round(n * 100);
}

// What the buyer paid, in USD cents: Apple's own price when the purchase was in US dollars (price is in thousandths
// of the currency unit: 49990 = $49.99), otherwise the listing's USD price (another storefront's price is in its own
// currency and Apple converts its proceeds itself; the owner reconciles with App Store Connect's payments report).
// deno-lint-ignore no-explicit-any
export function appleAmountCents(txn: any, listing: any): number {
  const price = Number(txn?.price);
  if (String(txn?.currency || "").toUpperCase() === "USD" && Number.isFinite(price) && price > 0) return Math.round(price / 10);
  return Math.max(0, Math.round(Number(listing?.price_cents) || 0));
}

export type AppleSplit = {
  seller: "coach" | "platform";
  featuredLifterId: string | null;
  storeFeeBps: number;
  storeFeeCents: number;
  platformFeeCents: number;
  coachPayoutCents: number;
  lifterPayoutCents: number;
};

// Who gets what from one Apple sale. null = can't be sold (a platform listing without a share).
// deno-lint-ignore no-explicit-any
export function appleSaleSplit(totalCents: number, program: any, feeBps: number = DEFAULT_COMMISSION_BPS): AppleSplit | null {
  const total = Math.max(0, Math.round(Number(totalCents) || 0));
  const bps = Number.isFinite(Number(feeBps)) && Number(feeBps) >= 0 && Number(feeBps) <= 10000 ? Math.round(Number(feeBps)) : DEFAULT_COMMISSION_BPS;
  const storeFee = Math.round((total * bps) / 10000);
  const net = total - storeFee;
  if (program && program.seller === "platform") {
    const pct = program.lifter_share_pct;
    if (pct === null || pct === undefined || pct === "" || !Number.isFinite(Number(pct)) || Number(pct) < 0 || Number(pct) > 100) return null;
    const lifter = Math.round((net * Number(pct)) / 100);
    return { seller: "platform", featuredLifterId: program.featured_lifter_id || null, storeFeeBps: bps, storeFeeCents: storeFee,
      platformFeeCents: net - lifter, coachPayoutCents: 0, lifterPayoutCents: lifter };
  }
  const fee = Math.round((net * PLATFORM_FEE_BPS) / 10000);
  return { seller: "coach", featuredLifterId: null, storeFeeBps: bps, storeFeeCents: storeFee, platformFeeCents: fee,
    coachPayoutCents: net - fee, lifterPayoutCents: 0 };
}

// Why a verified program transaction must not become a sale for this caller, or null when it may (the order the
// subscription path checks in). `uid` comes from the caller's JWT only. Sandbox is decided by the caller (it needs the
// allow-list).
// deno-lint-ignore no-explicit-any
export function programTxnRefusal(txn: any, uid: string, bundleId: string): string | null {
  if (!txn || txn.bundleId !== bundleId || !isProgramProduct(txn.productId)) return "unknown_product";
  // A program is a one-off purchase: anything else under a program id is not one we sell.
  if (txn.type !== undefined && txn.type !== "Non-Consumable") return "unknown_product";
  const token = String(txn.appAccountToken ?? "").toLowerCase();
  if (!token || token !== String(uid).toLowerCase()) return "account_mismatch";
  // Family Sharing hands the program to a family member who didn't buy it and whose token isn't theirs: keep Family
  // Sharing off for program products (the owner's checklist); refused here in any case.
  if (txn.inAppOwnershipType === "FAMILY_SHARED") return "family_shared";
  if (txn.revocationDate) return "revoked";
  return null;
}

// The key a program sale is recorded under: Apple's original transaction id (a non-consumable keeps it on every device
// and every restore; the refund notification carries it too).
// deno-lint-ignore no-explicit-any
export function saleKey(txn: any): string {
  return String(txn?.originalTransactionId || txn?.transactionId || "");
}

// What an App Store Server Notification means for a program sale: 'refund' (REFUND, REVOKE, or any notification for a
// revoked transaction), 'reverse' (REFUND_REVERSED) or null (nothing to do: a one-off purchase has no renewals).
export function programNotificationAction(type: string, revoked: boolean): "refund" | "reverse" | null {
  if (type === "REFUND_REVERSED") return "reverse";
  if (type === "REFUND" || type === "REVOKE" || revoked) return "refund";
  return null;
}
