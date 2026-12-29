/* Batch experiments: node tools/experiment.js <name> [seeds]. Runs seeds in parallel processes and prints mean and range. */
'use strict';
const { fork } = require('child_process'), os = require('os'), fs = require('fs'), path = require('path');
if (process.argv[2] === '--worker') {
  const { Simulation } = require('../src/engine.js');
  process.on('message', p => { const s = new Simulation(p), r = s.run(); r.brain = s.b.brain.stats; r.eta = s.b.brain.eta.mae; r.params = p; process.send(r); });
} else {
  const D = n => ({ ordersPerMin: n, drivers: Math.max(60, 40 * n), scooters: Math.max(6, Math.ceil(3 * n) + 2) });
  const SETS = {
    demand: [1.5, 4, 6, 10, 15].flatMap(n => ['optimiser', 'simple'].map(d => [n + '/min ' + d, { ...D(n), dispatch: d }])),
    carshare: [0, .1, .2, .4, .6, .8].map(c => ['drive share ' + c, { carShare: c }]),
    ablation: [['full', {}], ['no preposition', { preposition: false }], ['no shelf', { shelf: 0 }], ['simple rule', { dispatch: 'simple' }], ['electric', { scooterPower: 'electric' }]],
    fleet: [6, 8, 10, 14, 20].map(n => ['scooters ' + n, { scooters: n }]),
    traffic: [0.2, 0.7, 1, 1.4].map(n => ['traffic ' + n, { traffic: n }])
  };
  const name = process.argv[2] || 'demand', seeds = +(process.argv[3] || 5), jobs = [];
  SETS[name].forEach(([label, p], k) => { for (let s = 1; s <= seeds; s++) jobs.push({ k, label, p: { ...p, seed: s } }); });
  const res = SETS[name].map(([label]) => ({ label, runs: [] })); let open = Math.min(os.cpus().length, 4), next = 0;
  const report = () => {
    const f = (runs, get) => { const v = runs.map(get), m = v.reduce((a, b) => a + b, 0) / v.length; return m; };
    console.log(['case', 'orders', 'CO2 now', 'CO2 new', 'cut % (range)', 'km now', 'km new', 'car trips', 'scoot km +', 'courier km +', 'deliv now', 'deliv new', 'p90 new', 'wait now', 'wait new', 'util', 'per tour', 'ETA raw/model s'].join(' | '));
    res.forEach(r => { const R = r.runs, cut = R.map(x => 100 * (1 - x.b.co2 / x.a.co2));
      console.log([r.label, f(R, x => x.b.placed).toFixed(0) + (R.some(x => x.a.pending || x.b.pending) ? ' (pending!)' : ''), f(R, x => x.a.co2).toFixed(0), f(R, x => x.b.co2).toFixed(0), f(R, x => 100 * (1 - x.b.co2 / x.a.co2)).toFixed(0) + ' (' + Math.min(...cut).toFixed(0) + '..' + Math.max(...cut).toFixed(0) + ')', f(R, x => x.a.km).toFixed(0), f(R, x => x.b.km).toFixed(0), f(R, x => x.a.carTrips).toFixed(0), f(R, x => x.b.kmScooter - x.a.kmScooter).toFixed(0), f(R, x => x.b.kmCourier - x.a.kmCourier).toFixed(0), f(R, x => x.a.delivery).toFixed(1), f(R, x => x.b.delivery).toFixed(1), f(R, x => x.b.p90).toFixed(1), f(R, x => x.a.gateWait).toFixed(1), f(R, x => x.b.gateWait).toFixed(1), f(R, x => x.b.utilisation).toFixed(2), f(R, x => x.b.perTour).toFixed(1), f(R, x => x.eta.raw).toFixed(0) + '/' + f(R, x => x.eta.model).toFixed(0)].join(' | ')); });
    fs.mkdirSync(path.join(__dirname, '../docs/results'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, '../docs/results/' + name + '.json'), JSON.stringify(res.map(r => ({ label: r.label, runs: r.runs.map(({ params, a, b, eta, brain }) => ({ params, a, b, eta, brain })) })), (k, v) => typeof v === 'number' ? +v.toFixed(3) : v));
  };
  for (let i = 0, n = open; i < n; i++) {
    const c = fork(__filename, ['--worker']); let cur; const go = () => { if (next >= jobs.length) { c.disconnect(); if (!--open) report(); return; } cur = jobs[next++]; c.send(cur.p); };
    c.on('message', r => { res[cur.k].runs.push(r); go(); }); go();
  }
}
