/* ──────────────────────────────────────────────────────────────
   RYUNO · 배경음과 효과음 (품사 경매와 같은 방식: 코드로 연주)
   - 음악 파일이 없어도 됩니다. 브라우저 정책상 화면을 한 번 누른 뒤부터 소리가 납니다.
   - 장면: lobby(대기실 118) · play(게임 중 152) · win(결과·최종 순위 140)
   - 2026-12: 더 빠르고 신나게 바꿈 (16분음표 · 뒷박 베이스 · 짝짝이), 파산·시상대 효과음 추가
   ────────────────────────────────────────────────────────────── */
const LS = "ryuno-sound";
let saved = {};
try { saved = JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) {}

export const Sound = {
  bgmOn: saved.bgm !== false, sfxOn: saved.sfx !== false,
  ctx: null, bus: null, sfxBus: null, noise: null,
  scene: "lobby", want: "lobby", playing: false, step: 0, next: 0, timer: null, custom: null,

  save() { try { localStorage.setItem(LS, JSON.stringify({ bgm: this.bgmOn, sfx: this.sfxOn })); } catch (e) {} },
  init() {
    try {
      this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === "suspended") this.ctx.resume();
      if (this.bus) return true;
      const C = this.ctx;
      this.bus = C.createGain(); this.bus.gain.value = .33; this.bus.connect(C.destination);
      this.sfxBus = C.createGain(); this.sfxBus.gain.value = .7; this.sfxBus.connect(C.destination);
      const len = C.sampleRate * .5, b = C.createBuffer(1, len, C.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = b;
      return true;
    } catch (e) { return false; }
  },
  /* 첫 터치에 소리 깨우기 */
  unlockOnTouch(withBgm) {
    const go = () => { if (this.init() && withBgm) this.start(); removeEventListener("pointerdown", go); removeEventListener("keydown", go); };
    addEventListener("pointerdown", go); addEventListener("keydown", go);
  },
  setScene(s) { this.want = s; if (this.custom) return; if (s === "win" && this.playing) { this.scene = "win"; this.step = 0; } },
  start() {
    if (!this.bgmOn || !this.init()) return;
    if (this.custom) { this.custom.play().catch(() => {}); return; }
    if (this.playing) return;
    this.playing = true; this.scene = this.want; this.step = 0; this.next = this.ctx.currentTime + .08;
    this.timer = setInterval(() => this.tick(), 25);
  },
  stop() { this.playing = false; clearInterval(this.timer); if (this.custom) this.custom.pause(); },
  toggleBgm() { this.bgmOn = !this.bgmOn; this.save(); if (this.bgmOn) this.start(); else this.stop(); return this.bgmOn; },
  toggleSfx() { this.sfxOn = !this.sfxOn; this.save(); return this.sfxOn; },
  setFile(file) {
    this.stop();
    if (this.custom) { try { URL.revokeObjectURL(this.custom.src); } catch (e) {} }
    this.custom = file ? Object.assign(new Audio(URL.createObjectURL(file)), { loop: true, volume: .5 }) : null;
    if (this.bgmOn) this.start();
  },

  hz: m => 440 * Math.pow(2, (m - 69) / 12),
  /* 16분음표 한 칸씩. 4마디(64칸)를 돌고, 장면은 마디 첫 칸에서 바뀜 */
  tick() {
    const C = this.ctx, BPM = { lobby: 118, play: 152, win: 140 };
    while (this.next < C.currentTime + .12) {
      const e = 60 / BPM[this.scene] / 4;
      const sw = this.scene === "lobby" && this.step % 2 ? e * .18 : 0;      // 대기실은 살짝 셔플
      try { this[this.scene](this.step, this.next + sw, e); } catch (err) {}
      this.next += e; this.step = (this.step + 1) % 64;
      if (this.step === 0) this.loop = (this.loop || 0) + 1;
      if (this.want !== this.scene && this.step % 16 === 0) { this.scene = this.want; this.step = 0; }
    }
  },

  /* ---- 소리 재료 ---- */
  env(t, a, d, v, out) { const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.001, t + a + d); g.connect(out || this.bus); return g; },
  osc(type, f, t, dur, dest, f2) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur); o.connect(dest); o.start(t); o.stop(t + dur + .02); return o; },
  lp(freq, dest) { const f = this.ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = freq; f.connect(dest); return f; },
  pluck(m, t, v = .07, d = .3, out) { this.osc("triangle", this.hz(m), t, d, this.lp(2800, this.env(t, .003, d, v, out))); },
  keys(ms, t, d, v = .04) { ms.forEach(m => this.osc("sawtooth", this.hz(m), t, d, this.lp(1500, this.env(t, .006, d, v)))); },
  bass(m, t, d, v = .2) { this.osc("triangle", this.hz(m), t, d, this.lp(700, this.env(t, .006, d, v))); this.osc("square", this.hz(m), t, d, this.lp(400, this.env(t, .006, d * .7, v * .25))); },
  lead(m, t, d, v = .05, out) { this.osc("square", this.hz(m), t, d, this.lp(2600, this.env(t, .01, d, v, out))); },
  kick(t, v = .3, out) { this.osc("sine", 150, t, .18, this.env(t, .002, .17, v, out), 42); },
  hit(t, freq, q, d, v, out) { const C = this.ctx, s = C.createBufferSource(); s.buffer = this.noise; const f = C.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q; s.connect(f); f.connect(this.env(t, .002, d, v, out)); s.start(t); s.stop(t + d + .05); },
  clap(t, v = .14, out) { [0, .012, .024].forEach(k => this.hit(t + k, 1400, .7, .1, v * (k ? .6 : 1), out)); },
  /* 쾅: 잡음이 낮은 쪽으로 가라앉음 */
  boom(t, d, v, out) {
    const C = this.ctx, s = C.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = C.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(4000, t); f.frequency.exponentialRampToValueAtTime(120, t + d);
    s.connect(f); f.connect(this.env(t, .004, d, v, out)); s.start(t); s.stop(t + d + .05);
  },

  /* ---- 장면: 대기실 (통통 튀는 셔플, D장조 · 118) ---- */
  lobby(step, t, e) {
    const bar = step >> 4, i = step & 15;
    const CH = [[62, 66, 69], [59, 62, 66], [55, 59, 62], [57, 61, 64]], B = [38, 35, 31, 33];
    if (i === 0 || i === 10) this.kick(t, .24);
    if (i === 4 || i === 12) this.clap(t, .08);
    if (i % 2 === 0) this.hit(t, 8000, 1.6, .025, i % 4 === 2 ? .04 : .022);
    if (i === 2 || i === 6 || i === 10 || i === 14) this.keys(CH[bar].map(m => m + 12), t, e * 1.3, .016);
    const BL = { 0: 0, 3: 12, 6: 7, 8: 0, 11: 12, 14: 10 };
    if (BL[i] != null) this.bass(B[bar] + BL[i], t, e * 1.8, .17);
    const MEL = [[78, 0, 81, 0, 78, 76, 0, 74], [74, 0, 0, 73, 74, 0, 78, 0], [71, 0, 74, 0, 79, 78, 76, 0], [76, 0, 73, 0, 69, 0, 0, 0]];
    if (i % 2 === 0) { const m = MEL[bar][i >> 1]; if (m) this.pluck(m, t, .045, e * 3); }
  },
  /* ---- 장면: 게임 중 (빠르고 신나게, C장조 I–V–vi–IV · 152) ---- */
  play(step, t, e) {
    const bar = step >> 4, i = step & 15, odd = (this.loop || 0) % 2;
    const CH = [[60, 64, 67], [59, 62, 67], [57, 60, 64], [57, 60, 65]], B = [36, 43, 45, 41];
    if (i % 4 === 0) this.kick(t, .3);                                        // 쿵쿵쿵쿵
    if (i === 4 || i === 12) this.clap(t, .13);
    if (odd && bar === 3 && i >= 12) this.clap(t, .07);                     // 두 바퀴마다 짝짝짝 채우기
    this.hit(t, 9500, 2, i % 4 === 2 ? .06 : .018, i % 4 === 2 ? .05 : .02); // 하이햇 (뒷박은 열린 소리)
    if (i % 4 === 2) this.bass(B[bar] + 12, t, e * 1.7, .15);                // 뒷박 베이스로 들썩
    if (i === 0) this.bass(B[bar], t, e * 2.5, .2);
    if (i === 14) this.bass(B[bar] + 7, t, e, .12);
    this.pluck(CH[bar][[0, 1, 2, 1][i % 4]] + 12, t, .016, e * 1.4);         // 16분 아르페지오
    if (i === 0 || i === 6 || i === 12) this.keys(CH[bar], t, e * 1.4, .014);
    const MEL = odd
      ? [[79, 0, 79, 81, 79, 0, 76, 0], [79, 0, 78, 79, 0, 74, 0, 71], [76, 0, 76, 77, 76, 0, 72, 0], [77, 79, 81, 0, 79, 0, 84, 0]]
      : [[76, 0, 79, 76, 0, 72, 74, 76], [74, 0, 71, 74, 0, 79, 0, 74], [72, 0, 76, 72, 0, 69, 71, 72], [77, 76, 74, 72, 74, 0, 79, 0]];
    if (i % 2 === 0) { const m = MEL[bar][i >> 1]; if (m) this.lead(m, t, e * 1.8, .028); }
  },
  /* ---- 장면: 결과 팡파르 (140) ---- */
  win(step, t, e) {
    const bar = step >> 4, i = step & 15;
    const CH = [[60, 64, 67], [65, 69, 72], [67, 71, 74], [72, 76, 79]], B = [36, 41, 43, 48];
    if (i % 4 === 0) this.kick(t, .28);
    if (i === 4 || i === 12 || (bar === 3 && i >= 8 && i % 2 === 0)) this.clap(t, .12);
    if (i % 2 === 0) this.hit(t, 9000, 2, .03, .03);
    if (i === 0 || i === 6 || i === 12) this.keys(CH[bar].map(m => m + 12), t, e * 2, .02);
    if (i % 4 === 0) this.bass(B[bar], t, e * 3, .19);
    const MEL = [[72, 0, 76, 0, 79, 0, 84, 0], [81, 0, 79, 0, 77, 0, 76, 0], [74, 0, 76, 77, 79, 0, 83, 0], [84, 0, 79, 0, 84, 0, 0, 0]];
    if (i % 2 === 0) { const m = MEL[bar][i >> 1]; if (m) this.lead(m, t, e * 3, .036); }
  },

  /* ================= 효과음 ================= */
  fx(name) {
    if (!this.sfxOn || !this.init()) return;
    const t = this.ctx.currentTime + .01, o = this.sfxBus;
    const P = (m, dt, v, d) => this.pluck(m, t + dt, v, d, o);
    const L = (m, dt, v, d) => this.lead(m, t + dt, d, v, o);
    switch (name) {
      case "card": this.hit(t, 3200, 1, .05, .24, o); this.osc("sine", 620, t, .07, this.env(t, .002, .07, .14, o), 980); break;
      case "draw": this.hit(t, 5200, 1.4, .1, .14, o); this.osc("sine", 380, t, .1, this.env(t, .004, .1, .08, o), 760); break;
      case "link": P(79, 0, .13, .16); P(86, .06, .13, .26); break;
      case "skip": this.osc("triangle", 620, t, .22, this.env(t, .004, .22, .16, o), 240); P(84, .02, .08, .12); break;
      case "rev": this.osc("triangle", 300, t, .14, this.env(t, .006, .14, .14, o), 1000); this.osc("triangle", 1000, t + .14, .14, this.env(t + .14, .006, .14, .12, o), 300); break;
      case "hit": this.kick(t, .5, o); this.boom(t, .35, .22, o); this.osc("sawtooth", 160, t, .3, this.lp(900, this.env(t, .005, .3, .12, o)), 70); break;
      case "combo": [72, 76, 79, 84, 88].forEach((m, k) => L(m, k * .05, .07, .16)); this.hit(t + .25, 9000, 2, .2, .08, o); break;
      case "uno": [84, 88, 91, 96].forEach((m, k) => L(m, k * .06, .085, .14)); break;
      case "catch": this.kick(t, .45, o); this.osc("sawtooth", 260, t, .16, this.lp(1400, this.env(t, .005, .16, .18, o)), 200); this.osc("sawtooth", 200, t + .16, .3, this.lp(1200, this.env(t + .16, .005, .3, .18, o)), 110); break;
      case "good": [76, 79, 84].forEach((m, k) => P(m, k * .06, .15, .28)); this.hit(t + .18, 10000, 2, .25, .07, o); break;
      case "bad": [0, .16].forEach(k => this.osc("square", 150, t + k, .13, this.lp(800, this.env(t + k, .004, .13, .12, o)))); break;
      case "turn": P(88, 0, .15, .12); P(93, .09, .14, .3); break;
      case "tick": this.osc("sine", 1300, t, .04, this.env(t, .001, .035, .1, o)); this.hit(t, 2500, 4, .02, .05, o); break;
      case "win": [72, 76, 79, 84].forEach((m, k) => L(m, k * .09, .08, .18)); [84, 88, 91].forEach(m => L(m, .4, .05, .7)); this.boom(t + .38, .5, .08, o); break;
      case "pop": [84, 79, 84, 91].forEach((m, k) => P(m, k * .06, .13, .22)); break;
      case "bust":                                       // 💥 파산: 쾅 + 미끄러져 내려가는 소리
        this.kick(t, .6, o); this.boom(t, .9, .32, o);
        this.osc("sawtooth", 520, t + .05, .8, this.lp(1600, this.env(t + .05, .01, .8, .16, o)), 55);
        this.osc("square", 392, t + .05, .8, this.lp(900, this.env(t + .05, .01, .8, .06, o)), 40);
        break;
      case "rise": this.osc("sine", 220, t, .5, this.env(t, .02, .5, .14, o), 1200); this.hit(t + .3, 7000, 1.5, .25, .08, o); break;
    }
  }
};

/* 사건 → 효과음 이름 */
export function fxOf(e) {
  switch (e.t) {
    case "play": return e.why === "place" || e.why === "strength" || e.why === "same" ? "link" : "card";
    case "draw": return "draw";
    case "skip": return "skip";
    case "rev": return "rev";
    case "swap": return "combo";
    case "d2": case "w4": case "atk": return "hit";
    case "combo": return "combo";
    case "uno": return "uno";
    case "catch": return "catch";
    case "quizres": return e.ok ? "good" : "bad";
    case "win": return "win";
    case "bust": return "bust";
  }
  return null;
}
