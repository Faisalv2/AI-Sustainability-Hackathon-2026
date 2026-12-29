/* The Results and How it works pages. Results come from data/results.js, produced by tools/experiment.js. */
var Pages = (function () {
  'use strict';
  const SYS = { now: '#8a9490', rule: '#7fc4b3', opt: '#0b5c4d' }, f0 = v => Math.round(v).toLocaleString('en'), f1 = v => v.toFixed(1);
  const key = items => '<div class="key">' + items.map(([c, t]) => '<span><i style="background:' + c + '"></i>' + t + '</span>').join('') + '</div>';
  function bars(R) {
    const rates = [...new Set(R.map(r => r.p.ordersPerMin))], W = 900, H = 270, x0 = 40, gw = (W - x0) / rates.length, max = 1.2, y = v => 230 - v / max * 200; let s = '';
    [0, .4, .8, 1.2].forEach(v => { s += '<line x1="' + x0 + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#dde3e1"/><text x="0" y="' + (y(v) + 4) + '">' + v.toFixed(1) + '</text>'; });
    rates.forEach((n, i) => { const o = R.find(r => r.p.ordersPerMin === n && r.p.dispatch === 'optimiser'), q = R.find(r => r.p.ordersPerMin === n && r.p.dispatch === 'simple'), cx = x0 + gw * i + gw / 2;
      [[o.a.co2 / o.orders, SYS.now, 'Today'], [q.b.co2 / q.orders, SYS.rule, 'Scooters, simple rule'], [o.b.co2 / o.orders, SYS.opt, 'Scooters, optimiser']].forEach(([v, c, t], k) => { const x = cx - 63 + k * 43, h = 230 - y(v); s += '<path data-tip="' + t + ', ' + n + ' orders/min: ' + v.toFixed(2) + ' kg per order" d="M' + x + ' 230v' + -(h - 4) + 'q0-4 4-4h32q4 0 4 4v' + (h - 4) + 'z" fill="' + c + '"/><text class="v" x="' + (x + 20) + '" y="' + (y(v) - 6) + '" text-anchor="middle">' + v.toFixed(2) + '</text>'; });
      s += '<text x="' + cx + '" y="250" text-anchor="middle">' + n + ' orders/min</text><text x="' + cx + '" y="266" text-anchor="middle">' + o.p.scooters + ' scooters</text>'; });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="CO2 per order by demand level and system">' + s + '</svg>';
  }
  function share(R) {
    const W = 900, x = c => 50 + c / .8 * 800, y = v => 210 - v / 70 * 180; let s = '';
    [0, 20, 40, 60].forEach(v => { s += '<line x1="50" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="' + (v ? '#dde3e1' : '#8a9490') + '"/><text x="0" y="' + (y(v) + 4) + '">' + v + '%</text>'; });
    s += '<path d="M' + R.map(r => x(r.p.carShare) + ' ' + y(r.hi)).join('L') + 'L' + [...R].reverse().map(r => x(r.p.carShare) + ' ' + y(r.lo)).join('L') + 'z" fill="#0b5c4d" opacity=".14"/><path d="M' + R.map(r => x(r.p.carShare) + ' ' + y(r.cut)).join('L') + '" fill="none" stroke="#0b5c4d" stroke-width="2"/>';
    R.forEach(r => { s += '<circle cx="' + x(r.p.carShare) + '" cy="' + y(r.cut) + '" r="5" fill="#0b5c4d" stroke="#fff" stroke-width="2" data-tip="' + f0(r.p.carShare * 100) + '% drive: ' + f0(r.cut) + '% less CO2 (range ' + f0(r.lo) + ' to ' + f0(r.hi) + '%)"/><text class="v" x="' + x(r.p.carShare) + '" y="' + (y(r.hi) - 10) + '" text-anchor="middle">' + f0(r.cut) + '%</text><text x="' + x(r.p.carShare) + '" y="245" text-anchor="middle">' + f0(r.p.carShare * 100) + '%</text>'; });
    return '<svg viewBox="0 0 ' + W + ' 268" role="img" aria-label="CO2 saving by share of recipients who drive">' + s + '<text x="450" y="264" text-anchor="middle">Share of far recipients who drive to the gate</text></svg>';
  }
  const table = (head, rows, cls) => '<table class="' + (cls || '') + '"><thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table>';

  function results(el) {
    const D = RESULTS.demand, S = RESULTS.carshare, A = RESULTS.ablation, F = RESULTS.fleet, typ = D.find(r => r.p.ordersPerMin === 4 && r.p.dispatch === 'optimiser'), rule = D.find(r => r.p.ordersPerMin === 4 && r.p.dispatch === 'simple'), none = S.find(r => r.p.carShare === 0), name = { full: 'Full system', 'no preposition': 'Without forecast positioning', 'no shelf': 'Without shelves (courier waits for scooter)', 'simple rule': 'Simple rule in place of the optimiser', electric: 'Electric scooters' };
    el.innerHTML = '<h1>In simulation, coordination cuts delivery CO2 by about ' + f0(typ.cut) + '% at a typical lunch peak</h1><p>Average of ' + typ.n + ' random lunch hours, about ' + f0(typ.orders) + ' orders each, range ' + f0(typ.lo) + ' to ' + f0(typ.hi) + '%. Both systems receive the same orders, traffic and couriers, and every order is delivered before totals are compared. Demand levels are hypothetical, not measured at Qatar University.</p>' +
      '<h2>CO2 per order, kg</h2><div class="card">' + key([[SYS.now, 'Today'], [SYS.rule, 'Scooters with a simple rule'], [SYS.opt, 'Scooters with the optimiser']]) + bars(D) + '</div><p>Using campus scooters at all gives most of the saving: ' + f0(rule.cut) + '% with a simple rule. The optimiser raises it to ' + f0(typ.cut) + '% and brings average delivery time from ' + f0(rule.b.delivery) + ' down to ' + f0(typ.b.delivery) + ' minutes, the same as today.</p>' +
      '<h2>The result depends on how many people drive to the gate</h2><div class="card">' + share(S) + '</div><p>This is our most important unmeasured assumption. If nobody drove, the saving would fall to about ' + f0(none.cut) + '%, and in some runs the new system emits slightly more. The band shows the lowest and highest of ' + none.n + ' runs. A short survey at the gates would settle the real figure.</p>' +
      '<h2>What each part contributes</h2><div class="card">' + table(['Version', 'CO2 saving', 'Delivery, min', 'Slowest tenth over, min', 'Courier wait, min'], A.map(r => [name[r.label], f0(r.cut) + '%', f1(r.b.delivery), f1(r.b.p90), f1(r.b.gateWait)])) + '</div><p>Positioning idle scooters by forecast made no clear difference in our tests. We kept it visible and report it as it is. The learned arrival model cut the average arrival-time error from ' + f0(typ.etaRaw) + ' to ' + f0(typ.etaModel) + ' seconds.</p>' +
      '<h2>How many scooters are enough?</h2><div class="card">' + table(['Scooters at 4 orders/min', 'CO2 saving', 'Delivery, min', 'Slowest tenth over, min', 'Orders per round', 'Time in use'], F.map(r => [r.p.scooters, f0(r.cut) + '%', f1(r.b.delivery), f1(r.b.p90), f1(r.b.perTour), f0(r.b.utilisation * 100) + '%'])) + '</div><p>With six scooters CO2 still falls, but orders take about ' + f0(F[0].b.delivery) + ' minutes. Around 14 matches today\'s delivery time.</p>' +
      '<h2>Could easier delivery cancel the saving?</h2><p>If convenience led people to order more, emissions would rise. At a typical peak, orders would have to grow by about ' + f0(100 * (typ.a.co2 / typ.b.co2 - 1)) + '% before the new system emitted as much as today, assuming each extra order costs the current average.</p>';
    el.addEventListener('mousemove', ev => { const t = ev.target.closest('[data-tip]'), tip = document.getElementById('tip'); tip.hidden = !t; if (t) { tip.textContent = t.dataset.tip; tip.style.left = Math.min(innerWidth - 270, ev.clientX + 12) + 'px'; tip.style.top = ev.clientY + 14 + 'px'; } });
  }
  function method(el) {
    const F = Engine.FIX, link = (u, t) => '<a href="' + u + '" target="_blank" rel="noopener">' + t + '</a>';
    el.innerHTML = '<h1>Two copies of the same lunch hour, run side by side</h1><p>Both maps receive the same orders at the same second, the same background traffic and the same couriers. Only the way the last stretch is organised differs, so any difference in the totals comes from that.</p>' +
      '<h2>What happens to an order</h2><div class="card">' + table(['Step', 'Today', 'Coordinated'], [
        ['Courier reaches campus', 'Follows navigation to the building and is stopped at the gate on that route', 'Is told which gate to use, chosen for this order'],
        ['At the gate', 'Waits for the recipient', 'Leaves the parcel on a secure shelf, or hands it to the scooter'],
        ['Last stretch', 'The recipient walks, takes the shuttle or drives to the gate and back', 'A scooter brings it to the building, together with other orders and existing campus food orders'],
        ['Existing campus deliveries', 'Scooters carry on-campus orders only', 'The same on-campus orders, with spare space filled']], 'text') + '</div>' +
      '<h2>How the dispatcher decides</h2><p>When a courier enters the map, the dispatcher tries every open gate. For each gate it tries the five best-placed scooters and every position in their stop lists. Each option gets one cost, in seconds: scooter time, courier time, how long the order takes, lateness past 20 minutes, and CO2 converted to seconds. The cheapest option wins. That is why the nearest gate often loses.</p><p>Every 20 seconds it takes a few related orders out of the plan and tries to place them better. It keeps the new plan only if the total cost falls. This lets it react to closed gates and slower roads.</p>' +
      '<h2>What is AI here, and what is not</h2><div class="card">' + table(['Part', 'What it really is', 'Status'], [
        ['Gate, scooter and route choice', 'Search and optimisation: cheapest insertion plus large-neighbourhood search. It does not learn.', 'Working'],
        ['Courier arrival time', 'Machine learning: a small regression updated after each handover. It learns each gate\'s hidden security delay, which the dispatcher is never told.', 'Working, trained only on simulated handovers'],
        ['Demand forecast', 'Exponential smoothing, a standard statistical method.', 'Working, no clear benefit so far'],
        ['Forecasts from real order history, class timetables', 'Needs data from Qatar University and delivery companies.', 'Future']], 'text') + '</div>' +
      '<h2>How traffic works</h2><p>Every road has a free speed and a capacity. Speed falls in a straight line as the road fills with background traffic and with the simulated vehicles themselves, so recipients\' cars slow everyone down. Vehicles choose their fastest route again at each junction. Gate delay grows like a queue as more vehicles stand there.</p>' +
      '<h2>Assumptions</h2><div class="card">' + table(['Assumption', 'Value', 'Basis'], [
        ['Petrol', F.petrolKg + ' kg CO2 per litre', link('https://epa.gov/greenvehicles/greenhouse-gas-emissions-typical-passenger-vehicle-0', 'US EPA') + ': 8,887 g per gallon'],
        ['Car fuel use', 'About 10.6 L/100 km at 40 km/h, more in slow traffic', 'US EPA average of about 400 g per mile'],
        ['Car engine running while stopped', F.idleCar + ' L/hour, for ' + F.idleShareCar * 100 + '% of waiting time', link('https://afdc.energy.gov/files/pdfs/argonne_idling_handout.pdf', 'Argonne') + ': about 0.3 gal/hour. The share is our assumption'],
        ['Motorcycle and scooter fuel', 'About 2.45 L/100 km at 40 km/h', 'Published averages for ' + link('https://www.nimblefins.co.uk/node/557', '125cc scooters') + ', 2.1 to 2.5'],
        ['Electric scooter', F.kwhPerKm + ' kWh/km, ' + F.gridKg + ' kg CO2 per kWh', 'Our assumption for a gas-fired grid, not yet sourced'],
        ['Recipients who drive', '60% of those more than 400 m from the gate', 'Our assumption. Adjustable, tested from 0 to 80%'],
        ['Other far recipients', 'Walk, or use the shuttle beyond 1 km, charged no CO2', 'Chosen to favour today\'s system'],
        ['Courier vehicles', '80% motorcycles, 20% cars', 'Our assumption'],
        ['Orders per minute', '1.5 to 15', 'Hypothetical. No Qatar University delivery records were available'],
        ['Security check per gate', '15 to 75 seconds, random by gate', 'Hypothetical'],
        ['Roads, gates and buildings', CAMPUS.nodes.length + ' junctions, ' + CAMPUS.edges.length + ' road sections', 'OpenStreetMap contributors, through Overture Maps. Only Gate 1 is numbered in the data, so other gates carry compass names']], 'text') + '</div>' +
      '<h2>What the model leaves out</h2><ul><li>Driving outside the mapped area. It is the same order and courier in both systems.</li><li>Building shelves, making scooters, and the cost of running the service.</li><li>Trips where a student leaves campus to eat. Including them could raise the saving, but we have no data.</li><li>Accidents, rain, food temperature and riders\' breaks.</li></ul>' +
      '<p>Context: Qatar University had 26,174 registered students in 2025-2026 (' + link('https://www.qu.edu.qa/sites/default/files/2026-07/students-undergraduate-catalog-2026-2027-en.pdf#page=34', 'QU catalog') + '), and its General Services Department describes a free on-campus delivery service run with approved companies (' + link('https://www.qu.edu.qa/en-us/Offices/gsd/services', 'QU GSD') + ').</p>';
  }
  return { render() { if (typeof RESULTS !== 'undefined' && RESULTS) results(document.getElementById('results')); method(document.getElementById('method')); } };
})();
