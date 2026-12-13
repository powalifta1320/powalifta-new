// "You bought <program>": one email per sale (13 Dec 2026, the owner: "powalifta should send a mail saying they bought
// x program and an easy button to access it"). Lemon Squeezy and Apple sales both; never for a refunded sale.
// Once only: the sale's purchase_email_at is set with "where purchase_email_at is null" BEFORE sending (two webhook
// deliveries at once can't both win), and put back to null if Resend refuses, so a later webhook retry or the hourly
// job (send-weekly-digest, retryPurchaseEmails) tries again. Before migration-purchase-safety-2026-12-13.sql there is
// no column: the email goes only with the first recording of the sale (itself once: the sale's unique keys).
// The one button opens https://www.powalifta.com/open/programs: the iPhone app at My programs when it's installed
// (Universal Link), the website's My programs otherwise, signed in or not (open.html).
// No price anywhere (Lemon Squeezy sends the invoice; the iPhone app never shows a web price), no Lemon Squeezy name:
// the web sale says the receipt comes from "our payment partner", the Apple one that Apple sends it.
import { PowaEmail, sendMail, type Mail } from './email.ts';

export const OPEN_URL = 'https://www.powalifta.com/open/programs';

export function purchaseEmail(o: { name?: string | null; title: string; by?: string | null; weeks?: number | null; provider?: string | null;
  coached?: boolean; coachName?: string | null; test?: boolean }): Mail {
  const E = PowaEmail;
  const first = E.firstName(o.name, '');
  const title = E.mailName(o.title, 'your program', 80);
  const by = o.by ? E.mailName(o.by, '', 60) : '';
  const weeks = Number(o.weeks) > 0 ? Math.round(Number(o.weeks)) : 0;
  const line = [by ? 'By ' + by : '', weeks ? weeks + (weeks === 1 ? ' week' : ' weeks') : ''].filter(Boolean).join(' · ');
  const receipt = o.provider === 'apple' ? 'Apple sends your receipt.' : o.provider === 'manual' ? '' : 'Your receipt comes separately from our payment partner.';
  const next = o.coached
    ? 'It\'s in My programs. It won\'t replace the program ' + (o.coachName ? E.mailName(o.coachName, '', 40) : 'your coach') + ' writes for you: ask them about running it.'
    : 'It\'s in My programs. Your current program stays as it is until you tap Start. Reps and RPE are written for you; you choose the weights as each set feels.';
  return E.build({
    subject: 'You bought ' + title,
    preheader: 'It\'s in My programs. Open it whenever you\'re ready to start.',
    headline: (first ? first + ', ' : '') + title + ' is yours',
    sub: line || undefined,
    blocks: [next, o.test ? { small: 'Test purchase: nobody was charged.' } : null],
    button: { label: 'Open your program', url: OPEN_URL },
    after: [
      { small: 'On your iPhone the button opens the POWALIFTA app if you have it, or the website if you don\'t. Sign in with the account you bought it on.' },
      receipt ? { small: receipt } : null,
    ],
    footer: { why: 'You got this email because you bought a program on POWALIFTA.' },
  });
}

// A paid order with no account for its email (held, sql program_sale_holds): tell the payer how to get it.
export function heldPurchaseEmail(o: { title?: string | null; email: string }): Mail {
  const E = PowaEmail;
  const title = o.title ? E.mailName(o.title, 'your program', 80) : 'your program';
  return E.build({
    subject: 'One step left to get ' + title,
    preheader: 'Sign up with this email address and the program is in your account.',
    headline: 'Your program is waiting',
    blocks: [
      'Thanks for buying ' + title + '. We couldn\'t find a POWALIFTA account for ' + E.mailName(o.email, 'this email', 120) + ', so we\'re keeping it for you.',
      'Sign up or log in with this same email address. The program shows up in My programs as soon as you\'re in.',
    ],
    button: { label: 'Get your program', url: OPEN_URL },
    after: [{ small: 'Already have an account with another email? Reply to this email and tell us which one; we\'ll move it there.' }, { small: 'Your receipt comes separately from our payment partner.' }],
    footer: { why: 'You got this email because this address paid for a program on POWALIFTA.' },
  });
}

const colGone = (e: unknown) => /purchase_email_at|emailed_at|schema cache|does not exist|42703|PGRST204/i.test(String((e as { message?: string })?.message || e || ''));

// deno-lint-ignore no-explicit-any
type Admin = any;
// Sends the purchase email for one sale. opts.fresh: the sale was recorded by this very call (the only time it may
// send before the migration). Never throws. { sent, skipped?, to? }
export async function sendPurchaseEmail(admin: Admin, saleId: string, opts: { apiKey?: string; fresh?: boolean }): Promise<{ sent: boolean; skipped?: string; to?: number }> {
  try {
    const apiKey = opts.apiKey || '';
    if (!saleId) return { sent: false, skipped: 'no sale' };
    if (!apiKey) return { sent: false, skipped: 'no email key' };
    const stamp = new Date().toISOString();
    let claimed = false, noColumn = false;
    const c = await admin.from('program_sales').update({ purchase_email_at: stamp }).eq('id', saleId).is('purchase_email_at', null).select('id');
    if (c.error) { if (colGone(c.error)) noColumn = true; else return { sent: false, skipped: 'claim failed' }; }
    else claimed = !!(c.data && c.data.length);
    if (!claimed && !(noColumn && opts.fresh)) return { sent: false, skipped: noColumn ? 'no column' : 'already sent' };
    const release = async () => { if (claimed) await admin.from('program_sales').update({ purchase_email_at: null }).eq('id', saleId).eq('purchase_email_at', stamp); };

    const s = await admin.from('program_sales').select('*').eq('id', saleId).limit(1);
    const sale = s.data?.[0];
    if (!sale) { await release(); return { sent: false, skipped: 'no sale' }; }
    if (sale.payout_status === 'cancelled') return { sent: false, skipped: 'refunded' };   // stays claimed: never for a refund
    const [l, p] = await Promise.all([
      admin.from('marketplace_programs').select('*').eq('id', sale.marketplace_program_id).limit(1),
      admin.from('profiles').select('*').eq('id', sale.buyer_id).limit(1),
    ]);
    const listing = l.data?.[0] || {};
    const buyer = p.data?.[0] || {};
    let by = '';
    if (listing.seller === 'platform' && listing.featured_lifter_id) {
      const f = await admin.from('featured_lifters').select('name').eq('id', listing.featured_lifter_id).limit(1);
      by = f.data?.[0]?.name || '';
    } else if (listing.coach_id) {
      const co = await admin.from('profiles').select('name').eq('id', listing.coach_id).limit(1);
      by = co.data?.[0]?.name || '';
    }
    let coachName = '';
    const coached = !!(buyer.coach_id && buyer.coach_id !== buyer.id);
    if (coached) { const co = await admin.from('profiles').select('name').eq('id', buyer.coach_id).limit(1); coachName = co.data?.[0]?.name || ''; }
    let email = String(buyer.email || '').toLowerCase().trim();
    if (!email && admin.auth?.admin?.getUserById) {
      try { const u = await admin.auth.admin.getUserById(sale.buyer_id); email = String(u?.data?.user?.email || '').toLowerCase().trim(); } catch (_) { /* no email: below */ }
    }
    const to = [email, String(sale.checkout_email || '').toLowerCase().trim()].filter((x, i, a) => x && x.includes('@') && a.indexOf(x) === i);
    if (!to.length) { await release(); return { sent: false, skipped: 'no address' }; }
    const mail = purchaseEmail({ name: buyer.name, title: listing.title || 'your program', by, weeks: listing.week_count, provider: sale.provider || 'lemonsqueezy',
      coached, coachName, test: sale.test_mode === true });
    // Resend's Idempotency-Key: the same sale sent twice within 24 h (a crash between sending and the claim) is one email.
    // X-Entity-Ref-ID keeps Gmail from threading two different purchases into one conversation.
    const r = await sendMail(apiKey, to, mail, { headers: { 'X-Entity-Ref-ID': 'sale-' + saleId } }, { idempotencyKey: 'purchase-' + saleId });
    if (!r.ok) { await release(); return { sent: false, skipped: 'send failed' }; }
    return { sent: true, to: to.length };
  } catch (e) {
    console.error('purchase email failed', (e as Error)?.message);
    return { sent: false, skipped: 'error' };
  }
}

// The held-order email, once per hold (emailed_at claimed first).
export async function sendHeldEmail(admin: Admin, holdId: string, opts: { apiKey?: string; title?: string | null; email: string }): Promise<{ sent: boolean; skipped?: string }> {
  try {
    if (!opts.apiKey || !holdId || !opts.email || !opts.email.includes('@')) return { sent: false, skipped: 'nothing to send' };
    const stamp = new Date().toISOString();
    const c = await admin.from('program_sale_holds').update({ emailed_at: stamp }).eq('id', holdId).is('emailed_at', null).select('id');
    if (c.error || !(c.data && c.data.length)) return { sent: false, skipped: 'already sent' };
    const r = await sendMail(opts.apiKey, [opts.email.toLowerCase().trim()], heldPurchaseEmail({ title: opts.title, email: opts.email }));
    if (!r.ok) { await admin.from('program_sale_holds').update({ emailed_at: null }).eq('id', holdId); return { sent: false, skipped: 'send failed' }; }
    return { sent: true };
  } catch (e) {
    console.error('held email failed', (e as Error)?.message);
    return { sent: false, skipped: 'error' };
  }
}

// The hourly retry (send-weekly-digest): sales from the last 3 days whose email didn't go (older than 10 minutes, so a
// webhook still sending isn't raced), and held orders whose "one step left" email didn't go. 25 of each per run.
// Before the migration (no purchase_email_at column) it does nothing.
export async function retryPurchaseEmails(admin: Admin, apiKey: string): Promise<{ sales: number; held: number; skipped?: string }> {
  if (!apiKey) return { sales: 0, held: 0, skipped: 'no email key' };
  const t = Date.now();
  const from = new Date(t - 3 * 86400000).toISOString(), to = new Date(t - 10 * 60000).toISOString();
  const q = await admin.from('program_sales').select('id').is('purchase_email_at', null).neq('payout_status', 'cancelled')
    .gte('created_at', from).lte('created_at', to).order('created_at').limit(25);
  if (q.error) return { sales: 0, held: 0, skipped: colGone(q.error) ? 'no column' : 'read failed' };
  let sales = 0, held = 0;
  for (const r of (q.data || [])) { if ((await sendPurchaseEmail(admin, r.id, { apiKey })).sent) sales++; }
  const h = await admin.from('program_sale_holds').select('id, checkout_email, marketplace_program_id').is('resolved_at', null).is('emailed_at', null)
    .eq('reason', 'no_account').gte('created_at', from).lte('created_at', to).limit(25);
  if (!h.error) {
    for (const r of (h.data || [])) {
      if (!r.checkout_email) continue;
      const l = r.marketplace_program_id ? await admin.from('marketplace_programs').select('title').eq('id', r.marketplace_program_id).limit(1) : { data: [] };
      if ((await sendHeldEmail(admin, r.id, { apiKey, title: l.data?.[0]?.title, email: r.checkout_email })).sent) held++;
    }
  }
  return { sales, held };
}
