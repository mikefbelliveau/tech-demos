/* Launch Replay — stylized orbital launch animation on canvas.
   Pure client-side, no network, no assets. All art is drawn procedurally. */
(() => {
  "use strict";

  // ---------------------------------------------------------------- canvas
  const canvas = document.getElementById("scene");
  const ctx = canvas.getContext("2d");
  let W = 1280, H = 800, DPR = 1;

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    buildStars();
  }

  // ---------------------------------------------------------------- utils
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const DEG = Math.PI / 180;
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rng = mulberry32(20261207);
  const hex2rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const mix = (c1, c2, t) => c1.map((v, i) => Math.round(lerp(v, c2[i], t)));
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  // ---------------------------------------------------------------- flight profile (time in s; t=0 liftoff)
  const COUNTDOWN = 10;
  const IGNITION = -3;
  const PROFILE = [
    // t,  altitude km, velocity km/h, flight-path angle from vertical (deg), downrange km, throttle %
    [0,    0,      0,      0,    0,    100],
    [2,    0.04,   120,    0,    0,    100],
    [5,    0.25,   420,    0,    0,    100],
    [10,   1.0,    1000,   3,    0.02, 100],
    [20,   3.5,    1900,   8,    0.4,  100],
    [35,   8.5,    2900,   16,   3,    100],
    [50,   13,     3900,   24,   9,    78],   // max-Q, throttle bucket
    [65,   21,     5200,   33,   20,   100],
    [85,   34,     6800,   44,   45,   100],
    [105,  48,     8200,   53,   85,   100],
    [125,  62,     9400,   60,   140,  100],
    [150,  78,     10500,  68,   230,  100],  // MECO
    [153,  79.5,   10520,  69,   242,  0],
    [156,  81,     10560,  70,   254,  0],    // stage separation
    [160,  83,     10750,  71,   270,  100],  // second-stage ignition
    [190,  100,    13000,  76,   400,  100],
    [230,  125,    16500,  81,   620,  100],
    [270,  155,    20000,  85,   880,  100],
    [310,  180,    23800,  88,   1180, 100],
    [340,  196,    26300,  89.5, 1440, 100],
    [352,  200,    27000,  90,   1560, 0],    // SECO / orbit insertion
    [420,  201,    27000,  90,   2070, 0],
  ];
  const EVENTS = [
    { t: -COUNTDOWN, key: "count", name: "Countdown", banner: null },
    { t: IGNITION, key: "ign", name: "Ignition", banner: ["T−3", "IGNITION"] },
    { t: 0, key: "lift", name: "Liftoff", banner: ["T+0", "LIFTOFF"] },
    { t: 50, key: "maxq", name: "Max-Q", banner: ["MAX AERODYNAMIC PRESSURE", "MAX-Q"] },
    { t: 150, key: "meco", name: "MECO", banner: ["MAIN ENGINE CUTOFF", "MECO"] },
    { t: 156, key: "sep", name: "Stage separation", banner: ["FIRST STAGE SEPARATION", "STAGE SEP"] },
    { t: 160, key: "ses", name: "Second-stage ignition", banner: ["SECOND STAGE", "SES-1"] },
    { t: 352, key: "orbit", name: "Orbit insertion", banner: ["ORBITAL INSERTION", "SECO · IN ORBIT"] },
  ];
  const END_HOLD = 12; // sim seconds after orbit banner before auto-stop

  // Playback mapping: [real seconds at 1x, sim seconds]. Countdown runs in real time;
  // the ascent is time-compressed so a full launch replays in about 22 s at 1x.
  const TIME_MAP = [
    [-COUNTDOWN, 0], [0, COUNTDOWN],
    [3, 12.2], [10, 14.4], [25, 15.9], [50, 17.2], [90, 18.3], [150, 19.4], [156, 20.3],
    [168, 21.2], [260, 22.3], [352, 23.2], [352 + END_HOLD, 24.0],
  ];
  function mapTime(v, from, to) {
    const M = TIME_MAP;
    if (v <= M[0][from]) return M[0][to];
    if (v >= M[M.length - 1][from]) return M[M.length - 1][to];
    let i = 0;
    while (i < M.length - 2 && M[i + 1][from] < v) i++;
    const a = M[i], b = M[i + 1];
    return lerp(a[to], b[to], (v - a[from]) / (b[from] - a[from]));
  }
  const realOf = (t) => mapTime(t, 0, 1);
  const simOf = (r) => mapTime(r, 1, 0);
  function simRate(r) { // d(sim)/d(real)
    const e = 0.01;
    return (simOf(r + e) - simOf(r - e)) / (2 * e);
  }

  function interp(t) {
    const P = PROFILE;
    if (t <= P[0][0]) return { alt: 0, vel: 0, fpa: 0, down: 0, thr: t >= IGNITION ? (t < 0 ? 100 * smooth(IGNITION, IGNITION + 1, t) : 100) : 0 };
    if (t >= P[P.length - 1][0]) { const l = P[P.length - 1]; return { alt: l[1], vel: l[2], fpa: l[3], down: l[4], thr: l[5] }; }
    let i = 0;
    while (i < P.length - 2 && P[i + 1][0] < t) i++;
    const a = P[i], b = P[i + 1];
    const a0 = P[Math.max(i - 1, 0)], b1 = P[Math.min(i + 2, P.length - 1)];
    const u = (t - a[0]) / (b[0] - a[0]);
    const cr = (k) => {
      const h = b[0] - a[0];
      const m0 = ((b[k] - a0[k]) / (b[0] - a0[0] || 1)) * h;
      const m1 = ((b1[k] - a[k]) / (b1[0] - a[0] || 1)) * h;
      const u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * b[k] + (u3 - u2) * m1;
    };
    const st = u * u * (3 - 2 * u);
    return {
      alt: Math.max(cr(1), 0), vel: Math.max(cr(2), 0), fpa: clamp(cr(3), 0, 90),
      down: Math.max(cr(4), 0), thr: clamp(lerp(a[5], b[5], st), 0, 100),
    };
  }

  function formatClock(t) {
    const sign = t < -0.0005 ? "−" : "+";
    const s = Math.abs(t);
    const total = t < 0 ? Math.ceil(s - 1e-6) : Math.floor(s + 1e-6);
    const m = Math.floor(total / 60), sec = total % 60;
    return `T${sign}00:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  }

  // ---------------------------------------------------------------- stars
  let stars = [];
  function buildStars() {
    const r = mulberry32(77);
    stars = [];
    const n = Math.round((W * H) / 2600);
    for (let i = 0; i < n; i++) {
      stars.push({
        x: r() * W, y: r() * H * 1.1,
        s: r() < 0.06 ? 1.8 : 0.6 + r() * 0.9,
        b: 0.35 + r() * 0.65,
        tw: r() * Math.PI * 2,
        hue: r() < 0.15 ? "#bcd4ff" : r() < 0.25 ? "#ffe2c4" : "#ffffff",
        layer: r() < 0.5 ? 0.0 : r() < 0.85 ? 0.04 : 0.08,
      });
    }
  }

  // ---------------------------------------------------------------- particles (world km)

  // ---------------------------------------------------------------- state
  const state = {
    running: false, started: false, paused: false, speed: 1,
    real: 0, t: -COUNTDOWN,
    finished: false,
    cam: { x: 0, y: 0, scale: 4 },
    shake: 0,
    bannerTimer: 0, bannerIdx: -1,
    booster: null,
    sound: false,
  };

  // ---------------------------------------------------------------- audio (generated, optional)
  let audio = null;
  function ensureAudio() {
    if (audio) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = new AC();
    const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 220;
    const gain = ac.createGain(); gain.gain.value = 0;
    src.connect(lp); lp.connect(gain); gain.connect(ac.destination); src.start();
    audio = { ac, gain, lp };
  }
  function updateAudio(f, t) {
    if (!audio) return;
    const target = state.sound && state.running && !state.paused ? clamp(f.thr / 100, 0, 1) * 0.35 * (1 - smooth(20, 60, t)) + (t < 0 && t > IGNITION ? 0.15 : 0) : 0;
    audio.gain.gain.setTargetAtTime(target, audio.ac.currentTime, 0.2);
  }

  // ---------------------------------------------------------------- DOM
  const $ = (id) => document.getElementById(id);
  const dom = {
    clock: $("missionClock"), status: $("statusPill"), statusText: $("statusText"),
    teleTime: $("teleTime"), alt: $("teleAlt"), vel: $("teleVel"), down: $("teleDown"), thr: $("teleThr"),
    altMeter: $("altMeter"), velMeter: $("velMeter"), event: $("teleEvent"),
    countdown: $("countdown"), banner: $("banner"), bannerKicker: $("bannerKicker"), bannerText: $("bannerText"),
    startCard: $("startCard"), launchBtn: $("launchBtn"), pauseBtn: $("pauseBtn"),
  };
  const timelineList = $("timelineList");
  EVENTS.forEach((e) => {
    const li = document.createElement("li");
    li.dataset.key = e.key;
    const label = e.key === "count" ? "Countdown" : e.name;
    li.innerHTML = `<span>${label}</span><span class="t">${formatClock(e.t).replace("T+00:", "T+").replace("T−00:", "T−")}</span>`;
    timelineList.appendChild(li);
  });

  function currentEventIndex(t) {
    let idx = -1;
    for (let i = 0; i < EVENTS.length; i++) if (t >= EVENTS[i].t - 1e-6) idx = i;
    return idx;
  }

  // ---------------------------------------------------------------- controls
  function startLaunch() {
    resetSim();
    state.started = true; state.running = true; state.paused = false;
    dom.startCard.classList.add("hidden");
    dom.launchBtn.innerHTML = "&#8635;&nbsp; Replay";
    dom.pauseBtn.disabled = false;
    setPauseLabel(false);
    if (state.sound) { ensureAudio(); if (audio) audio.ac.resume(); }
  }
  function resetSim() {
    state.real = 0; state.t = -COUNTDOWN; state.finished = false;
    exhaust.length = 0; lastExhaust = null;
    state.sepReal = null; state.booster = null; state.bannerIdx = -1; state.bannerTimer = 0;
    camInit = false;
    dom.banner.classList.remove("show");
  }
  function baseScale() { return Math.min(W, H * 1.6) / 0.33; } // px per km: pad scene ~330 m across
  function setPauseLabel(p) { dom.pauseBtn.innerHTML = p ? "&#9654;&nbsp; Resume" : "&#10074;&#10074;&nbsp; Pause"; }

  dom.launchBtn.addEventListener("click", startLaunch);
  $("startBtn").addEventListener("click", startLaunch);
  dom.pauseBtn.addEventListener("click", () => {
    if (!state.started) return;
    state.paused = !state.paused; setPauseLabel(state.paused);
  });
  document.querySelectorAll(".spd").forEach((b) => b.addEventListener("click", () => {
    state.speed = Number(b.dataset.speed);
    document.querySelectorAll(".spd").forEach((x) => x.classList.toggle("active", x === b));
  }));
  $("soundToggle").addEventListener("change", (e) => {
    state.sound = e.target.checked;
    if (state.sound) { ensureAudio(); if (audio) audio.ac.resume(); }
  });
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space") { e.preventDefault(); if (!state.started) startLaunch(); else { state.paused = !state.paused; setPauseLabel(state.paused); } }
    else if (e.key === "r" || e.key === "R") startLaunch();
    else if (["1", "2", "3"].includes(e.key)) { const s = { 1: 1, 2: 2, 3: 4 }[e.key]; document.querySelector(`.spd[data-speed="${s}"]`).click(); }
  });

  // ---------------------------------------------------------------- camera & projection
  const R_EARTH = 6371;
  function rocketPos(f) { return { x: f.down, y: f.alt }; }

  // Camera: pad framing -> vertical tracking climb (pad stays in view) -> altitude-scaled side view.
  let camInit = false;
  function frameOf(f) {
    const a = f.alt;
    const padScale = baseScale();
    const pad = { scale: padScale, x: 0, y: (0.86 * H - H / 2) / padScale };
    const d = Math.max(a + 0.1, 0.001);
    const climbScale = clamp((0.66 * H) / d, padScale * 0.075, padScale);
    const climbCamY = a + (0.52 * H - H / 2) / climbScale;
    const sideScale = clamp((0.54 * H) / Math.max(a, 0.001), 0.2, padScale * 0.075);
    const sideGroundY = (0.95 * H - H / 2) / sideScale;
    const sideFollowY = a + (0.40 * H - H / 2) / sideScale;
    const side = { scale: sideScale, x: f.down + (0.03 * W) / sideScale, y: Math.min(sideGroundY, sideFollowY) };

    const w0 = 1 - smooth(0.015, 0.12, a);
    const w2 = smooth(2.0, 9, a);
    const w1 = Math.max(1 - w0 - w2, 0);
    const sum = w0 + w1 + w2;
    return {
      scale: Math.exp((w0 * Math.log(pad.scale) + w1 * Math.log(climbScale) + w2 * Math.log(side.scale)) / sum),
      x: (w0 * pad.x + w1 * f.down + w2 * side.x) / sum,
      y: (w0 * pad.y + w1 * climbCamY + w2 * side.y) / sum,
    };
  }
  function updateCamera(f, t, dt) {
    const target = frameOf(f);
    if (!camInit) { state.cam = { ...target }; camInit = true; return; }
    const k = 1 - Math.exp(-dt * 7);
    state.cam.scale = Math.exp(lerp(Math.log(state.cam.scale), Math.log(target.scale), k));
    state.cam.x = lerp(state.cam.x, target.x, k);
    state.cam.y = lerp(state.cam.y, target.y, k);
  }

  // projection: world (km, km) -> screen px, with earth curvature drop
  function project(x, y) {
    const c = state.cam;
    const dx = x - c.x;
    const drop = (dx * dx) / (2 * R_EARTH); // horizon curvature
    const sx = W / 2 + dx * c.scale;
    const sy = H / 2 - (y - drop - c.y) * c.scale;
    return { x: sx, y: sy };
  }
  const pxPerM = () => state.cam.scale / 1000;
  const visPerM = () => Math.max(pxPerM(), 1.9); // rocket never shrinks below ~65 px
  function unproject(sx, sy) { const c = state.cam; const x = c.x + (sx - W / 2) / c.scale; const dx = x - c.x; return { x, y: (H / 2 - sy) / c.scale + c.y + (dx * dx) / (2 * R_EARTH) }; }

  // ---------------------------------------------------------------- drawing: sky & earth
  const SKY_TOP_NIGHT = hex2rgb("#02030a"), SKY_MID_NIGHT = hex2rgb("#070d24"), SKY_LOW_NIGHT = hex2rgb("#13204a");
  const SKY_SPACE = hex2rgb("#000105");

  function groundScreenY(x = state.cam.x) { return project(x, 0).y; }

  function drawSky(f, time) {
    const space = smooth(40, 160, f.alt);
    const top = mix(SKY_TOP_NIGHT, SKY_SPACE, space);
    const mid = mix(SKY_MID_NIGHT, SKY_SPACE, space);
    const low = mix(SKY_LOW_NIGHT, hex2rgb("#03081a"), space);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgba(top, 1)); g.addColorStop(0.55, rgba(mid, 1)); g.addColorStop(1, rgba(low, 1));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // milky way band
    ctx.save();
    ctx.globalAlpha = 0.16 * (1 - 0.3 * space);
    ctx.translate(W * 0.62, H * 0.2); ctx.rotate(-0.55);
    const mw = ctx.createLinearGradient(0, -H * 0.18, 0, H * 0.18);
    mw.addColorStop(0, "rgba(120,140,220,0)"); mw.addColorStop(0.5, "rgba(170,180,240,0.9)"); mw.addColorStop(1, "rgba(120,140,220,0)");
    ctx.fillStyle = mw; ctx.fillRect(-W, -H * 0.18, W * 2, H * 0.36);
    ctx.restore();

    // stars (parallax by camera world offset)
    const gy = groundScreenY();
    for (const s of stars) {
      let sx = s.x - state.cam.x * state.cam.scale * s.layer;
      let sy = s.y + state.cam.y * state.cam.scale * s.layer * 0.6;
      sx = ((sx % W) + W) % W; sy = ((sy % (H * 1.1)) + H * 1.1) % (H * 1.1);
      if (sy > gy - 2) continue;
      const tw = 0.75 + 0.25 * Math.sin(time * 1.7 + s.tw);
      ctx.globalAlpha = s.b * tw * (0.75 + 0.25 * space + 0.1);
      ctx.fillStyle = s.hue;
      ctx.beginPath(); ctx.arc(sx, sy, s.s, 0, Math.PI * 2); ctx.fill();
      if (s.s > 1.6) { ctx.globalAlpha *= 0.25; ctx.beginPath(); ctx.arc(sx, sy, s.s * 3, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;

    // moon
    const moon = project(-0.55 + state.cam.x * 0.98, 0.62 + state.cam.y * 0.98);
    const mx = W * 0.80 - state.cam.x * state.cam.scale * 0.01, my = H * 0.17 + state.cam.y * state.cam.scale * 0.01;
    const mr = 26;
    const halo = ctx.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 4);
    halo.addColorStop(0, "rgba(200,215,255,0.22)"); halo.addColorStop(1, "rgba(200,215,255,0)");
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(mx, my, mr * 4, 0, Math.PI * 2); ctx.fill();
    const mg = ctx.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, mr * 0.1, mx, my, mr);
    mg.addColorStop(0, "#f4f6ff"); mg.addColorStop(1, "#b9c3e0");
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(120,130,165,0.25)";
    [[-8, 4, 5], [6, -6, 3.5], [9, 8, 4], [-2, -10, 2.5]].forEach(([dx, dy, r]) => { ctx.beginPath(); ctx.arc(mx + dx, my + dy, r, 0, Math.PI * 2); ctx.fill(); });

    // atmosphere glow near horizon (fades with altitude, then returns as limb)
    const limb = smooth(30, 120, f.alt);
    const glowH = 90 + 260 * limb;
    const ag = ctx.createLinearGradient(0, gy - glowH, 0, gy + 10);
    ag.addColorStop(0, "rgba(60,130,255,0)");
    ag.addColorStop(0.75, `rgba(70,150,255,${0.22 + 0.25 * limb})`);
    ag.addColorStop(1, `rgba(150,210,255,${0.35 + 0.4 * limb})`);
    ctx.fillStyle = ag;
    ctx.fillRect(0, gy - glowH, W, glowH + 10);
  }

  function earthPath() {
    // polygon following curved ground from left to right
    ctx.beginPath();
    ctx.moveTo(-10, H + 10);
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const sx = -10 + ((W + 20) * i) / steps;
      const wx = state.cam.x + (sx - W / 2) / state.cam.scale;
      const p = project(wx, 0);
      ctx.lineTo(sx, p.y);
    }
    ctx.lineTo(W + 10, H + 10);
    ctx.closePath();
  }

  function drawEarth(f) {
    const gy = groundScreenY();
    if (gy > H + 50) return;
    earthPath();
    const g = ctx.createLinearGradient(0, gy, 0, H);
    const night = 1 - smooth(80, 200, f.alt) * 0.3;
    g.addColorStop(0, "#0a1428"); g.addColorStop(0.4, "#060c1c"); g.addColorStop(1, "#020409");
    ctx.fillStyle = g; ctx.fill();

    // limb line
    ctx.save();
    earthPath(); ctx.clip();
    ctx.strokeStyle = "rgba(140,200,255,0.7)"; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const sx = -10 + ((W + 20) * i) / 48;
      const wx = state.cam.x + (sx - W / 2) / state.cam.scale;
      const p = project(wx, 0);
      i ? ctx.lineTo(sx, p.y) : ctx.moveTo(sx, p.y);
    }
    ctx.stroke();

    // distant city lights / coastline glow on the ground when high
    const high = smooth(15, 80, f.alt);
    if (high > 0) {
      const r = mulberry32(5);
      for (let i = 0; i < 140; i++) {
        const wx = -600 + r() * 3000 + (r() - 0.5) * 200;
        const p = project(wx, 0);
        const depth = r();
        const yy = p.y + 6 + depth * depth * (H - p.y) * 0.6;
        ctx.globalAlpha = high * (0.25 + r() * 0.6) * (1 - depth * 0.5);
        ctx.fillStyle = r() < 0.7 ? "#ffcf8a" : "#9fd0ff";
        ctx.fillRect(p.x, yy, 1.5 + r() * 2, 1.5);
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- drawing: pad & tower
  function drawPad(f, t, time) {
    const ppm = pxPerM();
    if (ppm < 0.02) return; // too far
    const base = project(0, 0);
    ctx.save();
    ctx.translate(base.x, base.y);
    ctx.scale(ppm, ppm); // now 1 unit = 1 metre, y down still positive? scale positive -> y down
    ctx.scale(1, 1);

    // ground slab / flame trench
    ctx.fillStyle = "#0d1320";
    ctx.fillRect(-140, 0, 300, 30);
    ctx.fillStyle = "#161e30";
    ctx.fillRect(-140, 0, 300, 2.5);
    // trench
    ctx.fillStyle = "#05070d";
    ctx.fillRect(-14, 0.5, 28, 6);

    // launch mount
    ctx.fillStyle = "#2a3347";
    ctx.fillRect(-9, -7, 18, 7);
    ctx.fillStyle = "#3a455c";
    ctx.fillRect(-9, -7, 18, 1.2);

    // tower (left of rocket)
    const tx = -34, tw = 9, th = 105;
    // lattice
    ctx.strokeStyle = "#4a5876"; ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(tx, 0); ctx.lineTo(tx, -th);
    ctx.moveTo(tx + tw, 0); ctx.lineTo(tx + tw, -th);
    for (let y = 0; y > -th; y -= 7) {
      ctx.moveTo(tx, y); ctx.lineTo(tx + tw, y - 7);
      ctx.moveTo(tx + tw, y); ctx.lineTo(tx, y - 7);
      ctx.moveTo(tx, y); ctx.lineTo(tx + tw, y);
    }
    ctx.stroke();
    // strongback accents
    ctx.fillStyle = "#5b6a8c";
    ctx.fillRect(tx - 0.6, -th, 1.4, th); ctx.fillRect(tx + tw - 0.8, -th, 1.4, th);
    // swing arms
    [[-88, 16], [-62, 13], [-38, 11]].forEach(([y, len]) => {
      ctx.strokeStyle = "#6b7a9c"; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(tx + tw, y); ctx.lineTo(tx + tw + len, y); ctx.stroke();
      ctx.lineWidth = 0.5;
      ctx.beginPath(); ctx.moveTo(tx + tw, y - 4); ctx.lineTo(tx + tw + len, y); ctx.stroke();
    });
    // lightning mast
    ctx.strokeStyle = "#8a98b8"; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(tx + tw / 2, -th); ctx.lineTo(tx + tw / 2, -th - 18); ctx.stroke();

    // floodlight poles
    [[-95, 26], [80, 24], [110, 20]].forEach(([x, h]) => {
      ctx.strokeStyle = "#3d4860"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, -h); ctx.stroke();
      // light cone
      const lg = ctx.createRadialGradient(x, -h, 0, x + (x < 0 ? 30 : -30), -h + 30, 70);
      lg.addColorStop(0, "rgba(200,220,255,0.28)"); lg.addColorStop(1, "rgba(200,220,255,0)");
      ctx.fillStyle = lg;
      ctx.beginPath(); ctx.moveTo(x, -h); ctx.lineTo(x + (x < 0 ? 110 : -110), -h + 80); ctx.lineTo(x + (x < 0 ? 60 : -60), 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#e6eeff";
      ctx.beginPath(); ctx.arc(x, -h, 1.3, 0, Math.PI * 2); ctx.fill();
    });

    // tower beacon (blinking red)
    const blink = (Math.sin(time * 3) > 0) ? 1 : 0.2;
    ctx.fillStyle = `rgba(255,60,60,${blink})`;
    ctx.beginPath(); ctx.arc(tx + tw / 2, -th - 18.5, 1.1, 0, Math.PI * 2); ctx.fill();
    // small tower lights
    for (let y = -10; y > -th; y -= 21) {
      ctx.fillStyle = "rgba(255,220,160,0.9)";
      ctx.beginPath(); ctx.arc(tx + tw + 0.5, y, 0.7, 0, Math.PI * 2); ctx.fill();
    }

    // water tower & buildings far right
    ctx.fillStyle = "#0f1626";
    ctx.fillRect(125, -14, 26, 14);
    ctx.fillRect(158, -9, 18, 9);
    ctx.beginPath(); ctx.arc(190, -22, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(188.5, -22, 3, 22);
    ctx.restore();
  }

  // ---------------------------------------------------------------- rocket
  // Rocket geometry in metres (local coords: y up along body, origin at base of engines)
  const ROCKET = { width: 3.7, s1: 42, inter: 5, s2: 14, fairing: 13 };
  const TOTAL_LEN = ROCKET.s1 + ROCKET.inter + ROCKET.s2 + ROCKET.fairing;

  // Draws a stage in local metres, y up. opts: {boosterOnly, upperOnly}
  function drawRocketBody(opts) {
    const w = ROCKET.width, hw = w / 2;
    const bodyGrad = () => {
      const g = ctx.createLinearGradient(-hw, 0, hw, 0);
      g.addColorStop(0, "#7f8aa3"); g.addColorStop(0.18, "#e8edf6"); g.addColorStop(0.45, "#ffffff");
      g.addColorStop(0.75, "#c9d1e0"); g.addColorStop(1, "#6f7a92");
      return g;
    };
    if (!opts.upperOnly) {
      // first stage
      ctx.fillStyle = bodyGrad();
      ctx.beginPath();
      ctx.moveTo(-hw + 0.3, 0.8); ctx.lineTo(-hw, 2.5); ctx.lineTo(-hw, ROCKET.s1);
      ctx.lineTo(hw, ROCKET.s1); ctx.lineTo(hw, 2.5); ctx.lineTo(hw - 0.3, 0.8);
      ctx.closePath(); ctx.fill();
      // black engine skirt band
      ctx.fillStyle = "#1b2030"; ctx.fillRect(-hw, 0.8, w, 3.2);
      // soot streaks near base
      ctx.fillStyle = "rgba(40,40,50,0.18)";
      ctx.fillRect(-hw + 0.4, 4, 0.6, 14); ctx.fillRect(hw - 1.2, 4, 0.5, 10);
      // logo stripe
      ctx.fillStyle = "#1d4ed8"; ctx.fillRect(-hw, 26, w, 1.2);
      ctx.fillStyle = "#ff7a2f"; ctx.fillRect(-hw, 27.4, w, 0.5);
      // fins
      ctx.fillStyle = "#1a1f2e";
      ctx.beginPath(); ctx.moveTo(-hw, 9); ctx.lineTo(-hw - 2.6, 1.2); ctx.lineTo(-hw - 2.4, 0.4); ctx.lineTo(-hw, 1.5); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(hw, 9); ctx.lineTo(hw + 2.6, 1.2); ctx.lineTo(hw + 2.4, 0.4); ctx.lineTo(hw, 1.5); ctx.closePath(); ctx.fill();
      // landing legs hints
      ctx.fillStyle = "#2a3146";
      ctx.fillRect(-hw - 0.4, 1, 0.6, 7); ctx.fillRect(hw - 0.2, 1, 0.6, 7);
      // engines
      ctx.fillStyle = "#3a3f4d";
      for (const ex of [-1.25, 0, 1.25]) {
        ctx.beginPath(); ctx.moveTo(ex - 0.55, 0.9); ctx.lineTo(ex + 0.55, 0.9); ctx.lineTo(ex + 0.8, -0.6); ctx.lineTo(ex - 0.8, -0.6); ctx.closePath(); ctx.fill();
      }
      // interstage (dark) on top of S1
      const iy = ROCKET.s1;
      const ig = ctx.createLinearGradient(-hw, 0, hw, 0);
      ig.addColorStop(0, "#141826"); ig.addColorStop(0.4, "#2c3348"); ig.addColorStop(1, "#10131e");
      ctx.fillStyle = ig; ctx.fillRect(-hw, iy, w, ROCKET.inter);
      // grid fins
      ctx.fillStyle = "#3a4258";
      ctx.fillRect(-hw - 1.4, iy + 3.4, 1.4, 1.1); ctx.fillRect(hw, iy + 3.4, 1.4, 1.1);
    }
    if (!opts.boosterOnly) {
      const y0 = opts.upperOnly ? 0 : ROCKET.s1 + ROCKET.inter;
      // second stage
      ctx.fillStyle = bodyGrad();
      ctx.fillRect(-hw, y0, w, ROCKET.s2);
      ctx.fillStyle = "#1d4ed8"; ctx.fillRect(-hw, y0 + 3, w, 0.9);
      // fairing
      const fy = y0 + ROCKET.s2;
      ctx.beginPath();
      ctx.moveTo(-hw, fy); ctx.lineTo(-hw, fy + 4);
      ctx.bezierCurveTo(-hw, fy + 9, -hw * 0.55, fy + 12, 0, fy + ROCKET.fairing);
      ctx.bezierCurveTo(hw * 0.55, fy + 12, hw, fy + 9, hw, fy + 4);
      ctx.lineTo(hw, fy); ctx.closePath();
      ctx.fillStyle = bodyGrad(); ctx.fill();
      // fairing seam
      ctx.strokeStyle = "rgba(60,70,95,0.5)"; ctx.lineWidth = 0.12;
      ctx.beginPath(); ctx.moveTo(0, fy); ctx.lineTo(0, fy + ROCKET.fairing); ctx.stroke();
      // vacuum engine
      if (opts.upperOnly) {
        ctx.fillStyle = "#3a3f4d";
        ctx.beginPath(); ctx.moveTo(-0.9, 0); ctx.lineTo(0.9, 0); ctx.lineTo(1.3, -2.6); ctx.lineTo(-1.3, -2.6); ctx.closePath(); ctx.fill();
      }
    }
  }

  function drawVehicle(pos, angleDeg, opts, glow, screenPos) {
    const p = screenPos || project(pos.x, pos.y);
    const ppm = visPerM();
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angleDeg * DEG);
    ctx.scale(ppm, -ppm); // local y up
    if (glow > 0) {
      ctx.shadowColor = `rgba(255,170,90,${0.7 * glow})`;
      ctx.shadowBlur = 40 * ppm;
    }
    drawRocketBody(opts);
    ctx.restore();
    return p;
  }

  // engine nozzle position in world km given base pos and angle
  function engineWorld(pos, angleDeg, offsetM = 0) {
    const a = angleDeg * DEG;
    return { x: pos.x + Math.sin(a) * offsetM / 1000, y: pos.y - Math.cos(a) * offsetM / 1000 };
  }

  // ---------------------------------------------------------------- plume & particles
  function drawPlume(p, angleDeg, power, t, time, vacuum) {
    if (power <= 0.01) return;
    const ppm = visPerM();
    const gy = groundScreenY();
    ctx.save();
    if (gy < H + 2) {
      ctx.beginPath(); ctx.rect(-20, -20, W + 40, gy + 20); ctx.clip();
      // flame trench glow on the ground when the plume hits the deflector
      if (p.y > gy - 60 * ppm) {
        const tg = ctx.createRadialGradient(p.x, gy, 0, p.x, gy, 120 * ppm);
        tg.addColorStop(0, `rgba(255,170,80,${0.5 * power})`); tg.addColorStop(1, "rgba(255,120,40,0)");
        ctx.fillStyle = tg; ctx.fillRect(p.x - 200 * ppm, gy - 120 * ppm, 400 * ppm, 120 * ppm);
      }
    }
    const flicker = 0.9 + 0.1 * Math.sin(time * 37) + 0.05 * Math.sin(time * 91);
    const len = (vacuum ? 70 : 48) * power * flicker;       // metres
    const wid = (vacuum ? 26 : 9) * (0.6 + 0.4 * power) * (vacuum ? 1 + 0.0 : 1);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angleDeg * DEG);
    ctx.scale(ppm, ppm); // y down = along exhaust
    ctx.globalCompositeOperation = "lighter";

    // outer glow
    const og = ctx.createRadialGradient(0, len * 0.25, 0, 0, len * 0.25, len * 0.9);
    og.addColorStop(0, `rgba(255,150,60,${0.55 * power})`);
    og.addColorStop(0.4, `rgba(255,90,30,${0.22 * power})`);
    og.addColorStop(1, "rgba(255,60,20,0)");
    ctx.fillStyle = og;
    ctx.beginPath(); ctx.ellipse(0, len * 0.3, wid * 1.8, len * 0.95, 0, 0, Math.PI * 2); ctx.fill();

    // flame shape
    const flame = (wMul, lMul) => {
      ctx.beginPath();
      ctx.moveTo(-1.4 * wMul, 0);
      ctx.bezierCurveTo(-wid * 0.55 * wMul, len * 0.25 * lMul, -wid * 0.5 * wMul, len * 0.6 * lMul, 0, len * lMul);
      ctx.bezierCurveTo(wid * 0.5 * wMul, len * 0.6 * lMul, wid * 0.55 * wMul, len * 0.25 * lMul, 1.4 * wMul, 0);
      ctx.closePath();
    };
    const fg = ctx.createLinearGradient(0, 0, 0, len);
    fg.addColorStop(0, "rgba(255,255,240,0.95)");
    fg.addColorStop(0.15, "rgba(255,230,150,0.9)");
    fg.addColorStop(0.45, "rgba(255,140,50,0.75)");
    fg.addColorStop(0.8, "rgba(255,70,20,0.35)");
    fg.addColorStop(1, "rgba(255,40,10,0)");
    flame(1, 1); ctx.fillStyle = fg; ctx.fill();
    // core
    const cg = ctx.createLinearGradient(0, 0, 0, len * 0.55);
    cg.addColorStop(0, "rgba(255,255,255,1)");
    cg.addColorStop(0.4, "rgba(210,235,255,0.85)");
    cg.addColorStop(1, "rgba(150,200,255,0)");
    flame(0.45, 0.55); ctx.fillStyle = cg; ctx.fill();

    // shock diamonds
    if (!vacuum) {
      for (let i = 1; i <= 4; i++) {
        const yy = (len * 0.1) * i;
        const a = 0.55 * (1 - i / 5) * power;
        ctx.fillStyle = `rgba(255,250,220,${a})`;
        ctx.beginPath(); ctx.moveTo(0, yy - 1.6); ctx.lineTo(1.1, yy); ctx.lineTo(0, yy + 2.2); ctx.lineTo(-1.1, yy); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
    ctx.restore();
    ctx.globalCompositeOperation = "source-over";
  }

  // ---------------------------------------------------------------- persistent exhaust trail (real-time ageing)
  const exhaust = [];
  let lastExhaust = null;
  function recordExhaust(nz, angleDeg, power, realDt, vacuum) {
    if (power <= 0.03 || realDt <= 0) return;
    const a = angleDeg * DEG;
    const dir = { x: Math.sin(a), y: -Math.cos(a) };
    const side = { x: Math.cos(a), y: Math.sin(a) };
    const from = lastExhaust || nz;
    const ppm = pxPerM();
    const distPx = Math.hypot(nz.x - from.x, nz.y - from.y) * ppm * 1000;
    const n = Math.min(20, Math.max(1, Math.ceil(distPx / 8), Math.ceil((realDt * power) / 0.04)));
    const vr = visPerM() / ppm;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const j = (rng() - 0.5) * 2;
      exhaust.push({
        x: lerp(from.x, nz.x, u) + side.x * j * 0.0012 * vr * (1 + 2.0 * (1 - smooth(0.02, 0.6, nz.y))),
        y: lerp(from.y, nz.y, u) + side.y * j * 0.0012 * vr * (1 + 2.0 * (1 - smooth(0.02, 0.6, nz.y))),
        vx: dir.x * 0.003 + (rng() - 0.5) * 0.004, vy: dir.y * 0.003 + (rng() - 0.5) * 0.003,
        age: realDt * (1 - u), power, vacuum, side: rng() < 0.5 ? -1 : 1,
        size: (vacuum ? 5 : 2.2) * (0.8 + rng() * 0.4), grow: vacuum ? 6 : 2.6,
        alt: Math.max(nz.y, 0),
      });
    }
    lastExhaust = { x: nz.x, y: nz.y };
  }
  function updateExhaust(realDt) {
    for (let i = exhaust.length - 1; i >= 0; i--) {
      const p = exhaust[i];
      p.age += realDt;
      const lowAlt = 1 - smooth(3, 25, p.alt);
      if (p.age > 8 + 16 * lowAlt) { exhaust.splice(i, 1); continue; }
      const pad = 1 - smooth(0.05, 1.2, p.alt); // smoke on the pad billows out sideways and upward
      p.x += p.vx * realDt * (0.6 + 1.5 * lowAlt) + p.side * pad * 0.035 * realDt * (1 + 0.5 / (1 + p.age));
      p.y += p.vy * realDt + pad * 0.012 * realDt;
      if (p.y < 0.003) { p.y = 0.003; p.vy = Math.abs(p.vy) * 0.3; }
    }
    if (exhaust.length > 700) exhaust.splice(0, exhaust.length - 700);
  }
  // Pre-rendered soft smoke sprites (tinted radial gradients)
  const spriteCache = new Map();
  function smokeSprite(c) {
    const key = c.join(",");
    if (spriteCache.has(key)) return spriteCache.get(key);
    const cv = document.createElement("canvas");
    cv.width = cv.height = 128;
    const g = cv.getContext("2d");
    const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    rg.addColorStop(0, rgba(c, 1));
    rg.addColorStop(0.35, rgba(c, 0.62));
    rg.addColorStop(0.7, rgba(c, 0.2));
    rg.addColorStop(1, rgba(c, 0));
    g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
    spriteCache.set(key, cv);
    return cv;
  }
  function exhaustColor(p) {
    const lowAlt = 1 - smooth(3, 25, p.alt);
    const hot = Math.exp(-p.age / 0.35) * (0.5 + 0.5 * lowAlt);
    let c = mix([222, 224, 232], [150, 170, 215], smooth(10, 60, p.alt));
    c = mix(c, [255, 170, 86], hot * 0.85);
    return c.map((v) => Math.round(v / 12) * 12);
  }
  function exhaustAlpha(p) {
    const lowAlt = 1 - smooth(3, 25, p.alt);
    return p.power * (0.5 * lowAlt + 0.34 * (1 - lowAlt)) * Math.exp(-p.age / (2.0 + 6 * lowAlt));
  }
  function exhaustRadiusPx(p) {
    const lowAlt = 1 - smooth(3, 25, p.alt);
    const pad = 1 - smooth(0.05, 1.0, p.alt);
    const r = p.size * 1.5 + p.grow * 1.2 * p.age * (0.45 + 0.55 * lowAlt) + 11 * pad * Math.min(p.age, 6);
    return Math.max(Math.min(r, 120), 1.4);
  }
  // Exhaust trail: soft variable-width strokes along the recorded path (cheap), plus a modest number
  // of billow sprites for a cloudy edge and for the pad smoke clouds.
  function drawExhaust() {
    const N = exhaust.length;
    if (N < 2) return;
    const gyClip = groundScreenY();
    ctx.save();
    if (gyClip < H + 2) { ctx.beginPath(); ctx.rect(-20, -20, W + 40, gyClip + 20); ctx.clip(); }
    const pts = new Array(N);
    for (let i = 0; i < N; i++) pts[i] = project(exhaust[i].x, exhaust[i].y);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const layers = [
      { w: 2.6, a: 0.10 },
      { w: 1.6, a: 0.18 },
      { w: 0.9, a: 0.32 },
    ];
    for (const L of layers) {
      for (let i = 0; i < N - 1; i++) {
        const a = exhaust[i], b = exhaust[i + 1];
        const pa = pts[i], pb = pts[i + 1];
        if (Math.abs(pb.x - pa.x) > 600 || Math.abs(pb.y - pa.y) > 600) continue;
        const al = Math.min(exhaustAlpha(a), exhaustAlpha(b)) * L.a * 2.2;
        if (al < 0.008) continue;
        const r = (exhaustRadiusPx(a) + exhaustRadiusPx(b)) * 0.5;
        ctx.strokeStyle = rgba(exhaustColor(b), Math.min(al, 0.8));
        ctx.lineWidth = Math.max(r * L.w, 1);
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      }
    }
    // billows: cloudy edges along the trail and big pad clouds
    const bstep = Math.max(1, Math.ceil(N / 140));
    for (let i = 0; i < N; i += bstep) {
      const p = exhaust[i];
      const s = pts[i];
      const pad = 1 - smooth(0.05, 1.0, p.alt);
      const alpha = exhaustAlpha(p) * Math.min(1, bstep * 0.45) * (0.55 + 0.45 * pad);
      if (alpha < 0.01) continue;
      const r = exhaustRadiusPx(p) * (1.15 + 0.5 * pad);
      if (s.x < -r || s.x > W + r || s.y < -r || s.y > H + r) continue;
      ctx.globalAlpha = Math.min(alpha, 0.8);
      ctx.drawImage(smokeSprite(exhaustColor(p)), s.x - r, s.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  // ---------------------------------------------------------------- trajectory trace
  function drawTrajectory(t) {
    if (t <= 1) return;
    ctx.save();
    ctx.setLineDash([]);
    const pts = [];
    const n = 80;
    for (let i = 0; i <= n; i++) {
      const tt = (t * i) / n;
      const f = interp(tt);
      pts.push(project(f.down, f.alt));
    }
    // glow
    ctx.lineWidth = 5; ctx.strokeStyle = "rgba(255,150,70,0.07)";
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
    const g = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[pts.length - 1].x, pts[pts.length - 1].y);
    g.addColorStop(0, "rgba(255,170,90,0.0)"); g.addColorStop(1, "rgba(255,190,120,0.45)");
    ctx.lineWidth = 1.5; ctx.strokeStyle = g;
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
    ctx.restore();
  }

  // ---------------------------------------------------------------- altitude ticks on right side (subtle)
  function drawAltitudeScale(f) {
    if (f.alt < 3) return;
    const ticks = [10, 20, 50, 100, 150, 200];
    ctx.save();
    ctx.font = `12px "Share Tech Mono", monospace`;
    ctx.textAlign = "right";
    for (const km of ticks) {
      const p = project(state.cam.x + (W * 0.5) / state.cam.scale, km);
      if (p.y < 90 || p.y > H - 100) continue;
      ctx.strokeStyle = "rgba(150,190,255,0.18)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(W - 60, p.y); ctx.lineTo(W - 40, p.y); ctx.stroke();
      ctx.fillStyle = "rgba(170,200,255,0.55)";
      ctx.fillText(`${km} km`, W - 66, p.y + 4);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- HUD updates
  let lastCountShown = null;
  function updateHUD(f, t) {
    const clock = formatClock(t);
    dom.clock.textContent = clock;
    dom.clock.classList.toggle("flight", t >= 0);
    dom.teleTime.textContent = clock;
    dom.alt.textContent = f.alt < 10 ? f.alt.toFixed(2) : f.alt < 100 ? f.alt.toFixed(1) : Math.round(f.alt).toString();
    dom.vel.textContent = Math.round(f.vel).toLocaleString("en-US");
    dom.down.textContent = f.down < 10 ? f.down.toFixed(2) : f.down.toFixed(0);
    dom.thr.textContent = Math.round(f.thr).toString();
    dom.altMeter.style.width = `${clamp(f.alt / 200, 0, 1) * 100}%`;
    dom.velMeter.style.width = `${clamp(f.vel / 27000, 0, 1) * 100}%`;

    const ei = currentEventIndex(t);
    let evText = "Awaiting launch";
    if (state.started) {
      evText = ei >= 0 ? EVENTS[ei].name : "Awaiting launch";
      if (t < 0 && t > -COUNTDOWN && EVENTS[ei].key === "count") evText = "Countdown";
      if (t >= 0 && EVENTS[ei].key === "lift" && t > 12) evText = "Gravity turn";
      if (t > 200 && t < 352) evText = "Second-stage burn";
    }
    dom.event.textContent = evText;

    // status
    let st = "HOLD";
    if (state.started) st = state.paused ? "PAUSED" : t < 0 ? "COUNTDOWN" : t >= 352 ? "IN ORBIT" : "IN FLIGHT";
    dom.statusText.textContent = st;
    dom.status.classList.toggle("live", state.started && !state.paused);

    // timeline
    [...timelineList.children].forEach((li, i) => {
      li.classList.toggle("done", state.started && i < ei);
      li.classList.toggle("current", state.started && i === ei);
    });

    // countdown big numbers
    if (state.started && t < 0.6 && t > -COUNTDOWN - 0.01) {
      const n = Math.ceil(-t);
      const label = t >= 0 ? "0" : String(Math.max(n, 0));
      if (label !== lastCountShown) {
        lastCountShown = label;
        dom.countdown.textContent = label;
        dom.countdown.classList.add("pop");
        setTimeout(() => dom.countdown.classList.remove("pop"), 120);
      }
      dom.countdown.classList.toggle("show", t < 0.5);
    } else {
      dom.countdown.classList.remove("show");
    }
  }

  function handleBanners(t, dt) {
    const ei = currentEventIndex(t);
    if (state.started && ei !== state.bannerIdx) {
      state.bannerIdx = ei;
      const e = EVENTS[ei];
      if (e && e.banner && e.key !== "count") {
        dom.bannerKicker.textContent = e.banner[0];
        dom.bannerText.textContent = e.banner[1];
        dom.banner.classList.add("show");
        state.bannerTimer = e.key === "orbit" ? 6 : 2.6; // real seconds
      }
    }
    if (state.bannerTimer > 0) {
      state.bannerTimer -= dt;
      if (state.bannerTimer <= 0) dom.banner.classList.remove("show");
    }
  }

  // ---------------------------------------------------------------- main loop
  let last = performance.now();
  let wallTime = 0;
  function frame(now) {
    const dtReal = Math.min((now - last) / 1000, 0.25);
    last = now;
    wallTime += dtReal;

    if (state.running && !state.paused) {
      state.real += dtReal * state.speed;
      state.t = simOf(state.real);
      if (state.t > 352 + END_HOLD) { state.t = 352 + END_HOLD; state.running = false; state.finished = true; }
    }
    const t = state.t;
    const f = interp(t);
    const simDt = state.running && !state.paused ? dtReal * state.speed * (t > 0 ? simRate(state.real) : 1) : 0;

    updateCamera(f, t, dtReal);

    // vehicle state
    const pos = rocketPos(f);
    const separated = t >= 156;
    const angle = f.fpa; // body aligned with flight path (stylised)

    // nozzles
    const vp = visPerM();
    const pScr = project(pos.x, pos.y);
    const ax = Math.sin(angle * DEG), ay = -Math.cos(angle * DEG); // screen 'up the body'
    const along = (m) => ({ x: pScr.x + ax * m * vp, y: pScr.y + ay * m * vp });
    // after separation the upper stage keeps the tracked position; the booster is drawn behind it
    const s2Off = separated ? 0 : ROCKET.s1 + ROCKET.inter;
    const baseScr = separated ? along(-(ROCKET.s1 + ROCKET.inter) * 0) : pScr;
    const s1NozScr = along(-0.6);
    const s2BaseScr = separated ? pScr : along(s2Off);
    const upNozScr = { x: s2BaseScr.x - ax * 2.6 * vp, y: s2BaseScr.y - ay * 2.6 * vp };
    const s1Nozzle = unproject(s1NozScr.x, s1NozScr.y);
    const upperNozzle = unproject(upNozScr.x, upNozScr.y);
    if (separated && state.sepReal == null) { state.sepReal = state.real; state.sepAnchor = { x: s2BaseScr.x, y: s2BaseScr.y }; }
    if (!separated) state.sepReal = null;

    // shake: near pad during ignition/liftoff
    const shakeAmt = (t > IGNITION ? 1 : 0) * (1 - smooth(0.3, 3, f.alt)) * (f.thr / 100);
    state.shake = shakeAmt;

    // particles

    // ---- draw
    ctx.save();
    if (state.shake > 0) {
      const s = state.shake * 3.5;
      ctx.translate((rng() - 0.5) * s, (rng() - 0.5) * s);
    }
    drawSky(f, wallTime);
    drawEarth(f);
    drawTrajectory(t);
    drawExhaust();
    drawPad(f, t, wallTime);

    // plume lighting on the ground
    if (!separated && f.thr > 1 && f.alt < 2) {
      const gp = project(0, 0);
      const lg = ctx.createRadialGradient(gp.x, gp.y, 0, gp.x, gp.y - 10, 260 * clamp(pxPerM() * 3, 0.3, 1.5));
      lg.addColorStop(0, `rgba(255,160,70,${0.45 * (f.thr / 100)})`); lg.addColorStop(1, "rgba(255,120,40,0)");
      ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
    }

    // booster: falls away behind and below the upper stage (screen-anchored at separation)
    if (separated && state.sepReal != null && state.sepAnchor) {
      const dr = Math.max(state.real - state.sepReal, 0);
      const back = (ROCKET.s1 + ROCKET.inter) + 3 + dr * 55 + dr * dr * 22; // visual metres behind along track
      const drop = dr * 30 + dr * dr * 38; // px downward
      const bx = state.sepAnchor.x - ax * back * vp - dr * 18;
      const by = state.sepAnchor.y - ay * back * vp + drop;
      const fade = 1 - smooth(5.5, 8.5, dr);
      if (fade > 0 && bx > -200 && by < H + 200) {
        ctx.globalAlpha = fade;
        drawVehicle(null, angle + dr * 14, { boosterOnly: true }, 0, { x: bx, y: by });
        ctx.globalAlpha = 1;
      }
    }

    // exhaust trail
    {
      const realDt = state.running && !state.paused ? dtReal * state.speed : 0;
      const nz = separated ? upperNozzle : s1Nozzle;
      if (separated && t < 160) lastExhaust = null;
      recordExhaust(nz, angle, f.thr / 100, realDt, f.alt > 60);
      updateExhaust(realDt);
    }

    // plume
    if (!separated) drawPlume(s1NozScr, angle, f.thr / 100, t, wallTime, f.alt > 60);
    else drawPlume(upNozScr, angle, (f.thr / 100) * 0.7, t, wallTime, true);

    // vehicle
    if (!separated) drawVehicle(null, angle, {}, clamp(f.thr / 100, 0, 1) * (1 - smooth(30, 90, f.alt)) * 0.6, pScr);
    else drawVehicle(null, angle, { upperOnly: true }, 0, s2BaseScr);

    drawAltitudeScale(f);
    ctx.restore();

    updateHUD(f, t);
    handleBanners(t, dtReal);
    updateAudio(f, t);

    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- init
  window.addEventListener("resize", resize);
  resize();
  resetSim();
  window.__launchReplay = {
    state, simOf, realOf, interp,
    seek(t) { state.started = true; state.t = t; state.real = realOf(t); dom.startCard.classList.add("hidden"); },
    pause() { state.paused = true; },
    play() { state.paused = false; state.running = true; },
  };
  requestAnimationFrame(frame);
})();
