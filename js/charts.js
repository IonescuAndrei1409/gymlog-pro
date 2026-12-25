/* =====================================================================
 * GymLog Pro — js/charts.js
 * ---------------------------------------------------------------------
 * Vizualizările Chart.js, adaptate pentru Dark Mode:
 *   • progres pe exercițiu (o linie, un singur indicator: greutate, maximă estimată sau volum)
 *   • distribuția pe grupe musculare (donut cu total în centru)
 *   • antrenamente pe săptămână (bare)
 *   • evoluția greutății corporale (linie cu gradient)
 * Plus două plugin-uri mici: etichete cu valori pe puncte și text în centrul donut-ului.
 *
 * Expune global: window.GymCharts
 * ===================================================================== */
(function (global) {
  'use strict';

  const instances = {};
  const COLORS = {
    brand: '#8b7cff',
    gold: '#fbbf24',
    text: '#9ba4b8',
    grid: 'rgba(148, 163, 184, 0.10)',
    tooltipBg: 'rgba(11, 14, 25, 0.96)',
  };
  const FONT = "'Archivo', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

  const ready = () => typeof global.Chart !== 'undefined';
  const U = () => global.GymStats.util;

  function init() {
    if (!ready()) return false;
    const C = global.Chart;
    C.defaults.color = COLORS.text;
    C.defaults.borderColor = COLORS.grid;
    C.defaults.font.family = FONT;
    C.defaults.font.size = 12;
    C.defaults.animation.duration = 550;
    C.defaults.maintainAspectRatio = false;
    C.defaults.responsive = true;
    const tt = C.defaults.plugins.tooltip;
    tt.backgroundColor = COLORS.tooltipBg;
    tt.borderColor = 'rgba(139, 124, 255, 0.35)';
    tt.borderWidth = 1;
    tt.padding = 10;
    tt.cornerRadius = 10;
    tt.titleFont = { family: FONT, weight: '700', size: 13 };
    tt.bodyFont = { family: FONT, size: 12 };
    tt.boxPadding = 4;
    C.defaults.plugins.legend.labels.usePointStyle = true;
    C.defaults.plugins.legend.labels.boxWidth = 8;
    C.defaults.plugins.legend.labels.padding = 14;
    return true;
  }

  function mount(key, canvas, config) {
    if (instances[key]) { instances[key].destroy(); delete instances[key]; }
    if (!canvas) return null;
    if (!ready()) {
      canvas.parentElement.innerHTML = '<div class="chart-fallback">Graficul are nevoie de Chart.js — verifică conexiunea la internet sau fișierul <code>js/vendor/chart.umd.min.js</code>.</div>';
      return null;
    }
    instances[key] = new global.Chart(canvas, config);
    return instances[key];
  }

  function destroyAll() { Object.keys(instances).forEach((k) => { instances[k].destroy(); delete instances[k]; }); }

  /* Gradient vertical sub linie. */
  function gradient(rgb, top = 0.35) {
    return (ctx) => {
      const { chart } = ctx;
      const area = chart.chartArea;
      if (!area) return 'rgba(' + rgb + ', 0.1)';
      const g = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
      g.addColorStop(0, 'rgba(' + rgb + ', ' + top + ')');
      g.addColorStop(1, 'rgba(' + rgb + ', 0)');
      return g;
    };
  }

  /* Plugin: scrie valoarea deasupra punctelor (dataset.valueLabels = true).
   * dataset.valueAt = doar aceste puncte, în ordinea importanței; o etichetă care ar atinge alta sau ar ieși din grafic se mută / se sare. */
  const valueLabels = {
    id: 'gymValueLabels',
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      chart.data.datasets.forEach((ds, i) => {
        if (!ds.valueLabels) return;
        const meta = chart.getDatasetMeta(i);
        if (meta.hidden) return;
        const boxes = [];
        const order = ds.valueAt ? Array.from(new Set(ds.valueAt)) : meta.data.map((_, j) => j);
        order.forEach((j) => {
          const pt = meta.data[j];
          const v = ds.data[j];
          if (!pt || v === null || v === undefined) return;
          const txt = ds.valueFormat ? ds.valueFormat(v, j) : String(v);
          ctx.save();
          ctx.font = (ds.valueAt !== undefined ? '700 12px ' : '700 11px ') + FONT;
          ctx.textAlign = 'center';
          let x = pt.x;
          if (ds.valueAt !== undefined) {
            const w = ctx.measureText(txt).width / 2;
            x = Math.max(w + 2, Math.min(chart.width - w - 2, pt.x));
            const box = [x - w - 6, x + w + 6, pt.y - 24, pt.y - 8];
            if (boxes.some((q) => box[0] < q[1] && box[1] > q[0] && box[2] < q[3] && box[3] > q[2])) { ctx.restore(); return; }
            boxes.push(box);
          }
          ctx.textBaseline = 'bottom';
          ctx.fillStyle = (ds.valueColors && ds.valueColors[j]) || '#f4f5fa';
          ctx.fillText(txt, x, pt.y - 10);
          ctx.restore();
        });
      });
    },
  };

  /* Plugin: text în centrul donut-ului. */
  const centerText = {
    id: 'gymCenterText',
    afterDraw(chart, _args, opts) {
      if (!opts || !opts.title) return;
      const meta = chart.getDatasetMeta(0);
      if (!meta || !meta.data.length) return;
      const { x, y } = meta.data[0];
      const { ctx } = chart;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f4f5fa';
      ctx.font = '800 26px ' + FONT;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(opts.title, x, y + 4);
      ctx.fillStyle = COLORS.text;
      ctx.font = '600 11px ' + FONT;
      ctx.textBaseline = 'top';
      ctx.fillText(opts.subtitle || '', x, y + 10);
      ctx.restore();
    },
  };

  /* ---------- 1. Progres pe exercițiu ----------
   * Un singur indicator pe o singură axă. points: [{ date, value, label, pr, tip: [rânduri] }].
   * Recordurile sunt punctele aurii. Atingi oriunde: apare ziua cea mai apropiată, cu dată și rezultat. */
  function renderIndicator(canvas, points, o) {
    const u = U();
    const values = points.map((p) => p.value);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const span = Math.max(hi - lo, hi * 0.08, o.whole ? 2 : 4);      // o diferență mică nu trebuie să pară uriașă
    const small = points.length <= 5;
    const best = values.lastIndexOf(hi);
    return mount('progress', canvas, {
      type: 'line',
      data: {
        labels: points.map((p) => u.fmtDate(p.date)),
        datasets: [{
          label: o.label,
          data: values,
          borderColor: COLORS.brand,
          borderWidth: 2.5,
          tension: 0,
          fill: false,
          clip: false,
          pointRadius: points.map((p) => (p.pr ? 5.5 : points.length > 30 ? 3 : 4.5)),
          pointHoverRadius: 8,
          pointBackgroundColor: points.map((p) => (p.pr ? COLORS.gold : COLORS.brand)),
          pointBorderColor: '#171c2c',
          pointBorderWidth: 2,
          pointHoverBorderColor: '#f4f5fa',
          valueLabels: true,
          valueAt: small ? null : [points.length - 1, best, 0],      // la multe puncte: ultimul, cel mai bun, primul
          valueFormat: (v, j) => points[j].label,
        }],
      },
      options: {
        layout: { padding: { top: 24, right: 14, left: 0 } },
        interaction: { mode: 'nearest', axis: 'x', intersect: false },
        scales: {
          x: { grid: { display: false }, border: { display: false }, offset: points.length < 4, ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 18, maxTicksLimit: 7 } },
          y: {
            suggestedMin: Math.max(0, lo - span * 0.35),
            suggestedMax: hi + span * 0.3,
            border: { display: false },
            ticks: { maxTicksLimit: 5, precision: o.whole ? 0 : undefined, callback: (v, i, all) => u.num(v) + (i === all.length - 1 && o.unit ? ' ' + o.unit : '') },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            displayColors: false,
            bodySpacing: 5,
            callbacks: {
              title: (items) => u.fmtDateLong(points[items[0].dataIndex].date),
              label: (item) => points[item.dataIndex].tip,
            },
          },
        },
      },
      plugins: [valueLabels],
    });
  }

  /* ---------- 2. Distribuția pe grupe musculare ---------- */
  function renderDonut(canvas, dist) {
    const items = dist.items.filter((i) => i.sets > 0);
    return mount('donut', canvas, {
      type: 'doughnut',
      data: {
        labels: items.map((i) => i.label),
        datasets: [{
          data: items.map((i) => i.sets),
          backgroundColor: items.map((i) => i.color),
          borderColor: '#171c2c',
          borderWidth: 3,
          hoverOffset: 8,
          borderRadius: 6,
        }],
      },
      options: {
        cutout: '70%',
        layout: { padding: 8 },
        plugins: {
          legend: { display: false },
          gymCenterText: { title: String(dist.total), subtitle: 'serii' },
          tooltip: {
            callbacks: {
              label: (item) => {
                const it = items[item.dataIndex];
                return ' ' + it.label + ': ' + it.sets + ' serii (' + Math.round(it.pct * 100) + '%)';
              },
            },
          },
        },
      },
      plugins: [centerText],
    });
  }

  /* ---------- 3. Antrenamente pe săptămână ---------- */
  function renderWeekly(canvas, weeks, goal = 2) {
    const max = Math.max(...weeks.map((w) => w.count), goal, 3);
    return mount('weekly', canvas, {
      type: 'bar',
      data: {
        labels: weeks.map((w) => w.label),
        datasets: [{
          label: 'Antrenamente',
          data: weeks.map((w) => w.count),
          backgroundColor: weeks.map((w) => (w.count >= goal ? '#32d6a0' : w.count > 0 ? COLORS.brand : 'rgba(148,163,184,.18)')),
          borderRadius: 8,
          maxBarThickness: 28,
          minBarLength: 3,
        }],
      },
      options: {
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 10 }, maxRotation: 0, autoSkip: true, autoSkipPadding: 6 } },
          y: { beginAtZero: true, suggestedMax: max, ticks: { stepSize: 1, precision: 0 } },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: (items) => 'Săptămâna din ' + weeks[items[0].dataIndex].label,
              label: (item) => ' ' + U().plural(item.raw, 'antrenament', 'antrenamente'),
            },
          },
        },
      },
    });
  }

  /* ---------- 4. Linie de evoluție (greutate corporală, măsurători) ----------
   * points: [{ date, value }]; o.target → linie punctată orizontală (ținta). */
  function renderTrendLine(key, canvas, points, o) {
    const u = U();
    const values = points.map((p) => p.value);
    const datasets = [{
      label: o.label,
      data: values,
      borderColor: o.color,
      backgroundColor: gradient(o.rgb, 0.28),
      fill: true,
      tension: 0.35,
      borderWidth: 3,
      pointRadius: 4,
      pointHoverRadius: 7,
      pointBackgroundColor: o.color,
      pointBorderColor: '#0b0e19',
      pointBorderWidth: 2,
      valueLabels: points.length <= 14,
      valueAt: [points.length - 1, 0].concat(points.map((_, j) => j)),      // etichetele care s-ar atinge se sar
      valueFormat: (v) => u.num(v),
      valueColors: points.map(() => o.valueColor),
    }];
    let yMin;
    let yMax;
    if (o.target > 0) {
      datasets.push({
        label: 'Țintă: ' + u.num(o.target) + ' ' + o.unit,
        data: points.map(() => o.target),
        borderColor: 'rgba(251, 191, 36, 0.9)',
        borderDash: [7, 6],
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 0,
        fill: false,
        tension: 0,
      });
      const all = values.concat(o.target);
      const lo = Math.min(...all);
      const hi = Math.max(...all);
      const pad = Math.max((hi - lo) * 0.25, 1);
      yMin = Math.floor(lo - pad);
      yMax = Math.ceil(hi + pad);
    }
    return mount(key, canvas, {
      type: 'line',
      data: { labels: points.map((p) => u.fmtDate(p.date)), datasets },
      options: {
        layout: { padding: { top: 22, right: 14 } },
        scales: {
          x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 14 } },
          y: Object.assign({ grace: '25%', ticks: { maxTicksLimit: 6, callback: (v) => u.num(v) + ' ' + o.unit } }, yMin !== undefined ? { min: yMin, max: yMax } : {}),
        },
        plugins: {
          legend: { display: o.target > 0, position: 'bottom' },
          tooltip: {
            filter: (item) => item.datasetIndex === 0,
            callbacks: {
              title: (items) => u.fmtDateLong(points[items[0].dataIndex].date),
              label: (item) => ' ' + u.num(item.raw) + ' ' + o.unit,
            },
          },
        },
      },
      plugins: [valueLabels],
    });
  }

  function renderWeight(canvas, log, target) {
    return renderTrendLine('weight', canvas, log.map((e) => ({ date: e.date, value: e.kg })), {
      label: 'Greutate corporală (kg)', unit: 'kg', color: '#32d6a0', rgb: '50, 214, 160', valueColor: '#a7f3d0', target,
    });
  }

  function renderMeasure(canvas, series, label) {
    return renderTrendLine('measure', canvas, series, {
      label: label + ' (cm)', unit: 'cm', color: '#42bceb', rgb: '66, 188, 235', valueColor: '#bae6fd',
    });
  }

  global.GymCharts = { init, ready, renderIndicator, renderDonut, renderWeekly, renderWeight, renderMeasure, destroyAll };
})(window);
