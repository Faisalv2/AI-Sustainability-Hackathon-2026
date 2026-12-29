/* Draws one world on a canvas. Reads simulation state only; it never changes it. */
var MapView = (function () {
  'use strict';
  const C = CAMPUS, E = Engine.EDGES, COL = Icons.COLOR;
  const VIEW = { x0: -1090, x1: 1010, y0: -1370, y1: 1225 };
  E.forEach(e => { const L = [0]; for (let i = 1; i < e.pts.length; i++) L.push(L[i - 1] + Math.hypot(e.pts[i][0] - e.pts[i - 1][0], e.pts[i][1] - e.pts[i - 1][1])); e.cum = L; });
  const visible = E.filter(e => e.pts.some(p => p[0] > VIEW.x0 && p[0] < VIEW.x1 && p[1] > VIEW.y0 && p[1] < VIEW.y1));
  function along(e, pos) { const L = e.cum, d = pos / e.len * L[L.length - 1]; let i = 1; while (i < L.length - 1 && L[i] < d) i++; const f = (d - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1]), a = e.pts[i - 1], b = e.pts[i]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; }
  const WIDTH = { motorway: 4, primary: 4, secondary: 3.5, tertiary: 3, unclassified: 2.6, residential: 1.6, service: 1 };
  /* Road colour by speed lost: grey while traffic flows, then amber, then dark red. Same scale on both maps. */
  const RAMP = [[0, 214, 212, 212], [.45, 176, 172, 173], [.62, 233, 150, 40], [.88, 150, 24, 40]];
  const shade = f => { let i = 1; while (i < RAMP.length - 1 && RAMP[i][0] < f) i++; const a = RAMP[i - 1], b = RAMP[i], x = Math.max(0, Math.min(1, (f - a[0]) / (b[0] - a[0]))), m = k => Math.round(a[k] + (b[k] - a[k]) * x); return 'rgb(' + m(1) + ',' + m(2) + ',' + m(3) + ')'; };
  const MAXCARS = 10;   /* cars drawn per gate; the badge always gives the full number */

  /* Label nudges (px) where buildings sit close together. */
  const NUDGE = { BCR: [-14, -8], B05: [12, -14], B03: [16, 4], C04: [-16, 6], B04: [8, 14], B01: [24, 12], A05: [10, 8], A06: [12, -4], MED: [-6, -6] };
  C.buildings.forEach(b => { b.off = NUDGE[b.id] || [0, 0]; });

  class MapView {
    constructor(canvas, onGate) {
      this.c = canvas; this.g = canvas.getContext('2d'); this.base = document.createElement('canvas'); this.stamp = null; this.hits = [];
      canvas.addEventListener('click', ev => { const h = this.at(ev); if (h && h.gate) onGate(h.gate); });
      canvas.addEventListener('mousemove', ev => { const h = this.at(ev), tip = document.getElementById('tip'); canvas.style.cursor = h && h.gate ? 'pointer' : 'default'; tip.hidden = !h; if (h) { tip.textContent = h.text; tip.style.left = Math.min(innerWidth - 270, ev.clientX + 12) + 'px'; tip.style.top = ev.clientY + 14 + 'px'; } });
      canvas.addEventListener('mouseleave', () => { document.getElementById('tip').hidden = true; });
    }
    at(ev) { const r = this.c.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top; let best = null, bd = 16; for (const h of this.hits) { const d = Math.hypot(h.x - x, h.y - y) - (h.gate ? 12 : 0);   /* a gate wins over a scooter parked on it */ if (d < bd) { bd = d; best = h; } } return best; }
    fit() {
      const w = this.c.clientWidth, h = this.c.clientHeight, r = window.devicePixelRatio || 1; if (!w) return false;
      if (this.c.width !== Math.round(w * r) || this.c.height !== Math.round(h * r)) { this.c.width = this.base.width = Math.round(w * r); this.c.height = this.base.height = Math.round(h * r); this.stamp = null; }
      this.r = r; this.w = w; this.h = h; this.k = Math.min(w / (VIEW.x1 - VIEW.x0), h / (VIEW.y1 - VIEW.y0)); this.ox = (w - this.k * (VIEW.x1 - VIEW.x0)) / 2; this.oy = (h - this.k * (VIEW.y1 - VIEW.y0)) / 2; return true;
    }
    X(p) { return this.ox + (p[0] - VIEW.x0) * this.k; } Y(p) { return this.oy + (VIEW.y1 - p[1]) * this.k; }
    line(g, pts) { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(this.X(p), this.Y(p)) : g.moveTo(this.X(p), this.Y(p))); }
    drawBase(world) {
      const g = this.base.getContext('2d'); g.setTransform(this.r, 0, 0, this.r, 0, 0); g.clearRect(0, 0, this.w, this.h);
      this.line(g, C.boundary); g.closePath(); g.fillStyle = '#ffffff'; g.fill(); g.strokeStyle = '#c4bfc0'; g.setLineDash([5, 4]); g.lineWidth = 1; g.stroke(); g.setLineDash([]);
      g.fillStyle = '#e9e6e6'; for (const s of C.shapes) { this.line(g, s); g.closePath(); g.fill(); }
      g.lineCap = 'round'; for (const e of visible) { const f = 1 - world.roads.speed(e) / e.free; g.strokeStyle = shade(f); g.lineWidth = WIDTH[e.cls] + (f > .5 ? 2 : 0); this.line(g, e.pts); g.stroke(); }
      if (this.codes) { g.font = '600 10px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'center';
      for (const b of C.buildings) { const x = this.X(b.at) + b.off[0], y = this.Y(b.at) + b.off[1]; g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(b.id, x, y + 3); g.fillStyle = '#4a4446'; g.fillText(b.id, x, y + 3); } }
    }
    route(world, from, to, net, color, dash) {
      const T = world.roads.tree(to, net); let n = from, guard = 0; const g = this.g, pts = [C.nodes[n]]; while (n !== to && T.next[n] >= 0 && guard++ < 900) { const e = E[T.next[n]]; pts.push(...e.pts.slice(1)); n = e.v; }
      g.strokeStyle = color; g.globalAlpha = .55; g.lineWidth = 4; g.setLineDash(dash || []); this.line(g, pts); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
    }
    /* The road a collecting car came by, from the gate backwards, so its queue stands on the real approach road. */
    approach(world, v) {
      if (v.tail && v.tail.k === this.k) return v.tail; const T = world.roads.tree(v.node, 'int'); let n = C.buildings[v.job.o.b].node, guard = 0; const pts = [C.nodes[n]];
      while (n !== v.node && T.next[n] >= 0 && guard++ < 900) { const e = E[T.next[n]]; pts.push(...e.pts.slice(1)); n = e.v; }
      const q = pts.map(p => [this.X(p), this.Y(p)]).reverse(), L = [0]; for (let i = 1; i < q.length; i++) L.push(L[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]));
      return v.tail = { k: this.k, q, L };
    }
    back(t, d) { const { q, L } = t; if (q.length < 2) return [q[0][0], q[0][1], 0]; let i = 1; while (i < q.length - 1 && L[i] < d) i++; const f = Math.min(1, (d - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1])); return [q[i - 1][0] + (q[i][0] - q[i - 1][0]) * f, q[i - 1][1] + (q[i][1] - q[i - 1][1]) * f, q[i][0] - q[i - 1][0]]; }
    /* Glow behind a gate: seconds a vehicle loses there now, taken from the engine. */
    glow(world, i) {
      const d = world.gateDelay(i), f = Math.min(1, Math.max(0, (d - 6) / 30)); if (f <= 0) return; const g = this.g, p = C.nodes[C.gates[i].node], x = this.X(p), y = this.Y(p), r = 26 + 26 * f, c = f < .5 ? '233,150,40' : '150,24,40', G = g.createRadialGradient(x, y, 6, x, y, r);
      G.addColorStop(0, 'rgba(' + c + ',' + (.3 + .3 * f) + ')'); G.addColorStop(1, 'rgba(' + c + ',0)'); g.fillStyle = G; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    draw(world, focus) {
      if (!this.fit()) return; const st = Math.floor(world.t / 30) + '|' + world.p.traffic + this.codes;
      if (st !== this.stamp) { this.drawBase(world); this.stamp = st; }
      const g = this.g; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.c.width, this.c.height); g.drawImage(this.base, 0, 0); g.setTransform(this.r, 0, 0, this.r, 0, 0); this.hits = [];
      if (focus && focus.v && focus.v.state === 'toGate') this.route(world, focus.v.edge >= 0 ? E[focus.v.edge].v : focus.v.node, C.gates[focus.gate].node, 'ext', COL.courier, [7, 5]);
      if (focus && focus.s && focus.state !== 'done') { let n = focus.s.edge >= 0 ? E[focus.s.edge].v : focus.s.node; for (const stop of focus.s.plan) { this.route(world, n, stop.node, 'int', COL.scooter); n = stop.node; } }
      const busy = world.vehicles.length + world.jobs.length, z = Math.max(0.62, Math.min(1, 1.12 - busy / 420)) * Math.max(0.8, Math.min(1.2, this.w / 520));
      const orders = {}; for (const j of world.jobs) { if (j.state !== 'done' && !j.o.internal && j.state !== 'cooking') orders[j.o.b] = (orders[j.o.b] || 0) + 1;
        if (j.walk && j.state !== 'done') { const b = C.buildings[j.o.b].at, q = C.nodes[C.gates[j.gate].node], f = Math.min(1, j.walk.done / j.walk.total); Icons.stamp(g, 'walker', this.X([b[0] + (q[0] - b[0]) * f]), this.Y([0, b[1] + (q[1] - b[1]) * f]), 22 * z, false, this.r); } }
      C.buildings.forEach((b, i) => this.hits.push({ x: this.X(b.at), y: this.Y(b.at), text: b.name + '\n' + (orders[i] || 0) + ' orders on the way' }));
      const slot = {}, queue = {}; C.gates.forEach((G, i) => this.glow(world, i));
      for (const v of [...world.vehicles].sort((a, b) => (a.type === 'scooter') - (b.type === 'scooter'))) {
        if (v.state === 'offmap' || v.state === 'gone' || v.state === 'parking') continue;
        const moving = v.edge >= 0, e = moving && E[v.edge]; let p = moving ? along(e, v.pos) : C.nodes[v.node], x = this.X(p), y = this.Y(p);
        if (moving) { const dx = e.pts[e.pts.length - 1][0] - e.pts[0][0]; if (Math.abs(dx) > 4) v.left = dx < 0; }
        /* Collecting cars stand nose to tail on the campus road that leads to the gate. */
        if (v.cat === 'student' && v.gate != null) { const n = queue[v.gate] = (queue[v.gate] || 0) + 1; if (n > MAXCARS) continue; const b = this.back(this.approach(world, v), 20 + 27 * z * (n - 1)); x = b[0]; y = b[1]; if (Math.abs(b[2]) > 1) v.left = b[2] > 0; }
        /* Couriers wait in rows on the outer side of the gate. The number on the gate gives the full count, so at most six are drawn. */
        else if (v.cat === 'courier' && v.gate != null && (v.state === 'checkpoint' || v.state === 'waiting')) { const n = slot[v.gate] = (slot[v.gate] || 0) + 1; if (n > 6) continue; const side = p[0] > 0 ? 1 : -1; x += side * (26 + 31 * z * ((n - 1) % 2)); y += 4 + 23 * z * Math.floor((n - 1) / 2); }
        const w = (v.cat === 'scooter' ? 38 : v.cat === 'courier' ? 34 : 29) * z;
        if (focus && focus.s === v) { g.beginPath(); g.arc(x, y, w * .72, 0, 7); g.fillStyle = 'rgba(3,98,96,.16)'; g.fill(); }
        Icons.stamp(g, v.cat, x, y, w, !!v.left, this.r);
        if (v.type === 'scooter') { if (v.load.length) { g.beginPath(); g.arc(x + w * .42, y - w * .3, 7 * z, 0, 7); g.fillStyle = '#036260'; g.fill(); g.lineWidth = 1.2; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = '#fff'; g.font = '700 ' + 10 * z + 'px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.fillText(v.load.length, x + w * .42, y - w * .3 + 3.5 * z); }
          this.hits.push({ x, y, text: 'Scooter ' + v.id + ', carrying ' + v.load.length + ' of ' + world.p.capacity + '\n' + (v.plan.length ? v.plan.length + ' stops planned' : 'Idle') }); }
      }
      C.gates.forEach((G, i) => {
        const p = C.nodes[G.node], x = this.X(p), y = this.Y(p), open = world.open(i), q = world.gate[i], n = world.kind === 'conventional' ? q.waiting : q.shelf, cars = q.line.int.filter(v => v.cat === 'student').length;
        g.beginPath(); g.roundRect(x - 9, y - 9, 18, 18, 4); g.fillStyle = open ? '#1d1a1b' : '#9a9495'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke();
        g.fillStyle = '#fff'; g.font = '700 10px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.fillText(open ? n : 'x', x, y + 3.5);
        if (cars) { const cy = y + 19; g.beginPath(); g.roundRect(x - 9, cy - 9, 18, 18, 4); g.fillStyle = '#d17c00'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); g.fillStyle = '#1d1a1b'; g.fillText(cars, x, cy + 3.5); }
        g.font = '600 12px "Segoe UI", sans-serif'; g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.95)'; g.fillStyle = '#1d1a1b'; const lab = G.short, east = p[0] > 300; g.textAlign = east ? 'right' : 'left'; const lx = east ? Math.min(x + 32, this.w - 4) : Math.max(4, x - 14), ly = y - 14; g.strokeText(lab, lx, ly); g.fillText(lab, lx, ly);
        this.hits.push({ x, y, gate: G.id, text: G.name + (open ? '' : ' (closed)') + '\n' + (world.kind === 'conventional' ? q.waiting + ' couriers waiting, ' + cars + ' cars collecting' : q.shelf + ' parcels on the shelf, no cars collecting') + '\nQueue delay: ' + Math.round(world.gateDelay(i)) + ' s per vehicle' + '\nClick to ' + (open ? 'close' : 'open') });
      });
    }
  }
  return MapView;
})();
