// WIDE-C05 in a real browser: a coach writes a program for a lifter who was invited and hasn't joined, on
// coach.html?demo=1 (Jordan, invite DEMO42, has a 3-week block waiting) at 1440x900 (the laptop desk) and 393x852 in the
// app layout (html.native, the phone). No network: Supabase is refused; where a save must be seen, the database layer is
// stubbed as the server answers once sql/migration-invite-program-2026-12-13.sql runs.
//   Laptop: Programs lists Jordan under "Invited, not joined yet"; his card opens the same editor, whose head says
//     "Waiting for Jordan to join · they get this when they do" (never "Saved · … sees it") and whose crimson is never a
//     send; Settings › Invite athletes has Open program; a save goes to the invite (saveInviteDraft), never to programs;
//     no heads-up can go; Revoke asks first and names the program, then it is gone; before the migration (drafts not
//     ready) nothing is offered.
//   Phone: Lifters shows the invite as Jordan, Invited, Program waiting; its sheet opens the program with the wait line;
//     a new invite starts from a name and a blank block (or a template, reviewed, "Keep it for …"); the program is saved
//     under the invite's id.
//   The notes: the coach's "Sam joined and has your program" and the lifter's "Your coach … has a program ready", once.
// Run: python3 -m http.server 4911 --bind 127.0.0.1 &  BASE=http://127.0.0.1:4911 CHROME_PATH=… node test/invite-program.browser.mjs
import { needChromium } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('invite-program');
const BASE = (process.env.BASE || 'http://127.0.0.1:4911').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

async function page(o) {
  o = o || {};
  const phone = !!o.phone;
  const ctx = await b.newContext(Object.assign({ viewport: phone ? { width: 393, height: 852 } : { width: 1440, height: 900 }, serviceWorkers: 'block', colorScheme: o.light ? 'light' : 'dark' },
    phone ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}));
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321|fonts\.g(oogleapis|static)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(([native, light]) => {
    try {
      localStorage.setItem('powa-consent', 'essential');
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
      if (light) { localStorage.setItem('powa-theme', 'light'); localStorage.setItem('powa-desk-theme', 'light'); }
    } catch (e) { /* none */ }
    if (native) {
      const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
      if (!add()) document.addEventListener('readystatechange', add, { once: true });
    }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  }, [phone, !!o.light]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + (o.path || '/coach.html?demo=1'), { waitUntil: 'load', timeout: 45000 });
  await p.waitForFunction(() => typeof Store !== 'undefined' && Store.get().programs && Store.get().programs.length > 0, null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  return p;
}
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + name + '.png' }); };

// ---------------- the laptop ----------------
{
  const p = await page();
  ok('demo: Jordan is invited with a block waiting, not on the roster', await p.evaluate(() => !!getProgramForAthlete('invite:DEMO42') && !Store.get().athletes.some(a => a.id === 'invite:DEMO42') && inviteDraftsOn()));
  await p.evaluate(() => deskGo('programs'));
  await p.waitForTimeout(500);
  const grp = p.locator('.po-g[data-group="invited"]');
  ok('Programs: "Invited, not joined yet" lists Jordan', await grp.count() === 1 && /Invited, not joined yet/.test(await grp.locator('.po-gh').textContent()) && /Jordan/.test(await grp.textContent()));
  // 15 Dec: a row (Lifters' format); its one action ("Open") sits beside the part that opens it
  const card = grp.locator('.po-row .po-card').first();
  const ct = await grp.locator('.po-row').first().textContent();
  ok('his card: Invited, Program waiting · 3 weeks, Open', /Invited/.test(ct) && /Program waiting · 3 weeks/.test(ct) && /Open/.test(ct), ct.replace(/\s+/g, ' ').slice(0, 160));
  await shot(p, 'desk-programs-invited');
  await card.click();
  await p.waitForTimeout(500);
  const state = await p.locator('#programArea .dp-state').first().textContent().catch(() => '');
  ok('the editor\'s head: "Waiting for Jordan to join · they get this when they do"', state === 'Waiting for Jordan to join · they get this when they do', state);
  ok('never "sees it" in the head', !/sees it/.test(await p.locator('#programArea .dp-head').textContent()));
  const name = await p.locator('#programArea .dp-name').textContent().catch(() => '');
  ok('the head names him', /Jordan/.test(name), name);
  const crim = await p.evaluate(() => [...document.querySelectorAll('#programArea .dp-head .is-primary, #programArea .dp-head .dk-btn.is-primary')].map(x => x.textContent.trim()).join(' | '));
  ok('the crimson is never a send', !/Send|Publish/.test(crim), crim);
  await shot(p, 'desk-editor-invited');
  // a save goes to the invite, never to programs (the real DB.upsertProgram routes; the invite write stubbed)
  await p.evaluate(() => {
    window.__calls = [];
    window._demoMode = false;
    DB.saveInviteDraft = async (prog) => { window.__calls.push(['invite', prog.athleteId, prog.weeks.length]); return { rev: undefined, merged: false, tookSlot: null }; };
  });
  const routed = await p.evaluate(async () => {
    const prog = getProgramForAthlete('invite:DEMO42');
    const r = await saveProgramNow(prog);
    return { r, calls: window.__calls, state: programSaveState(prog.id) };
  });
  ok('a save goes to the invite (saveInviteDraft), with every week', JSON.stringify(routed.calls) === '[["invite","invite:DEMO42",3]]' && routed.r.ok === true, JSON.stringify(routed));
  ok('the head still says waiting after the save', (await p.locator('#programArea .dp-state').first().textContent().catch(() => '')) === 'Waiting for Jordan to join · they get this when they do');
  const nt = await p.evaluate(async () => notifyAthleteAssigned('invite:DEMO42'));
  ok('no heads-up can go to someone who hasn\'t joined', nt && nt.sent === false && /Waiting for Jordan to join/.test(await p.locator('.toast').first().textContent()));
  // Settings › Invite athletes
  await p.evaluate(() => { window._demoMode = true; deskGo('settings', { sec: 'athletes' }); });
  await p.waitForTimeout(500);
  const setTxt = await p.evaluate(() => (document.querySelector('.dk-set-acts') || {}).closest ? document.querySelector('.dk-set-acts').closest('.dk-set-row, li, div').parentNode.textContent : '');
  // 22 Dec: one button a row (Copy link); the program and Revoke are in its menu
  await p.locator('.dk-set-more').first().click();
  const menuTxt = await p.locator('.dk-menu').innerText();
  ok('Settings › Invite athletes: Jordan · DEMO42, Program waiting, Open program', /Jordan · DEMO42/.test(setTxt) && /Program waiting · 3 weeks/.test(setTxt) && /Open program/.test(menuTxt), setTxt.replace(/\s+/g, ' ').slice(0, 200));
  await shot(p, 'desk-settings-invites');
  // Revoke asks first and names the program
  let asked = '';
  p.once('dialog', async (d) => { asked = d.message(); await d.accept(); });
  await p.locator('.dk-menu [role="menuitem"]', { hasText: 'Revoke' }).first().click();
  await p.waitForTimeout(300);
  ok('Revoke asks first, and says the program goes with it', /program you wrote for Jordan is deleted with it/.test(asked), asked);
  ok('then the invite and its program are gone', await p.evaluate(() => !getProgramForAthlete('invite:DEMO42') && !Store.get().invites.some(i => i.code === 'DEMO42')));
  ok('laptop: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------------- before the migration: nothing offered ----------------
{
  const p = await page();
  await p.evaluate(() => { window._demoMode = false; DB.inviteDraftsReady = () => false; Store.update(s => { s.programs = s.programs.filter(x => !isInviteAid(x.athleteId)); }); deskGo('programs'); });
  await p.waitForTimeout(500);
  ok('not ready: Programs has no Invited group', await p.locator('.po-g[data-group="invited"]').count() === 0);
  await p.evaluate(() => deskGo('settings', { sec: 'athletes' }));
  await p.waitForTimeout(400);
  await p.locator('.dk-set-more').first().click();
  ok('not ready: Settings has no Write program', await p.locator('.dk-menu [role="menuitem"]', { hasText: /program/ }).count() === 0 && await p.locator('.dk-menu [role="menuitem"]', { hasText: 'Revoke' }).count() === 1);
  await p.keyboard.press('Escape');
  ok('not ready: openInviteProgram does nothing', await p.evaluate(() => { openInviteProgram('DEMO42'); return !document.querySelector('.ip-modal, .ip-sheet'); }));
  ok('not ready: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------------- the phone (app layout) ----------------
for (const light of [false, true]) {
  const tag = light ? 'light' : 'dark';
  const p = await page({ phone: true, light });
  await p.evaluate(() => document.getElementById('tab-athletes').click());
  await p.waitForTimeout(500);
  const row = p.locator('#invitesList .inv-row-p').first();
  const rt = (await row.textContent().catch(() => '')) || '';
  ok(tag + ' phone: Lifters shows the invite as Jordan, Invited, Program waiting', /Jordan/.test(rt) && /Invited/.test(rt) && /Program waiting · 3 weeks/.test(rt), rt.replace(/\s+/g, ' '));
  await row.scrollIntoViewIfNeeded().catch(() => {});
  await shot(p, 'phone-lifters-invited-' + tag);
  await row.click();
  const sheet = p.locator('.ui-sheet').last();
  await sheet.waitFor();
  await p.waitForTimeout(450);   // sheets swallow taps for 400 ms after opening
  ok(tag + ' phone: its sheet opens the program', await sheet.locator('button', { hasText: 'Open their program' }).count() === 1);
  await sheet.locator('button', { hasText: 'Open their program' }).click();
  await p.waitForTimeout(700);
  const wl = await p.locator('.cp-invite-t').textContent().catch(() => '');
  ok(tag + ' phone: the builder says who it waits for', wl === 'Waiting for Jordan to join · they get this when they do', wl);
  const ttl = await p.locator('section[data-pane="program"] .cp-title').textContent().catch(() => '');
  ok(tag + ' phone: titled Jordan', /Jordan/.test(ttl), ttl);
  await shot(p, 'phone-builder-invited-' + tag);
  ok(tag + ' phone: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}
// a new invite, from a name to a blank block; and from a template
{
  const p = await page({ phone: true });
  await p.evaluate(() => { Store.update(s => { s.invites.push({ code: 'NEWX12', coachId: getCurrentUser().id, email: '', used: false, createdAt: Date.now() }); }); });
  await p.evaluate(() => openInviteProgram('NEWX12'));
  const sh = p.locator('.ip-sheet');
  await sh.waitFor();
  await p.waitForTimeout(450);
  const t = await sh.locator('.ui-sheet-h').textContent().catch(() => '');
  const lead = await sh.locator('.ui-sheet-sub').textContent().catch(() => '');
  ok('start: titled for the new lifter, says when they get it and how loads work', /A program for your new lifter/.test(t) && /They get it the moment they join with powalifta.com\/j\/NEWX12/.test(lead) && /RPE or %/.test(lead), t + ' / ' + lead);
  await sh.locator('input.ip-name').fill('Sam Lee');
  await shot(p, 'phone-start-sheet');
  await sh.locator('button', { hasText: 'Start writing' }).click();
  await p.waitForTimeout(800);
  const made = await p.evaluate(() => { const x = getProgramForAthlete('invite:NEWX12'); return x && { id: x.id, weeks: x.weeks.length, name: pendingLifterOf('invite:NEWX12').name }; });
  ok('start: a blank block under the invite\'s id, with his name', made && made.id === 'invite:NEWX12' && made.weeks === 1 && made.name === 'Sam Lee', JSON.stringify(made));
  ok('start: the builder opens on it, waiting for Sam', (await p.locator('.cp-invite-t').textContent().catch(() => '')) === 'Waiting for Sam to join · they get this when they do');
  // the template route
  const hasTpl = await p.evaluate(() => (Store.get().programTemplates || []).some(t => t.coachId === getCurrentUser().id));
  if (hasTpl) {
    await p.evaluate(() => { Store.update(s => { s.invites.push({ code: 'TPL777', coachId: getCurrentUser().id, email: 'kai@example.com', used: false, createdAt: Date.now() }); }); openInviteProgram('TPL777'); });
    const s2 = p.locator('.ip-sheet');
    await s2.waitFor();
    await p.waitForTimeout(450);
    await s2.locator('.ui-row').first().click();
    const rv = p.locator('.tf-sheet');
    await rv.waitFor();
    await p.waitForTimeout(450);
    const rl = await rv.locator('.ui-sheet-sub').first().textContent().catch(() => '');
    const go = await rv.locator('.rb-go').textContent().catch(() => '');
    ok('template: reviewed first, waiting for Kai, "Keep it for Kai"', /Waiting for Kai to join/.test(rl) && go === 'Keep it for Kai', rl + ' / ' + go);
    await shot(p, 'phone-template-review');
    await rv.locator('.rb-go').click();
    await p.waitForTimeout(600);
    const tp = await p.evaluate(() => { const x = getProgramForAthlete('invite:TPL777'); return x && { id: x.id, weeks: x.weeks.length }; });
    const toastT = await p.locator('.toast').first().textContent().catch(() => '');
    ok('template: the block is Kai\'s, under the invite, said as kept (not sent)', tp && tp.id === 'invite:TPL777' && tp.weeks > 0 && /kept for Kai: they get it when they join/.test(toastT), JSON.stringify(tp) + ' / ' + toastT);
  } else ok('template: the demo has a template to start from', false);
  ok('start: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------------- the notes ----------------
{
  const p = await page();
  const said = await p.evaluate(async () => {
    window._demoMode = false;
    const seen = [];
    DB.inviteProgramSeen = async (c) => { seen.push(c); return true; };
    Store.update(s => { s.inviteLanded = [{ code: 'SAM111', name: 'Base block', lifterName: 'Sam', athleteId: 'nobody-yet', kept: 'My log' }]; });
    tellInvitesLanded();
    await new Promise(r => setTimeout(r, 1100));
    return { toast: (document.querySelector('.toast') || {}).textContent || '', seen, left: Store.get().inviteLanded.length };
  });
  ok('the coach is told once it landed, and it is marked told', /Sam joined and has your program "Base block". Their own is in their past blocks./.test(said.toast) && said.seen[0] === 'SAM111' && said.left === 0, JSON.stringify(said));
  await p.context().close();
}
{
  const p = await page({ path: '/athlete.html?demo=1' });
  const said = await p.evaluate(async () => {
    window._demoMode = false;
    const seen = [];
    DB.lifterInvitePrograms = async () => [{ code: 'SAM111', name: 'Base block', coachName: 'Nina Park', kept: null }];
    DB.inviteProgramSeen = async (c) => { seen.push(c); return true; };
    await tellInvitePrograms();
    await new Promise(r => setTimeout(r, 1200));
    return { toast: (document.querySelector('.toast') || {}).textContent || '', seen };
  });
  ok('the lifter is told on first open: "Your coach Nina has a program ready for you"', /Your coach Nina has a program ready for you: "Base block"/.test(said.toast) && said.seen[0] === 'SAM111', JSON.stringify(said));
  await p.context().close();
}

await b.close();
console.log('\ninvite-program browser: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
