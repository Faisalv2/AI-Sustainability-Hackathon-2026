/* Run with: node --test   (from the project folder, Node 18 or newer, no packages needed) */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { Simulation, FIX, EDGES, CAMPUS } = require('../src/engine.js');
const run = (p, each) => { const s = new Simulation({ minutes: 25, ...p }); while (!s.finished) { s.step(); if (each) each(s); } return s; };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' ' + a + ' vs ' + b);

test('both worlds deliver exactly the same orders, once each', () => {
  for (const p of [{}, { dispatch: 'simple' }, { shelf: 0 }, { ordersPerMin: 10, scooters: 20, drivers: 60 }]) { const s = run(p), a = s.a.summary(), b = s.b.summary(); assert.ok(a.placed > 0); for (const w of [a, b]) { assert.equal(w.done, a.placed, JSON.stringify(p)); assert.equal(w.internalDone, a.internalPlaced); } }
});
test('same seed gives the same result, another seed does not', () => {
  assert.deepEqual(run({ seed: 3 }).b.summary(), run({ seed: 3 }).b.summary()); assert.notDeepEqual(run({ seed: 3 }).b.summary(), run({ seed: 4 }).b.summary());
});
test('settings of the coordinated system never change today\'s couriers or car trips', () => {
  const base = run({}).a.summary(), other = run({ dispatch: 'simple', shelf: 0, carbonPriority: 4 }).a.summary();
  assert.equal(base.carTrips, other.carTrips); assert.equal(base.placed, other.placed);
});
test('scooters never exceed capacity and shelves never exceed their slots', () => {
  run({ capacity: 3, shelf: 4, ordersPerMin: 8 }, s => { for (const v of s.b.vehicles) if (v.type === 'scooter') assert.ok(v.load.length <= 3); for (const g of s.b.gate) assert.ok(g.shelf >= 0 && g.shelf <= 4); });
});
test('couriers stay off campus roads, campus vehicles stay inside', () => {
  run({}, s => { for (const w of [s.a, s.b]) for (const v of w.vehicles) if (v.edge >= 0) assert.ok(EDGES[v.edge][v.net]); });
});
test('road load returns to zero when everybody has gone home', () => {
  const s = run({}); for (const w of [s.a, s.b]) { near(w.roads.load.reduce((a, b) => a + Math.abs(b), 0), 0, 1e-6, 'load'); w.gate.forEach(g => { near(g.present, 0, 1e-6, 'gate'); assert.equal(g.waiting, 0); assert.equal(g.shelf, 0); }); assert.equal(w.busyDrivers, 0); }
});
test('CO2 can be rebuilt by hand from distance, time and fuel', () => {
  const b = run({ scooterPower: 'electric' }).b.summary(); near(b.co2Scooter, b.kmScooter * FIX.kwhPerKm * FIX.gridKg, 1e-6, 'electric'); near(b.co2, b.fuel * FIX.petrolKg + b.kwh * FIX.gridKg, 1e-6, 'total');
});
test('more traffic makes today\'s system slower and dirtier', () => { const lo = run({ traffic: 0.1 }).a.summary(), hi = run({ traffic: 1.4 }).a.summary(); assert.ok(hi.delivery > lo.delivery); assert.ok(hi.co2 > lo.co2); });
test('a closed gate receives no new couriers, and orders still arrive', () => {
  const s = new Simulation({ minutes: 25 }); for (let i = 0; i < 900; i++) s.step(); s.set('closed', ['G1', 'WU']); for (let i = 0; i < 60; i++) s.step();
  const shut = CAMPUS.gates.map((g, i) => ['G1', 'WU'].includes(g.id) ? i : -1); while (!s.finished) { s.step(); for (const w of [s.a, s.b]) for (const v of w.vehicles) if (v.cat === 'courier' && v.state === 'toGate') assert.ok(!shut.includes(v.job.gate), w.kind); }
  assert.equal(s.a.m.done, s.a.m.placed); assert.equal(s.b.m.done, s.b.m.placed);
});
test('settings can change mid-run without losing orders', () => {
  const s = new Simulation({ minutes: 25 }); for (let i = 0; i < 800; i++) s.step(); s.set('scooters', 5); s.set('capacity', 2); s.set('shelf', 0); s.set('traffic', 1.5); for (let i = 0; i < 300; i++) s.step(); s.set('scooters', 25); s.set('ordersPerMin', 12); while (!s.finished) s.step(); assert.equal(s.b.m.done, s.b.m.placed); assert.equal(s.b.m.internalDone, s.b.m.internalPlaced);
});
test('the arrival model learns: lower error than drive time alone', () => { const m = run({ minutes: 60 }).b.brain.eta.mae; assert.ok(m.n > 50); assert.ok(m.model < m.raw * 0.6, JSON.stringify(m)); });
test('nobody driving means no recipient car emissions', () => { const a = run({ carShare: 0 }).a.summary(); assert.equal(a.carTrips, 0); assert.equal(a.co2Student, 0); });
test('no courier is sent more than the detour limit beyond the usual route when first assigned', () => {
  const s = run({ ordersPerMin: 12, scooters: 20, drivers: 400 }); let n = 0;
  for (const e of s.b.brain.events) if (e.type === 'assign') { const usual = e.options.find(o => o.gate === e.usual); if (usual) { n++; assert.ok(e.options[0].courierKm <= usual.courierKm + 2 + 1e-6); } } assert.ok(n > 20);
});
test('vehicles that do not fit at a gate stand in the approach road and slow it, in both worlds', () => {
  let spilled = 0; const s = new Simulation({ minutes: 30, ordersPerMin: 15, scooters: 47, drivers: 600 });
  while (!s.finished) {
    s.step();
    for (const w of [s.a, s.b]) {
      const sum = new Map(); for (const v of w.vehicles) { if (v.edge >= 0) sum.set(v.edge, (sum.get(v.edge) || 0) + FIX.pcu[v.type]); if (v.blocks != null) { if (w === s.a) spilled++; sum.set(v.blocks, (sum.get(v.blocks) || 0) + FIX.pcu[v.type]); } }
      if (s.t % 60 === 0) for (const [e, x] of sum) near(w.roads.load[e], x, 1e-6, 'load on road ' + e);
      for (const g of w.gate) for (const side of ['ext', 'int']) { let used = 0; for (const v of g.line[side]) { used += FIX.pcu[v.type]; if (v.last != null) assert.equal(v.blocks != null, used > FIX.bays / 2 + 1e-9); } }
    }
  }
  assert.ok(spilled > 0, 'a stress run should overflow a gate'); near(s.a.roads.load.reduce((a, b) => a + Math.abs(b), 0), 0, 1e-6, 'load at the end');
});
