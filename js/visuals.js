/* =====================================================================
 * GymLog Pro — js/visuals.js
 * ---------------------------------------------------------------------
 * Două desene generate în cod, fără imagini externe:
 *   • harta mușchilor (SVG, față + spate), colorată pe grupe
 *   • imaginea cu rezumatul unui antrenament (canvas → PNG, de distribuit)
 *
 * Expune global: window.GymVisuals
 * ===================================================================== */
(function (global) {
  'use strict';

  const { esc } = global.GymStats.util;

  /* Jumătatea dreaptă a corpului; cealaltă e oglindită. x = 0 e axa corpului. */
  const FRONT = {
    umeri: 'M23,51 Q36,47 41,60 Q42,70 36,74 Q31,64 23,59 Z',
    piept: 'M1.5,55 L22,53 Q31,63 27,76 Q15,86 1.5,80 Z',
    biceps: 'M34,76 Q42,72 44,84 Q46,98 40,106 Q34,102 33,90 Z',
    antebrat: 'M39,109 Q47,103 49,116 Q51,130 47,142 L42,142 Q37,124 39,109 Z',
    abdomen: 'M1.5,84 Q14,88 24,82 Q22,104 23,122 Q14,140 1.5,146 Z',
    abductori: 'M24,126 Q32,134 32,152 L27,158 Q26,142 22,134 Z',
    adductori: 'M1.5,152 L9,150 Q11,176 11,198 Q4,186 1.5,170 Z',
    cvadriceps: 'M11,150 L24,140 Q33,166 27,212 Q20,220 13,212 Q13,176 11,150 Z',
    gambe: 'M12,228 Q20,222 26,229 Q29,250 22,284 L15,284 Q9,252 12,228 Z',
  };
  const BACK = {
    umeri: 'M24,52 Q37,48 41,61 Q42,70 36,74 Q31,66 23,61 Z',
    spate: 'M1.5,42 Q10,48 22,52 Q28,66 28,80 Q25,102 18,120 L1.5,126 Z',
    triceps: 'M34,76 Q42,72 44,84 Q46,98 40,106 Q34,102 33,90 Z',
    antebrat: 'M39,109 Q47,103 49,116 Q51,130 47,142 L42,142 Q37,124 39,109 Z',
    abductori: 'M21,124 Q31,130 32,146 L27,144 Q24,134 18,130 Z',
    fesieri: 'M1.5,134 Q16,128 25,144 Q29,160 22,168 Q10,172 1.5,164 Z',
    femurali: 'M4,172 Q16,176 27,168 Q31,192 26,214 Q18,220 11,212 Q8,190 4,172 Z',
    gambe: 'M11,226 Q20,218 27,228 Q31,246 23,284 L15,284 Q7,250 11,226 Z',
  };
  const SKIN = 'M0,4 Q12,4 12,18 Q12,30 7,34 L7,41 Q28,46 38,49 Q46,56 46,74 Q51,100 53,142 L51,156 Q46,158 43,152 L41,142 Q38,112 31,90 Q28,108 27,122 Q36,140 34,164 Q36,196 29,220 Q33,246 25,286 L30,294 L13,294 L14,286 Q8,250 11,222 Q4,196 1.5,172 L0,172 Z';

  function half(paths, fills, side) {
    return Object.keys(paths).map((g) => {
      const f = fills[g] || {};
      return `<path class="bm-m" data-group="${g}" d="${paths[g]}" fill="${esc(f.color || 'var(--surface-3)')}"><title>${esc(f.label || g)}</title></path>`;
    }).join('');
  }
  function figure(paths, fills, cx, label) {
    const one = `<path class="bm-skin" d="${SKIN}"/>` + half(paths, fills);
    return `<g transform="translate(${cx},0)"><g>${one}</g><g transform="scale(-1,1)">${one}</g><text class="bm-lbl" x="0" y="312" text-anchor="middle">${label}</text></g>`;
  }
  /* fills: { grupă: { color, label } } */
  function bodyMap(fills, aria) {
    return `<svg class="body-map" viewBox="0 0 240 318" role="img" aria-label="${esc(aria)}">${figure(FRONT, fills, 60, 'față')}${figure(BACK, fills, 180, 'spate')}</svg>`;
  }

  /* Desenul unui șablon: silueta decupată pe zona lucrată, cu mușchii vizați colorați.
   * Partea (față / spate) și decupajul se aleg după grupe: [cheie, cheie, …], câte una pe exercițiu. */
  const LOWER = new Set(['cvadriceps', 'femurali', 'fesieri', 'gambe', 'adductori', 'abductori']);
  function focusFigure(groups, color, tall = false) {
    const back = groups.filter((g) => BACK[g]).length > groups.filter((g) => FRONT[g]).length;
    const low = groups.length ? groups.filter((g) => LOWER.has(g)).length / groups.length : 0.5;
    const box = low >= 0.6 ? (tall ? '-62 118 124 184' : '-58 128 116 116') : low <= 0.4 ? (tall ? '-62 -4 124 164' : '-55 33 110 110') : '-60 -4 120 306';
    const fills = {};
    groups.forEach((g) => { fills[g] = { color }; });
    const one = `<path class="bm-skin" d="${SKIN}"/>` + half(back ? BACK : FRONT, fills).replace(/<title>.*?<\/title>/g, '').replace(/ data-group="[^"]*"/g, '');
    return `<svg viewBox="${box}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g>${one}</g><g transform="scale(-1,1)">${one}</g></svg>`;
  }

  /* ---------- Imaginea cu rezumatul antrenamentului (1080 × 1350) ---------- */
  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function fitText(c, text, max) {
    if (c.measureText(text).width <= max) return text;
    let t = text;
    while (t.length > 1 && c.measureText(t + '…').width > max) t = t.slice(0, -1);
    return t.trimEnd() + '…';
  }
  /* o: { title, date, color, stats: [{ v, l }], rows: [{ name, value, pr }], more } → canvas */
  function workoutCard(o) {
    const W = 1080; const H = 1350; const P = 72;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const font = (w, s) => `${w} ${s}px Archivo, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    const color = /^#[0-9a-f]{3,8}$/i.test(o.color || '') ? o.color : '#8b7cff';
    c.fillStyle = '#0b0e19'; c.fillRect(0, 0, W, H);
    const g = c.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, 900);
    g.addColorStop(0, color + '55'); g.addColorStop(1, 'rgba(11,14,25,0)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);

    c.fillStyle = color; roundRect(c, P, P, 64, 64, 18); c.fill();
    c.strokeStyle = '#0d0a24'; c.lineWidth = 7; c.lineCap = 'round';
    [[20, 20, 20, 44], [44, 20, 44, 44], [12, 26, 12, 38], [52, 26, 52, 38], [20, 32, 44, 32]].forEach(([a, b, d, e]) => { c.beginPath(); c.moveTo(P + a, P + b); c.lineTo(P + d, P + e); c.stroke(); });
    c.fillStyle = '#f4f5fa'; c.font = font(800, 34); c.textBaseline = 'middle'; c.fillText('GymLog Pro', P + 84, P + 34);
    c.textBaseline = 'alphabetic';

    c.font = font(800, 78); c.fillText(fitText(c, o.title, W - 2 * P), P, 262);
    c.fillStyle = '#9ba4b8'; c.font = font(600, 36); c.fillText(o.date, P, 316);

    const gap = 20; const bw = (W - 2 * P - gap * (o.stats.length - 1)) / o.stats.length;
    o.stats.forEach((s, i) => {
      const x = P + i * (bw + gap);
      c.fillStyle = 'rgba(29,40,64,0.75)'; roundRect(c, x, 366, bw, 150, 26); c.fill();
      c.fillStyle = '#f4f5fa'; c.font = font(800, 52); c.fillText(fitText(c, s.v, bw - 48), x + 26, 442);
      c.fillStyle = '#9ba4b8'; c.font = font(600, 28); c.fillText(fitText(c, s.l, bw - 48), x + 26, 488);
    });

    let y = 596;
    o.rows.forEach((r) => {
      c.fillStyle = 'rgba(148,163,184,0.16)'; c.fillRect(P, y + 26, W - 2 * P, 2);
      c.font = font(800, 36); const vw = c.measureText(r.value).width;
      c.fillStyle = '#f4f5fa'; c.fillText(r.value, W - P - vw, y);
      const tag = r.pr ? 'record' : '';
      let left = W - 2 * P - vw - 30;
      if (tag) {
        c.font = font(800, 24); const tw = c.measureText(tag).width + 28; left -= tw + 16;
        const x = W - P - vw - 20 - tw;
        c.fillStyle = '#fbbf24'; roundRect(c, x, y - 30, tw, 38, 19); c.fill();
        c.fillStyle = '#1f1300'; c.fillText(tag, x + 14, y - 3);
      }
      c.fillStyle = '#c6cfdf'; c.font = font(600, 34); c.fillText(fitText(c, r.name, left), P, y);
      y += 76;
    });
    if (o.more) { c.fillStyle = '#9ba4b8'; c.font = font(600, 30); c.fillText(o.more, P, y); }
    c.fillStyle = '#9ba4b8'; c.font = font(600, 26); c.fillText('Jurnal de sală · GymLog Pro', P, H - 56);
    return cv;
  }
  const toBlob = (cv) => new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('Imaginea nu a putut fi creată.'))), 'image/png'));

  global.GymVisuals = { bodyMap, focusFigure, workoutCard, toBlob };
})(window);
