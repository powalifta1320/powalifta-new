// DRAG REORDER (D37, 13 Dec 2026). Press and hold a handle, drag, drop: one small module for any vertical list of
// lists (exercises within and across days; days within a week). Written for the lifter's phone builder (athlete.html
// renderSelfBuilder) and made to be reused by the coach builders. No framework, no DOM in the maths.
//
// THE MATHS (pure, unit-tested in test/drag-reorder.test.mjs): DragReorder.math
//   move(arr, from, to)                     a copy with arr[from] moved to index `to` (to counts the list without it)
//   transfer(a, from, b, to)                { a, b }: a's item `from` moved into b at `to` (copies)
//   targetIndex(mids, y)                    where an item dropped at y lands among the others (mids: their middles, in order)
//   siblingShift(i, from, to)               -1 / 0 / 1: how many slots sibling i moves while item `from` hovers at `to`
//   pickList(bands, y)                      which list a y falls in (bands: [{ top, bottom }], nearest when between)
//   edgeSpeed(y, top, bottom, edge, max)    px per frame to auto-scroll near an edge (negative = up), 0 elsewhere
//   keyStep(places, list, index, dir)       one keyboard step (dir -1 / 1); places[l]: the slots the item can take in list l;
//                                           past a list's end it goes to the next list's top (or the previous one's end); null at the very end
//
// THE CONTROLLER: DragReorder.attach(root, opts) → { destroy, busy() }
//   root            an element that stays in the page (listeners are delegated: the lists inside may be redrawn)
//   opts.handle     selector of the handle (a <button>; drag starts only from it, so the page still scrolls everywhere)
//   opts.item       selector of a draggable item (the handle's closest one is dragged)
//   opts.list       selector of the list an item sits in (items may cross lists unless opts.sameList)
//   opts.idOf(el) / opts.listIdOf(el)        the item's / list's id (default: data-id)
//   opts.nameOf(el)                          words for the announcements ("Squat")
//   opts.onDrop({ id, fromList, fromIndex, toList, toIndex })   called ONCE per drop, only when something moved;
//                   indexes count each list without the moved item. The caller saves and redraws.
//   opts.holdMs     touch: how long to hold before the item lifts (default 260); a mouse or pen lifts after 4 px
//   opts.edge       auto-scroll zone in px from the viewport's top / bottom (default 72); opts.bottomInset (a tab bar)
//   opts.announce(text)                      screen-reader words (default: a polite live region)
// Feel: the lifted item follows the finger 1:1 (a fixed copy moved by transform only; every rect is read once, at the
// lift); its siblings slide on transform (150 ms, none under reduced motion); a line marks the slot in another list.
// Escape or a cancelled pointer puts everything back. No haptics. Keyboard: Enter or Space on a handle picks the item
// up, the arrows move it a slot at a time (into the next list at the ends), Enter or Space drops, Escape cancels.
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ the maths
  function move(arr, from, to) {
    var out = (arr || []).slice();
    if (from < 0 || from >= out.length) return out;
    var x = out.splice(from, 1)[0];
    var t = Math.max(0, Math.min(out.length, to));
    out.splice(t, 0, x);
    return out;
  }
  function transfer(a, from, b, to) {
    var A = (a || []).slice(), B = (b || []).slice();
    if (from < 0 || from >= A.length) return { a: A, b: B };
    var x = A.splice(from, 1)[0];
    B.splice(Math.max(0, Math.min(B.length, to)), 0, x);
    return { a: A, b: B };
  }
  function targetIndex(mids, y) {
    var n = 0;
    for (var i = 0; i < (mids || []).length; i++) if (y > mids[i]) n++;
    return n;
  }
  function siblingShift(i, from, to) {
    if (i === from) return 0;
    var j = i < from ? i : i - 1;          // its place among the others
    var fin = j < to ? j : j + 1;          // its place once the moved item sits at `to`
    return fin - i;
  }
  function pickList(bands, y) {
    var best = -1, bestD = Infinity;
    for (var i = 0; i < (bands || []).length; i++) {
      var b = bands[i];
      if (y >= b.top && y <= b.bottom) return i;
      var d = y < b.top ? b.top - y : y - b.bottom;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }
  function edgeSpeed(y, top, bottom, edge, max) {
    edge = edge || 72; max = max || 18;
    if (y < top + edge) return -Math.ceil(max * Math.min(1, (top + edge - y) / edge));
    if (y > bottom - edge) return Math.ceil(max * Math.min(1, (y - (bottom - edge)) / edge));
    return 0;
  }
  function keyStep(places, list, index, dir) {
    if (dir < 0) {
      if (index > 0) return { list: list, index: index - 1 };
      return list > 0 ? { list: list - 1, index: Math.max(0, places[list - 1] - 1) } : null;   // the end of the list above
    }
    if (index < places[list] - 1) return { list: list, index: index + 1 };
    return list < places.length - 1 ? { list: list + 1, index: 0 } : null;                    // the top of the list below
  }
  var math = { move: move, transfer: transfer, targetIndex: targetIndex, siblingShift: siblingShift, pickList: pickList, edgeSpeed: edgeSpeed, keyStep: keyStep };

  // ------------------------------------------------------------------ the controller
  function attach(rootEl, opts) {
    if (!rootEl || typeof document === 'undefined') return { destroy: function () {}, busy: function () { return false; } };
    opts = opts || {};
    var idOf = opts.idOf || function (el) { return el.getAttribute('data-id'); };
    var listIdOf = opts.listIdOf || function (el) { return el.getAttribute('data-id'); };
    var nameOf = opts.nameOf || function () { return 'Item'; };
    var HOLD = opts.holdMs != null ? opts.holdMs : 260;
    var EDGE = opts.edge || 72;
    var reduce = function () { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); };
    var live = null;
    var say = opts.announce || function (t) {
      if (!live) { live = document.createElement('div'); live.className = 'dr-live'; live.setAttribute('aria-live', 'polite'); live.setAttribute('role', 'status'); document.body.appendChild(live); }
      live.textContent = ''; setTimeout(function () { live.textContent = t; }, 30);
    };
    var S = null;          // the pointer drag in progress
    var K = null;          // the keyboard pick-up in progress
    var pend = null;       // a press waiting to become a drag

    function listsNow() { return Array.prototype.slice.call(rootEl.querySelectorAll(opts.list)); }
    function itemsOf(listEl) { return Array.prototype.filter.call(listEl.querySelectorAll(opts.item), function (x) { return x.closest(opts.list) === listEl; }); }

    // ---- lift: read every rect once
    function lift(itemEl, x, y, pointerId) {
      var lists = listsNow();
      var fromList = lists.indexOf(itemEl.closest(opts.list));
      if (fromList < 0) return;
      var sy = root.scrollY || 0;
      var model = lists.map(function (L) {
        var items = itemsOf(L), r = L.getBoundingClientRect();
        return { el: L, id: listIdOf(L), top: r.top + sy, bottom: r.bottom + sy, left: r.left, width: r.width,
          items: items.map(function (it) { var q = it.getBoundingClientRect(); return { el: it, top: q.top + sy, h: q.height, mid: q.top + sy + q.height / 2 }; }) };
      });
      if (opts.sameList) model.forEach(function (m, i) { if (i !== fromList) m.skip = true; });
      var from = model[fromList].items.findIndex(function (it) { return it.el === itemEl; });
      var rect = itemEl.getBoundingClientRect();
      var gap = 0, its = model[fromList].items;
      if (its.length > 1) { var a = its[Math.min(from, its.length - 2)], b2 = its[Math.min(from, its.length - 2) + 1]; gap = Math.max(0, b2.top - (a.top + a.h)); }
      // The copy that follows the finger: fixed, moved by transform only.
      var ghost = itemEl.cloneNode(true);
      ghost.classList.add('dr-ghost');
      ghost.removeAttribute('id');
      ghost.querySelectorAll('[id]').forEach(function (n) { n.removeAttribute('id'); });
      ghost.setAttribute('aria-hidden', 'true');
      ghost.style.cssText += ';position:fixed;left:' + rect.left + 'px;top:' + rect.top + 'px;width:' + rect.width + 'px;height:' + rect.height + 'px;margin:0;z-index:9999;pointer-events:none;will-change:transform;';
      document.body.appendChild(ghost);
      itemEl.classList.add('dr-lifted');
      rootEl.classList.add('dr-on');
      if (!reduce()) model.forEach(function (m) { m.items.forEach(function (it) { if (it.el !== itemEl) it.el.classList.add('dr-slide'); }); });
      var line = document.createElement('div');
      line.className = 'dr-line'; line.setAttribute('aria-hidden', 'true'); line.style.display = 'none';
      document.body.appendChild(line);
      S = { itemEl: itemEl, ghost: ghost, line: line, model: model, fromList: fromList, from: from, h: rect.height + gap,
        startY: y, startScroll: sy, y: y, x: x, toList: fromList, to: from, raf: 0, pointerId: pointerId, moved: false };
      say('Picked up ' + nameOf(itemEl) + '. Drag to its new place.');
      frame();
      S.raf = root.requestAnimationFrame(tick);
    }
    // ---- one frame: where it would land, the siblings' slide, the line
    function frame() {
      var sy = root.scrollY || 0;
      var py = S.y + sy;                                             // the finger, in page coordinates
      S.ghost.style.transform = 'translate3d(0,' + (S.y - S.startY) + 'px,0)';
      var bands = S.model.map(function (m) { return m.skip ? { top: Infinity, bottom: Infinity } : m; });
      var li = pickList(bands, py);
      if (li < 0) li = S.fromList;
      var m = S.model[li];
      var others = m.items.filter(function (it) { return it.el !== S.itemEl; });
      var to = targetIndex(others.map(function (it) { return it.mid; }), py);
      if (li !== S.toList || to !== S.to) { S.toList = li; S.to = to; S.moved = true; paint(); }
      else if (S.toList !== S.fromList) placeLine();   // the page scrolled under it
    }
    function paint() {
      S.model.forEach(function (m, li) {
        m.items.forEach(function (it, i) {
          if (it.el === S.itemEl) return;
          var k = 0;
          if (li === S.fromList && S.toList === S.fromList) k = siblingShift(i, S.from, S.to);
          else if (li === S.fromList && i > S.from) k = -1;          // the gap it left closes
          it.el.style.transform = k ? 'translate3d(0,' + (k * S.h) + 'px,0)' : '';
        });
      });
      placeLine();
    }
    // In another list, a line marks the slot (that list doesn't open up: nothing outside the lists moves).
    function placeLine() {
      if (S.toList !== S.fromList) {
        var m = S.model[S.toList], others = m.items, sy = root.scrollY || 0, top;
        if (!others.length) top = m.top + 8;
        else if (S.to >= others.length) { var l = others[others.length - 1]; top = l.top + l.h; }
        else top = others[S.to].top;
        var ls = S.line.style;
        ls.display = ''; ls.position = 'fixed'; ls.top = '0'; ls.left = (m.left + 12) + 'px'; ls.width = Math.max(0, m.width - 24) + 'px';
        ls.transform = 'translate3d(0,' + (top - sy - 1) + 'px,0)';
      } else S.line.style.display = 'none';
    }
    // ---- auto-scroll near the edges, every frame while lifted
    function tick() {
      if (!S) return;
      var vh = root.innerHeight || 800, bottom = vh - (opts.bottomInset ? opts.bottomInset() : 0);
      var v = edgeSpeed(S.y, 0, bottom, EDGE, 18);
      if (v) {
        var before = root.scrollY;
        root.scrollBy(0, v);
        if (root.scrollY !== before) frame();
      }
      S.raf = root.requestAnimationFrame(tick);
    }
    function settle(drop) {
      if (!S) return;
      var s = S; S = null;
      root.cancelAnimationFrame(s.raf);
      s.model.forEach(function (m) { m.items.forEach(function (it) { it.el.classList.remove('dr-slide'); it.el.style.transform = ''; }); });
      s.ghost.remove(); s.line.remove();
      s.itemEl.classList.remove('dr-lifted');
      rootEl.classList.remove('dr-on');
      var moved = drop && (s.toList !== s.fromList || s.to !== s.from);
      if (!moved) { say(drop ? nameOf(s.itemEl) + ' stays where it was.' : 'Cancelled. ' + nameOf(s.itemEl) + ' is back where it was.'); return; }
      var info = { id: idOf(s.itemEl), fromList: s.model[s.fromList].id, fromIndex: s.from, toList: s.model[s.toList].id, toIndex: s.to };
      say(nameOf(s.itemEl) + ' moved.');
      if (opts.onDrop) opts.onDrop(info);
    }

    // ---- pointer events (delegated on the root)
    function onDown(e) {
      if (S || K || e.button > 0) return;
      var h = e.target.closest && e.target.closest(opts.handle);
      if (!h || !rootEl.contains(h)) return;
      var itemEl = h.closest(opts.item);
      if (!itemEl) return;
      e.preventDefault();                                            // no text selection, no iOS callout
      pend = { itemEl: itemEl, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, id: e.pointerId, h: h, touch: e.pointerType === 'touch', t: 0 };
      try { h.setPointerCapture(e.pointerId); } catch (x) {}
      if (pend.touch) {
        h.classList.add('dr-pressing');
        pend.t = setTimeout(function () { var p = pend; pend = null; if (!p) return; p.h.classList.remove('dr-pressing'); lift(p.itemEl, p.x, p.y, p.id); }, HOLD);
      }
    }
    function onMove(e) {
      if (pend && e.pointerId === pend.id) {
        pend.x = e.clientX; pend.y = e.clientY;
        // A mouse or pen lifts after 4 px; a finger waits for the hold (touch-action: none on the handle keeps it still).
        if (!pend.touch && (Math.abs(e.clientY - pend.y0) >= 4 || Math.abs(e.clientX - pend.x0) >= 4)) {
          var p = pend; pend = null; lift(p.itemEl, p.x0, p.y0, p.id);
          if (S) { S.y = e.clientY; frame(); }
        }
        return;
      }
      if (!S || e.pointerId !== S.pointerId) return;
      e.preventDefault();
      S.x = e.clientX; S.y = e.clientY;
      frame();
    }
    function onUp(e) {
      if (pend && e.pointerId === pend.id) { clearTimeout(pend.t); pend.h.classList.remove('dr-pressing'); pend = null; return; }
      if (!S || e.pointerId !== S.pointerId) return;
      settle(e.type === 'pointerup');
    }
    function onKeyDoc(e) { if (e.key === 'Escape' && S) { e.preventDefault(); settle(false); } }

    // ---- keyboard: pick up, step, drop
    function kModel() {
      var lists = listsNow();
      return lists.map(function (L) { return { el: L, id: listIdOf(L), items: itemsOf(L) }; });
    }
    function onKey(e) {
      var h = e.target.closest && e.target.closest(opts.handle);
      if (!h || !rootEl.contains(h)) return;
      var itemEl = h.closest(opts.item);
      if (!itemEl) return;
      if (!K && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        var M = kModel(), li = M.findIndex(function (m) { return m.items.indexOf(itemEl) >= 0; });
        if (li < 0) return;
        K = { id: idOf(itemEl), fromList: li, from: M[li].items.indexOf(itemEl), list: li, index: M[li].items.indexOf(itemEl), M: M, el: itemEl, h: h };
        itemEl.classList.add('dr-kb'); h.setAttribute('aria-pressed', 'true');
        say('Picked up ' + nameOf(itemEl) + '. Arrow keys move it, Enter drops it, Escape puts it back.');
        return;
      }
      if (!K) return;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        // The slots in each list: the others there, plus one (the item itself).
        var places = K.M.map(function (m) { return m.items.filter(function (x) { return x !== K.el; }).length + 1; });
        var st = opts.sameList
          ? (function () { var i = K.index + (e.key === 'ArrowUp' ? -1 : 1); return i >= 0 && i < places[K.list] ? { list: K.list, index: i } : null; })()
          : keyStep(places, K.list, K.index, e.key === 'ArrowUp' ? -1 : 1);
        if (!st) return;
        K.list = st.list; K.index = st.index;
        // Show it: the item moves in the page (in its list or into another); nothing is saved until Enter.
        var L = K.M[K.list], others = L.items.filter(function (x) { return x !== K.el; });
        var ref = others[K.index] || null;
        if (ref) L.el.insertBefore(K.el, ref);
        else if (others.length) others[others.length - 1].after(K.el);
        else L.el.insertBefore(K.el, L.el.firstChild);
        K.h.focus();
        say(nameOf(K.el) + ', place ' + (K.index + 1) + ' of ' + (others.length + 1) + (K.M.length > 1 ? ' in ' + (opts.listName ? opts.listName(L.el) : 'list ' + (K.list + 1)) : ''));
        return;
      }
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
        e.preventDefault();
        var k = K; K = null;
        k.el.classList.remove('dr-kb'); k.h.setAttribute('aria-pressed', 'false');
        var moved = e.key !== 'Escape' && (k.list !== k.fromList || k.index !== k.from);
        if (!moved) {
          if (k.list !== k.fromList || k.index !== k.from) {   // Escape: put it back where it was
            var L0 = k.M[k.fromList], rest = L0.items.filter(function (x) { return x !== k.el; });
            if (rest[k.from]) L0.el.insertBefore(k.el, rest[k.from]); else if (rest.length) rest[rest.length - 1].after(k.el); else L0.el.insertBefore(k.el, L0.el.firstChild);
            k.h.focus();
          }
          say(e.key === 'Escape' ? 'Cancelled.' : nameOf(k.el) + ' stays where it was.');
          return;
        }
        say(nameOf(k.el) + ' moved.');
        if (opts.onDrop) opts.onDrop({ id: k.id, fromList: k.M[k.fromList].id, fromIndex: k.from, toList: k.M[k.list].id, toIndex: k.index, keyboard: true });
      }
    }
    rootEl.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove, { passive: false });
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onUp);
    document.addEventListener('keydown', onKeyDoc);
    rootEl.addEventListener('keydown', onKey);
    // A long press on the handle never opens the iOS callout or the context menu.
    rootEl.addEventListener('contextmenu', function (e) { if (e.target.closest && e.target.closest(opts.handle)) e.preventDefault(); });
    return {
      busy: function () { return !!(S || K || pend); },
      destroy: function () {
        if (S) settle(false);
        rootEl.removeEventListener('pointerdown', onDown);
        root.removeEventListener('pointermove', onMove); root.removeEventListener('pointerup', onUp); root.removeEventListener('pointercancel', onUp);
        document.removeEventListener('keydown', onKeyDoc); rootEl.removeEventListener('keydown', onKey);
      }
    };
  }

  var api = { math: math, attach: attach };
  root.DragReorder = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
