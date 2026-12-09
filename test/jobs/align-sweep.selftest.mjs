// The sweep's own checks, tried on shapes whose faults are known: each must be found, and the clean ones must not.
import fs from 'node:fs';
const { chromium } = await import('playwright-core');
const src = fs.readFileSync(new URL('./align-sweep.mjs', import.meta.url), 'utf8');
const a = src.indexOf('function alignScan() {'), b = src.indexOf("/* ---------- the scanner's screens");
const fn = new Function('return ' + src.slice(a, b).trim())();
const html = `<!doctype html><meta name=viewport content="width=393"><style>
body{margin:0;background:#111;color:#fff;font:14px/1.4 Arial} .card{margin:12px 16px;padding:14px;border-radius:20px;background:#222}
.x{background:#444}</style>
<div id=c1 class=card style="border-radius:32px;padding:6px;height:52px"><div id=bad class=x style="width:70px;height:52px;border-radius:8px"></div></div>
<div id=c2 class=card style="border-radius:32px;padding:6px;height:52px"><div id=good class=x style="width:70px;height:52px;border-radius:26px"></div></div>
<div id=c3 class=card><div id=h1>Heading</div><div id=row style="margin-left:3px">Row three px in</div></div>
<div id=c4 class=card><div id=h2>Heading</div><div id=row2>Row flush</div></div>
<button id=b1 class=x style="border:0;color:#fff;padding:10px 26px 10px 14px;border-radius:12px;height:44px;margin:0 16px">Lopsided</button>
<button id=b2 class=x style="border:0;color:#fff;padding:10px 20px;border-radius:12px;height:44px;margin:8px 16px">Centred</button>
<div id=r1 style="display:flex;gap:8px;margin:8px 16px;align-items:flex-start"><svg id=ic width=20 height=20><circle cx=10 cy=10 r=8 fill=red /></svg><span id=w style="margin-top:6px">Words low</span></div>
<div id=r2 style="display:flex;gap:8px;margin:8px 16px;align-items:center"><svg width=20 height=20><circle cx=10 cy=10 r=8 fill=red /></svg><span>Words level</span></div>
<div id=k1 class=card style="padding:14px">Fourteen in</div><div id=k2 class=card style="padding:14px">Fourteen in</div><div id=k3 class=card style="padding:14px 14px 14px 17px">Seventeen in</div><nav class=nav style="display:flex;justify-content:space-between;align-items:center;padding:0 16px;height:52px"><b id=ttl>Title</b><button id=tap style="width:44px;height:44px;margin:-4px;border:4px solid rgba(0,0,0,0);background:#555;background-clip:padding-box;border-radius:50%;padding:0"></button></nav><div id=g1 class=card style="height:60px"></div><div id=g2 class=card style="height:60px"></div><div id=g3 class=card style="height:60px;margin-left:19px"></div>`;
const br = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const pg = await br.newPage({ viewport: { width: 393, height: 852 } }); await pg.setContent(html);
const got = await pg.evaluate(fn); await br.close();
const has = (type, id) => got.some((f) => f.type === type && f.els.some((e) => e.includes('#' + id)));
let ok = 0, bad = 0; const t = (cond, what) => { cond ? ok++ : bad++; console.log((cond ? 'ok   ' : 'FAIL ') + what); };
t(has('concentric', 'bad'), 'a tight-cornered shape in a round end is found');
t(!has('concentric', 'good'), 'a concentric shape is not');
t(has('stack-left', 'row'), 'a row 3 px right of its heading is found');
t(!has('stack-left', 'row2'), 'a flush row is not');
t(has('off-centre-x', 'b1'), 'a button with 12 px more room on one side is found');
t(!has('off-centre-x', 'b2'), 'a centred button is not');
t(has('row-centre', 'ic'), 'an icon 6 px above its words is found');
t(!got.some((f) => f.type === 'row-centre' && f.els.some((e) => e.includes('#r2'))), 'a level icon is not');
t(has('card-inset', 'k3') || has('card-inset', 'k1'), 'a card whose contents start 3 px further in than its neighbours\' is found');
t(has('gutter', 'g3'), 'a card 3 px off the margin is found');
t(!got.some((f) => f.type === 'gutter' && f.els.some((e) => e.includes('nav.nav'))), 'a 44 px tap area that paints a 36 px disc on the margin is not called off the margin');
t(!has('gutter', 'g1'), 'a card on the margin is not');
console.log(ok + ' passed, ' + bad + ' failed'); if (bad) console.log(JSON.stringify(got.map((f) => [f.type, f.d, f.els]), null, 0).slice(0, 1500));
