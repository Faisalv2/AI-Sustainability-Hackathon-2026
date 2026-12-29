/* Page wiring: controls, clock, scoreboard and decision panel. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id), C = CAMPUS, el = (t, txt, cls) => { const e = document.createElement(t); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; };
  const SHORT = { G1: 'Gate 1', NE: 'NE gate', N: 'N gate', WU: 'W gate, upper', WL: 'W gate, lower', SW: 'SW gate' }; C.gates.forEach(g => { g.short = SHORT[g.id]; });
  const gname = i => C.gates[i].short, bname = i => C.buildings[i].name;
  const PRESETS = [['Off-peak', 1.5], ['Typical', 4], ['Busy', 6], ['Heavy', 10], ['Stress', 15]];
  const fleet = n => ({ ordersPerMin: n, scooters: Math.max(6, Math.ceil(3 * n) + 2), drivers: Math.max(60, 40 * n) });
  const SLIDERS = [
    ['ordersPerMin', 'Peak orders per minute', 0.5, 15, 0.5], ['traffic', 'Background traffic', 0, 1.5, 0.1, v => v < .3 ? 'light' : v < .9 ? 'normal' : v < 1.2 ? 'busy' : 'jammed'],
    ['gateCongestion', 'Gate congestion', 0, 1.2, 0.1, v => Math.round(v * 100) + '%'], ['scooters', 'Campus scooters', 2, 50, 1], ['capacity', 'Orders per scooter', 1, 10, 1],
    ['drivers', 'External couriers available', 20, 600, 20], ['shelf', 'Shelf slots per gate', 0, 30, 1], ['carShare', 'Far recipients who drive', 0, 1, 0.05, v => Math.round(v * 100) + '%'],
    ['maxDetour', 'Longest courier detour, km', 0, 10, 0.5], ['carbonPriority', 'Weight on carbon', 0, 5, 0.5, v => v + 'x']];
  let params = { ...Engine.DEFAULTS, closed: [], seed: 7 }, sim, playing = true, focusId = null, pinned = false, acc = 0, last = 0, shown = 0;
  const outs = {};

  function toggleGate(id) { const c = params.closed; if (c.includes(id)) params.closed = c.filter(x => x !== id); else if (c.length < C.gates.length - 1) params.closed = [...c, id]; sim.set('closed', params.closed); syncControls(); }
  const mapA = new MapView($('mapA'), toggleGate), mapB = new MapView($('mapB'), toggleGate);

  function setParam(k, v) { params[k] = v; sim.set(k, v); }
  function build() {
    PRESETS.forEach(([name, n]) => { const b = el('button', name + ', ' + n); b.dataset.n = n; b.onclick = () => { Object.assign(params, fleet(n)); restart(); }; $('presets').append(b); });
    SLIDERS.forEach(([k, label, min, max, step, fmt]) => { const d = el('div', null, 'ctl'), l = el('label'), o = el('output'), i = el('input'); i.type = 'range'; i.min = min; i.max = max; i.step = step; i.id = 's-' + k; l.htmlFor = i.id; l.append(el('span', label), o); i.oninput = () => { setParam(k, +i.value); o.textContent = fmt ? fmt(+i.value) : i.value; syncControls(); }; d.append(l, i); $('sliders').append(d); outs[k] = { i, o, fmt }; });
    for (const [id, key] of [['dispatch', 'dispatch'], ['power', 'scooterPower']]) $(id).querySelectorAll('button').forEach(b => { b.onclick = () => { params[key] = b.dataset.v; restart(); }; });
    C.gates.forEach(g => { const l = el('label'), i = el('input'); i.type = 'checkbox'; i.id = 'g-' + g.id; i.onchange = () => toggleGate(g.id); l.append(i, el('span', g.name)); $('gates').append(l); });
    for (const [k, t] of [['courier', 'Outside courier'], ['student', "Recipient's car"], ['walker', 'On foot or shuttle'], ['scooter', 'Campus scooter and its load']]) { const s = el('span', t); s.prepend(Icons.element(k, 32)); $('legend').append(s); }
    const gl = el('span', 'Couriers or parcels at the gate (click to close it)'); gl.prepend(el('span', '3', 'gate')); $('legend').append(gl);
    const gc = el('span', 'Cars queuing to collect'); gc.prepend(el('span', '2', 'gate cars')); $('legend').append(gc); const rd = el('span', 'Road slowed, then jammed'); rd.prepend(el('span', null, 'jam')); $('legend').append(rd);
    $('adjust').onclick = () => { const s = $('settings'); s.hidden = !s.hidden; $('adjust').setAttribute('aria-expanded', !s.hidden); };
    $('codes').onchange = ev => { mapA.codes = mapB.codes = ev.target.checked; };
    $('play').onclick = () => { if (sim.finished) restart(); else { playing = !playing; $('play').textContent = playing ? 'Pause' : 'Play'; } };
    $('reset').onclick = restart; $('finish').onclick = finish;
    document.querySelectorAll('.tabs button').forEach(b => { b.onclick = () => { document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b)); ['live', 'results', 'method'].forEach(t => { $(t).hidden = t !== b.dataset.tab; }); }; });
    $('feed').addEventListener('click', ev => { const li = ev.target.closest('li[data-o]'); if (li) { focusId = +li.dataset.o; pinned = true; why(); } });
  }
  function syncControls() {
    for (const k in outs) { const { i, o, fmt } = outs[k]; i.value = params[k]; o.textContent = fmt ? fmt(params[k]) : params[k]; }
    document.querySelectorAll('#presets button').forEach(b => { b.className = +b.dataset.n === params.ordersPerMin ? 'on' : ''; });
    document.querySelectorAll('#dispatch button').forEach(b => { b.className = b.dataset.v === params.dispatch ? 'on' : ''; }); document.querySelectorAll('#power button').forEach(b => { b.className = b.dataset.v === params.scooterPower ? 'on' : ''; });
    C.gates.forEach(g => { $('g-' + g.id).checked = !params.closed.includes(g.id); });
  }
  function restart() {
    sim = new Engine.Simulation({ ...params }); for (let i = 0; i < 1200; i++) sim.step();   /* the first orders are still being cooked, so start twenty minutes in */
    playing = true; pinned = false; focusId = null; shown = 0; $('play').textContent = 'Pause'; $('feed').textContent = ''; mapA.stamp = mapB.stamp = null; syncControls(); panel(true);
  }
  function finish() { const b = $('finish'); b.textContent = 'Working...'; b.disabled = true; const go = () => { const t0 = performance.now(); while (!sim.finished && performance.now() - t0 < 60) for (let i = 0; i < 20 && !sim.finished; i++) sim.step(); if (sim.finished) { b.textContent = 'Skip to the end'; b.disabled = false; } else setTimeout(go); }; go(); }

  const time = t => { const m = 690 + Math.floor(t / 60); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const f0 = v => Math.round(v).toLocaleString('en'), f1 = v => v.toFixed(1), pct = v => Math.round(v * 100) + '%';

  const standing = w => w.gate.reduce((n, g) => n + g.line.ext.length + g.line.int.length, 0);
  function score() {
    const a = sim.a.summary(), b = sim.b.summary(), max = Math.max(a.co2, b.co2, 0.001), box = $('co2bars'); box.textContent = '';
    for (const [n, r, col] of [['Today', a, '--courier'], ['Coordinated', b, '--teal']]) { const d = el('div', null, 'bar'), t = el('div', null, 'track'), i = el('i'); i.style.width = 100 * r.co2 / max + '%'; i.style.background = 'var(' + col + ')'; t.append(i); d.append(el('span', n), t, el('b', f0(r.co2) + ' kg')); box.append(d); }
    const h = $('headline'), cut = Math.round(100 * (1 - b.co2 / Math.max(a.co2, 1e-9))); h.textContent = ''; h.append(el('strong', Math.abs(cut) + '%', cut < 0 ? 'more-co2' : ''), el('b', cut >= 0 ? 'less CO2' : 'more CO2'), sim.finished ? 'Final, after all ' + a.placed + ' orders. Simulated demand.' : 'Running total. Simulated demand.');
    const k = $('kpis'); k.textContent = '';
    for (const [n, x, y, unit] of [["Recipients' car trips", f0(a.carTrips), f0(b.carTrips), ''], ["Recipient's own time", a.done && f0(a.recipient), b.done && f0(b.recipient), 'min'], ['Courier wait at gate', f1(a.gateWait), f1(b.gateWait), 'min'], ['Vehicles at the gates now', String(standing(sim.a)), String(standing(sim.b)), ''], ['Order to hand', a.done && f0(a.delivery), b.done && f0(b.delivery), 'min']]) {
      const d = el('div', null, 'kpi'), v = el('div'); if (x === 0 || y === 0) v.append(el('small', 'none delivered yet')); else v.append(el('span', x, 'a'), el('span', 'to', 'to'), el('span', y, 'b'), el('small', unit ? ' ' + unit : '')); d.append(el('span', n), v); k.append(d); }
    const kg = v => f1(v), rows = [
      ['CO2 from couriers, kg', a.co2Courier, b.co2Courier, kg, -1], ["CO2 from recipients' cars, kg", a.co2Student, b.co2Student, kg, -1], ['CO2 from campus scooters, kg', a.co2Scooter, b.co2Scooter, kg, -1], ['Fuel, litres', a.fuel, b.fuel, f1, -1],
      ['All vehicle distance, km', a.km, b.km, f0, -1], ['Courier distance, km', a.kmCourier, b.kmCourier, f0, -1], ['Campus scooter distance, km', a.kmScooter, b.kmScooter, f0, -1],
      ['Most cars at one gate at once', a.peakCars, b.peakCars, f0, -1], ['Queue delay per gate visit, s', a.gateDelay, b.gateDelay, f0, -1], ['Vehicle-minutes standing at gates', a.stand, b.stand, f0, -1],
      ['Orders delivered', a.done, b.done, f0, 0], ['Orders in progress', a.pending, b.pending, f0, 0], ['Scooter time in use', a.utilisation, b.utilisation, pct, 0], ['Orders per scooter round', a.perTour, b.perTour, f1, 1]];
    const tb = $('table').tBodies[0]; tb.textContent = '';
    for (const [n, x, y, f, dir] of rows) { const tr = el('tr'), d = y - x, c = el('td', f === pct ? (d >= 0 ? '+' : '-') + Math.round(Math.abs(d) * 100) + ' pts' : f(x) === f(y) ? 'same' : (d >= 0 ? '+' : '-') + f(Math.abs(d))); if (dir && f(x) !== f(y)) c.className = d * dir > 0 ? 'better' : 'worse'; tr.append(el('td', n), el('td', f(x)), el('td', f(y)), c); tb.append(tr); }
  }

  const job = id => sim.b.jobs.find(j => j.o.id === id && j.state !== 'done');
  function why() {
    const ev = [...sim.b.brain.events].reverse(), e = pinned ? ev.find(x => x.order === focusId && x.options) : ev.find(x => x.options), w = $('why'), head = $('latest'); w.textContent = ''; if (!e) { head.textContent = 'Waiting for the first courier to approach campus.'; return; }
    focusId = e.order; const best = e.options[0], us = e.options.find(o => o.gate === e.usual);
    head.textContent = e.brand + ' order for ' + bname(e.b) + ': ' + gname(e.gate) + (e.gate !== e.usual ? ' instead of ' + gname(e.usual) : '') + ', scooter ' + e.scooter + (e.with ? ' with ' + e.with + (e.with > 1 ? ' other orders.' : ' other order.') : '.');
    if (!e.options.length) { w.append(el('p', 'Simple rule: ' + gname(e.gate) + ' because it is on the navigation route, then the scooter with the shortest list, ' + e.scooter + '. No alternatives were compared.')); return; }
    let s = '';
    if (e.gate !== e.usual && us) { const dk = us.courierKm - best.courierKm, sk = us.scooterKm - best.scooterKm, dt = us.eta - best.eta, bits = []; if (Math.abs(dk) >= .1) bits.push(f1(Math.abs(dk)) + ' km ' + (dk > 0 ? 'less' : 'more') + ' for the courier'); if (Math.abs(sk) >= .1) bits.push(f1(Math.abs(sk)) + ' km ' + (sk > 0 ? 'less' : 'more') + ' for the scooter'); if (Math.abs(dt) >= .5) bits.push(f1(Math.abs(dt)) + ' min ' + (dt > 0 ? 'sooner' : 'later')); s += 'Navigation would have used ' + gname(e.usual) + '. This choice is ' + (bits.join(', ') || 'slightly cheaper overall') + '.'; }
    else s += 'The usual gate was also the best one this time.';
    w.append(el('p', s)); const t = el('table'), hd = el('tr'); ['Gate', 'Courier km', 'Added scooter km', 'Arrives in', 'Cost'].forEach(x => hd.append(el('th', x))); t.append(hd);
    e.options.slice(0, 5).forEach((o, i) => { const tr = el('tr', null, i ? '' : 'pick'); [gname(o.gate), f1(o.courierKm), f1(o.scooterKm), f0(o.eta) + ' min', f0(o.score)].forEach(x => tr.append(el('td', x))); t.append(tr); }); w.append(t);
  }
  function say(e) {
    if (e.type === 'assign') return 'Order ' + e.order + ' to ' + gname(e.gate) + (e.gate !== e.usual ? ' instead of ' + gname(e.usual) : '') + '. ' + e.scooter + (e.joined ? ' adds it to its round' : ' starts a round') + (e.with ? ' with ' + e.with + ' more' : '') + '.';
    if (e.type === 'simple') return 'Order ' + e.order + ' to ' + gname(e.gate) + ', scooter ' + e.scooter + '.';
    if (e.type === 'reroute') return 'Order ' + e.order + ' re-planned: ' + gname(e.gate) + ', scooter ' + e.scooter + '.';
    if (e.type === 'switch') return 'Better plan found. Order ' + e.order + ' moves from ' + gname(e.from) + ' to ' + gname(e.gate) + '.';
    if (e.type === 'swap') return 'Better plan found. Order ' + e.order + ' passes from ' + e.fromScooter + ' to ' + e.scooter + '.';
    return e.scooter + ' waits at ' + gname(e.gate) + ': about ' + f0(e.need) + ' orders forecast there.';
  }
  function feed() {
    const ev = sim.b.brain.events, fresh = ev.filter(e => (e.seq ??= ++seq) > shown), list = $('feed'); if (!fresh.length) return; shown = seq;
    fresh.slice(-40).forEach(e => { const li = el('li'); if (e.order != null) li.dataset.o = e.order; li.append(el('time', time(e.t)), el('span', say(e))); list.prepend(li); }); while (list.children.length > 60) list.lastChild.remove();
  }
  let seq = 0;
  function learned() {
    const br = sim.b.brain, m = br.eta.mae, s = br.stats, box = $('learned'); box.textContent = ''; if (params.dispatch === 'simple') { box.append(el('p', 'Nothing: the simple rule does not learn.')); return; }
    if (m.n > 4) box.append(el('p', 'Courier arrival times: after ' + m.n + ' handovers the average error is ' + f0(m.model) + ' s, against ' + f0(m.raw) + ' s for the drive-time estimate alone.'));
    const w = br.eta.w.slice(2), hi = w.indexOf(Math.max(...w)); if (m.n > 15) box.append(el('p', 'Slowest handover so far: ' + gname(hi) + ', about ' + f0(w[hi]) + ' s per courier for the check and drop-off.'));
    box.append(el('p', 'Forecast for the next 10 minutes: about ' + f0(br.forecast.next(10) * 10) + ' couriers arriving.')); box.append(el('p', s.improvements + ' of ' + s.replans + ' re-planning attempts found a better plan. ' + s.gateChanged + ' of ' + s.decisions + ' orders were sent to a different gate than navigation would use.'));
  }
  function panel(all) { $('clock').textContent = time(sim.t); score(); feed(); if (!pinned || all) why(); learned(); if (sim.finished) { $('play').textContent = 'Play again'; } }

  let tick = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!$('live').hidden) {
      if (playing && !sim.finished) { acc += dt * +$('speed').value; const t0 = performance.now(); while (acc >= 1 && performance.now() - t0 < 24) { sim.step(); acc -= 1; } if (acc > 30) acc = 0; }
      const f = focusId != null ? job(focusId) : null; if (pinned && !f) pinned = false;
      mapA.draw(sim.a, null); mapB.draw(sim.b, f); if (++tick % 20 === 0) panel();
    }
    requestAnimationFrame(frame);
  }
  build(); restart(); Pages.render(); window.APP = { get sim() { return sim; } }; requestAnimationFrame(t => { last = t; frame(t); });
})();
