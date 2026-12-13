/* email-layout.js: the ONE layout every POWALIFTA email is built on (13 Dec 2026, the owner: "redo mail aesthetics
   cause it looks ass rn").
   Plain JS, no imports, no DOM: it assigns globalThis.PowaEmail, so the edge functions load it with a side-effect
   import (through _shared/email.ts) and coach-report.js finds it on globalThis, as coach-report itself is loaded.
   One email = one spec → { subject, html, text, preheader }:
     build({ subject, preheader, headline, blocks: [...], button: { label, url }, after: [...], footer: { why, unsubUrl, manage } })
   Blocks (each makes its HTML and its plain-text line from the same words; every value is escaped here):
     'a sentence'                 a paragraph
     { p: '...' }                 a paragraph          { small: '...' }   quieter, smaller
     { list: ['...', ...] }       a numbered list      { bullets: [...] } a plain list
     { facts: [[label, value]] }  label / value rows   { code: 'ABC123' } a code to type, large, spaced
     { quote: '...' }             someone's words, set apart
     { html, text }               already-built HTML (the coach report's sections); the caller escaped it
   Design for email clients: tables and inline styles, 600 px wide at most, the system font stack with Archivo first,
   light by default; a dark version through prefers-color-scheme (Apple Mail, iOS Mail, Outlook for Mac) and
   [data-ogsc] (Outlook.com); Gmail's own dark mode inverts the light one, which is why nothing carries meaning in
   colour alone and no words are in pictures. One crimson button (#dc2637, white label, 48 px tall, a real link that
   works with images off; VML for Outlook on Windows). The logo is a hosted PNG with alt text beside the live-text
   all-ink wordmark. A preheader. A quiet footer: why you got this, and the unsubscribe link where there is one. */
(function (G) {
  'use strict';
  var SITE = 'https://www.powalifta.com';
  var LOGO_URL = SITE + '/email/mark.png';   // 96 x 96, from favicon.svg (the real brand mark), shown at 32 x 32
  var FONT = "Archivo, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
  var MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
  var CRIMSON = '#dc2637';
  // Light first; the dark column is what prefers-color-scheme: dark (and Outlook.com's dark) swaps in.
  var C = {
    page: ['#f3f3f1', '#0b0b0c'], card: ['#ffffff', '#141416'], line: ['#e3e3df', '#26262c'],
    t1: ['#0b0b0c', '#f4f4f6'], t2: ['#3d3d44', '#c4c4cc'], t3: ['#6a6a73', '#8c8c96'], raised: ['#f6f6f4', '#1b1b1f']
  };
  // Status words in colour (always beside words that say the same): readable on white and on the dark card.
  var TONE = { pain: ['#b42318', '#ff8f80'], warn: ['#9a5b00', '#ffb35c'], ok: ['#17804a', '#34d982'], gold: ['#8a6400', '#ffc23d'] };
  var LIFT_COLOR = { squat: '#38c6ff', bench: '#a98bff', deadlift: '#ffbf3c' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  // A name as it rides in a subject or a greeting: no links, no line breaks, no control characters, a sane length.
  function mailName(v, fallback, max) {
    var s = String(v == null ? '' : v).replace(/https?:\/\/\S+/gi, '').replace(/www\.\S+/gi, '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
      .replace(/\s{2,}/g, ' ').trim();
    var a = Array.from(s);
    if (a.length > (max || 60)) s = a.slice(0, (max || 60) - 1).join('') + '…';
    return s || fallback || '';
  }
  // The first name for "Hi Ana,": the first word, letters, numbers, apostrophes and hyphens only, 30 at most.
  function firstName(v, fallback) {
    var first = String(v == null ? '' : v).trim().split(/\s+/)[0] || '';
    var safe = Array.from(first.replace(/[^\p{L}\p{N}'\-]/gu, '')).slice(0, 30).join('');
    return safe || (fallback == null ? '' : fallback);
  }
  // Only http(s) links ride a button or a link.
  // (A Supabase Auth template's {{ .ConfirmationURL }} passes too: supabase/templates, filled in by Supabase.)
  function safeUrl(u) { var s = String(u || '').trim(); if (/^\{\{ \.[A-Za-z]+ \}\}$/.test(s)) return s; return /^https:\/\/[^\s"'<>]+$/i.test(s) || /^http:\/\/(localhost|127\.0\.0\.1)[^\s"'<>]*$/i.test(s) ? s : SITE; }

  var ST = {
    p: 'margin:0 0 16px;font-family:' + FONT + ';font-size:16px;line-height:1.55;color:' + C.t2[0] + ';',
    small: 'margin:0 0 12px;font-family:' + FONT + ';font-size:14px;line-height:1.55;color:' + C.t3[0] + ';'
  };
  // Dark mode for HTML a caller built itself (the coach report's sections): every element whose inline style uses one
  // of the light palette's colours gets the class that swaps it under prefers-color-scheme: dark.
  var MARK = [
    [new RegExp('(^|;)\\s*color:\\s*' + C.t1[0], 'i'), 'em-t1'], [new RegExp('(^|;)\\s*color:\\s*' + C.t2[0], 'i'), 'em-t2'], [new RegExp('(^|;)\\s*color:\\s*' + C.t3[0], 'i'), 'em-t3'],
    [new RegExp('background:\\s*' + C.card[0], 'i'), 'em-card'], [new RegExp('background:\\s*' + C.raised[0], 'i'), 'em-raised'], [new RegExp('background:\\s*' + C.line[0], 'i'), 'em-bar0'],
    [new RegExp('border[a-z-]*:[^;]*' + C.line[0], 'i'), 'em-line'],
    [new RegExp('(^|;)\\s*color:\\s*' + TONE.pain[0], 'i'), 'em-tone-pain'], [new RegExp('(^|;)\\s*color:\\s*' + TONE.warn[0], 'i'), 'em-tone-warn'],
    [new RegExp('(^|;)\\s*color:\\s*' + TONE.ok[0], 'i'), 'em-tone-ok'], [new RegExp('(^|;)\\s*color:\\s*' + TONE.gold[0], 'i'), 'em-tone-gold']
  ];
  function themeClasses(html) {
    return String(html).replace(/<([a-z][a-z0-9]*)(\s[^>]*?)?\sstyle="([^"]*)"([^>]*)>/gi, function (all, tag, pre, style, post) {
      var add = MARK.filter(function (m) { return m[0].test(style); }).map(function (m) { return m[1]; });
      if (!add.length) return all;
      var attrs = (pre || '') + (post || '');
      if (/\sclass="/.test(attrs)) {
        var re = /\sclass="([^"]*)"/;
        pre = (pre || '').replace(re, function (_, c) { return ' class="' + c + ' ' + add.join(' ') + '"'; });
        post = (post || '').replace(re, function (_, c) { return ' class="' + c + ' ' + add.join(' ') + '"'; });
        return '<' + tag + (pre || '') + ' style="' + style + '"' + (post || '') + '>';
      }
      return '<' + tag + ' class="' + add.join(' ') + '"' + (pre || '') + ' style="' + style + '"' + (post || '') + '>';
    });
  }

  function blockHtml(b) {
    if (b == null || b === '') return '';
    if (typeof b === 'string') return '<p class="em-t2" style="' + ST.p + '">' + esc(b) + '</p>';
    if (b.html != null) return themeClasses(b.html);
    if (b.p != null) return '<p class="em-t2" style="' + ST.p + '">' + esc(b.p) + '</p>';
    if (b.small != null) return '<p class="em-t3" style="' + ST.small + '">' + esc(b.small) + '</p>';
    if (b.quote != null) return '<p class="em-t1 em-line" style="margin:0 0 16px;padding:2px 0 2px 14px;border-left:3px solid ' + C.line[0] + ';font-family:' + FONT + ';font-size:16px;line-height:1.55;color:' + C.t1[0] + ';white-space:pre-wrap;">' + esc(b.quote) + '</p>';
    if (b.code != null) return '<p class="em-t1 em-raised em-line" style="margin:0 0 20px;padding:14px 16px;background:' + C.raised[0] + ';border:1px solid ' + C.line[0] + ';border-radius:12px;font-family:' + MONO + ';font-size:24px;line-height:1.2;font-weight:700;letter-spacing:0.22em;text-align:center;color:' + C.t1[0] + ';">' + esc(b.code) + '</p>';
    if (b.list || b.bullets) {
      var tag = b.list ? 'ol' : 'ul', items = b.list || b.bullets;
      return '<' + tag + ' class="em-t2" style="margin:0 0 16px;padding:0 0 0 22px;font-family:' + FONT + ';font-size:16px;line-height:1.55;color:' + C.t2[0] + ';">' +
        items.map(function (x) { return '<li style="margin:0 0 6px;">' + esc(x) + '</li>'; }).join('') + '</' + tag + '>';
    }
    if (b.facts) {
      return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 20px;">' +
        b.facts.map(function (f, i) {
          return '<tr><td class="em-t3 em-line" style="padding:10px 12px 10px 0;' + (i ? 'border-top:1px solid ' + C.line[0] + ';' : '') + 'font-family:' + FONT + ';font-size:14px;line-height:1.4;color:' + C.t3[0] + ';white-space:nowrap;vertical-align:top;">' + esc(f[0]) + '</td>' +
            '<td class="em-t1 em-line" style="padding:10px 0;' + (i ? 'border-top:1px solid ' + C.line[0] + ';' : '') + 'font-family:' + FONT + ';font-size:15px;line-height:1.4;font-weight:600;color:' + C.t1[0] + ';">' + esc(f[1]) + '</td></tr>';
        }).join('') + '</table>';
    }
    return '';
  }
  function blockText(b) {
    if (b == null || b === '') return '';
    if (typeof b === 'string') return b;
    if (b.html != null) return b.text == null ? '' : String(b.text);
    if (b.p != null) return String(b.p);
    if (b.small != null) return String(b.small);
    if (b.quote != null) return String(b.quote).split('\n').map(function (l) { return '> ' + l; }).join('\n');
    if (b.code != null) return '    ' + b.code;
    if (b.list) return b.list.map(function (x, i) { return (i + 1) + '. ' + x; }).join('\n');
    if (b.bullets) return b.bullets.map(function (x) { return '- ' + x; }).join('\n');
    if (b.facts) return b.facts.map(function (f) { return f[0] + ': ' + f[1]; }).join('\n');
    return '';
  }

  // The bulletproof button: a real link, padded, inside a cell with the colour (images off, CSS stripped: still a red
  // box with white words), 48 px tall; Outlook on Windows draws it with VML.
  function button(label, url) {
    var u = esc(safeUrl(url)), l = esc(label);
    return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px;"><tr><td>' +
      '<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="' + u + '" style="height:48px;v-text-anchor:middle;width:260px;" arcsize="21%" stroke="f" fillcolor="' + CRIMSON + '"><w:anchorlock/><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;">' + l + '</center></v:roundrect><![endif]-->' +
      '<!--[if !mso]><!-- --><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td class="em-btn" bgcolor="' + CRIMSON + '" style="background:' + CRIMSON + ';border-radius:10px;">' +
      '<a class="em-btn-a" href="' + u + '" target="_blank" style="display:inline-block;padding:14px 26px;min-width:120px;text-align:center;font-family:' + FONT + ';font-size:16px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;mso-padding-alt:0;">' + l + '</a>' +
      '</td></tr></table><!--<![endif]--></td></tr></table>';
  }

  function css() {
    var dark = function (cls, prop, i) { return cls + '{' + prop + ':' + i + ' !important;}'; };
    var D = [
      dark('.em-page', 'background', C.page[1]), dark('.em-card', 'background', C.card[1]), dark('.em-raised', 'background', C.raised[1]),
      dark('.em-line', 'border-color', C.line[1]), dark('.em-card', 'border-color', C.line[1]),
      dark('.em-t1', 'color', C.t1[1]), dark('.em-t2', 'color', C.t2[1]), dark('.em-t3', 'color', C.t3[1]), dark('.em-word', 'color', C.t1[1]),
      dark('.em-bar0', 'background', C.line[1]),
      dark('.em-tone-pain', 'color', TONE.pain[1]), dark('.em-tone-warn', 'color', TONE.warn[1]), dark('.em-tone-ok', 'color', TONE.ok[1]), dark('.em-tone-gold', 'color', TONE.gold[1])
    ].join('');
    // Outlook.com's dark mode marks the body with data-ogsc: the same swaps under it.
    var O = D.replace(/(^|\})\./g, '$1[data-ogsc] .');
    return '<style>' +
      ':root{color-scheme:light dark;supported-color-schemes:light dark;}' +
      'body{margin:0;padding:0;width:100%;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}' +
      'table{border-collapse:collapse;}img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic;}' +
      'a{text-decoration-thickness:1px;}' +
      '@media (max-width:620px){.em-pad{padding-left:20px !important;padding-right:20px !important;}.em-h1{font-size:24px !important;}.em-outer{padding:12px 8px 28px !important;}}' +
      '@media (prefers-color-scheme:dark){' + D + '}' + O +
      '</style>';
  }

  // spec → { subject, preheader, html, text }
  function build(spec) {
    spec = spec || {};
    var subject = mailName(spec.subject, 'POWALIFTA', 140);
    var pre = mailName(spec.preheader || '', '', 160);
    var blocks = (spec.blocks || []).filter(function (b) { return b != null && b !== ''; });
    var after = (spec.after || []).filter(function (b) { return b != null && b !== ''; });
    var f = spec.footer || {};
    var bare = !!spec.bare;   // the coach report: its sections are the cards, so no card around them
    var unsub = f.unsubUrl ? safeUrl(f.unsubUrl) : '';
    var why = f.why || 'You got this email because you have a POWALIFTA account.';
    // ---- HTML
    var h = [];
    h.push('<!DOCTYPE html><html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><head>',
      '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="X-UA-Compatible" content="IE=edge">',
      '<meta name="x-apple-disable-message-reformatting"><meta name="format-detection" content="telephone=no, date=no, address=no, email=no">',
      '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">',
      '<title>' + esc(subject) + '</title>', css(),
      '<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><style>td,a,p,li,span{font-family:Arial,sans-serif !important;}</style><![endif]-->',
      '</head><body class="em-page" style="margin:0;padding:0;background:' + C.page[0] + ';">');
    // The preheader: the inbox's second line, hidden in the email itself (and padded so the body doesn't trail after it).
    if (pre) h.push('<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:' + C.page[0] + ';">' + esc(pre) + new Array(60).join('&#8199;&#847; ') + '</div>');
    h.push('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="em-page" bgcolor="' + C.page[0] + '" style="background:' + C.page[0] + ';"><tr><td align="center" class="em-outer" style="padding:28px 12px 40px;">',
      '<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->',
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">');
    // Header: the mark (the real logo, hosted) and the all-ink wordmark in live text.
    h.push('<tr><td class="em-pad" style="padding:0 36px 18px;"><a href="' + SITE + '" target="_blank" style="text-decoration:none;">',
      '<img src="' + LOGO_URL + '" width="32" height="32" alt="POWALIFTA logo" style="display:inline-block;vertical-align:middle;width:32px;height:32px;border:0;border-radius:7px;">',
      '<span class="em-word" style="display:inline-block;vertical-align:middle;margin-left:10px;font-family:' + FONT + ';font-size:15px;line-height:32px;font-weight:800;letter-spacing:0.14em;color:' + C.t1[0] + ';">POWALIFTA</span>',
      '</a></td></tr>');
    var inner = [];
    if (spec.headline) inner.push('<h1 class="em-t1 em-h1" style="margin:0 0 16px;font-family:' + FONT + ';font-size:28px;line-height:1.2;font-weight:800;letter-spacing:-0.01em;color:' + C.t1[0] + ';">' + esc(spec.headline) + '</h1>');
    if (spec.sub) inner.push('<p class="em-t3" style="margin:-8px 0 20px;font-family:' + FONT + ';font-size:15px;line-height:1.4;color:' + C.t3[0] + ';">' + esc(spec.sub) + '</p>');
    blocks.forEach(function (b) { inner.push(blockHtml(b)); });
    if (spec.button && spec.button.label) inner.push(button(spec.button.label, spec.button.url));
    if (after.length) inner.push('<div style="height:12px;line-height:12px;font-size:0;">&nbsp;</div>' + after.map(blockHtml).join(''));
    if (bare) h.push('<tr><td class="em-pad" style="padding:0 36px;">' + inner.join('') + '</td></tr>');
    else h.push('<tr><td class="em-card em-pad" bgcolor="' + C.card[0] + '" style="background:' + C.card[0] + ';border:1px solid ' + C.line[0] + ';border-radius:16px;padding:32px 36px 28px;">' + inner.join('') + '</td></tr>');
    // Footer: quiet, why you got it, the way out.
    var foot = esc(why) + (f.manage ? ' ' + esc(f.manage) : '') +
      (unsub ? ' <a href="' + esc(unsub) + '" target="_blank" class="em-t2" style="color:' + C.t2[0] + ';text-decoration:underline;">Unsubscribe</a>' : '');
    h.push('<tr><td class="em-pad em-t3" style="padding:20px 36px 0;font-family:' + FONT + ';font-size:13px;line-height:1.6;color:' + C.t3[0] + ';">' + foot +
      '<br><span class="em-t3" style="color:' + C.t3[0] + ';">POWALIFTA · Built for the barbell · <a href="' + SITE + '" target="_blank" class="em-t3" style="color:' + C.t3[0] + ';text-decoration:underline;">powalifta.com</a></span></td></tr>');
    h.push('</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>');
    // ---- text
    var T = [];
    if (spec.headline) T.push(spec.headline);
    if (spec.sub) T.push(spec.sub);
    if (spec.headline || spec.sub) T.push('');
    blocks.forEach(function (b) { var t = blockText(b); if (t) T.push(t, ''); });
    if (spec.button && spec.button.label) T.push(spec.button.label + ': ' + safeUrl(spec.button.url), '');
    after.forEach(function (b) { var t = blockText(b); if (t) T.push(t, ''); });
    T.push('--', why + (f.manage ? ' ' + f.manage : ''));
    if (unsub) T.push('Unsubscribe: ' + unsub);
    T.push('POWALIFTA · ' + SITE);
    return { subject: subject, preheader: pre, html: h.join(''), text: T.join('\n') };
  }

  G.PowaEmail = {
    SITE: SITE, LOGO_URL: LOGO_URL, FONT: FONT, CRIMSON: CRIMSON, C: C, TONE: TONE, LIFT_COLOR: LIFT_COLOR,
    esc: esc, themeClasses: themeClasses, mailName: mailName, firstName: firstName, safeUrl: safeUrl, button: button, blockHtml: blockHtml, blockText: blockText, build: build
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
