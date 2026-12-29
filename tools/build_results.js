/* Condenses docs/results/*.json into data/results.js for the Results page. Usage: node tools/build_results.js */
const fs = require('fs'), path = require('path'), dir = path.join(__dirname, '../docs/results'), out = {};
const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) out[f.replace('.json', '')] = JSON.parse(fs.readFileSync(path.join(dir, f))).map(({ label, runs }) => {
  const cut = runs.map(r => 100 * (1 - r.b.co2 / r.a.co2)), m = (w, k) => +mean(runs.map(r => r[w][k])).toFixed(3), keys = ['co2', 'km', 'kmCourier', 'kmScooter', 'kmStudent', 'carTrips', 'delivery', 'p90', 'gateWait', 'recipient', 'perTour', 'utilisation', 'fuel', 'gateDelay', 'peakCars', 'stand', 'standCars'];
  return { label, p: runs[0].params, n: runs.length, orders: mean(runs.map(r => r.b.placed)), pending: Math.max(...runs.map(r => Math.max(r.a.pending, r.b.pending))), cut: mean(cut), lo: Math.min(...cut), hi: Math.max(...cut), etaRaw: mean(runs.map(r => r.eta.raw)), etaModel: mean(runs.map(r => r.eta.model)), a: Object.fromEntries(keys.map(k => [k, m('a', k)])), b: Object.fromEntries(keys.map(k => [k, m('b', k)])) };
});
fs.writeFileSync(path.join(__dirname, '../data/results.js'), 'var RESULTS = ' + JSON.stringify(out, (k, v) => typeof v === 'number' ? +v.toFixed(3) : v) + ';\n');
