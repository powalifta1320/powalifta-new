// admin-referrals.js — admin.html → Referrals (D11, owner, 13 Dec 2026: "make sure referred coaches are proper members,
// admin acc should be able to track all of that and only then approve / give free subscription").
// sql/migration-referrals-2026-12-13.sql does the work; this screen reads and decides:
//   - the rule for "looks qualified" in plain words (the server's powa_referral_rule(), the one place it lives)
//   - rewards waiting for review, at the top: Approve (gives the plan through admin_set_plan, with its end date) or
//     Decline, each with a note
//   - every referrer: how many joined, how many look qualified, how many are counted, the highest reward approved
//   - a referrer opened: each referred account's facts (coach, email confirmed, age, lifters and active lifters, plan and
//     who pays, last sign-in), why it does or doesn't look qualified, same-person signals; Count it / Don't count with a
//     note; their rewards with Approve / Decline / Apply (a reward kept while they paid) / Revoke
// Loaded by admin.html after the shared library (escHtml, el, toast, fmtDate, the referral helpers). Every call goes
// through AdminRef.api (a test swaps it for a recorder). Nothing here writes a table directly.
(function () {
  'use strict';
  const R = { rows: [], rewards: [], rule: null, loaded: false, notReady: false, error: '' };
  const esc = (s) => escHtml(s == null ? '' : String(s));
  const day = (iso) => iso ? fmtDate(isoLocal(new Date(iso))) : '–';
  const PLAN = { free: 'Free', basic: 'Basic', pro: 'Pro', premium: 'Premium' };
  const notReadyErr = (e) => /does not exist|could not find|schema cache|PGRST20[0-9]|42883/i.test(String((e && (e.message || e.details)) || '') + ' ' + (e && e.code));

  // ---------------------------------------------------------------- the database calls (one place; tests replace it)
  const rpc = async (name, args) => {
    const { data, error } = await sb.rpc(name, args || {});
    if (error) throw error;
    return data;
  };
  R.api = {
    rule: () => rpc('powa_referral_rule'),
    list: () => rpc('admin_referrals'),
    rewards: () => rpc('admin_referral_rewards'),
    review: (id, verdict, note) => rpc('admin_referral_review', { p_referral: id, p_verdict: verdict, p_note: note || null }),
    decide: (id, decision, note) => rpc('admin_referral_reward_decide', { p_claim: id, p_decision: decision, p_note: note || null }),
    apply: (id) => rpc('admin_referral_reward_apply', { p_claim: id }),
    revoke: (id, note) => rpc('admin_referral_reward_revoke', { p_claim: id, p_note: note || null }),
    // EMAIL HOOK (hand-over to the email work): tell the referrer by email that a reward was decided. Calls an edge
    // function named send-referral-reward with { claim_id, decision } if one is deployed; until then it does nothing.
    // The referrer is already told in the app (the shared library's referralRewardNews, on the web).
    notifyReferralReward: async (claimId, decision) => {
      try { await sb.functions.invoke('send-referral-reward', { body: { claim_id: claimId, decision } }); } catch (e) { /* not deployed yet */ }
    },
  };

  R.load = async function () {
    R.error = ''; R.notReady = false;
    try {
      const [rule, rows, rewards] = await Promise.all([R.api.rule().catch(() => null), R.api.list(), R.api.rewards()]);
      R.rule = rule && typeof rule === 'object' ? rule : null;
      R.rows = Array.isArray(rows) ? rows : [];
      R.rewards = Array.isArray(rewards) ? rewards : [];
    } catch (e) {
      R.rows = []; R.rewards = [];
      if (notReadyErr(e)) R.notReady = true; else R.error = String(e.message || e);
    }
    R.loaded = true;
  };

  // Pure: one line per referrer from the referral rows and the rewards.
  R.byReferrer = function (rows, rewards) {
    const map = new Map();
    (rows || []).forEach(r => {
      let g = map.get(r.referrer_id);
      if (!g) { g = { id: r.referrer_id, name: r.referrer_name || 'Someone', email: r.referrer_email || '', joined: 0, qualified: 0, counted: 0, waiting: 0, topReward: 0, last: null }; map.set(r.referrer_id, g); }
      g.joined++;
      if (r.qualified) g.qualified++;
      if (r.review_status === 'approved') g.counted++;
      if (!g.last || r.joined_at > g.last) g.last = r.joined_at;
    });
    (rewards || []).forEach(c => {
      const g = map.get(c.referrer_id);
      if (!g) return;
      if (c.status === 'requested') g.waiting++;
      if ((c.status === 'approved' || c.status === 'fulfilled') && c.tier_at > g.topReward) g.topReward = c.tier_at;
    });
    return Array.from(map.values()).sort((a, b) => (b.waiting - a.waiting) || (b.qualified - b.counted - (a.qualified - a.counted)) || String(b.last).localeCompare(String(a.last)));
  };
  const tierLabel = (at) => { const t = REFERRAL_TIERS.find(x => x.at === at); return t ? t.reward : 'Step ' + at; };
  // Pure: who pays for the referred account's plan, in words.
  R.payText = function (r) {
    if (!r.plan_in_force || r.plan_in_force === 'free') return 'Free plan, no payment';
    const plan = PLAN[r.plan_in_force] || r.plan_in_force;
    if (r.sandbox) return plan + ', Apple test purchase (unpaid)';
    if (r.real_payment) return plan + ', paid ' + (r.billing_provider === 'apple' ? 'through the App Store' : 'on the web (Lemon Squeezy)');
    if (r.comped) return plan + ', a free gift (not paid)';
    return plan + ', no live payment';
  };
  // Pure: the reward's state for the admin.
  R.rewardText = function (c) {
    const label = c.label || tierLabel(c.tier_at);
    if (c.status === 'requested') return label + ': waiting for review';
    if (c.status === 'declined') return label + ': declined';
    if (c.status === 'revoked') return label + ': revoked' + (c.plan_restored === true ? ', plan put back' : c.plan_restored === false ? ', plan left as it was (it had changed since)' : '');
    const out = { badge: 'approved (a badge, no plan)', granted: 'approved, plan given', extended: 'approved, added on to the last reward',
      banked_paying: 'approved, kept: they pay for a plan (Apply when they stop)', already_covered: 'approved, their plan already covers it' }[c.outcome] || 'approved';
    return label + ': ' + out + (c.granted_until ? ', until ' + day(c.granted_until) : (c.outcome === 'granted' || c.outcome === 'extended') ? ', for good' : '');
  };
  const facts = (r) => ({ userType: r.user_type, emailConfirmed: r.email_confirmed, accountDays: r.account_days, liftersActive: r.lifters_active });

  // ---------------------------------------------------------------- the tab
  R.render = async function (force) {
    const area = document.getElementById('referralsArea');
    if (!area) return;
    if (!R.loaded || force) { area.innerHTML = '<p class="dim">Loading…</p>'; await R.load(); }
    area.innerHTML = '';
    if (R.notReady) {
      area.appendChild(el('p', { class: 'dim' }, 'Referral checks need sql/migration-referrals-2026-12-13.sql (STATUS row 108). Until it runs, nothing here can be read or decided.'));
      return;
    }
    if (R.error) { area.appendChild(el('p', { class: 'dim' }, 'Couldn\'t load referrals: ' + R.error)); return; }

    const rule = el('div', { class: 'ref-adm-rule' });
    rule.appendChild(el('p', { class: 'ref-adm-rule-text' }, referralRuleText(R.rule)));
    rule.appendChild(el('p', { class: 'dim text-sm' }, 'The rule lives in one place: powa_referral_rule() in sql/migration-referrals-2026-12-13.sql. Only counted referrals reach a reward; a reward is given only when you approve it. A coach who pays keeps the paid plan and the reward is kept for later.'));
    area.appendChild(rule);

    // Rewards waiting for review.
    const waiting = R.rewards.filter(c => c.status === 'requested');
    const wsec = el('div', { class: 'ref-adm-sec' });
    wsec.appendChild(el('h3', { class: 'ref-adm-title' }, 'Rewards waiting for review'));
    if (!waiting.length) wsec.appendChild(el('p', { class: 'dim text-sm' }, 'None waiting.'));
    waiting.forEach((c, i) => wsec.appendChild(rewardRow(c, { primary: i === 0 })));
    area.appendChild(wsec);

    // Referrers.
    const q = (document.getElementById('searchReferrals')?.value || '').toLowerCase().trim();
    const groups = R.byReferrer(R.rows, R.rewards).filter(g => !q || (g.name + ' ' + g.email).toLowerCase().includes(q));
    const rsec = el('div', { class: 'ref-adm-sec' });
    rsec.appendChild(el('h3', { class: 'ref-adm-title' }, 'Referrers'));
    if (!groups.length) { rsec.appendChild(el('p', { class: 'dim text-sm' }, R.rows.length ? 'No referrer matches.' : 'No referrals yet.')); area.appendChild(rsec); return; }
    const wrap = el('div', { class: 'tbl-card' });
    const tbl = el('table', { class: 'ref-adm-table' });
    tbl.innerHTML = '<thead><tr><th>Referrer</th><th>Joined</th><th>Look qualified</th><th>Counted</th><th>Reward approved</th><th></th></tr></thead>';
    const tb = el('tbody');
    groups.forEach(g => {
      const tr = el('tr', { 'data-referrer': g.id });
      tr.appendChild(el('td', { html: '<strong>' + esc(g.name) + '</strong><div class="dim text-xs">' + esc(g.email) + '</div>' }));
      tr.appendChild(el('td', { class: 'mono' }, String(g.joined)));
      tr.appendChild(el('td', { class: 'mono' }, String(g.qualified)));
      tr.appendChild(el('td', { class: 'mono' }, String(g.counted)));
      tr.appendChild(el('td', {}, g.topReward ? tierLabel(g.topReward) : (g.waiting ? 'Waiting for review' : '–')));
      const td = el('td');
      td.appendChild(el('button', { class: 'btn btn-sm', type: 'button', onclick: () => R.open(g.id) }, 'Open'));
      tr.appendChild(td);
      tb.appendChild(tr);
    });
    tbl.appendChild(tb); wrap.appendChild(tbl); rsec.appendChild(wrap);
    area.appendChild(rsec);
  };

  // A reward with its actions. opts.primary: the screen's one crimson Approve.
  function rewardRow(c, opts) {
    const row = el('div', { class: 'ref-adm-reward', 'data-claim': c.claim_id });
    const main = el('div', { class: 'ref-adm-reward-main' });
    main.appendChild(el('div', { class: 'ref-adm-line' }, (c.referrer_name ? c.referrer_name + ' · ' : '') + R.rewardText(c)));
    if (c.status === 'requested') main.appendChild(el('div', { class: 'dim text-sm' }, c.approved_count + ' of ' + c.tier_at + ' referrals counted' + (c.approved_count < c.tier_at ? ': count more before approving' : '') +
      ' · now on ' + (PLAN[c.plan_in_force] || 'Free') + (c.billing_provider ? ' (paid)' : '')));
    if (c.note) main.appendChild(el('div', { class: 'dim text-sm' }, 'Note: ' + c.note + (c.decided_by_name ? ' (' + c.decided_by_name + ', ' + day(c.decided_at) + ')' : '')));
    if (c.revoke_note) main.appendChild(el('div', { class: 'dim text-sm' }, 'Revoked: ' + c.revoke_note));
    row.appendChild(main);
    const acts = el('div', { class: 'ref-adm-acts' });
    const note = el('input', { type: 'text', class: 'ref-adm-note', placeholder: 'Note (kept with the decision)', maxlength: '500', 'aria-label': 'Note' });
    const go = async (btn, fn, done) => {
      btn.disabled = true;
      try { const out = await fn(); toast(done(out)); await R.render(true); if (R._openId) R.open(R._openId, true); }
      catch (e) { btn.disabled = false; toast('Failed: ' + (e.message || e)); }
    };
    if (c.status === 'requested') {
      acts.appendChild(note);
      const ap = el('button', { class: 'btn btn-sm' + (opts && opts.primary ? ' btn-primary' : ''), type: 'button', 'data-act': 'approve' }, 'Approve reward');
      ap.addEventListener('click', () => go(ap, () => R.api.decide(c.claim_id, 'approve', note.value.trim()), (out) => {
        R.api.notifyReferralReward(c.claim_id, 'approved');
        const o = Array.isArray(out) ? out[0] : out;
        return 'Approved: ' + R.rewardText(Object.assign({}, c, { status: 'approved', outcome: o && o.outcome, granted_until: o && o.granted_until }));
      }));
      const de = el('button', { class: 'btn btn-sm', type: 'button', 'data-act': 'decline' }, 'Decline');
      de.addEventListener('click', () => go(de, () => R.api.decide(c.claim_id, 'decline', note.value.trim()), () => { R.api.notifyReferralReward(c.claim_id, 'declined'); return 'Declined'; }));
      acts.appendChild(ap); acts.appendChild(de);
    } else if (c.status === 'approved' || c.status === 'fulfilled') {
      if (c.outcome === 'banked_paying') {
        const apl = el('button', { class: 'btn btn-sm', type: 'button', 'data-act': 'apply' }, 'Apply now');
        apl.addEventListener('click', () => go(apl, () => R.api.apply(c.claim_id), () => { R.api.notifyReferralReward(c.claim_id, 'approved'); return 'Applied'; }));
        acts.appendChild(apl);
      }
      acts.appendChild(note);
      const rv = el('button', { class: 'btn btn-sm btn-danger', type: 'button', 'data-act': 'revoke' }, 'Revoke');
      rv.addEventListener('click', () => {
        if (!confirm('Revoke this reward? If the plan is still exactly what the reward gave, it goes back to what it was before.')) return;
        go(rv, () => R.api.revoke(c.claim_id, note.value.trim()), (out) => {
          R.api.notifyReferralReward(c.claim_id, 'revoked');
          const o = Array.isArray(out) ? out[0] : out;
          return o && o.plan_restored === false ? 'Revoked. The plan had changed since, so it was left as it is.' : 'Revoked';
        });
      });
      acts.appendChild(rv);
    }
    row.appendChild(acts);
    return row;
  }

  // ---------------------------------------------------------------- a referrer opened
  R.open = function (referrerId, refresh) {
    R._openId = referrerId;
    const refs = R.rows.filter(r => r.referrer_id === referrerId);
    const rewards = R.rewards.filter(c => c.referrer_id === referrerId);
    const name = (refs[0] && refs[0].referrer_name) || (rewards[0] && rewards[0].referrer_name) || 'Referrer';
    let m = document.getElementById('refAdmModal');
    if (!m || !refresh) {
      m?.remove();
      m = el('div', { class: 'modal-backdrop open', id: 'refAdmModal' });
      const box = el('div', { class: 'modal modal-lg', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'refAdmHead', style: 'max-width:860px' });
      const x = el('button', { class: 'modal-close', type: 'button', 'aria-label': 'Close' }); x.innerHTML = '&times;';
      const close = () => { m.remove(); R._openId = null; };
      x.addEventListener('click', close);
      m.addEventListener('click', (e) => { if (e.target === m) close(); });
      box.appendChild(x);
      box.appendChild(el('div', { id: 'refAdmBody' }));
      m.appendChild(box);
      document.body.appendChild(m);
    }
    const body = m.querySelector('#refAdmBody');
    body.innerHTML = '';
    body.appendChild(el('h3', { id: 'refAdmHead' }, name));
    body.appendChild(el('p', { class: 'dim text-sm' }, refs.length + ' joined · ' + refs.filter(r => r.qualified).length + ' look qualified · ' + refs.filter(r => r.review_status === 'approved').length + ' counted'));

    const rs = el('div', { class: 'ref-adm-sec' });
    rs.appendChild(el('h3', { class: 'ref-adm-title' }, 'Rewards'));
    if (!rewards.length) rs.appendChild(el('p', { class: 'dim text-sm' }, 'No reward reached yet. A reward request opens when enough referrals are counted.'));
    rewards.forEach(c => rs.appendChild(rewardRow(c, { primary: false })));
    body.appendChild(rs);

    const ps = el('div', { class: 'ref-adm-sec' });
    ps.appendChild(el('h3', { class: 'ref-adm-title' }, 'People who joined'));
    refs.forEach(r => ps.appendChild(personCard(r)));
    body.appendChild(ps);
  };

  function personCard(r) {
    const card = el('div', { class: 'ref-adm-person', 'data-referral': r.referral_id });
    const q = referralQualifies(facts(r), R.rule);
    const status = { pending: 'Not reviewed', approved: 'Counted', declined: 'Not counted' }[r.review_status] || 'Not reviewed';
    card.appendChild(el('div', { class: 'ref-adm-line', html: '<strong>' + esc(r.referred_name || 'Someone') + '</strong> <span class="dim">' + esc(r.referred_email || '') + '</span>' +
      ' <span class="badge ' + (r.review_status === 'approved' ? 'badge-green' : r.review_status === 'declined' ? '' : 'badge-gold') + '">' + esc(status) + '</span>' }));
    const dl = el('dl', { class: 'ref-adm-facts' });
    const add = (k, v) => { dl.appendChild(el('dt', {}, k)); dl.appendChild(el('dd', {}, v)); };
    add('Joined through the link', day(r.joined_at));
    add('Account', (r.user_type === 'coach' ? 'Coach' : r.user_type === 'athlete' ? 'Lifter' : (r.user_type || '–')) + ', ' + (r.account_days || 0) + ' days old');
    add('Email', r.email_confirmed ? 'Confirmed' : 'Not confirmed');
    add('Lifters', (r.lifters_linked || 0) + ' linked, ' + (r.lifters_active || 0) + ' logged a set in the last ' + ((R.rule && R.rule.active_window_days) || 30) + ' days');
    add('Plan', R.payText(r));
    add('Last signed in', r.last_active ? day(r.last_active) : 'Never');
    card.appendChild(dl);
    card.appendChild(el('div', { class: 'ref-adm-hint ' + (q.ok ? 'is-ok' : '') }, q.ok ? 'Looks qualified under the rule.' : 'Not qualified yet: ' + q.missing.map(k => referralMissingText(k, facts(r), R.rule)).join('; ') + '.'));
    if (r.flags && r.flags.length) card.appendChild(el('div', { class: 'ref-adm-flags' }, 'Check: ' + r.flags.map(referralFlagText).join('; ') + '.'));
    if (r.review_note) card.appendChild(el('div', { class: 'dim text-sm' }, 'Note: ' + r.review_note + (r.reviewer_name ? ' (' + r.reviewer_name + ', ' + day(r.reviewed_at) + ')' : '')));
    const acts = el('div', { class: 'ref-adm-acts' });
    const note = el('input', { type: 'text', class: 'ref-adm-note', placeholder: 'Note (why)', maxlength: '500', 'aria-label': 'Note' });
    acts.appendChild(note);
    const verdict = (v, label, cls) => {
      const b = el('button', { class: 'btn btn-sm' + (cls || ''), type: 'button', 'data-act': v }, label);
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          const out = await R.api.review(r.referral_id, v, note.value.trim());
          const o = Array.isArray(out) ? out[0] : out;
          const opened = (o && o.opened_rewards) || [];
          toast(v === 'approved' ? 'Counted' + (opened.length ? '. Reward waiting for review: ' + opened.map(tierLabel).join(', ') : '') : v === 'declined' ? 'Not counted' : 'Back to not reviewed');
          await R.render(true); R.open(r.referrer_id, true);
        } catch (e) { b.disabled = false; toast('Failed: ' + (e.message || e)); }
      });
      return b;
    };
    if (r.review_status !== 'approved') acts.appendChild(verdict('approved', 'Count it'));
    if (r.review_status !== 'declined') acts.appendChild(verdict('declined', 'Don\'t count'));
    if (r.review_status !== 'pending') acts.appendChild(verdict('pending', 'Undo'));
    card.appendChild(acts);
    return card;
  }

  window.AdminRef = R;
})();
