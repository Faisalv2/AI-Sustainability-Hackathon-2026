/* The coordination logic. Three separate pieces, named for what they really are:
   1. Optimiser   - search over gates, scooters and stop orders (cheapest insertion + large-neighbourhood search). Not machine learning.
   2. EtaModel    - a small regression that LEARNS online how long couriers really take to reach a checkpoint. This is machine learning.
   3. Forecast    - Holt exponential smoothing of recent orders, used to position idle scooters. Classical statistics. */
(function (root, factory) { if (typeof module !== 'undefined') module.exports = factory(); else root.Dispatch = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  /* Objective weights: everything is converted to "equivalent seconds" so options can be added up. */
  const W = { scooterSec: 0.6, courierSec: 0.6, orderSec: 0.25, lateSec: 2, gram: 0.5, shelfOver: 90, hour: 3600 };

  /* Recursive least squares: updates its weights after every observed arrival, forgetting old data slowly.
     Inputs: drive time at current speeds, visible gate load, and one switch per gate, so it can learn each gate's hidden delay. */
  class EtaModel {
    constructor(gates) { this.gates = gates; const n = 2 + gates; this.w = Array(n).fill(0); this.w[0] = 300; for (let i = 2; i < n; i++) this.w[i] = 30; this.P = this.w.map((_, i) => this.w.map((_, j) => i === j ? 400 : 0)); this.n = 0; this.errRaw = 0; this.errModel = 0; this.recent = []; }
    x(raw, rho, g) { const x = Array(2 + this.gates).fill(0); x[0] = raw / 300; x[1] = rho / (1 - rho); x[2 + g] = 1; return x; }
    predict(x) { return Math.max(20, x.reduce((a, v, i) => a + v * this.w[i], 0)); }
    learn(x, actual, raw) {
      const before = this.predict(x); this.n++; this.errRaw += Math.abs(actual - raw - 30); this.errModel += Math.abs(actual - before);
      this.recent.push([Math.abs(actual - raw - 30), Math.abs(actual - before)]); if (this.recent.length > 100) this.recent.shift();
      const L = 0.995, Px = this.P.map(r => r.reduce((a, v, i) => a + v * x[i], 0)), k0 = L + x.reduce((a, v, i) => a + v * Px[i], 0) , k = Px.map(v => v / k0), e = actual - x.reduce((a, v, i) => a + v * this.w[i], 0);
      this.w = this.w.map((v, i) => v + k[i] * e); this.P = this.P.map((r, i) => r.map((v, j) => (v - k[i] * Px[j]) / L));
    }
    get mae() { const n = Math.max(1, this.recent.length); return { n: this.n, raw: this.recent.reduce((a, r) => a + r[0], 0) / n, model: this.recent.reduce((a, r) => a + r[1], 0) / n }; }
  }

  class Forecast {
    constructor(gates) { this.level = null; this.trend = 0; this.count = 0; this.gate = new Float64Array(gates); this.history = []; }
    seen(g) { this.count++; for (let i = 0; i < this.gate.length; i++) this.gate[i] = this.gate[i] * 0.95 + (i === g ? 0.05 : 0); }
    minute() {
      const c = this.count; this.count = 0; if (this.level == null) { this.level = c; } else { const old = this.level; this.level = 0.25 * c + 0.75 * (this.level + this.trend); this.trend = 0.1 * (this.level - old) + 0.9 * this.trend; }
      this.history.push(c);
    }
    next(min) { return Math.max(0, (this.level || 0) + this.trend * min / 2); }
  }

  class Dispatcher {
    constructor(world, ctx) {
      this.w = world; Object.assign(this, ctx); this.eta = new EtaModel(ctx.gates.length); this.forecast = new Forecast(ctx.gates.length); this.events = [];
      this.stats = { gateChanged: 0, decisions: 0, joined: 0, replans: 0, improvements: 0, gateSwitches: 0, repositions: 0 };
    }
    log(e) { e.t = this.w.t; this.events.push(e); if (this.events.length > 400) this.events.shift(); }
    travel(from, to) { return this.w.roads.tree(to, 'int').time[from]; }
    metres(from, to) { return this.w.roads.tree(to, 'int').dist[from]; }
    gramsPerMetre() { const F = this.FIX; return this.w.p.scooterPower === 'electric' ? F.kwhPerKm * F.gridKg : F.moveMoto * F.petrolKg; }
    gramsPerSec() { const F = this.FIX; return this.w.p.scooterPower === 'electric' ? 0 : F.idleMoto * F.petrolKg / 3.6; }

    /* Walks a stop list forward in time. Returns its cost, distance and the delivery time of `track`. */
    evaluate(s, plan, track) {
      const w = this.w, gram = W.gram * w.p.carbonPriority, gm = this.gramsPerMetre(), gs = this.gramsPerSec();
      let t = w.t, node = s.node, cost = 0, m = 0, drive = 0, i = 0, at = -1, late = 0, drop = 0;
      if (s.edge >= 0) { const e = w.roads.edge(s.edge); node = e.v; const d = (e.len - s.pos) / w.roads.speed(e); t += d; }
      if (s.state === 'service') { t = Math.max(t, s.until); at = s.node; while (i < plan.length && plan[i].busy) { if (plan[i].job === track && plan[i].kind === 'D') drop = t; i++; } }
      for (; i < plan.length; i++) {
        const st = plan[i], j = st.job;
        if (st.node !== at) {
          const d = st.node === node ? 0 : this.travel(node, st.node); t += d; drive += d; if (d) m += this.metres(node, st.node);
          const g = st.gate; t += st.kind === 'P' ? 20 + (g >= 0 ? w.gateDelay(g) : 0) : 40; at = st.node; node = st.node;
        }
        if (st.kind === 'P') { const r = Math.max(j.readyEst, 0); if (t < r) t = r; else if (j.needRider) cost += W.courierSec * (t - r); t += 20; }
        else { t += 20; cost += W.orderSec * Math.max(0, t - j.readyEst); if (t > j.due) late += t - j.due; if (j === track) drop = t; }
      }
      cost += W.scooterSec * (t - w.t) + gram * (m * gm + drive * gs) + W.lateSec * late;
      return { cost, m, drop, end: t };
    }

    /* Best place for one order in one scooter's current plan. Tries every feasible pick-up / drop-off position pair. */
    insertion(s, j, pNode, gate) {
      const cap = this.w.p.capacity, plan = s.plan, P = { kind: 'P', job: j, node: pNode, gate }, D = { kind: 'D', job: j, node: this.buildings[j.o.b].node, gate: -1 };
      const base = this.evaluate(s, plan); let first = 0; while (first < plan.length && plan[first].busy) first++;
      if (plan.length - first > 14) first = plan.length - 10;
      const load = [s.load.length]; plan.forEach((st, i) => load.push(load[i] + (st.kind === 'P' ? 1 : -1)));
      let best = null;
      for (let a = first; a <= plan.length; a++) {
        if (a < plan.length && load[a] + 1 > cap) continue;
        for (let b = a; b <= plan.length; b++) {
          if (b > a && load[b] + 1 > cap) break;
          const trial = plan.slice(0, a).concat(P, plan.slice(a, b), D, plan.slice(b)), r = this.evaluate(s, trial, j);
          if (!best || r.cost - base.cost < best.delta) best = { delta: r.cost - base.cost, plan: trial, s, drop: r.drop, km: (r.m - base.m) / 1000, gate };
        }
      }
      return best;
    }

    courierCost(j, g) {
      const w = this.w, v = j.v, IN = w.roads.tree(this.gates[g].node, 'ext'), OUT = w.roads.tree(this.zones[j.o.zone].outNode, 'ext'), F = this.FIX;
      let from = v.node, extra = 0, em = 0; if (v.edge >= 0) { const e = w.roads.edge(v.edge); from = e.v; extra = (e.len - v.pos) / w.roads.speed(e); em = e.len - v.pos; }
      const raw = IN.time[from] + extra, gn = this.gates[g].node, sec = OUT.time[gn] + (w.p.dispatch === 'simple' ? raw + 30 : this.eta.predict(this.eta.x(raw, w.rho(g), g))), m = IN.dist[from] + em + OUT.dist[gn], car = j.o.vehicle === 'car';
      const grams = m * (car ? F.moveCar : F.moveMoto) * F.petrolKg + sec * (car ? F.idleCar : F.idleMoto) * F.petrolKg / 3.6;
      return { raw, sec, km: m / 1000, cost: W.courierSec * sec + W.gram * w.p.carbonPriority * grams };
    }
    scooters() { return this.w.vehicles.filter(v => v.type === 'scooter' && !v.retire && v.state !== 'gone'); }
    near(list, node) { return list.map(s => ({ s, k: this.travel(s.node, node) + 45 * s.plan.length })).sort((a, b) => a.k - b.k).slice(0, 5).map(x => x.s); }
    booked(g, except) { let n = 0; for (const j of this.w.jobs) if (j !== except && j.gate === g && !j.o.internal && (j.state === 'inbound' || j.state === 'atGate' || j.state === 'ready')) n++; return n; }

    /* Considers every open gate together with the scooters that could serve it. */
    options(j) {
      const fleet = this.scooters(); if (!fleet.length) return [];
      if (j.o.internal) { const best = this.bestOf(this.near(fleet, j.node), j, j.node, -1); return best ? [best] : []; }
      const locked = j.v.state !== 'toGate', out = [];
      /* A courier will not accept a long detour for our benefit, so gates too far beyond the usual one are ruled out. */
      const usual = this.w.usualGate(j.o, j.v.edge >= 0 ? this.w.roads.edge(j.v.edge).v : j.v.node), limit = this.courierCost(j, usual).km + this.w.p.maxDetour;
      for (let g = 0; g < this.gates.length; g++) {
        if (locked ? g !== j.gate : !this.w.open(g)) continue;
        const keep = j.readyEst, c = this.courierCost(j, g); if (!locked && c.km > limit + 1e-9) continue;
        const x = this.eta.x(c.raw, this.w.rho(g), g);
        if (!locked) j.readyEst = this.w.t + this.eta.predict(x);
        const over = Math.max(0, this.booked(g, j) + 1 - this.w.p.shelf); j.needRider = over > 0 && j.state !== 'ready';
        const best = this.bestOf(this.near(fleet, this.gates[g].node), j, this.gates[g].node, g);
        if (best) { best.courier = c; best.x = x; best.ready = j.readyEst; best.total = best.delta + (locked ? 0 : c.cost) + (this.w.p.shelf ? over * W.shelfOver : 0); out.push(best); }
        j.readyEst = keep;
      }
      return out.sort((a, b) => a.total - b.total);
    }
    bestOf(fleet, j, node, gate) { let best = null; for (const s of fleet) { const r = this.insertion(s, j, node, gate); if (r && (!best || r.delta < best.delta)) best = r; } if (best) best.total = best.delta; return best; }

    commit(j, o) {
      o.s.plan = o.plan; j.s = o.s;
      if (!j.o.internal) { j.gate = o.gate; j.readyEst = Math.max(o.ready, j.state === 'ready' ? 0 : this.w.t); if (j.v.state === 'toGate') j.v.dest = this.gates[o.gate].node; }
    }
    detach(j) { if (j.s) j.s.plan = j.s.plan.filter(st => st.job !== j); j.s = null; }
    pickupOpen(j) { return j.s && j.s.plan.some(st => st.job === j && st.kind === 'P' && !st.busy); }

    assign(j) {
      if (j.s) { if (!this.pickupOpen(j)) return; this.detach(j); }
      if (this.w.p.dispatch === 'simple' && !j.o.internal) return this.assignSimple(j);
      const first = !j.x, opts = this.options(j); if (!opts.length) return; const o = opts[0], joined = o.s.plan.length > 0 || o.s.load.length > 0;
      this.commit(j, o);
      if (j.o.internal) return;
      const usual = this.w.usualGate(j.o); this.stats.decisions++; if (o.gate !== usual) this.stats.gateChanged++; if (joined) this.stats.joined++;
      if (first) { j.x = o.x; j.raw = o.courier.raw; j.xGate = o.gate; this.forecast.seen(o.gate); }
      this.log({ type: first ? 'assign' : 'reroute', order: j.o.id, brand: j.o.brand, b: j.o.b, gate: o.gate, usual, scooter: o.s.id, joined,
        with: o.plan.filter(st => st.kind === 'D' && st.job !== j).length, addKm: o.km, eta: (o.drop - this.w.t) / 60,
        options: opts.map(q => ({ gate: q.gate, courierKm: q.courier.km, courierMin: q.courier.sec / 60, scooterKm: q.km, eta: (q.drop - this.w.t) / 60, score: q.total })) });
    }
    /* Reference rule without optimisation: usual gate, shortest work list, batch only at the same gate. */
    assignSimple(j) {
      const w = this.w, locked = j.v.state !== 'toGate', g = locked ? j.gate : w.usualGate(j.o), node = this.gates[g].node, fleet = this.scooters(); if (!fleet.length) return;
      const s = fleet.reduce((a, b) => b.plan.length < a.plan.length ? b : a), P = { kind: 'P', job: j, node, gate: g }, D = { kind: 'D', job: j, node: this.buildings[j.o.b].node, gate: -1 };
      let host = null, at = -1;
      for (const q of fleet) { const k = q.plan.findIndex(st => st.kind === 'P' && st.node === node && !st.busy); if (k >= 0) { let n = q.load.length, mx = 0; q.plan.forEach(st => { n += st.kind === 'P' ? 1 : -1; mx = Math.max(mx, n); }); if (mx < w.p.capacity) { host = q; at = k; break; } } }
      if (host) { host.plan = host.plan.slice(0, at).concat(P, host.plan.slice(at), D); } else s.plan = s.plan.concat(P, D);
      j.s = host || s; j.gate = g; const c = this.courierCost(j, g); if (!locked) { j.readyEst = w.t + c.raw + 30; j.v.dest = node; }
      this.stats.decisions++; if (host) this.stats.joined++;
      this.log({ type: 'simple', order: j.o.id, brand: j.o.brand, b: j.o.b, gate: g, usual: g, scooter: j.s.id, joined: !!host, options: [] });
    }

    /* Called when a parcel is on the shelf: the moment the ETA model learns from. */
    arrived(j, t) { if (j.x && j.gate === j.xGate && j.onShelf) this.eta.learn(j.x, t - j.entered, j.raw); }
    /* A scooter has held at a pick-up too long: hand the missing orders to someone else. */
    skip(s) { const node = s.node, stuck = s.plan.filter(st => st.kind === 'P' && st.node === node && st.job.state !== 'ready').map(st => st.job); stuck.forEach(j => { j.readyEst = Math.max(j.readyEst, this.w.t + 60); this.detach(j); }); stuck.forEach(j => this.assign(j)); }

    tick(t) {
      const w = this.w; if (t % 60 === 0) this.forecast.minute();
      if (t % 20 === 0) {
        for (const j of w.jobs) if (!j.o.internal && w.kind !== 'conventional' && j.state === 'inbound' && j.v.state === 'toGate') { const c = this.courierCost(j, j.gate); j.readyEst = t + (w.p.dispatch === 'simple' ? c.raw + 30 : this.eta.predict(this.eta.x(c.raw, w.rho(j.gate), j.gate))); }
          else if (!j.o.internal && w.kind !== 'conventional' && (j.state === 'atGate' || j.state === 'inbound') && t > j.readyEst) j.readyEst = t + 20;
        if (w.kind === 'conventional' || w.p.dispatch === 'optimiser') this.improve(t);
      }
      if (w.kind !== 'conventional' && w.p.dispatch === 'optimiser' && w.p.preposition !== false && t % 30 === 0) this.position(t);
    }

    /* Large-neighbourhood search: pull a few related orders out of the plan, re-insert them, keep the result only if it is cheaper. */
    improve(t) {
      for (let round = 0; round < 4; round++) {
        const pool = this.w.jobs.filter(j => this.pickupOpen(j)); if (pool.length < 2) return;
        const seed = pool[Math.floor(this.rng() * pool.length)], rel = pool.filter(j => j !== seed).sort((a, b) => this.kin(seed, a) - this.kin(seed, b)).slice(0, 1 + Math.floor(this.rng() * 3)), set = [seed, ...rel];
        /* Include scooters that are being withdrawn: they can still hold orders, and a rejected trial must give those back. */
        const fleet = this.w.vehicles.filter(v => v.type === 'scooter' && v.state !== 'gone'), save = fleet.map(s => [s, s.plan]), js = set.map(j => [j, j.s, j.gate, j.readyEst, j.v && j.v.dest]);
        const total = () => fleet.reduce((a, s) => a + this.evaluate(s, s.plan).cost, 0) + set.reduce((a, j) => a + (j.v && j.v.state === 'toGate' ? this.courierCost(j, j.gate).cost : 0), 0);
        const before = total(); this.stats.replans++; set.forEach(j => this.detach(j)); let ok = true;
        for (const j of set) { const o = this.options(j)[0]; if (!o) { ok = false; break; } this.commit(j, o); }
        const after = ok ? total() : Infinity;
        if (after < before - 10) {
          this.stats.improvements++;
          for (const [j, s0, g0] of js) if (!j.o.internal && j.gate !== g0) { this.stats.gateSwitches++; this.log({ type: 'switch', order: j.o.id, brand: j.o.brand, b: j.o.b, from: g0, gate: j.gate, scooter: j.s.id, gain: before - after }); }
            else if (!j.o.internal && j.s !== s0 && before - after > 60) this.log({ type: 'swap', order: j.o.id, brand: j.o.brand, b: j.o.b, gate: j.gate, fromScooter: s0.id, scooter: j.s.id, gain: before - after });
        } else { save.forEach(([s, p]) => { s.plan = p; }); js.forEach(([j, s, g, r, d]) => { j.s = s; j.gate = g; j.readyEst = r; if (j.v && j.v.state === 'toGate') j.v.dest = d; }); }
      }
    }
    kin(a, b) { const p = this.buildings[a.o.b].at, q = this.buildings[b.o.b].at; return Math.hypot(p[0] - q[0], p[1] - q[1]) + (a.gate === b.gate ? 0 : 300); }

    /* Sends an idle scooter towards the gate where the forecast expects work and nobody is close. */
    position(t) {
      const f = this.forecast.next(6) * 6, idle = this.scooters().filter(s => s.state === 'idle' && s.move == null && !s.plan.length && t - s.idleSince > 45); if (!idle.length || !f) return;
      for (let g = 0; g < this.gates.length; g++) {
        const need = f * this.forecast.gate[g], node = this.gates[g].node; if (!this.w.open(g) || need < 2) continue;
        if (this.scooters().some(s => (s.move ?? s.node) === node && !s.plan.length)) continue;
        const s = idle.filter(q => q.move == null).sort((a, b) => this.travel(a.node, node) - this.travel(b.node, node))[0]; if (!s) return;
        const d = this.travel(s.node, node); if (d < 40 || d > 240) continue;
        s.move = node; this.stats.repositions++; this.log({ type: 'position', scooter: s.id, gate: g, need });
      }
    }
  }
  return { Dispatcher, EtaModel, Forecast, W };
});
