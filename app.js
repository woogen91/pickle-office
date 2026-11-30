/* 피클 합동 비서실 — app.js
 * 오피스 맵 · 캐릭터 산책 · 대사 말풍선 · 현황판과 메모(localStorage)
 */
(function () {
  'use strict';

  window.addEventListener('error', function (e) {
    window.__officeError = (e && (e.message || (e.error && e.error.message))) || 'unknown error';
  });

  var W = 960, H = 600;

  /* ---------------------------------------------------------------- canvas */
  var canvas = document.getElementById('office');
  var ctx = canvas.getContext('2d');
  var bubbleLayer = document.getElementById('bubbles');
  var panel = document.getElementById('panel');
  var live = document.createElement('p');
  live.className = 'sr-only';
  live.setAttribute('aria-live', 'polite');
  document.body.appendChild(live);

  function fitCanvas() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  fitCanvas();
  window.addEventListener('resize', fitCanvas);

  function rr(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    r = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function shadow(x, y, rx, ry, a) {
    ctx.save();
    ctx.fillStyle = 'rgba(116,82,48,' + (a || 0.15) + ')';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  /* ---------------------------------------------------------------- layout */
  var FURN = {
    deskA:  { x: 90,  y: 112, w: 200, h: 84 },
    deskB:  { x: 670, y: 112, w: 200, h: 84 },
    table:  { cx: 480, cy: 322, rx: 106, ry: 62 },
    bar:    { x: 78,  y: 432, w: 234, h: 60 },
    sofa:   { x: 692, y: 450, w: 206, h: 56 },
    plantL: { x: 44,  y: 196, w: 38,  h: 38 },
    plantR: { x: 878, y: 196, w: 38,  h: 38 }
  };

  var SPOTS = {
    deskA:   { x: 190, y: 244 },
    deskB:   { x: 770, y: 244 },
    coffee:  [{ x: 148, y: 538 }, { x: 244, y: 538 }],
    meeting: [{ x: 352, y: 322 }, { x: 608, y: 322 }],
    sofa:    [{ x: 748, y: 478 }, { x: 848, y: 478 }]
  };

  var FLOOR_POINTS = [
    { x: 330, y: 156 }, { x: 640, y: 156 }, { x: 480, y: 206 },
    { x: 340, y: 545 }, { x: 480, y: 522 }, { x: 640, y: 470 },
    { x: 560, y: 200 }, { x: 420, y: 520 }
  ];

  /* ------------------------------------------------------------ navigation */
  var CS = 1.4;               // 캐릭터 크기 배율
  var CELL = 20;
  var GW = Math.ceil(W / CELL), GH = Math.ceil(H / CELL);
  var blocked = new Uint8Array(GW * GH);
  var solids = [];

  (function buildNav() {
    var rects = [
      FURN.deskA, FURN.deskB, FURN.bar, FURN.sofa, FURN.plantL, FURN.plantR,
      { x: FURN.table.cx - FURN.table.rx, y: FURN.table.cy - FURN.table.ry, w: FURN.table.rx * 2, h: FURN.table.ry * 2 }
    ];
    var INFLATE = 19;
    solids = rects.map(function (r) {
      return { x: r.x - INFLATE, y: r.y - INFLATE, w: r.w + INFLATE * 2, h: r.h + INFLATE * 2 };
    });
    for (var gy = 0; gy < GH; gy++) {
      for (var gx = 0; gx < GW; gx++) {
        var x = gx * CELL + CELL / 2, y = gy * CELL + CELL / 2;
        var b = (x < 30 || x > W - 30 || y < 74 || y > H - 32);
        if (!b) {
          for (var i = 0; i < solids.length; i++) {
            var s = solids[i];
            if (x > s.x && x < s.x + s.w && y > s.y && y < s.y + s.h) { b = true; break; }
          }
        }
        blocked[gy * GW + gx] = b ? 1 : 0;
      }
    }
  })();

  function pointBlocked(x, y) {
    if (x < 28 || x > W - 28 || y < 70 || y > H - 30) return true;
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (x > s.x + 2 && x < s.x + s.w - 2 && y > s.y + 2 && y < s.y + s.h - 2) return true;
    }
    return false;
  }

  function lineFree(x0, y0, x1, y1) {
    var d = Math.hypot(x1 - x0, y1 - y0);
    var n = Math.max(2, Math.ceil(d / 7));
    for (var i = 1; i <= n; i++) {
      var t = i / n;
      if (pointBlocked(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false;
    }
    return true;
  }

  function cellFree(gx, gy) {
    return gx >= 0 && gy >= 0 && gx < GW && gy < GH && !blocked[gy * GW + gx];
  }

  function nearestFree(gx, gy) {
    if (cellFree(gx, gy)) return [gx, gy];
    for (var r = 1; r < 8; r++) {
      for (var dy = -r; dy <= r; dy++) {
        for (var dx = -r; dx <= r; dx++) {
          if (cellFree(gx + dx, gy + dy)) return [gx + dx, gy + dy];
        }
      }
    }
    return null;
  }

  function findPath(sx, sy, tx, ty) {
    if (Math.hypot(tx - sx, ty - sy) < 5) return [];
    var s = nearestFree(Math.floor(sx / CELL), Math.floor(sy / CELL));
    var g = nearestFree(Math.floor(tx / CELL), Math.floor(ty / CELL));
    if (!s || !g) return [{ x: tx, y: ty }];
    var start = s[1] * GW + s[0], goal = g[1] * GW + g[0];
    var open = [start];
    var came = new Int32Array(GW * GH).fill(-1);
    var gScore = new Float32Array(GW * GH).fill(Infinity);
    var closed = new Uint8Array(GW * GH);
    gScore[start] = 0;
    var f = new Float32Array(GW * GH).fill(Infinity);
    f[start] = Math.hypot(s[0] - g[0], s[1] - g[1]);

    function hx(i) {
      var ax = i % GW, ay = (i - ax) / GW;
      var dx = Math.abs(ax - g[0]), dy = Math.abs(ay - g[1]);
      return (dx + dy) + (Math.SQRT2 - 2) * Math.min(dx, dy);
    }

    var guard = 0;
    while (open.length && guard++ < 6000) {
      // pick lowest f
      var bi = 0;
      for (var i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
      var cur = open.splice(bi, 1)[0];
      if (cur === goal) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      var cx = cur % GW, cy = (cur - cx) / GW;
      for (var k = 0; k < 8; k++) {
        var dxs = [0, 1, 1, 1, 0, -1, -1, -1][k];
        var dys = [-1, -1, 0, 1, 1, 1, 0, -1][k];
        var nx = cx + dxs, ny = cy + dys;
        if (!cellFree(nx, ny)) continue;
        if (dxs && dys && (!cellFree(cx + dxs, cy) || !cellFree(cx, cy + dys))) continue;
        var ni = ny * GW + nx;
        if (closed[ni]) continue;
        var step = (dxs && dys) ? Math.SQRT2 : 1;
        var ng = gScore[cur] + step;
        if (ng < gScore[ni]) {
          gScore[ni] = ng;
          came[ni] = cur;
          f[ni] = ng + hx(ni);
          if (open.indexOf(ni) === -1) open.push(ni);
        }
      }
    }

    if (came[goal] === -1 && goal !== start) return [{ x: tx, y: ty }];

    var cells = [];
    var node = goal;
    var hops = 0;
    while (node !== start && node !== -1 && hops++ < 400) {
      cells.push(node);
      node = came[node];
    }
    cells.reverse();
    var pts = [{ x: sx, y: sy }];
    for (var j = 0; j < cells.length; j++) {
      var cxx = cells[j] % GW;
      pts.push({ x: cxx * CELL + CELL / 2, y: ((cells[j] - cxx) / GW) * CELL + CELL / 2 });
    }
    pts.push({ x: tx, y: ty });

    // string pulling
    var out = [];
    var idx = 0;
    while (idx < pts.length - 1) {
      var far = pts.length - 1;
      while (far > idx + 1 && !lineFree(pts[idx].x, pts[idx].y, pts[far].x, pts[far].y)) far--;
      out.push(pts[far]);
      idx = far;
    }
    // drop the first node when it is just the start
    return out;
  }

  /* ---------------------------------------------------------------- agents */
  function Agent(id, name, x, y) {
    return {
      id: id, name: name, x: x, y: y,
      risk: 0, speed: 86, facing: 1,
      path: [], pendingState: 'wander', onArrive: null,
      state: 'work', walkPhase: 0,
      blink: 0, nextBlink: 2 + Math.random() * 3,
      idle: 5 + Math.random() * 5, chat: 8 + Math.random() * 8,
      pauseUntil: 0, rest: false, hold: 0,
      bubbleEl: null, bubbleTimer: 0
    };
  }

  var A = Agent('A', '김비서', SPOTS.deskA.x, SPOTS.deskA.y);
  var B = Agent('B', '수환 비서', SPOTS.deskB.x, SPOTS.deskB.y);

  var LABEL = {
    work: '책상에서 집중 중',
    coffee: '커피 타임 ☕',
    meeting: '회의 중 🤝',
    rest: '충전 중 😴',
    wander: '사무실 산책 중',
    walk: '이동 중…'
  };

  /* --------------------------------------------------------------- bubbles */
  function say(a, text, ms) {
    clearTimeout(a.bubbleTimer);
    if (a.bubbleEl && a.bubbleEl.parentNode) a.bubbleEl.remove();
    var el = document.createElement('div');
    el.className = 'bubble ' + (a.id === 'B' ? 'b' : 'a');
    el.textContent = text;
    bubbleLayer.appendChild(el);
    a.bubbleEl = el;
    positionBubble(a);
    requestAnimationFrame(function () { el.classList.add('in'); });
    live.textContent = a.name + ': ' + text;
    a.hold = (ms || 3000) / 1000 + 1.2;
    a.bubbleTimer = setTimeout(function () {
      if (a.bubbleEl !== el) return;
      el.classList.remove('in');
      setTimeout(function () { if (el.parentNode) el.remove(); }, 240);
      a.bubbleEl = null;
    }, ms || 3000);
  }

  function positionBubble(a) {
    if (!a.bubbleEl) return;
    var other = a.id === 'A' ? B : A;
    var lift = (other.bubbleEl && Math.abs(a.x - other.x) < 210) ? (a.id === 'B' ? 52 : 0) : 0;
    var left = Math.min(Math.max(a.x, 92), W - 92);
    a.bubbleEl.style.left = (left / W * 100) + '%';
    a.bubbleEl.style.top = ((a.y - (52 * CS + 16) - lift) / H * 100) + '%';
  }

  /* ------------------------------------------------------------- movement */
  function moveTo(a, spot, state, cb) {
    a.pendingState = state || 'wander';
    a.onArrive = function () {
      a.state = a.pendingState;
      if (cb) cb();
    };
    a.path = findPath(a.x, a.y, spot.x, spot.y);
    if (!a.path.length) {
      a.state = a.pendingState;
      a.onArrive = null;
      if (cb) cb();
    } else {
      a.state = 'walk';
    }
  }

  function stepAgent(a, dt) {
    if (!a.path.length) return;
    var node = a.path[0];
    var dx = node.x - a.x, dy = node.y - a.y;
    var d = Math.hypot(dx, dy);
    var move = a.speed * dt;
    if (d <= move || d < 0.6) {
      a.x = node.x;
      a.y = node.y;
      a.path.shift();
      if (!a.path.length && a.onArrive) {
        var cb = a.onArrive;
        a.onArrive = null;
        cb();
      }
    } else {
      a.x += dx / d * move;
      a.y += dy / d * move;
      if (Math.abs(dx) > 0.3) a.facing = dx < 0 ? -1 : 1;
      a.walkPhase += dt * 11;
    }
  }

  function spotFor(a, kind) {
    var other = a.id === 'A' ? B : A;
    if (kind === 'desk') return a.id === 'A' ? SPOTS.deskA : SPOTS.deskB;
    if (kind === 'coffee') {
      var p = SPOTS.coffee[0], q = SPOTS.coffee[1];
      return Math.hypot(p.x - other.x, p.y - other.y) >= Math.hypot(q.x - other.x, q.y - other.y) ? p : q;
    }
    if (kind === 'sofa') {
      var s1 = SPOTS.sofa[0], s2 = SPOTS.sofa[1];
      return Math.hypot(s1.x - other.x, s1.y - other.y) >= Math.hypot(s2.x - other.x, s2.y - other.y) ? s1 : s2;
    }
    if (kind === 'meeting') {
      return a.id === 'A' ? SPOTS.meeting[0] : SPOTS.meeting[1];
    }
    return SPOTS.deskA;
  }

  /* ------------------------------------------------------------------ mode */
  var mode = 'free';
  var buttons = Array.prototype.slice.call(document.querySelectorAll('.ctrl[data-mode]'));

  function setMode(next) {
    mode = (mode === next) ? 'free' : next;
    buttons.forEach(function (b) {
      var on = b.getAttribute('data-mode') === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    if (mode !== 'free') { setRest(A, false, true); setRest(B, false, true); }

    if (mode === 'focus') {
      moveTo(A, SPOTS.deskA, 'work', function () { A.idle = 10 + Math.random() * 6; });
      moveTo(B, SPOTS.deskB, 'work', function () { B.idle = 10 + Math.random() * 6; });
      setTimeout(function () { say(A, '집중 모드 🔥'); }, 420);
      setTimeout(function () { say(B, '조용히 일할게요 ✍️'); }, 1500);
    } else if (mode === 'coffee') {
      moveTo(A, spotFor(A, 'coffee'), 'coffee', function () { A.idle = 9; });
      moveTo(B, spotFor(B, 'coffee'), 'coffee', function () { B.idle = 9; });
      setTimeout(function () { say(A, '커피 한 잔 할래?'); }, 1100);
      setTimeout(function () { say(B, '좋아, 잠깐 쉬자 ☕'); }, 2400);
    } else if (mode === 'meeting') {
      moveTo(A, spotFor(A, 'meeting'), 'meeting', function () { A.idle = 99; meetTimer = 0.6; });
      moveTo(B, spotFor(B, 'meeting'), 'meeting', function () { B.idle = 99; meetTimer = 1.8; });
      setTimeout(function () { say(A, '합동 회의 시작!'); }, 1500);
      setTimeout(function () { say(B, '자료 준비 완료 🤝'); }, 2600);
    } else {
      A.idle = 1; B.idle = 1;
      say(A, '자유 시간~', 2000);
    }
  }

  /* ---------------------------------------------------------------- wander */
  function wander(a) {
    if (a.rest || mode !== 'free') return;
    var r = Math.random();
    if (r < 0.4) {
      moveTo(a, spotFor(a, 'desk'), 'work', function () { a.idle = 7 + Math.random() * 8; });
    } else if (r < 0.66) {
      moveTo(a, spotFor(a, 'coffee'), 'coffee', function () { a.idle = 5 + Math.random() * 6; });
    } else if (r < 0.78) {
      moveTo(a, spotFor(a, 'sofa'), 'rest', function () { a.idle = 6 + Math.random() * 6; });
    } else {
      var p = pick(FLOOR_POINTS);
      moveTo(a, p, 'wander', function () { a.idle = 3 + Math.random() * 5; });
    }
  }

  /* ---------------------------------------------------------------- chatter */
  var LINES = {
    A: [
      '오늘 할 일 체크 중!',
      '메모 정리 중이에요 📝',
      '무엇을 도와드릴까요?',
      '일정 확인 완료!',
      '커피 생각이 나네…',
      '조용히 집중 중…'
    ],
    B: [
      '전달 완료!',
      '저도 확인했어요 🙌',
      '필요한 거 있으면 말해 주세요',
      '자료 정리 중이에요',
      '커피 한 잔 어때요?',
      '오늘도 화이팅!'
    ]
  };
  var WORK_LINES = {
    A: ['집중 집중…', '오늘 할 일 체크 중!', '이건 내일로 넘기자'],
    B: ['자료 정리 중이에요', '체크 완료 ✅', '잠깐만, 확인할게요']
  };
  var REST_LINES = ['잠깐 충전할게요 😴', '5분만 눈 붙일래요', '여기 참 포근하네'];

  var MEET_PAIRS = [
    ['오늘 할 일 체크 중!', '전달 완료!'],
    ['이번 주 일정 같이 볼까요?', '좋아요, 정리해 왔어요'],
    ['커피도 한 잔 마시고요', '회의 끝나고 마셔요 ☕'],
    ['이 부분 같이 보자', '네, 제가 정리해 둘게요']
  ];
  var COFFEE_PAIRS = [
    ['뭐 마실래?', '아이스 아메리카노!'],
    ['잠깐 앉았다 갈까', '딱 5분만요 ☕'],
    ['오늘 좀 바빴지?', '그래도 둘이라 괜찮아요']
  ];

  var meetTimer = 0;
  var coffeeTimer = 0;
  var meetCooldown = 0;

  function tickMode(dt, now) {
    if (mode === 'meeting' && A.state === 'meeting' && B.state === 'meeting') {
      meetTimer -= dt;
      if (meetTimer <= 0) {
        meetTimer = 5.2;
        var pair = pick(MEET_PAIRS);
        say(A, pair[0]);
        setTimeout(function () { say(B, pair[1]); }, 1400);
      }
    } else if (mode === 'coffee' && A.state === 'coffee' && B.state === 'coffee') {
      coffeeTimer -= dt;
      if (coffeeTimer <= 0) {
        coffeeTimer = 7 + Math.random() * 4;
        var cp = pick(COFFEE_PAIRS);
        say(A, cp[0]);
        setTimeout(function () { say(B, cp[1]); }, 1300);
      }
    }
    // 자유 모드에서 두 비서가 마주치면 대사
    if (mode === 'free' && !A.path.length && !B.path.length && now > meetCooldown) {
      if (Math.hypot(A.x - B.x, A.y - B.y) < 74 && A.state !== 'walk' && B.state !== 'walk') {
        meetCooldown = now + 16;
        A.pauseUntil = now + 3.4;
        B.pauseUntil = now + 3.4;
        say(A, pick(['어! 마침 잘 만났다', '지금 시간 있어?', '커피 한 잔 할래?']));
        setTimeout(function () {
          say(B, pick(['좋아요!', '무슨 일이에요?', '네, 지금 괜찮아요 ☕']));
        }, 1300);
      }
    }
  }

  /* ------------------------------------------------------------- 3d-less draw */
  function drawFloor() {
    ctx.fillStyle = '#f2dab7';
    ctx.fillRect(0, 56, W, H - 56);

    var row = 0;
    for (var y = 56; y < H; y += 40, row++) {
      ctx.fillStyle = (row % 2) ? '#eed3ac' : '#f3dcba';
      ctx.fillRect(0, y, W, 40);
    }
    ctx.strokeStyle = 'rgba(186,143,99,.28)';
    ctx.lineWidth = 1;
    row = 0;
    for (var yy = 56; yy < H; yy += 40, row++) {
      ctx.beginPath();
      ctx.moveTo(0, yy + 0.5);
      ctx.lineTo(W, yy + 0.5);
      ctx.stroke();
      for (var x = (row % 2 ? 40 : 200); x < W; x += 320) {
        ctx.beginPath();
        ctx.moveTo(x, yy);
        ctx.lineTo(x, yy + 40);
        ctx.stroke();
      }
    }

    var g = ctx.createLinearGradient(0, 56, 0, 210);
    g.addColorStop(0, 'rgba(122,84,46,.13)');
    g.addColorStop(1, 'rgba(122,84,46,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 56, W, 154);

    var v = ctx.createRadialGradient(480, 320, 260, 480, 320, 560);
    v.addColorStop(0, 'rgba(255,255,255,0)');
    v.addColorStop(1, 'rgba(120,84,46,.12)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 56, W, H - 56);
  }

  function drawWindow(x, y, w, h) {
    ctx.save();
    ctx.fillStyle = '#e8cdaa';
    rr(x - 6, y - 6, w + 12, h + 12, 10);
    ctx.fill();

    ctx.save();
    rr(x, y, w, h, 6);
    ctx.clip();
    var g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#bfe4fb');
    g.addColorStop(0.6, '#dbeffd');
    g.addColorStop(1, '#f2fbff');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = 'rgba(255,214,124,.9)';
    ctx.beginPath();
    ctx.arc(x + w * 0.2, y + h * 0.32, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    [[0.52, 0.34, 1], [0.72, 0.55, 0.72], [0.36, 0.62, 0.85]].forEach(function (c) {
      ctx.beginPath();
      ctx.arc(x + w * c[0] - 10, y + h * c[1], 6 * c[2], 0, Math.PI * 2);
      ctx.arc(x + w * c[0], y + h * c[1] - 2, 8 * c[2], 0, Math.PI * 2);
      ctx.arc(x + w * c[0] + 11, y + h * c[1], 6 * c[2], 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();

    ctx.strokeStyle = '#fffaf1';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w / 2, y + h);
    ctx.moveTo(x, y + h / 2);
    ctx.lineTo(x + w, y + h / 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(160,120,78,.35)';
    ctx.lineWidth = 1.5;
    rr(x - 6, y - 6, w + 12, h + 12, 10);
    ctx.stroke();

    ctx.fillStyle = '#d9b98f';
    rr(x - 12, y + h + 4, w + 24, 7, 3);
    ctx.fill();
    ctx.restore();
  }

  function drawClock() {
    var now = new Date();
    var cx = 480, cy = 27, r = 17;
    ctx.save();
    ctx.fillStyle = 'rgba(120,84,46,.16)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 3, r + 2, r + 1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d8b891';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#b99a75';
    for (var i = 0; i < 12; i++) {
      var a = i * Math.PI / 6;
      ctx.beginPath();
      ctx.arc(cx + Math.sin(a) * (r - 4), cy - Math.cos(a) * (r - 4), i % 3 === 0 ? 1.6 : 1, 0, Math.PI * 2);
      ctx.fill();
    }
    var hA = ((now.getHours() % 12) + now.getMinutes() / 60) * Math.PI / 6;
    var mA = now.getMinutes() * Math.PI / 30;
    ctx.strokeStyle = '#6b5847';
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sin(hA) * 8, cy - Math.cos(hA) * 8);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sin(mA) * 12, cy - Math.cos(mA) * 12);
    ctx.stroke();
    ctx.fillStyle = '#e2564b';
    ctx.beginPath();
    ctx.arc(cx, cy, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawWall(t) {
    var g = ctx.createLinearGradient(0, 0, 0, 56);
    g.addColorStop(0, '#fdf5e8');
    g.addColorStop(1, '#f4e3cb');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, 56);

    ctx.fillStyle = '#e7cdaa';
    ctx.fillRect(0, 51, W, 7);
    ctx.fillStyle = '#d6b791';
    ctx.fillRect(0, 51, W, 3);

    drawWindow(206, 8, 178, 38);
    drawWindow(572, 8, 178, 38);
    drawClock();
    // 액자
    ctx.fillStyle = '#e9cba7';
    rr(58, 8, 92, 38, 4);
    ctx.fill();
    ctx.fillStyle = '#fffaf2';
    rr(62, 12, 84, 30, 2);
    ctx.fill();
    ctx.fillStyle = '#f0b8a8';
    ctx.beginPath();
    ctx.arc(84, 30, 9, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9ecfb4';
    ctx.beginPath();
    ctx.moveTo(70, 40);
    ctx.lineTo(86, 24);
    ctx.lineTo(102, 40);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f6d98d';
    ctx.beginPath();
    ctx.arc(124, 22, 4, 0, Math.PI * 2);
    ctx.fill();

    // 선반
    ctx.fillStyle = '#e6c8a3';
    rr(828, 12, 104, 6, 3);
    ctx.fill();
    ctx.fillStyle = '#e2564b';
    rr(836, 4, 7, 10, 1);
    ctx.fill();
    ctx.fillStyle = '#4fa8c9';
    rr(845, 2, 7, 12, 1);
    ctx.fill();
    ctx.fillStyle = '#e8b45a';
    rr(854, 5, 7, 9, 1);
    ctx.fill();
    ctx.fillStyle = '#8fbf9b';
    ctx.beginPath();
    ctx.arc(884, 6, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c98a5a';
    rr(878, 8, 12, 6, 2);
    ctx.fill();

    // 창문 빛
    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = '#fff7dd';
    ctx.beginPath();
    ctx.moveTo(206, 56);
    ctx.lineTo(384, 56);
    ctx.lineTo(430, 250);
    ctx.lineTo(240, 250);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(572, 56);
    ctx.lineTo(750, 56);
    ctx.lineTo(760, 240);
    ctx.lineTo(566, 240);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawFrameWalls() {
    ctx.fillStyle = '#f1e0c8';
    ctx.fillRect(0, 56, 12, H - 56);
    ctx.fillRect(W - 12, 56, 12, H - 56);
    ctx.fillRect(0, 580, W, 20);

    ctx.fillStyle = '#e3c9a7';
    ctx.fillRect(12, 56, 3, H - 56);
    ctx.fillRect(W - 15, 56, 3, H - 56);
    ctx.fillRect(0, 580, W, 3);

    var g1 = ctx.createLinearGradient(15, 0, 40, 0);
    g1.addColorStop(0, 'rgba(112,78,44,.12)');
    g1.addColorStop(1, 'rgba(112,78,44,0)');
    ctx.fillStyle = g1;
    ctx.fillRect(15, 56, 26, H - 56);

    var g2 = ctx.createLinearGradient(W - 15, 0, W - 40, 0);
    g2.addColorStop(0, 'rgba(112,78,44,.12)');
    g2.addColorStop(1, 'rgba(112,78,44,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(W - 41, 56, 26, H - 56);

    var g3 = ctx.createLinearGradient(0, 580, 0, 552);
    g3.addColorStop(0, 'rgba(112,78,44,.14)');
    g3.addColorStop(1, 'rgba(112,78,44,0)');
    ctx.fillStyle = g3;
    ctx.fillRect(0, 552, W, 28);
  }

  function drawDecor() {
    // 오른쪽 벽 앞 택배 상자
    ctx.fillStyle = '#e0b78c';
    rr(902, 536, 36, 30, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,110,70,.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#d2a06f';
    rr(908, 522, 24, 16, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,110,70,.35)';
    ctx.stroke();
    ctx.strokeStyle = '#b98d63';
    ctx.beginPath();
    ctx.moveTo(920, 536);
    ctx.lineTo(920, 566);
    ctx.stroke();
  }

  function drawRug() {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(480, 330, 152, 104, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(120,84,46,.06)';
    ctx.fill();
    ctx.restore();

    // 커피 바 앞 러그
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(184, 528, 100, 50, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#f7e3d8';
    ctx.fill();
    ctx.strokeStyle = 'rgba(214,170,150,.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(184, 528, 86, 40, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(214,170,150,.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // 라운지 러그
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(800, 418, 120, 54, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(200,216,230,.28)';
    ctx.fill();
    ctx.restore();
  }

  /* ------------------------------------------------------------- furniture */
  function drawDeskA() {
    var f = FURN.deskA;
    shadow(f.x + f.w / 2, f.y + f.h + 2, f.w * 0.5, 14, 0.16);

    var g = ctx.createLinearGradient(0, f.y, 0, f.y + f.h);
    g.addColorStop(0, '#f8dfbc');
    g.addColorStop(1, '#e8c398');
    ctx.fillStyle = g;
    rr(f.x, f.y, f.w, f.h, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(163,120,78,.45)';
    ctx.lineWidth = 1.5;
    rr(f.x + 0.75, f.y + 0.75, f.w - 1.5, f.h - 1.5, 10);
    ctx.stroke();

    ctx.fillStyle = '#d9ad7d';
    rr(f.x + 4, f.y + f.h - 10, f.w - 8, 11, 6);
    ctx.fill();

    ctx.strokeStyle = 'rgba(180,138,96,.28)';
    ctx.lineWidth = 1;
    for (var i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(f.x + 14, f.y + i * 20);
      ctx.lineTo(f.x + f.w - 14, f.y + i * 20 - 2);
      ctx.stroke();
    }

    // 모니터
    var mx = f.x + 54, my = f.y + 12, mw = 86, mh = 46;
    var glow = ctx.createRadialGradient(mx + mw / 2, my + mh, 6, mx + mw / 2, my + mh, 74);
    glow.addColorStop(0, 'rgba(150,215,255,.4)');
    glow.addColorStop(1, 'rgba(150,215,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(mx - 30, my, mw + 60, mh + 46);

    ctx.fillStyle = '#9aa2ab';
    rr(mx + mw / 2 - 8, my + mh - 3, 16, 9, 3);
    ctx.fill();
    ctx.fillStyle = '#3c4048';
    rr(mx, my, mw, mh, 5);
    ctx.fill();

    var sg = ctx.createLinearGradient(mx, my, mx + mw, my + mh);
    sg.addColorStop(0, '#e7f6ff');
    sg.addColorStop(1, '#b6dcf6');
    ctx.fillStyle = sg;
    rr(mx + 4, my + 4, mw - 8, mh - 8, 3);
    ctx.fill();

    ctx.fillStyle = 'rgba(96,142,180,.65)';
    rr(mx + 10, my + 11, 26, 4, 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(226,86,75,.55)';
    rr(mx + 10, my + 19, 44, 4, 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(96,142,180,.45)';
    rr(mx + 10, my + 27, 34, 4, 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(79,166,140,.5)';
    rr(mx + 60, my + 19, 18, 4, 2);
    ctx.fill();

    // 키보드
    ctx.fillStyle = '#fffdf7';
    rr(f.x + 62, f.y + 65, 72, 14, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,120,80,.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(160,140,120,.45)';
    for (var kx = 0; kx < 6; kx++) {
      for (var ky = 0; ky < 2; ky++) {
        rr(f.x + 68 + kx * 10.5, f.y + 68 + ky * 5, 7, 3, 1);
        ctx.fill();
      }
    }

    // 머그
    ctx.fillStyle = '#e2564b';
    rr(f.x + 156, f.y + 28, 18, 20, 5);
    ctx.fill();
    ctx.strokeStyle = '#e2564b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(f.x + 176, f.y + 38, 6, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    rr(f.x + 160, f.y + 33, 4, 10, 2);
    ctx.fill();

    // 서류
    ctx.save();
    ctx.translate(f.x + 30, f.y + 56);
    ctx.rotate(-0.08);
    ctx.fillStyle = '#fffdf7';
    rr(0, 0, 34, 24, 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,120,80,.3)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(150,130,110,.4)';
    for (var p = 0; p < 3; p++) {
      rr(5, 6 + p * 6, 24 - p * 5, 2, 1);
      ctx.fill();
    }
    ctx.restore();

    // 명패
    ctx.fillStyle = '#fffaf0';
    rr(f.x + 12, f.y + 16, 34, 16, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,120,80,.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#d8453b';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ㄱ', f.x + 29, f.y + 25);

    // 의자
    var sy = SPOTS.deskA.y;
    ctx.fillStyle = '#c3d0dd';
    rr(f.x + 52, sy - 28, 86, 32, 10);
    ctx.fill();
    ctx.fillStyle = '#aebfd0';
    rr(f.x + 48, sy + 2, 94, 10, 5);
    ctx.fill();
  }

  function drawDeskB() {
    var f = FURN.deskB;
    shadow(f.x + f.w / 2, f.y + f.h + 2, f.w * 0.5, 14, 0.16);

    var g = ctx.createLinearGradient(0, f.y, 0, f.y + f.h);
    g.addColorStop(0, '#f8dfbc');
    g.addColorStop(1, '#e8c398');
    ctx.fillStyle = g;
    rr(f.x, f.y, f.w, f.h, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(163,120,78,.45)';
    ctx.lineWidth = 1.5;
    rr(f.x + 0.75, f.y + 0.75, f.w - 1.5, f.h - 1.5, 10);
    ctx.stroke();

    ctx.fillStyle = '#d9ad7d';
    rr(f.x + 4, f.y + f.h - 10, f.w - 8, 11, 6);
    ctx.fill();

    // 노트북
    var lx = f.x + 56, ly = f.y + 22;
    var glow = ctx.createRadialGradient(lx + 45, ly + 40, 4, lx + 45, ly + 40, 78);
    glow.addColorStop(0, 'rgba(160,235,220,.38)');
    glow.addColorStop(1, 'rgba(160,235,220,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(lx - 30, ly, 150, 90);

    ctx.fillStyle = '#4a4f57';
    rr(lx, ly, 90, 8, 3);
    ctx.fill();
    ctx.fillStyle = '#f6f3ec';
    rr(lx + 2, ly + 8, 86, 42, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,130,110,.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(150,140,125,.5)';
    for (var r = 0; r < 3; r++) {
      for (var c = 0; c < 6; c++) {
        rr(lx + 12 + c * 11, ly + 18 + r * 8, 7, 4, 1);
        ctx.fill();
      }
    }
    ctx.fillStyle = '#c9d4cf';
    rr(lx + 28, ly + 46, 34, 8, 2);
    ctx.fill();

    // 머그
    ctx.fillStyle = '#43bda8';
    rr(f.x + 160, f.y + 24, 17, 19, 5);
    ctx.fill();
    ctx.strokeStyle = '#43bda8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(f.x + 179, f.y + 33, 6, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();

    // 포스트잇
    ctx.fillStyle = '#ffe08a';
    ctx.save();
    ctx.translate(f.x + 26, f.y + 34);
    ctx.rotate(-0.06);
    rr(0, 0, 24, 22, 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffd0e0';
    ctx.save();
    ctx.translate(f.x + 30, f.y + 60);
    ctx.rotate(0.08);
    rr(0, 0, 20, 18, 2);
    ctx.fill();
    ctx.restore();

    // 작은 화분
    ctx.fillStyle = '#d9a978';
    rr(f.x + 152, f.y + 54, 22, 16, 4);
    ctx.fill();
    ctx.fillStyle = '#6fbf94';
    ctx.beginPath();
    ctx.ellipse(f.x + 158, f.y + 50, 7, 10, -0.5, 0, Math.PI * 2);
    ctx.ellipse(f.x + 168, f.y + 49, 7, 10, 0.5, 0, Math.PI * 2);
    ctx.fill();

    // 명패
    ctx.fillStyle = '#fffaf0';
    rr(f.x + 154, f.y + 14, 34, 16, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,120,80,.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#2f9d8c';
    ctx.beginPath();
    ctx.arc(f.x + 171, f.y + 22, 5, 0, Math.PI * 2);
    ctx.fill();

    // 의자
    var sy2 = SPOTS.deskB.y;
    ctx.fillStyle = '#c3d0dd';
    rr(f.x + 52, sy2 - 28, 86, 32, 10);
    ctx.fill();
    ctx.fillStyle = '#aebfd0';
    rr(f.x + 48, sy2 + 2, 94, 10, 5);
    ctx.fill();
  }

  function drawChair(x, y, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    shadow(0, 12, 20, 7, 0.13);
    ctx.fillStyle = '#aebfd0';
    rr(-18, -16, 36, 10, 5);
    ctx.fill();
    ctx.fillStyle = '#c8d5e2';
    rr(-17, -8, 34, 24, 9);
    ctx.fill();
    ctx.strokeStyle = 'rgba(130,150,172,.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#b9c9d8';
    rr(-17, -8, 34, 7, 4);
    ctx.fill();
    ctx.restore();
  }

  function drawTable(t) {
    var c = FURN.table;
    drawChair(c.cx, c.cy - 74, 0);
    drawChair(c.cx, c.cy + 74, Math.PI);
    drawChair(c.cx - 128, c.cy, Math.PI / 2);
    drawChair(c.cx + 128, c.cy, -Math.PI / 2);

    shadow(c.cx, c.cy + 10, c.rx + 6, c.ry + 6, 0.16);
    var g = ctx.createLinearGradient(0, c.cy - c.ry, 0, c.cy + c.ry);
    g.addColorStop(0, '#f4d6b0');
    g.addColorStop(1, '#e0b98d');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(c.cx, c.cy, c.rx, c.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,116,74,.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(190,148,104,.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(c.cx, c.cy, c.rx - 12, c.ry - 10, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 회의 자료
    ctx.save();
    ctx.translate(c.cx - 34, c.cy - 14);
    ctx.rotate(-0.12);
    ctx.fillStyle = '#fffdf7';
    rr(0, 0, 38, 26, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,120,80,.3)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(150,130,110,.45)';
    rr(6, 7, 26, 3, 1);
    ctx.fill();
    rr(6, 14, 18, 3, 1);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(c.cx + 16, c.cy + 2);
    ctx.rotate(0.1);
    ctx.fillStyle = '#fffdf7';
    rr(0, 0, 34, 22, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,120,80,.3)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // 컵 두 개
    [[c.cx + 2, c.cy - 30], [c.cx + 30, c.cy - 26]].forEach(function (p, i) {
      ctx.fillStyle = i ? '#43bda8' : '#e2564b';
      ctx.beginPath();
      ctx.arc(p[0], p[1], 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(90,60,40,.28)';
      ctx.beginPath();
      ctx.arc(p[0], p[1], 3.2, 0, Math.PI * 2);
      ctx.fill();
    });

    // 가운데 화분
    ctx.fillStyle = '#d9a978';
    rr(c.cx - 10, c.cy + 26, 20, 14, 4);
    ctx.fill();
    ctx.fillStyle = '#79c79b';
    ctx.beginPath();
    ctx.ellipse(c.cx - 3, c.cy + 20, 7, 9, -0.4, 0, Math.PI * 2);
    ctx.ellipse(c.cx + 5, c.cy + 19, 7, 9, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBar() {
    var f = FURN.bar;
    shadow(f.x + f.w / 2, f.y + f.h + 4, f.w * 0.52, 16, 0.17);

    var g = ctx.createLinearGradient(0, f.y, 0, f.y + f.h);
    g.addColorStop(0, '#e8c49c');
    g.addColorStop(1, '#d3a578');
    ctx.fillStyle = g;
    rr(f.x, f.y, f.w, f.h, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,104,66,.45)';
    ctx.lineWidth = 1.5;
    rr(f.x + 0.75, f.y + 0.75, f.w - 1.5, f.h - 1.5, 10);
    ctx.stroke();

    ctx.fillStyle = '#c2936a';
    rr(f.x + 4, f.y + f.h - 12, f.w - 8, 13, 7);
    ctx.fill();

    // 에스프레소 머신
    ctx.fillStyle = '#8d949c';
    rr(f.x + 22, f.y + 10, 60, 36, 6);
    ctx.fill();
    ctx.fillStyle = '#c9ced4';
    rr(f.x + 26, f.y + 13, 52, 14, 4);
    ctx.fill();
    ctx.fillStyle = '#5f666e';
    rr(f.x + 34, f.y + 30, 12, 10, 3);
    rr(f.x + 52, f.y + 30, 12, 10, 3);
    ctx.fill();
    ctx.fillStyle = '#e2564b';
    ctx.beginPath();
    ctx.arc(f.x + 70, f.y + 22, 3, 0, Math.PI * 2);
    ctx.fill();

    // 컵 타워
    ctx.fillStyle = '#fffaf0';
    for (var i = 0; i < 3; i++) {
      rr(f.x + 96, f.y + 16 + i * 9, 20, 9, 3);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(160,120,80,.3)';
    ctx.lineWidth = 1;
    for (var j = 0; j < 3; j++) {
      rr(f.x + 96, f.y + 16 + j * 9, 20, 9, 3);
      ctx.stroke();
    }

    // 디저트 트레이
    ctx.fillStyle = '#f2e6d4';
    rr(f.x + 128, f.y + 18, 46, 26, 6);
    ctx.fill();
    ctx.fillStyle = '#d99a6c';
    ctx.beginPath();
    ctx.arc(f.x + 143, f.y + 30, 7, 0, Math.PI * 2);
    ctx.arc(f.x + 161, f.y + 30, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff0d8';
    ctx.beginPath();
    ctx.arc(f.x + 143, f.y + 30, 3, 0, Math.PI * 2);
    ctx.arc(f.x + 161, f.y + 30, 3, 0, Math.PI * 2);
    ctx.fill();

    // 작은 화분
    ctx.fillStyle = '#d9a978';
    rr(f.x + 190, f.y + 24, 20, 16, 4);
    ctx.fill();
    ctx.fillStyle = '#6fbf94';
    ctx.beginPath();
    ctx.ellipse(f.x + 196, f.y + 20, 6, 9, -0.5, 0, Math.PI * 2);
    ctx.ellipse(f.x + 204, f.y + 19, 6, 9, 0.5, 0, Math.PI * 2);
    ctx.fill();

    // 스툴
    [[148, 526], [244, 526]].forEach(function (p) {
      shadow(p[0], p[1] + 8, 14, 5, 0.14);
      ctx.fillStyle = '#b9c8d6';
      ctx.beginPath();
      ctx.arc(p[0], p[1], 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,140,160,.5)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
  }

  function drawSofa(t) {
    var f = FURN.sofa;
    shadow(f.x + f.w / 2, f.y + f.h + 6, f.w * 0.5, 14, 0.17);

    ctx.fillStyle = '#adbed0';
    rr(f.x - 8, f.y + 4, 18, f.h - 2, 8);
    ctx.fill();
    rr(f.x + f.w - 10, f.y + 4, 18, f.h - 2, 8);
    ctx.fill();

    ctx.fillStyle = '#c4d2e0';
    rr(f.x, f.y, f.w, 20, 9);
    ctx.fill();

    ctx.fillStyle = '#d8e2ec';
    rr(f.x + 4, f.y + 16, f.w - 8, f.h - 14, 9);
    ctx.fill();

    ctx.strokeStyle = 'rgba(140,160,180,.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(f.x + f.w / 2, f.y + 20);
    ctx.lineTo(f.x + f.w / 2, f.y + f.h - 4);
    ctx.stroke();

    // 쿠션
    ctx.save();
    ctx.translate(f.x + 26, f.y + 22);
    ctx.rotate(-0.12);
    ctx.fillStyle = '#f0a08f';
    rr(0, 0, 30, 26, 7);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(f.x + f.w - 56, f.y + 22);
    ctx.rotate(0.12);
    ctx.fillStyle = '#7fd3c2';
    rr(0, 0, 30, 26, 7);
    ctx.fill();
    ctx.restore();

    // 스탠드 조명
    ctx.strokeStyle = '#b9a48c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(918, 452);
    ctx.lineTo(918, 402);
    ctx.stroke();
    ctx.fillStyle = '#c9b49a';
    ctx.beginPath();
    ctx.ellipse(918, 454, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    var lg = ctx.createRadialGradient(918, 396, 2, 918, 396, 46);
    lg.addColorStop(0, 'rgba(255,226,150,.55)');
    lg.addColorStop(1, 'rgba(255,226,150,0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(918, 396, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f6dcaa';
    ctx.beginPath();
    ctx.moveTo(900, 396);
    ctx.lineTo(936, 396);
    ctx.lineTo(929, 380);
    ctx.lineTo(907, 380);
    ctx.closePath();
    ctx.fill();
  }

  function drawPlant(x, y, s) {
    shadow(x, y - 2, 26 * s, 9 * s, 0.16);
    ctx.fillStyle = '#cf9a6b';
    ctx.beginPath();
    ctx.moveTo(x - 16 * s, y - 14 * s);
    ctx.lineTo(x + 16 * s, y - 14 * s);
    ctx.lineTo(x + 12 * s, y);
    ctx.lineTo(x - 12 * s, y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#b9855a';
    rr(x - 17 * s, y - 18 * s, 34 * s, 7 * s, 3);
    ctx.fill();

    var leaves = [
      [-14, -34, -0.7, '#5fae83'],
      [-2, -44, -0.15, '#71c194'],
      [12, -36, 0.6, '#5fae83'],
      [-8, -28, -0.35, '#4f9c74'],
      [8, -26, 0.4, '#4f9c74'],
      [0, -34, 0.05, '#79cb9b']
    ];
    leaves.forEach(function (l) {
      ctx.save();
      ctx.translate(x + l[0] * s, y + l[1] * s);
      ctx.rotate(l[2]);
      ctx.fillStyle = l[3];
      ctx.beginPath();
      ctx.ellipse(0, 0, 7 * s, 12 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  function drawCat(t) {
    var x = 648, y = 552;
    var breathe = 1 + Math.sin(t * 1.6) * 0.03;
    shadow(x, y + 2, 24, 7, 0.14);

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(breathe, breathe);
    ctx.fillStyle = '#f0b979';
    ctx.beginPath();
    ctx.ellipse(0, -8, 21, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    // 꼬리
    ctx.strokeStyle = '#e2a866';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(18, -6);
    ctx.quadraticCurveTo(30, -4, 26, -16);
    ctx.stroke();
    // 머리
    ctx.fillStyle = '#f0b979';
    ctx.beginPath();
    ctx.arc(-16, -12, 9, 0, Math.PI * 2);
    ctx.fill();
    // 귀
    ctx.beginPath();
    ctx.moveTo(-22, -18);
    ctx.lineTo(-21, -26);
    ctx.lineTo(-15, -20);
    ctx.closePath();
    ctx.moveTo(-12, -20);
    ctx.lineTo(-7, -25);
    ctx.lineTo(-6, -17);
    ctx.closePath();
    ctx.fill();
    // 눈
    ctx.strokeStyle = '#7d5a3a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(-19, -11, 2.4, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-12, -11, 2.4, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    // 코
    ctx.fillStyle = '#e0907a';
    ctx.beginPath();
    ctx.arc(-15.5, -8.5, 1.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // zzz
    ctx.save();
    ctx.fillStyle = 'rgba(140,120,100,.55)';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (var i = 0; i < 2; i++) {
      var p = ((t * 0.4 + i * 0.5) % 1);
      ctx.globalAlpha = (1 - p) * 0.7;
      ctx.fillText('z', x + 16 + p * 12, y - 26 - p * 22);
    }
    ctx.restore();
  }

  /* --------------------------------------------------------------- agents */
  function eye(x, y, r, blink, pupil) {
    if (blink) {
      ctx.strokeStyle = '#3a2c22';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - r, y);
      ctx.lineTo(x + r, y);
      ctx.stroke();
      return;
    }
    ctx.fillStyle = '#fffdf8';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#33261d';
    ctx.beginPath();
    ctx.arc(x + (pupil || 0), y + 0.4, r * 0.56, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.beginPath();
    ctx.arc(x + (pupil || 0) - r * 0.2, y - r * 0.25, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawZzz(a, t) {
    ctx.save();
    ctx.fillStyle = 'rgba(140,120,100,.55)';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (var i = 0; i < 2; i++) {
      var p = ((t * 0.35 + i * 0.5) % 1);
      ctx.globalAlpha = (1 - p) * 0.7;
      ctx.fillText('z', a.x + 26 + p * 14, a.y - 96 - p * 26);
    }
    ctx.restore();
  }

  function drawAgentA(a, t) {
    var walking = a.path.length > 0;
    var bob = walking
      ? Math.abs(Math.sin(a.walkPhase)) * 2.2
      : Math.sin(t * 2.2 + 0.6) * 1.1;
    var tilt = walking ? Math.sin(a.walkPhase) * 0.06 : Math.sin(t * 1.4) * 0.02;
    var blink = a.blink > 0;

    shadow(a.x, a.y + 1, 24 * CS, 8 * CS, 0.17);

    ctx.save();
    ctx.translate(a.x, a.y - bob);
    ctx.rotate(tilt);
    ctx.scale(a.facing * CS, CS);

    // 발
    ctx.fillStyle = '#b23b33';
    rr(-17, -7, 13, 9, 4);
    ctx.fill();
    rr(1, -7, 13, 9, 4);
    ctx.fill();

    // ㄱ 몸통
    var sg = ctx.createLinearGradient(-24, -56, 20, 4);
    sg.addColorStop(0, '#f4786d');
    sg.addColorStop(0.5, '#e2564b');
    sg.addColorStop(1, '#c73c34');
    ctx.strokeStyle = sg;
    ctx.lineWidth = 17;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-22, -44);
    ctx.lineTo(12, -44);
    ctx.lineTo(12, -12);
    ctx.stroke();

    // 상단 하이라이트
    ctx.strokeStyle = 'rgba(255,255,255,.22)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-19, -49);
    ctx.lineTo(9, -49);
    ctx.stroke();

    // 얼굴
    var p = a.facing > 0 ? 0.8 : -0.8;
    eye(-13, -46, 4.4, blink, p);
    eye(-2, -46, 4.4, blink, p);
    ctx.fillStyle = 'rgba(255,150,140,.55)';
    ctx.beginPath();
    ctx.ellipse(-21, -41, 3.4, 2.2, 0, 0, Math.PI * 2);
    ctx.ellipse(4, -41, 3.4, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // 입
    ctx.strokeStyle = '#7d271f';
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (a.state === 'meeting' || a.state === 'coffee') {
      ctx.arc(-8, -38.5, 2.6, 0.15 * Math.PI, 0.85 * Math.PI);
    } else {
      ctx.moveTo(-10.5, -38.5);
      ctx.lineTo(-5.5, -38.5);
    }
    ctx.stroke();

    // 일할 때 손
    if (a.state === 'work') {
      ctx.fillStyle = '#d2493f';
      var wig = Math.sin(t * 12) * 1.2;
      rr(-12, -14 + wig, 7, 5, 2);
      ctx.fill();
      rr(1, -14 - wig, 7, 5, 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawAgentB(a, t) {
    var walking = a.path.length > 0;
    var bob = walking
      ? Math.abs(Math.sin(a.walkPhase)) * 2.2
      : Math.sin(t * 2.0 + 2.1) * 1.1;
    var tilt = walking ? Math.sin(a.walkPhase) * 0.06 : Math.sin(t * 1.5) * 0.025;
    var blink = a.blink > 0;

    shadow(a.x, a.y + 1, 22 * CS, 8 * CS, 0.17);

    ctx.save();
    ctx.translate(a.x, a.y - bob);
    ctx.rotate(tilt);
    ctx.scale(a.facing * CS, CS);

    // 발
    ctx.fillStyle = '#2f9d8c';
    rr(-14, -7, 11, 9, 4);
    ctx.fill();
    rr(3, -7, 11, 9, 4);
    ctx.fill();

    // 피클 몸통
    ctx.fillStyle = '#55c8b5';
    ctx.beginPath();
    ctx.ellipse(0, -28, 19, 23, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-9, -47, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(1, -51, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(11, -47, 7.5, 0, Math.PI * 2);
    ctx.fill();

    // 음영
    ctx.fillStyle = 'rgba(28,120,108,.16)';
    ctx.beginPath();
    ctx.ellipse(3, -12, 16, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.28)';
    ctx.beginPath();
    ctx.ellipse(-8, -38, 6, 12, 0.35, 0, Math.PI * 2);
    ctx.fill();

    // 잎
    ctx.save();
    ctx.translate(12, -56);
    ctx.rotate(-0.5);
    ctx.fillStyle = '#78c98d';
    ctx.beginPath();
    ctx.ellipse(0, 0, 5, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5fbf7a';
    ctx.beginPath();
    ctx.ellipse(6, -2, 4, 6, 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 얼굴
    var p = a.facing > 0 ? 0.8 : -0.8;
    eye(-6, -31, 4.6, blink, p);
    eye(6, -31, 4.6, blink, p);
    ctx.fillStyle = 'rgba(255,150,150,.5)';
    ctx.beginPath();
    ctx.ellipse(-13, -24, 3.4, 2.2, 0, 0, Math.PI * 2);
    ctx.ellipse(13, -24, 3.4, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#2b6e64';
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (a.state === 'meeting' || a.state === 'coffee') {
      ctx.arc(0, -25, 3.2, 0.15 * Math.PI, 0.85 * Math.PI);
    } else {
      ctx.moveTo(-3, -24);
      ctx.lineTo(3, -24);
    }
    ctx.stroke();

    // 일할 때 손
    if (a.state === 'work') {
      ctx.fillStyle = '#43b3a1';
      var wig = Math.sin(t * 12 + 1) * 1.2;
      rr(-21, -18 + wig, 7, 5, 2);
      ctx.fill();
      rr(15, -18 - wig, 7, 5, 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /* ---------------------------------------------------------------- render */
  function render(t) {
    ctx.clearRect(0, 0, W, H);
    drawFloor();
    drawWall(t);
    drawFrameWalls();
    drawRug();
    drawTable(t);
    drawDeskA();
    drawDeskB();
    drawBar();
    drawSofa(t);
    drawPlant(FURN.plantL.x + 19, FURN.plantL.y + 34, 1.05);
    drawPlant(FURN.plantR.x + 19, FURN.plantR.y + 34, 1.05);
    drawPlant(612, 570, 0.85);
    drawPlant(42, 568, 0.95);
    drawCat(t);
    drawDecor();

    var order = [A, B].sort(function (p, q) { return p.y - q.y; });
    order.forEach(function (a) {
      if (a.id === 'A') drawAgentA(a, t);
      else drawAgentB(a, t);
      if (a.state === 'rest' && !a.path.length) drawZzz(a, t);
    });
  }

  /* ---------------------------------------------------------------- update */
  var last = performance.now();

  function update(dt, nowSec) {
    [A, B].forEach(function (a) {
      a.nextBlink -= dt;
      if (a.nextBlink <= 0) {
        a.blink = 0.13;
        a.nextBlink = 2.4 + Math.random() * 3.4;
      }
      if (a.blink > 0) a.blink -= dt;

      stepAgent(a, dt);
      positionBubble(a);
      if (a.hold > 0) a.hold -= dt;

      if (a.rest) {
        if (!a.path.length && a.state !== 'rest') a.state = 'rest';
        return;
      }

      if (mode === 'free' && !a.path.length) {
        if (nowSec < a.pauseUntil) return;
        a.idle -= dt;
        if (a.idle <= 0) {
          a.idle = 4 + Math.random() * 5;
          wander(a);
        }
      }

      a.chat -= dt;
      if (a.chat <= 0) {
        a.chat = 9 + Math.random() * 11;
        if (!a.path.length && !a.bubbleEl && a.hold <= 0 && nowSec > a.pauseUntil) {
          if (a.state === 'work') say(a, pick(WORK_LINES[a.id]), 2600);
          else if (a.state === 'rest') say(a, pick(REST_LINES), 2600);
          else say(a, pick(LINES[a.id]), 2600);
        }
      }
    });

    tickMode(dt, nowSec);
  }

  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    var t = now / 1000;
    update(dt, t);
    render(t);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  /* ------------------------------------------------------------ interaction */
  function toLogical(ev) {
    var r = canvas.getBoundingClientRect();
    return {
      x: (ev.clientX - r.left) / r.width * W,
      y: (ev.clientY - r.top) / r.height * H
    };
  }

  function hitAgent(p) {
    var hit = null;
    [A, B].forEach(function (a) {
      if (Math.hypot(p.x - a.x, p.y - (a.y - 30 * CS)) < 36 * CS) hit = a;
    });
    return hit;
  }

  function nearestAgent(p) {
    return Math.hypot(p.x - A.x, p.y - A.y) <= Math.hypot(p.x - B.x, p.y - B.y) ? A : B;
  }

  function inRect(p, r) {
    return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  }

  canvas.addEventListener('pointerdown', function (ev) {
    var p = toLogical(ev);
    var agent = hitAgent(p);

    if (agent) {
      say(agent, pick(LINES[agent.id]));
      agent.pauseUntil = performance.now() / 1000 + 2.4;
      agent.blink = 0.13;
      return;
    }

    var c = FURN.table;
    if (Math.pow((p.x - c.cx) / (c.rx + 10), 2) + Math.pow((p.y - c.cy) / (c.ry + 10), 2) <= 1) {
      if (mode !== 'meeting') setMode('meeting');
      else { mode = 'free'; updateButtons(); say(A, '회의 끝! 수고했어요'); }
      return;
    }

    if (inRect(p, expand(FURN.bar, 18))) {
      var who = nearestAgent(FURN.bar);
      moveTo(who, spotFor(who, 'coffee'), 'coffee', function () { who.idle = 8; });
      setTimeout(function () { say(who, '커피 한 잔 ☕'); }, 400);
      return;
    }

    if (inRect(p, expand(FURN.sofa, 16))) {
      var who2 = nearestAgent(FURN.sofa);
      moveTo(who2, spotFor(who2, 'sofa'), 'rest', function () { who2.idle = 8; });
      setTimeout(function () { say(who2, '잠깐 앉았다 갈게요'); }, 400);
      return;
    }

    if (inRect(p, FURN.deskA)) {
      moveTo(A, SPOTS.deskA, 'work', function () { A.idle = 10; });
      setTimeout(function () { say(A, '자리로 갈게요!'); }, 300);
      return;
    }
    if (inRect(p, FURN.deskB)) {
      moveTo(B, SPOTS.deskB, 'work', function () { B.idle = 10; });
      setTimeout(function () { say(B, '네, 책상으로!'); }, 300);
      return;
    }
  });

  function expand(r, n) {
    return { x: r.x - n, y: r.y - n, w: r.w + n * 2, h: r.h + n * 2 };
  }

  function updateButtons() {
    buttons.forEach(function (b) {
      var on = mode !== 'free' && b.getAttribute('data-mode') === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  buttons.forEach(function (b) {
    b.addEventListener('click', function () {
      setMode(b.getAttribute('data-mode'));
    });
  });

  /* ------------------------------------------------------------------ panel */
  var STORE_KEY = 'pickle-office.v1';
  var store = { memos: [], rest: { A: false, B: false } };

  try {
    var raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      var s = JSON.parse(raw);
      if (Array.isArray(s.memos)) store.memos = s.memos.filter(function (m) { return m && typeof m.text === 'string'; }).slice(0, 20);
      if (s.rest) store.rest = { A: !!s.rest.A, B: !!s.rest.B };
    }
  } catch (e) { /* 저장소를 못 쓰는 환경이면 기본값으로 */ }

  function persist() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) {}
  }

  var statusEls = {
    A: document.querySelector('[data-status="A"]'),
    B: document.querySelector('[data-status="B"]')
  };
  var chipEls = {
    A: document.querySelector('[data-rest="A"]'),
    B: document.querySelector('[data-rest="B"]')
  };

  function setRest(a, val, silent) {
    a.rest = val;
    store.rest[a.id] = val;
    var chip = chipEls[a.id];
    chip.setAttribute('aria-pressed', val ? 'true' : 'false');
    chip.textContent = val ? '휴식 중' : '근무 중';
    persist();

    if (val) {
      moveTo(a, spotFor(a, 'sofa'), 'rest', function () { a.state = 'rest'; a.idle = 999; });
      if (!silent) setTimeout(function () { say(a, '잠깐 충전할게요 😴'); }, 300);
    } else {
      a.idle = 0.4;
      if (!silent) setTimeout(function () { say(a, '다시 시작할게요!'); }, 200);
      if (mode !== 'free') {
        if (mode === 'focus') moveTo(a, spotFor(a, 'desk'), 'work');
        else if (mode === 'coffee') moveTo(a, spotFor(a, 'coffee'), 'coffee');
        else if (mode === 'meeting') moveTo(a, spotFor(a, 'meeting'), 'meeting');
      }
    }
  }

  chipEls.A.addEventListener('click', function () { setRest(A, !A.rest); });
  chipEls.B.addEventListener('click', function () { setRest(B, !B.rest); });

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function fmtTime(ms) {
    var d = new Date(ms);
    return pad(d.getMonth() + 1) + '.' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  var memoList = document.getElementById('memoList');
  var memoCount = document.getElementById('memoCount');

  function renderMemos() {
    memoList.textContent = '';
    memoCount.textContent = String(store.memos.length);

    if (!store.memos.length) {
      var empty = document.createElement('li');
      empty.className = 'empty';
      empty.textContent = '아직 남긴 말이 없어요. 첫 한마디를 남겨 보세요!';
      memoList.appendChild(empty);
      return;
    }

    store.memos.forEach(function (m) {
      var li = document.createElement('li');
      li.className = 'memo-item';

      var p = document.createElement('p');
      p.textContent = m.text;

      var meta = document.createElement('div');
      meta.className = 'memo-meta';

      var time = document.createElement('span');
      time.textContent = fmtTime(m.at);

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.setAttribute('aria-label', '메모 삭제');
      del.textContent = '×';
      del.addEventListener('click', function () {
        store.memos = store.memos.filter(function (x) { return x.id !== m.id; });
        persist();
        renderMemos();
      });

      meta.appendChild(time);
      meta.appendChild(del);
      li.appendChild(p);
      li.appendChild(meta);
      memoList.appendChild(li);
    });
  }

  var memoForm = document.getElementById('memoForm');
  var memoInput = document.getElementById('memoInput');

  memoForm.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var text = memoInput.value.trim();
    if (!text) return;
    store.memos.unshift({ id: 'm' + Date.now(), text: text.slice(0, 60), at: Date.now() });
    store.memos = store.memos.slice(0, 20);
    persist();
    renderMemos();
    memoInput.value = '';

    say(A, '「' + text.slice(0, 24) + '」 메모 받았어요!', 3600);
    setTimeout(function () { say(B, '확인했어요 ✍️', 2600); }, 1500);
  });

  document.getElementById('sayBtn').addEventListener('click', function () {
    panel.classList.remove('pulse');
    void panel.offsetWidth;
    panel.classList.add('pulse');
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    setTimeout(function () { memoInput.focus({ preventScroll: true }); }, 320);
  });

  /* ------------------------------------------------------------------ clock */
  var clockEl = document.getElementById('clock');
  function tickClock() {
    var d = new Date();
    clockEl.textContent = (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  tickClock();
  setInterval(tickClock, 15000);

  /* ------------------------------------------------------------ status sync */
  setInterval(function () {
    [A, B].forEach(function (a) {
      var label = a.path.length ? '이동 중…' : (LABEL[a.state] || '대기 중');
      if (a.rest && !a.path.length) label = '휴식 중 😴';
      if (statusEls[a.id].textContent !== label) statusEls[a.id].textContent = label;
    });
  }, 320);

  renderMemos();
  chipEls.A.textContent = store.rest.A ? '휴식 중' : '근무 중';
  chipEls.B.textContent = store.rest.B ? '휴식 중' : '근무 중';
  chipEls.A.setAttribute('aria-pressed', store.rest.A ? 'true' : 'false');
  chipEls.B.setAttribute('aria-pressed', store.rest.B ? 'true' : 'false');
  A.rest = store.rest.A;
  B.rest = store.rest.B;
  if (A.rest) { A.state = 'rest'; moveTo(A, spotFor(A, 'sofa'), 'rest'); }
  if (B.rest) { B.state = 'rest'; moveTo(B, spotFor(B, 'sofa'), 'rest'); }

  updateButtons();
  window.__officeReady = true;
})();
