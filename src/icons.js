/* Vehicle icons, drawn as vectors in a 32 x 24 box facing right. Used on the maps and in the legend. */
var Icons = (function () {
  'use strict';
  const COLOR = { courier: '#a81a42', student: '#d17c00', scooter: '#008c7a', walker: '#5f6664' };
  /* `x` widens every stroke: used once in white for the outline, then with 0 in colour. */
  const draw = {
    courier(g, x) {   /* motorbike with rider and delivery box */
      const s = (w, ...p) => { g.lineWidth = w + x; g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.stroke(); }, ring = (cx, cy, r, w) => { g.lineWidth = w + x; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke(); };
      ring(7, 18.5, 3.6, 2.2); ring(25.5, 18.5, 3.6, 2.2);
      s(3.2, [8, 17], [13, 14.6], [20, 14.6]); s(2, [20, 13], [25.5, 18.5]); s(2, [20.6, 14], [21.4, 9.4], [23.6, 9]);
      s(3.6, [15.6, 8.4], [13.6, 13]); s(2, [16, 8.6], [21, 10.4]); s(2.6, [13.8, 13.4], [18, 14.4], [17.2, 18.6]);
      g.beginPath(); g.arc(17, 4, 2.9 + x / 2, 0, 7); g.fill();
      g.beginPath(); g.roundRect(3 - x / 2, 4.6 - x / 2, 8.4 + x, 8.2 + x, 1.4); g.fill();
    },
    scooter(g, x) {   /* step-through scooter */
      const ring = (cx, cy) => { g.lineWidth = 2.2 + x; g.beginPath(); g.arc(cx, cy, 3, 0, 7); g.stroke(); };
      ring(8, 19); ring(25, 19);
      g.lineWidth = 1.6 + x; g.beginPath(); g.moveTo(3.6, 16.4); g.quadraticCurveTo(4, 10.4, 9, 10.2); g.lineTo(14.4, 10.2); g.quadraticCurveTo(14.8, 15.6, 17.4, 15.8); g.lineTo(20, 15.6); g.lineTo(22, 8); g.lineTo(24.2, 8); g.lineTo(26, 15.4); g.lineTo(23, 15.6); g.lineTo(21.4, 18.4); g.lineTo(12.4, 18.4); g.quadraticCurveTo(11, 14.6, 7.6, 14.8); g.closePath(); g.fill(); g.stroke();
      g.lineWidth = 2.6 + x; g.beginPath(); g.moveTo(5.6, 8); g.lineTo(14, 8); g.stroke();
      g.lineWidth = 2 + x; g.beginPath(); g.moveTo(23, 8.6); g.lineTo(22, 4.4); g.lineTo(18.8, 4.8); g.stroke();
    },
    student(g, x) {   /* car */
      g.lineWidth = 1.4 + x; g.beginPath(); g.moveTo(3, 17); g.lineTo(3, 12.6); g.lineTo(8, 11.4); g.lineTo(11.6, 6.6); g.lineTo(20.4, 6.6); g.lineTo(24.4, 11.4); g.lineTo(29, 12.8); g.lineTo(29, 17); g.closePath(); g.fill(); g.stroke();
      if (!x) { g.save(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(10.8, 11); g.lineTo(13, 8.2); g.lineTo(15.2, 8.2); g.lineTo(15.2, 11); g.closePath(); g.fill(); g.beginPath(); g.moveTo(17, 11); g.lineTo(17, 8.2); g.lineTo(19.6, 8.2); g.lineTo(22, 11); g.closePath(); g.fill(); g.restore(); }
      for (const cx of [9, 23]) { g.beginPath(); g.arc(cx, 17.4, 3 + x / 2, 0, 7); g.fill(); if (!x) { g.save(); g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, 17.4, 1.2, 0, 7); g.fill(); g.restore(); } }
    },
    walker(g, x) { g.beginPath(); g.arc(16, 6, 3 + x / 2, 0, 7); g.fill(); g.lineWidth = 5 + x; g.beginPath(); g.moveTo(16, 12.6); g.lineTo(16, 16); g.stroke(); g.lineWidth = 2 + x; g.beginPath(); g.moveTo(14.8, 16); g.lineTo(14.4, 21.6); g.moveTo(17.2, 16); g.lineTo(17.6, 21.6); g.stroke(); }
  };
  const cache = {};
  function sprite(kind, width, left, ratio) {
    const key = [kind, width, left, ratio].join(); if (cache[key]) return cache[key];
    const c = document.createElement('canvas'), k = width / 32 * ratio; c.width = Math.ceil(36 * k); c.height = Math.ceil(28 * k); const g = c.getContext('2d');
    g.setTransform(left ? -k : k, 0, 0, k, left ? 34 * k : 2 * k, 2 * k); g.lineCap = g.lineJoin = 'round';
    for (const [col, x] of [['#fff', 2.4], [COLOR[kind], 0]]) { g.fillStyle = g.strokeStyle = col; draw[kind](g, x); }
    return cache[key] = c;
  }
  /* Draws an icon centred on x, y (CSS pixels). */
  function stamp(g, kind, x, y, width, left, ratio) { const s = sprite(kind, width, left, ratio), w = s.width / ratio, h = s.height / ratio; g.drawImage(s, x - w / 2, y - h / 2, w, h); }
  function element(kind, width) { const r = Math.max(2, window.devicePixelRatio || 1), s = sprite(kind, width, false, r), c = document.createElement('canvas'); c.width = s.width; c.height = s.height; c.style.width = s.width / r + 'px'; c.style.height = s.height / r + 'px'; c.getContext('2d').drawImage(s, 0, 0); c.className = 'icon'; return c; }
  return { COLOR, stamp, element };
})();
