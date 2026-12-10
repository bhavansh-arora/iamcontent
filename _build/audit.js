// Layout audit: flags text closer than 10-12px to the edge of its card/button/chip, text outside its box or
// the viewport, side-by-side columns with a large height difference (a visible hole), and big vertical gaps.
// Serve the repo first:  python3 -m http.server 8765 --bind 127.0.0.1
// Then:                  node _build/audit.js 1440 index.html about.html ...   (one JSON line per finding)
// Sticky side columns (home intro collage, FAQ heads, story side card) show up as "column-hole" by design.
const { chromium } = require('playwright');
(async () => {
  const [, , width, ...pages] = process.argv;
  const w = +width;
  const b = await chromium.launch();
  for (const page of pages) {
    const ctx = await b.newContext({ viewport: { width: w, height: w < 800 ? 844 : 900 }, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    await p.goto('http://127.0.0.1:8765/' + page, { waitUntil: 'load' });
    await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise(r => setTimeout(r, 30)); } scrollTo(0, 0); });
    await p.waitForTimeout(700);
    const out = await p.evaluate(({ w }) => {
      const MIN = w < 700 ? 10 : 12, res = [];
      const skip = el => el.closest('.marquee, .menu, .curtain, .loader, .cursor, .hover-img, .sr-only, .dock, .badge, svg, .grain, script, style, [hidden], .quiz__step:not(.is-on), .ftr__big, .fill-text .pill-img, .hs');
      const vis = el => { for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < .05) return false; } return true; };
      const isBox = el => {
        const cs = getComputedStyle(el);
        if (el.matches('section, main, body, html, header, footer, .sec, .hero, .link-arrow, .mail-big, .cta__mail')) return false;
        const bg = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
        const bgi = cs.backgroundImage !== 'none';
        const bd = ['Top', 'Right', 'Bottom', 'Left'].some(s => parseFloat(cs['border' + s + 'Width']) > 0 && cs['border' + s + 'Style'] !== 'none');
        const sh = /inset/.test(cs.boxShadow);
        return (bg || bgi || sh || (bd && parseFloat(cs.borderRadius) > 0));
      };
      const name = el => { let s = el.tagName.toLowerCase(); if (el.className && typeof el.className === 'string') s += '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.'); return s; };
      const seen = new Set();
      const walker = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
      const footer = document.querySelector('.ftr');
      const nodes = []; let n; while ((n = walker.nextNode())) nodes.push(n);
      const w2 = document.createTreeWalker(footer, NodeFilter.SHOW_TEXT); while ((n = w2.nextNode())) nodes.push(n);
      for (const t of nodes) {
        if (!t.textContent.trim()) continue;
        const el = t.parentElement; if (!el || skip(el) || !vis(el)) continue;
        const r = document.createRange(); r.selectNodeContents(t);
        const rects = [...r.getClientRects()].filter(x => x.width > 1 && x.height > 1); if (!rects.length) continue;
        const tr = { l: Math.min(...rects.map(x => x.left)), r: Math.max(...rects.map(x => x.right)), t: Math.min(...rects.map(x => x.top)), b: Math.max(...rects.map(x => x.bottom)) };
        const sy = scrollY;
        // viewport edges
        if (tr.l < 8 || tr.r > w - 8) { const k = 'vp' + name(el) + Math.round(tr.t + sy); if (!seen.has(k)) { seen.add(k); res.push({ k: 'edge-viewport', el: name(el), txt: t.textContent.trim().slice(0, 40), l: Math.round(tr.l), r: Math.round(w - tr.r), y: Math.round(tr.t + sy) }); } }
        // nearest painted box
        let box = el; while (box && box !== document.body && !isBox(box)) box = box.parentElement;
        if (!box || box === document.body) continue;
        const br = box.getBoundingClientRect(); const cs = getComputedStyle(box);
        const radius = parseFloat(cs.borderRadius) || 0;
        // pills: text sits vertically centred and close to top/bottom by design; only check sides for pills
        const pill = radius >= br.height / 2 - 1;
        const d = { l: tr.l - br.left, r: br.right - tr.r, t: tr.t - br.top, b: br.bottom - tr.b };
        const out = Object.entries(d).filter(([s, v]) => v < 0);
        const tight = Object.entries(d).filter(([s, v]) => v >= 0 && v < (pill ? MIN : MIN) && (!pill || s === 'l' || s === 'r'));
        const key = name(box) + '|' + Math.round(br.top + sy);
        if ((out.length || tight.length) && !seen.has(key + el.textContent)) {
          seen.add(key + el.textContent);
          res.push({ k: out.length ? 'text-outside-box' : 'text-near-border', box: name(box), el: name(el), txt: t.textContent.trim().slice(0, 40), d: Object.fromEntries(Object.entries(d).map(([a, v]) => [a, Math.round(v)])), y: Math.round(br.top + sy) });
        }
      }
      // column imbalance in multi-column grids/flex rows inside main
      document.querySelectorAll('main *').forEach(c => {
        if (skip(c) || !vis(c)) return;
        const cs = getComputedStyle(c); if (!/grid|flex/.test(cs.display)) return;
        const kids = [...c.children].filter(k => vis(k) && getComputedStyle(k).position !== 'absolute' && k.getBoundingClientRect().height > 40);
        if (kids.length < 2) return;
        const rows = {}; kids.forEach(k => { const r = k.getBoundingClientRect(); const key = Math.round(r.top / 4); (rows[key] = rows[key] || []).push(r); });
        Object.values(rows).forEach(rs => {
          if (rs.length < 2) return;
          const cr = c.getBoundingClientRect();
          // only items that do not stretch: compare content heights
          const hs = rs.map(r => r.height); const mx = Math.max(...hs), mn = Math.min(...hs);
          if (mx - mn > 220 && mn / mx < .6 && cs.alignItems !== 'stretch' && cs.alignItems !== 'normal') res.push({ k: 'column-hole', box: name(c), hole: Math.round(mx - mn), heights: hs.map(Math.round), y: Math.round(cr.top + scrollY) });
        });
      });
      // big vertical gaps between consecutive siblings in a section's wrap
      document.querySelectorAll('main .sec > .wrap, main .hero > .wrap').forEach(wr => {
        const kids = [...wr.children].filter(vis);
        for (let i = 1; i < kids.length; i++) { const a = kids[i - 1].getBoundingClientRect(), c = kids[i].getBoundingClientRect(); const g = c.top - a.bottom; if (g > (w < 700 ? 90 : 140)) res.push({ k: 'vertical-gap', box: name(wr), between: name(kids[i - 1]) + ' → ' + name(kids[i]), gap: Math.round(g), y: Math.round(a.bottom + scrollY) }); }
      });
      // sections much taller than their content
      document.querySelectorAll('main > section').forEach(s => {
        const sr = s.getBoundingClientRect(); const cs = getComputedStyle(s);
        const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
        if (pad > sr.height * .55 && sr.height > 300) res.push({ k: 'mostly-padding', box: name(s), h: Math.round(sr.height), pad: Math.round(pad), y: Math.round(sr.top + scrollY) });
      });
      return res;
    }, { w });
    out.forEach(o => console.log(JSON.stringify({ page, w, ...o })));
    await ctx.close();
  }
  await b.close();
})();
