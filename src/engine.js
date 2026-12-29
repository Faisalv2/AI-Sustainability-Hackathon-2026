/* Campus delivery engine: road network, traffic, demand and the two worlds being compared.
   Runs unchanged in the browser and in Node (tests and batch experiments). Units: seconds, metres, grams. */
(function (root, factory) {
  if (typeof module !== 'undefined') module.exports = factory(require('../data/campus.js'), require('./dispatcher.js'));
  else root.Engine = factory(root.CAMPUS, root.Dispatch);
})(typeof self !== 'undefined' ? self : this, function (CAMPUS, Dispatch) {
  'use strict';

  /* ---------- Assumptions. Every number the results depend on is here; docs/METHODOLOGY.md explains each. ---------- */
  const DEFAULTS = {
    seed: 7, minutes: 60,
    ordersPerMin: 4,          // external orders at the lunch peak
    internalPerMin: 1,        // existing on-campus outlet orders, identical in both worlds
    traffic: 0.7,             // background traffic, 0 = empty roads, 1 = heavy
    gateCongestion: 0.6,      // background load at gate checkpoints
    scooters: 14, capacity: 6,
    drivers: 160,             // external couriers available
    carShare: 0.6,            // of recipients too far to walk comfortably, share who drive to the gate
    walkLimit: 400,           // metres (one way) below which everybody walks
    shelf: 12,                // parcels each handover checkpoint can hold; 0 = rider must be present
    maxDetour: 2,             // km a courier may be sent beyond the usual gate's route
    carbonPriority: 1,        // weight of carbon in the dispatcher's objective
    scooterPower: 'petrol',   // 'petrol' or 'electric'
    dispatch: 'optimiser',    // 'optimiser' or 'simple'
    closed: []                // ids of closed gates
  };
  const FIX = {
    moveCar: 0.0775, idleCar: 1.14,       // litres/km moving + litres/hour engine-on; about 10.6 L/100 km at 40 km/h
    moveMoto: 0.0195, idleMoto: 0.20,     // about 2.45 L/100 km at 40 km/h
    kwhPerKm: 0.045, gridKg: 0.49,        // electric scooter and assumed grid factor
    petrolKg: 2.348,                      // kg CO2 per litre burnt
    idleShareCar: 0.7, idleShareMoto: 0.3,// share of waiting time with the engine on
    courierCarShare: 0.2,
    detour: 1.3, bays: 10, handover: 40, drop: 30, park: 90,
    shuttleFrom: 1000, shuttlePace: 2.8,  // non-drivers further than this ride the campus shuttle; no emissions charged for it
    pcu: { car: 1, moto: 0.4, scooter: 0.4 }
  };

  /* ---------- Reproducible randomness ---------- */
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const mix = (a, b) => (Math.imul(a + 0x9E37, 2654435761) ^ Math.imul(b + 0x79B9, 1597334677)) >>> 0;
  const hash01 = (a, b) => rng(mix(a, b))();
  function pick(r, items) { let s = 0; for (const i of items) s += i.weight; let x = r * s; for (const i of items) { x -= i.weight; if (x <= 0) return i; } return items[items.length - 1]; }

  /* ---------- Static network ---------- */
  const N = CAMPUS.nodes.length, M = CAMPUS.edges.length;
  const E = CAMPUS.edges.map(([u, v, len, cls, ext, int, pts], i) => ({ i, u, v, len, cls, ext: !!ext, int: !!int, pts, free: CAMPUS.classes[cls].kmh / 3.6, room: Math.max(len, 120) * CAMPUS.classes[cls].jam }));
  const IN = { ext: Array.from({ length: N }, () => []), int: Array.from({ length: N }, () => []) };
  E.forEach(e => { if (e.ext) IN.ext[e.v].push(e); if (e.int) IN.int[e.v].push(e); });
  const BASE_LOAD = { motorway: .45, primary: .55, secondary: .5, tertiary: .45, unclassified: .42, residential: .2, service: .22 };
  const CELL = E.map(e => { const p = e.pts[e.pts.length >> 1]; return (Math.floor(p[0] / 450) + 40) * 100 + Math.floor(p[1] / 450) + 40; });
  const gates = CAMPUS.gates, buildings = CAMPUS.buildings, zones = CAMPUS.zones;
  const bIndex = Object.fromEntries(buildings.map((b, i) => [b.id, i]));

  /* Lunch profiles over the session (t in seconds). Demand peaks around minute 35, traffic slightly earlier. */
  const demandProfile = t => 0.55 + 0.45 * Math.exp(-Math.pow((t / 60 - 32) / 16, 2));
  const trafficProfile = t => 0.75 + 0.25 * Math.exp(-Math.pow((t / 60 - 28) / 20, 2));

  /* Background traffic: same for both worlds. Varies smoothly by district and by 10-minute block. */
  class Background {
    constructor(seed) { this.seed = seed; this.v = new Float64Array(M); }
    update(t, traffic) {
      const block = Math.floor(t / 600), f = (t % 600) / 600, prof = trafficProfile(t), memo = {};
      for (let i = 0; i < M; i++) {
        const c = CELL[i], n = memo[c] ?? (memo[c] = 0.6 + 0.8 * (hash01(this.seed + c, block) * (1 - f) + hash01(this.seed + c, block + 1) * f));
        this.v[i] = Math.min(0.85, BASE_LOAD[E[i].cls] * traffic * prof * n);
      }
    }
  }

  /* Travel times for one world. Speed falls linearly as an edge fills (Greenshields), never below 12% of free flow. */
  class Roads {
    constructor(bg) { this.bg = bg; this.load = new Float64Array(M); this.cache = new Map(); this.stamp = 0; }
    speed(e) { return e.free * Math.max(0.12, 1 - this.bg.v[e.i] - this.load[e.i] / e.room); }
    edge(i) { return E[i]; }
    refresh() { this.cache.clear(); this.stamp++; }
    /* Fastest route from every node to `dest` (reverse Dijkstra). Vehicles read `next` at each junction, so they re-route as traffic changes. */
    tree(dest, net) {
      const key = net + dest; let r = this.cache.get(key); if (r) return r;
      const time = new Float64Array(N).fill(Infinity), dist = new Float64Array(N).fill(Infinity), next = new Int32Array(N).fill(-1), done = new Uint8Array(N);
      const hk = [0], hn = [dest]; time[dest] = 0; dist[dest] = 0;
      while (hk.length) {
        const n = hn[0], lk = hk.pop(), ln = hn.pop();
        if (hk.length) { let i = 0; const L = hk.length; for (;;) { let c = 2 * i + 1; if (c >= L) break; if (c + 1 < L && hk[c + 1] < hk[c]) c++; if (hk[c] >= lk) break; hk[i] = hk[c]; hn[i] = hn[c]; i = c; } hk[i] = lk; hn[i] = ln; }
        if (done[n]) continue; done[n] = 1;
        for (const e of IN[net][n]) {
          const t = time[n] + e.len / this.speed(e);
          if (t < time[e.u]) { time[e.u] = t; dist[e.u] = dist[n] + e.len; next[e.u] = e.i; let i = hk.length; hk.push(t); hn.push(e.u); while (i) { const p = (i - 1) >> 1; if (hk[p] <= t) break; hk[i] = hk[p]; hn[i] = hn[p]; i = p; } hk[i] = t; hn[i] = e.u; }
        }
      }
      r = { time, dist, next }; this.cache.set(key, r); return r;
    }
  }

  /* ---------- Shared demand: one list of orders feeds both worlds ---------- */
  class Demand {
    constructor(seed) { this.seed = seed; this.id = 0; this.r = rng(mix(seed, 11)); this.ri = rng(mix(seed, 12)); }
    make(t, internal) {
      const id = this.id++, r = rng(mix(this.seed * 31 + 5, id));
      const b = pick(r(), buildings), o = { id, t, internal, b: bIndex[b.id], prep: 0 };
      if (internal) {
        let from = CAMPUS.outlets[Math.floor(r() * CAMPUS.outlets.length)]; if (from === b.id) from = CAMPUS.outlets[(CAMPUS.outlets.indexOf(from) + 1) % CAMPUS.outlets.length];
        o.from = bIndex[from]; o.prep = 240 + 360 * r(); o.brand = 'Campus outlet';
      } else {
        o.zone = zones.indexOf(pick(r(), zones)); o.prep = 300 + 360 * r(); o.back = 240 + 240 * r();
        o.brand = ['Talabat', 'Snoonu', 'Rafeeq'][Math.floor(r() * 3)];
        o.vehicle = r() < FIX.courierCarShare ? 'car' : 'moto'; o.uCar = r(); o.react = 150 * r(); o.pace = 1.1 + 0.4 * r();
        o.style = 0.85 + 0.25 * r(); o.check = 0.6 + 0.8 * r();
      }
      return o;
    }
    step(t, p) {
      const out = []; if (t >= p.minutes * 60) return out;
      let k = this.r() < p.ordersPerMin / 60 * demandProfile(t) ? 1 : 0; if (k) out.push(this.make(t, false));
      if (this.ri() < p.internalPerMin / 60 * demandProfile(t)) out.push(this.make(t, true));
      return out;
    }
  }

  /* ---------- One world ---------- */
  class World {
    constructor(kind, params, bg) {
      this.kind = kind; this.p = params; this.roads = new Roads(bg); this.t = 0; this.vehicles = []; this.vid = 0;
      this.jobs = []; this.queue = []; this.freeDrivers = null; this.busyDrivers = 0;
      this.gate = gates.map((g, i) => ({ i, node: g.node, present: 0, shelf: 0, waiting: 0, peak: 0, served: 0, line: { ext: [], int: [] }, peakCars: 0 }));
      const cat = () => ({ m: 0, fuel: 0, kwh: 0, idle: 0, trips: 0 });
      this.use = { courier: cat(), student: cat(), scooter: cat() };
      this.m = { placed: 0, done: 0, internalPlaced: 0, internalDone: 0, carTrips: 0, walkTrips: 0, driverWait: 0, driverServed: 0, recipient: 0, delivery: 0, late: 0, list: [], collect: [], gateDelay: 0, gateVisits: 0, stand: 0, standCars: 0, scooterTours: 0, toursOrders: 0, toursMerged: 0 };
      /* Security check per gate (15 to 75 s). The dispatcher is never told these values; its ETA model has to learn them. */
      this.check = gates.map((g, i) => 15 + 60 * hash01(params.seed + 500, i));
      this.spawnScooters();
      this.brain = new Dispatch.Dispatcher(this, { gates, buildings, zones, FIX, rng: rng(mix(params.seed, 77)) });
    }
    open(i) { return !this.p.closed.includes(gates[i].id); }
    log(e) { this.brain.log(e); }

    spawnScooters() {
      const have = this.vehicles.filter(v => v.type === 'scooter' && !v.retire).length;
      for (let k = have; k < this.p.scooters; k++) {
        const at = buildings[bIndex[CAMPUS.outlets[k % CAMPUS.outlets.length]]].node;
        this.vehicles.push({ id: 'S' + (k + 1), type: 'scooter', cat: 'scooter', net: 'int', node: at, edge: -1, pos: 0, dest: -1, state: 'idle', until: 0, load: [], plan: [], busy: 0, since: 0, tour: null, idleSince: 0 });
      }
      if (have > this.p.scooters) this.vehicles.filter(v => v.type === 'scooter' && !v.retire).slice(this.p.scooters).forEach(v => { v.retire = true; });
    }
    vehicle(type, cat, net, node, dest, job, state) {
      const v = { id: (type === 'car' ? 'C' : 'M') + (++this.vid), type, cat, net, node, edge: -1, pos: 0, dest, job, state, until: 0 };
      this.vehicles.push(v); this.use[cat].trips++; return v;
    }

    /* Moves a vehicle for dt seconds along the current fastest route. Returns true on arrival. */
    move(v, dt) {
      let left = dt; const u = this.use[v.cat];
      while (left > 1e-9) {
        if (v.edge < 0) {
          if (v.node === v.dest) return true;
          v.edge = this.roads.tree(v.dest, v.net).next[v.node]; v.pos = 0;
          if (v.gate != null) this.leaveGate(v);
          if (v.edge < 0) throw new Error('No route for ' + v.id + ' from ' + v.node + ' to ' + v.dest);
          this.roads.load[v.edge] += FIX.pcu[v.type];
        }
        const e = E[v.edge], s = this.roads.speed(e) * (v.cat === 'courier' ? v.job.o.style : 1), need = (e.len - v.pos) / s, use = Math.min(need, left), d = use * s;
        v.pos += d; left -= use; u.m += d; this.burn(v, d, use);
        if (use === need) { this.roads.load[v.edge] -= FIX.pcu[v.type]; v.node = e.v; v.last = v.edge; v.edge = -1; }
      }
      return v.edge < 0 && v.node === v.dest;
    }
    burn(v, d, sec) {
      const u = this.use[v.cat];
      if (v.cat === 'scooter' && this.p.scooterPower === 'electric') { u.kwh += d / 1000 * FIX.kwhPerKm; return; }
      const car = v.type === 'car'; u.fuel += d / 1000 * (car ? FIX.moveCar : FIX.moveMoto) + sec / 3600 * (car ? FIX.idleCar : FIX.idleMoto);
    }
    idle(v, dt) { if (v.cat === 'scooter') return; const s = dt * (v.type === 'car' ? FIX.idleShareCar : FIX.idleShareMoto); this.use[v.cat].idle += dt; this.burn(v, 0, s); }

    /* Seconds lost at a gate checkpoint: grows like a queue (rho / (1 - rho)) with background load and vehicles standing there. */
    rho(i) { return Math.min(0.92, 0.6 * this.p.gateCongestion * gates[i].load * trafficProfile(this.t) + 0.35 * this.gate[i].present / FIX.bays); }
    gateDelay(i) { const r = this.rho(i); return 12 * r / (1 - r); }
    enterGate(v, i) {
      const g = this.gate[i], d = this.gateDelay(i); g.present += FIX.pcu[v.type]; g.peak = Math.max(g.peak, g.present); v.gate = i; this.m.gateDelay += d; this.m.gateVisits++;
      g.line[v.net].push(v); if (v.cat === 'student') g.peakCars = Math.max(g.peakCars, g.line.int.filter(q => q.cat === 'student').length); this.spill(g.line[v.net]); return d;
    }
    leaveGate(v) {
      if (v.gate == null) return; const g = this.gate[v.gate], line = g.line[v.net]; g.present = Math.max(0, g.present - FIX.pcu[v.type]); v.gate = null;
      line.splice(line.indexOf(v), 1); this.block(v, false); this.spill(line);
    }
    /* Half of a gate's bays lie on each side of it. Whoever does not fit stands in the road they came by and takes up space there, so everyone behind them slows down. */
    spill(line) { let used = 0; for (const v of line) { used += FIX.pcu[v.type]; this.block(v, used > FIX.bays / 2 + 1e-9); } }
    block(v, on) { if (on === (v.blocks != null)) return; if (on) { if (v.last == null) return; v.blocks = v.last; this.roads.load[v.blocks] += FIX.pcu[v.type]; } else { this.roads.load[v.blocks] -= FIX.pcu[v.type]; v.blocks = null; } }

    /* The gate a courier ends up at today: navigation leads to the building's pin, and the courier is stopped at the gate on that route. */
    usualGate(o, from) {
      let best = -1, bt = Infinity;
      for (let i = 0; i < gates.length; i++) if (this.open(i)) { const s = this.roads.tree(gates[i].node, 'ext').time[from ?? zones[o.zone].inNode] + this.roads.tree(buildings[o.b].node, 'int').time[gates[i].node]; if (s < bt) { bt = s; best = i; } }
      return best;
    }
    walkMetres(b, g) { const a = buildings[b].at, c = CAMPUS.nodes[gates[g].node]; return Math.hypot(a[0] - c[0], a[1] - c[1]) * FIX.detour; }

    place(o) {
      const j = { o, state: 'cooking', gate: -1, enterAt: 0, readyEst: Infinity };
      if (o.internal) { this.m.internalPlaced++; j.state = 'ready'; j.node = buildings[o.from].node; j.readyEst = o.t + o.prep; j.due = o.t + o.prep + 900; this.jobs.push(j); this.brain.assign(j); return; }
      this.m.placed++; this.jobs.push(j); this.queue.push(j);
    }

    step(dt, orders) {
      this.t += dt; const t = this.t;
      orders.forEach(o => this.place(o));
      while (this.queue.length && this.busyDrivers < this.p.drivers) { const j = this.queue.shift(); this.busyDrivers++; j.enterAt = t + j.o.prep; }
      if (t % 30 === 0) this.roads.refresh();
      for (const j of this.jobs) this.stepJob(j, t, dt);
      const vs = this.vehicles;
      for (let k = 0; k < vs.length; k++) if (vs[k].type === 'scooter') this.stepScooter(vs[k], t, dt); else this.stepVehicle(vs[k], t, dt);
      for (const g of this.gate) { this.m.stand += (g.line.ext.length + g.line.int.length) * dt; for (const v of g.line.int) if (v.cat === 'student') this.m.standCars += dt; }
      if (t % 5 === 0) { this.jobs = this.jobs.filter(j => j.state !== 'done'); this.vehicles = vs.filter(v => v.state !== 'gone'); }
      this.brain.tick(t);
    }

    stepJob(j, t, dt) {
      const o = j.o; if (o.internal || j.state === 'done') return;
      if (j.state === 'cooking') {
        if (!j.enterAt || t < j.enterAt) return;
        const v = this.vehicle(o.vehicle, 'courier', 'ext', zones[o.zone].inNode, -1, j, 'toGate'); j.v = v; j.state = 'inbound'; j.entered = t; j.due = t + 1200;
        if (this.kind === 'conventional') j.gate = this.usualGate(o); else this.brain.assign(j);
        if (j.gate < 0) j.gate = this.usualGate(o);
        v.dest = gates[j.gate].node;
      }
      if (this.kind !== 'conventional') return;
      /* Gate closed while on the way: everyone involved is redirected. */
      if (j.v.state === 'toGate' && !this.open(j.gate)) { const g = this.usualGate(o, j.v.edge >= 0 ? E[j.v.edge].v : j.v.node); if (g >= 0) { j.gate = g; j.v.dest = gates[g].node; if (j.car && j.car.state === 'toGate') j.car.dest = gates[g].node; if (j.walk && j.walk.phase === 'out') j.walk.total = this.walkMetres(o.b, g); } }
      /* The recipient follows the live tracker and aims to reach the gate together with the courier, plus a personal reaction delay. */
      if (!j.left) {
        const w = this.walkMetres(o.b, j.gate), drives = w > this.p.walkLimit && o.uCar < this.p.carShare, pace = w > FIX.shuttleFrom ? FIX.shuttlePace : o.pace;
        const own = drives ? FIX.park + this.roads.tree(gates[j.gate].node, 'int').time[buildings[o.b].node] : w / pace;
        const eta = j.v.state === 'toGate' ? this.roads.tree(gates[j.gate].node, 'ext').time[j.v.node] : 0;
        if (!j.notified && eta <= own) j.notified = t;
        if (j.notified && t >= j.notified + o.react) {
          j.left = t;
          if (drives) { j.mode = 'car'; this.m.carTrips++; j.carAt = t + FIX.park; }
          else { j.mode = 'walk'; this.m.walkTrips++; j.walk = { phase: 'out', done: 0, total: w, pace }; }
        }
      }
      if (j.carAt && t >= j.carAt) { j.carAt = 0; j.car = this.vehicle('car', 'student', 'int', buildings[o.b].node, gates[j.gate].node, j, 'toGate'); }
      if (j.walk && j.walk.phase === 'out') { j.walk.done += j.walk.pace * dt; if (j.walk.done >= j.walk.total) { j.walk.phase = 'wait'; j.here = true; } }
      if (j.walk && j.walk.phase === 'back') { j.walk.done -= j.walk.pace * dt; if (j.walk.done <= 0) this.complete(j, t); }
      if (j.here && j.v.state === 'waiting' && !j.meet) { j.meet = t + FIX.handover; this.served(j, t); }
      if (j.meet && t >= j.meet && !j.met) {
        j.met = true; this.sendHome(j.v);
        if (j.car) { this.leaveGate(j.car); j.car.state = 'back'; j.car.dest = buildings[o.b].node; } else j.walk.phase = 'back';
      }
    }
    served(j, t) { this.m.driverWait += t - j.atGate; this.m.driverServed++; this.gate[j.gate].waiting--; this.gate[j.gate].served++; }
    sendHome(v) { this.leaveGate(v); v.state = 'leaving'; v.dest = zones[v.job.o.zone].outNode; }
    complete(j, t) {
      if (j.state === 'done') throw new Error('Order ' + j.o.id + ' completed twice');
      j.state = 'done'; const m = this.m, o = j.o;
      if (o.internal) { m.internalDone++; return; }
      m.done++; m.delivery += t - o.t; m.list.push(t - o.t); const eff = this.kind === 'conventional' ? t - j.left : 60; m.recipient += eff; m.collect.push(eff);
      if (j.due && t > j.due) m.late++;
    }

    stepVehicle(v, t, dt) {
      const j = v.job;
      if (v.state === 'toGate') {
        if (v.net === 'ext' && this.kind !== 'conventional' && !this.open(j.gate)) this.brain.assign(j);
        if (this.move(v, dt)) { v.state = 'checkpoint'; const g = gates.findIndex(q => q.node === v.dest); v.until = t + this.enterGate(v, g); if (v.cat === 'courier') { v.until += this.check[g] * j.o.check; j.atGate = t; this.gate[g].waiting++; } }
      } else if (v.state === 'checkpoint') {
        this.idle(v, dt);
        if (t >= v.until) { if (v.cat === 'student') { v.state = 'waiting'; j.here = true; } else { v.state = 'waiting'; if (this.kind !== 'conventional') j.state = 'atGate'; } }
      } else if (v.state === 'waiting') {
        this.idle(v, dt);
        if (this.kind !== 'conventional') {
          const g = this.gate[j.gate];
          if (!v.until2 && (g.shelf < this.p.shelf || j.rider)) { v.until2 = t + FIX.drop; j.onShelf = !j.rider; if (j.onShelf) g.shelf++; this.served(j, t); }
          if (v.until2 && t >= v.until2) { j.state = 'ready'; j.readyAt = t; j.readyEst = t; this.brain.arrived(j, t); this.sendHome(v); }
        }
      } else if (v.state === 'leaving') {
        if (this.move(v, dt)) { v.state = 'offmap'; v.until = t + j.o.back; }
      } else if (v.state === 'offmap') { if (t >= v.until) { v.state = 'gone'; this.busyDrivers--; } }
      else if (v.state === 'back') { if (this.move(v, dt)) { v.state = 'parking'; v.until = t + FIX.park; } }
      else if (v.state === 'parking') { if (t >= v.until) { v.state = 'gone'; this.complete(j, t); } }
    }

    /* Scooters follow the stop list written by the dispatcher: {kind:'P'|'D', job, node}. */
    stepScooter(s, t, dt) {
      if (s.state === 'gone') return;
      if (s.state !== 'idle') s.busy += dt;
      if (s.state === 'service') { if (t < s.until) return; this.finishStop(s, t); }
      if (!s.plan.length) {
        this.leaveGate(s);
        if (s.move != null) { s.dest = s.move; s.state = 'reposition'; if (this.move(s, dt)) { s.move = null; s.state = 'idle'; s.idleSince = t; } return; }
        if (s.edge >= 0) { s.dest = E[s.edge].v; this.move(s, dt); return; }
        if (s.state !== 'idle') { s.state = 'idle'; s.idleSince = t; if (s.retire) s.state = 'gone'; } return;
      }
      s.move = null; const stop = s.plan[0]; s.dest = stop.node;
      if (s.edge >= 0 || s.node !== s.dest) { if (s.state !== 'driving') { if (!s.tour && s.state === 'idle') { s.tour = { n: 0, ext: 0, int: 0 }; this.use.scooter.trips++; } s.state = 'driving'; } if (!this.move(s, dt)) return; }
      this.serveStop(s, t);
    }
    serveStop(s, t) {
      const here = s.node, at = gates.findIndex(g => g.node === here), group = []; let wait = false;
      if (!s.tour) { s.tour = { n: 0, ext: 0, int: 0 }; this.use.scooter.trips++; }
      if (at >= 0 && s.gate == null && s.plan[0].kind === 'P') s.gateLoss = this.enterGate(s, at);   /* a scooter takes up space at the gate until it leaves, like every other vehicle */
      for (const st of s.plan) {
        if (st.node !== here) break;
        if (st.kind === 'P') {
          const j = st.job;
          if (j.v && j.v.state === 'waiting' && !j.v.until2) j.rider = true;
          if (!(j.state === 'ready' && t >= j.readyEst)) { wait = true; break; }
        }
        group.push(st);
      }
      if (!group.length) { s.state = 'holding'; if (!s.holdFrom) s.holdFrom = t; if (t - s.holdFrom > 240) { s.holdFrom = 0; this.brain.skip(s, t); } return; }
      s.holdFrom = 0; s.state = 'service'; s.group = group; const arriving = s.lastStop !== here; s.lastStop = here;
      let d = arriving ? (group[0].kind === 'P' ? 20 : 40) : 0; d += s.gateLoss || 0; s.gateLoss = 0;
      s.until = t + d + 20 * group.length; group.forEach(st => { st.busy = true; });
    }
    finishStop(s, t) {
      for (const st of s.group) {
        const j = st.job; s.plan.splice(s.plan.indexOf(st), 1);
        if (st.kind === 'P') { s.load.push(j); j.state = 'riding'; j.scooter = s; if (j.onShelf) { this.gate[j.gate].shelf--; j.onShelf = false; } s.tour.n++; s.tour[j.o.internal ? 'int' : 'ext']++; }
        else { s.load.splice(s.load.indexOf(j), 1); this.complete(j, t); }
      }
      s.group = null; s.state = 'driving';
      if (!s.load.length && s.tour && s.tour.n) { this.m.scooterTours++; this.m.toursOrders += s.tour.n; if (s.tour.ext && s.tour.int) this.m.toursMerged++; s.tour = null; }
      if (!s.plan.length) s.lastStop = null;
    }

    co2(cat) { const u = this.use[cat]; return u.fuel * FIX.petrolKg + u.kwh * FIX.gridKg; }
    summary() {
      const m = this.m, u = this.use, sum = f => f('courier') + f('student') + f('scooter'), sc = this.vehicles.filter(v => v.type === 'scooter');
      const sorted = [...m.list].sort((a, b) => a - b), n = Math.max(1, m.done);
      return {
        placed: m.placed, done: m.done, pending: m.placed - m.done, internalDone: m.internalDone, internalPlaced: m.internalPlaced,
        co2: sum(c => this.co2(c)), co2Courier: this.co2('courier'), co2Student: this.co2('student'), co2Scooter: this.co2('scooter'),
        fuel: sum(c => u[c].fuel), kwh: u.scooter.kwh, km: sum(c => u[c].m) / 1000, kmCourier: u.courier.m / 1000, kmStudent: u.student.m / 1000, kmScooter: u.scooter.m / 1000,
        carTrips: m.carTrips, walkTrips: m.walkTrips, scooterTrips: u.scooter.trips, motorTrips: u.student.trips + u.courier.trips + u.scooter.trips,
        gateWait: m.driverWait / Math.max(1, m.driverServed) / 60, gateDelay: m.gateDelay / Math.max(1, m.gateVisits), recipient: m.recipient / n / 60, delivery: m.delivery / n / 60,
        p90: (sorted[Math.floor(sorted.length * 0.9)] || 0) / 60, utilisation: sc.reduce((a, s) => a + s.busy, 0) / Math.max(1, sc.length * this.t),
        perTour: m.toursOrders / Math.max(1, m.scooterTours), merged: m.toursMerged, tours: m.scooterTours, peakGate: Math.max(...this.gate.map(g => g.peak)), peakCars: Math.max(...this.gate.map(g => g.peakCars)), stand: m.stand / 60, standCars: m.standCars / 60
      };
    }
  }

  /* ---------- Both worlds in lockstep ---------- */
  class Simulation {
    constructor(params) {
      this.p = Object.assign({}, DEFAULTS, params); this.t = 0; this.bg = new Background(this.p.seed); this.bg.update(0, this.p.traffic); this.demand = new Demand(this.p.seed);
      this.a = new World('conventional', this.p, this.bg); this.b = new World('coordinated', this.p, this.bg); this.history = []; this.finished = false;
    }
    set(k, v) { this.p[k] = v; if (k === 'scooters') { this.a.spawnScooters(); this.b.spawnScooters(); } if (k === 'traffic') { this.bg.update(this.t, v); this.a.roads.refresh(); this.b.roads.refresh(); } }
    step() {
      if (this.finished) return; const dt = 1;
      if (this.t % 30 === 29) this.bg.update(this.t + 1, this.p.traffic);
      const orders = this.demand.step(this.t, this.p); this.t += dt; this.a.step(dt, orders); this.b.step(dt, orders);
      if (this.t % 60 === 0) this.history.push({ t: this.t, a: this.a.co2('courier') + this.a.co2('student') + this.a.co2('scooter'), b: this.b.co2('courier') + this.b.co2('student') + this.b.co2('scooter') });
      const end = this.p.minutes * 60, idle = w => w.m.done === w.m.placed && w.m.internalDone === w.m.internalPlaced && !w.vehicles.some(v => v.type !== 'scooter');
      if (this.t > end && (idle(this.a) && idle(this.b) || this.t > end + 7200)) this.finished = true;
    }
    run() { while (!this.finished) this.step(); return { a: this.a.summary(), b: this.b.summary(), t: this.t }; }
  }

  return { Simulation, World, DEFAULTS, FIX, CAMPUS, EDGES: E, demandProfile, trafficProfile, rng };
});
