/* ──────────────────────────────────────────────────────────────
   RYUMI · 칠판 (심판)
   류노 칠판과 같은 틀: 방 만들기 · 테이블 자동 나누기 · 격자 · 자동 순회 ·
   선생님 판(진행 · 별 순위 · 설정) · 게임 마무리(최종 별 순위)
   학생 요청은 신호함(inbox)으로 받아 도착 순서대로 하나씩 처리합니다.
   ────────────────────────────────────────────────────────────── */
import { Net, P, newCode } from "./net.js?v=202612240925";
import { STALE_MS } from "./firebase-config.js?v=202612240925";
import * as E from "./engine.js?v=202612240925";
import { shuffle } from "./rng.js?v=202612240925";
import { esc, tileHTML, backHTML, evText, toaster, secLeft, confettiHTML, fsOK, fsOn, fsToggle, ic, rulesHTML } from "./ui.js?v=202612240925";
import { Sound, fxOf } from "./sound.js?v=202612240925";

const LS = "ryumi-host-v1";
const STAR_BY_RANK = [3, 2, 1];                 // 판마다 1등 3 · 2등 2 · 3등 1 (꼴찌는 받지 않음)
const LIMITS = [0, 10, 15, 20];                 // 판 시간 제한(분). 0 = 없음
const ls = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};

let H = null, code = null, seats = {}, ctx = null;
/* 생각 중인 판: 차례인 학생이 폰에서 짜 보는 바닥 (테이블 번호 → { seq, board }). 저장하지 않고 칠판에만 보여 줌 */
const DR = {};
let $stage, $layer, $tp = null, toast, lastEv = {}, flash = {}, alertK = {}, won = {}, tpOpen = false;
const TOUR_MS = 10000, REVEAL_MS = 2600;

/* ================================================================ 시작 */
export async function Board(context) {
  ctx = context;
  const $app = document.getElementById("app");
  $app.innerHTML = `<div class="wrap"><div class="logo">RYUMI</div><p class="muted">방을 여는 중…</p></div>`;

  const saved = ls.get(LS, null);
  if (saved && saved.code) {
    const m = await Net.get(P.meta(saved.code)).catch(() => null);
    if (m && m.host === Net.uid) { code = saved.code; H = saved; }
  }
  if (!code) {
    for (let i = 0; i < 8 && !code; i++) {
      const c = newCode();
      const old = await Net.get(P.meta(c)).catch(() => null);
      if (old && (old.at || 0) > Net.now() - STALE_MS) continue;
      try { await Net.set(P.room(c), { meta: { host: Net.uid, at: Net.TS, v: 1 } }); code = c; } catch (e) {}
    }
    if (!code) { $app.innerHTML = `<div class="err"><h1>방을 열지 못했어요</h1><p class="lead">새로 고침해 주세요.</p></div>`; return; }
    H = { code, phase: "lobby", cfg: { size: 4, limit: 0, v: 2 }, round: 0, tables: {} };
  }
  H = Object.assign({ stars: {}, history: [], awarded: {}, paused: null, view: "grid", tour: false }, H);
  H.cfg = Object.assign({ size: 4, limit: 0 }, H.cfg);
  if (H.cfg.v !== 2) H.cfg = { size: 4, limit: 0, v: 2 };           // 예전 설정(15분·6명)은 새 기본값으로
  H.cfg.size = Math.min(H.cfg.size, E.RULES.maxPlayers);
  save();

  const beat = () => Net.update(P.meta(code), { at: Net.TS }).catch(() => {});
  beat(); setInterval(beat, 60000);

  document.body.classList.add("board");
  $app.innerHTML = `<div id="fit"><div class="stage" id="stage"></div><div class="layer" id="layer"></div></div>`;
  $stage = document.getElementById("stage"); $layer = document.getElementById("layer");
  const fit = () => { const s = Math.min(innerWidth / 1280, innerHeight / 720); $stage.style.transform = $layer.style.transform = `scale(${s})`; };
  addEventListener("resize", fit); fit();
  Sound.unlockOnTouch(true);
  addEventListener("keydown", e => { if (e.key === " " && H.phase === "play" && e.target === document.body) { e.preventDefault(); togglePause(); } });

  Net.on(P.seats(code), v => { seats = v || {}; render(); });
  listenInbox();
  setInterval(loop, 250);
  publish(); render();
}

/* ================================================================ 저장·공개 */
let pubT = null, saveT = null, lastHands = {};
function save() { clearTimeout(saveT); saveT = setTimeout(() => ls.set(LS, H), 300); }
const rkOf = T => `${T.id}.${T.rnd || 1}`;
function publish() {
  clearTimeout(pubT);
  pubT = setTimeout(() => {
    const tables = {};
    for (const [id, T] of Object.entries(H.tables)) tables[id] = Object.assign(E.publicView(T), { rk: rkOf(T), paused: !!(H.paused || T.paused) });
    Net.set(P.pub(code), { phase: H.phase, round: H.round, cfg: H.cfg, tables, paused: !!H.paused, stars: H.stars }).catch(() => {});

    const upd = {}, inGame = new Set();
    for (const T of Object.values(H.tables)) for (const p of T.players) {
      inGame.add(p);
      const h = { tid: T.id, rk: rkOf(T), tiles: T.hands[p] };
      const key = JSON.stringify(h);
      if (lastHands[p] !== key) { upd[p] = h; lastHands[p] = key; }
    }
    for (const p of Object.keys(lastHands)) if (!inGame.has(p)) { upd[p] = null; delete lastHands[p]; }
    if (Object.keys(upd).length) Net.update(P.hands(code), upd).catch(() => {});
  }, 30);
  save();
}

/* ================================================================ 학생 요청 처리 */
function listenInbox() {
  const done = new Set();
  Net.on(P.inbox(code), box => {
    if (!box) return;
    const list = [];
    for (const [u, msgs] of Object.entries(box)) for (const [k, m] of Object.entries(msgs || {})) if (!done.has(k)) list.push([k, u, m]);
    list.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
    let changed = false, drew = false;
    for (const [k, u, m] of list) {
      done.add(k);
      Net.remove(`${P.mail(code, u)}/${k}`).catch(() => {});
      if (m && m.t === "draft") { if (draft(u, m)) drew = true; continue; }
      if (handle(u, m)) changed = true;
    }
    if (changed) afterChange();
    else if (drew) render();
  });
}
const tableOf = pid => Object.values(H.tables).find(T => T.players.includes(pid)) || null;
function handle(u, m) {
  if (!m || typeof m.t !== "string") return false;
  if (H.phase !== "play" || H.paused) return false;
  const T = tableOf(u); if (!T || T.paused || revealing()) return false;
  const board = m.board ? (typeof m.board === "string" ? JSON.parse(m.board) : m.board) : null;
  const r = E.act(T, u, { t: m.t, seq: m.seq, board }, Net.now());
  if (!r.ok && m.t === "commit") Net.update(P.seat(code, u), { err: r.err + "|" + Date.now() }).catch(() => {});
  return r.ok;
}

/* 학생이 보낸 '짜는 중' 판. 지금 차례인 학생의 것만, 이번 차례(seq) 것만 받음 */
function draft(u, m) {
  if (H.phase !== "play") return false;
  const T = tableOf(u); if (!T || T.phase === "end" || E.curPid(T) !== u || m.seq !== T.seq) return false;
  let b = null;
  try { b = m.board ? JSON.parse(m.board) : null; } catch (e) { return false; }
  if (b && !(Array.isArray(b) && b.every(x => Array.isArray(x) && x.every(Number.isInteger)))) return false;
  DR[T.id] = b ? { seq: T.seq, board: b } : null;
  return true;
}
const draftOf = T => { const d = DR[T.id]; return d && d.seq === T.seq && T.phase !== "end" ? d.board : null; };

function afterChange() {
  for (const T of Object.values(H.tables)) {
    /* 별: 판이 끝나면 순위대로 (혼자 남아 끝난 판은 없음) */
    const key = rkOf(T);
    if (T.phase === "end" && !H.awarded[key]) {
      H.awarded[key] = 1;
      if (!T.ev.some(e => e.left)) {
        const R = E.ranking(T), n = Math.min(STAR_BY_RANK.length, R.length - 1);
        R.slice(0, n).forEach((p, i) => star(p, STAR_BY_RANK[i]));
      }
    }
    if (T.phase === "end" && !T.logged) {
      T.logged = true; T.celebrate = true;
      H.history.push({ id: T.id, rnd: T.rnd || 1, multi: Object.keys(H.tables).length > 1, winner: T.winner });
      if (H.history.length > 40) H.history.shift();
    }
  }
  const V = viewTable();
  Sound.setScene(H.phase === "lobby" ? "lobby" : H.phase === "final" || (V && V.phase === "end") ? "win" : "play");
  publish(); render();
}
function viewTable() {
  const ts = Object.values(H.tables);
  if (H.phase !== "play" || !ts.length) return null;
  if (ts.length === 1) return ts[0];
  return H.view !== "grid" && H.tables[H.view] ? H.tables[H.view] : null;
}
const star = (pid, n) => { H.stars[pid] = Math.max(0, (H.stars[pid] || 0) + n); };
const revealing = () => Net.now() < (H.revealUntil || 0);

/* 0.25초마다: 시간 초과 · 남은 시간 표시 */
let lastTickSec = 0;
function loop() {
  const now = Net.now();
  if (H.phase === "play" && !H.paused && !revealing()) {
    let ch = false;
    for (const T of Object.values(H.tables)) if (!T.paused && T.phase !== "end" && E.tick(T, now)) ch = true;
    if (ch) afterChange();
    if (H.tour && Object.keys(H.tables).length > 1 && now - (H.tourAt || 0) > TOUR_MS) tourNext(now);
    const V = viewTable();
    if (V && V.phase !== "end" && !V.paused) {
      const s = secLeft(V.deadline, now);
      if (s <= 5 && s > 0 && s !== lastTickSec) Sound.fx("tick");
      lastTickSec = s;
    }
  }
  if (revealing() === false && $stage.dataset.k && $stage.dataset.k.startsWith("reveal")) render();
  $stage.querySelectorAll("[data-dl]").forEach(el => {
    const dl = +el.dataset.dl, tot = +el.dataset.tot || E.RULES.turnMs;
    const tEl = el.closest("[data-tid]"), T = tEl && H.tables[tEl.dataset.tid];
    const stop = H.paused || (T && T.paused);
    const left = stop ? dl - stop : dl - now;
    if (el.classList.contains("bar")) {
      const pct = Math.max(0, Math.min(100, left / tot * 100));
      el.firstElementChild.style.width = pct + "%";
      el.classList.toggle("low", pct < 25);
    } else if (el.classList.contains("clock")) {
      const s = Math.max(0, Math.ceil(left / 1000));
      el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      el.classList.toggle("low", s <= 60);
    } else el.textContent = Math.max(0, Math.ceil(left / 1000));
  });
  const tb = document.getElementById("tourbar");
  if (tb) tb.style.width = Math.min(100, (now - (H.tourAt || 0)) / TOUR_MS * 100) + "%";
}
function tourNext(now) {
  const ids = Object.keys(H.tables);
  const live = ids.filter(id => H.tables[id].phase !== "end");
  const pool = live.length ? live : ids;
  H.view = pool[(pool.indexOf(H.view) + 1) % pool.length]; H.tourAt = now;
  afterChange();
}

/* ================================================================ 선생님이 하는 일 */
const online = () => Object.entries(seats).filter(([, s]) => s && s.on).map(([u]) => u);
const limitMs = () => (H.cfg.limit || 0) * 60000;
function startRound() {
  const ids = shuffle(online());
  if (ids.length < 2) return alert("두 명 이상 들어와야 시작할 수 있어요.");
  const k = E.tableCount(ids.length, H.cfg.size);
  const groups = Array.from({ length: k }, () => []);
  ids.forEach((u, j) => groups[j % k].push(u));
  H.tables = {}; H.paused = null; won = {}; lastEv = {}; alertK = {};
  const now = Net.now(), reveal = k > 1 ? REVEAL_MS : 0;
  H.revealUntil = now + reveal;
  groups.forEach((g, i) => {
    const id = String(i + 1), T = E.newTable(id, g, now, limitMs());
    T.rnd = 1; E.shiftTime(T, reveal);
    H.tables[id] = T;
  });
  H.round++; H.phase = "play"; H.view = "grid"; H.tour = false;
  Sound.start(); Sound.fx("card");
  afterChange();
}
function restartTable(id) {
  const old = H.tables[id]; if (!old) return;
  const keep = old.players.filter(u => seats[u] && seats[u].on);
  const wait = online().filter(u => !tableOf(u) || tableOf(u) === old).filter(u => !keep.includes(u));
  while (keep.length < E.RULES.maxPlayers && wait.length) keep.push(wait.shift());
  if (keep.length < 2) return alert("이 테이블에 남은 학생이 한 명뿐이에요. 다른 테이블로 옮기거나 [새로 나누기]를 해 주세요.");
  const T = E.newTable(id, shuffle(keep), Net.now(), limitMs());
  T.rnd = (old.rnd || 1) + 1;
  H.tables[id] = T;
  lastEv[id] = 0; won[id] = 0; delete alertK[id];
  Sound.fx("card");
  afterChange();
}
function moveTo(pid, to) {
  const from = tableOf(pid), now = Net.now();
  if (from && from.id === to) return;
  const dst = H.tables[to];
  if (dst && dst.phase !== "end" && dst.players.length >= E.RULES.maxPlayers) return alert(`그 테이블은 ${E.RULES.maxPlayers}명이 꽉 찼어요.`);
  if (from) {
    if (from.phase !== "end") E.removePlayer(from, pid, now);
    else { from.players = from.players.filter(u => u !== pid); delete from.hands[pid]; }
  }
  if (dst && dst.phase !== "end") E.addPlayer(dst, pid);
  afterChange();
}
function tidyRoom() {
  const gone = Object.entries(seats).filter(([, s]) => !s || !s.on).map(([u]) => u);
  if (!confirm(`방을 정리할까요?\n\n· 나간 학생 ${gone.length}명의 이름을 지워요\n· 모든 학생의 별과 판 기록을 지워요\n· 지금 들어와 있는 학생은 그대로 남아요`)) return;
  gone.forEach(u => { Net.remove(P.seat(code, u)).catch(() => {}); delete seats[u]; });
  H.stars = {}; H.history = []; H.awarded = {}; H.round = 0;
  toLobby();
}
function starRank(withZero = false) {
  const list = Object.keys(seats).map(u => [u, H.stars[u] || 0]).filter(([, n]) => withZero || n > 0)
    .sort((a, b) => b[1] - a[1] || nm(a[0]).localeCompare(nm(b[0]), "ko"));
  let rank = 0, prev = null;
  return list.map(([u, n], i) => { if (n !== prev) { rank = i + 1; prev = n; } return { u, n, rank }; });
}
function finishGame() {
  if (!Object.keys(seats).length) return alert("아직 들어온 학생이 없어요.");
  if (!confirm("게임을 마무리하고 최종 별 순위를 띄울까요?\n\n진행 중인 판은 모두 끝나요. 별은 그대로 남아요.")) return;
  H.phase = "final"; H.tables = {}; H.paused = null; H.tour = false; H.view = "grid"; H.finalAt = Date.now();
  closePanel();
  if (fsOK() && !fsOn()) fsToggle(true);
  afterChange();
}
function toLobby() { H.phase = "lobby"; H.tables = {}; H.paused = null; H.tour = false; H.view = "grid"; afterChange(); }
function togglePause(id) {
  if (H.phase !== "play") return;
  const now = Net.now();
  if (id && H.tables[id]) {
    const T = H.tables[id];
    if (T.paused) { E.shiftTime(T, now - T.paused); T.paused = null; } else T.paused = now;
    return afterChange();
  }
  if (H.paused) {
    const ms = now - H.paused;
    Object.values(H.tables).forEach(T => { if (!T.paused) E.shiftTime(T, ms); });
    H.paused = null;
  } else H.paused = now;
  afterChange();
}
function kick(pid) {
  const s = seats[pid]; if (!s) return;
  if (!confirm(`${s.name} 학생을 내보낼까요? (다시 들어오면 새로 참가합니다)`)) return;
  const T = tableOf(pid);
  if (T && T.phase !== "end") E.removePlayer(T, pid, Net.now());
  else if (T) { T.players = T.players.filter(u => u !== pid); delete T.hands[pid]; }
  Net.remove(P.seat(code, pid)).catch(() => {});
  delete seats[pid];
  afterChange();
}
function rename(pid) {
  const s = seats[pid]; if (!s) return;
  const n = (prompt("새 이름 (12자까지)", s.name) || "").trim().slice(0, 12);
  if (n) Net.update(P.seat(code, pid), { name: n }).catch(() => {});
}
function gift(pid) {
  const T = tableOf(pid); if (!T || T.phase === "end") return;
  E.forceGive(T, pid, 1); afterChange();
}
async function closeRoom() {
  if (!confirm("방을 닫을까요? 들어온 학생들은 모두 나가게 됩니다.")) return;
  await Net.remove(P.room(code)).catch(() => {});
  ls.set(LS, null); location.href = ctx.homeURL();
}
const nm = p => (seats[p] && seats[p].name) || "?";

/* ================================================================ 그리기 */
function render() {
  if (!$stage) return;
  if (H.phase === "lobby") renderLobby();
  else if (H.phase === "final") renderFinal();
  else {
    const ts = Object.values(H.tables), V = viewTable();
    if (!ts.length) renderLobby();
    else if (revealing() && ts.length > 1) renderReveal(ts);
    else if (!V) renderMany(ts);
    else if (V.phase === "end") V.celebrate ? renderWin(V) : renderEnd(V);
    else renderOne(V);
  }
  renderOverlay();
  renderQR();
  if (tpOpen) renderPanelSoon();
}
let qrOpen = false;
function renderQR() {
  let el = document.getElementById("qrov");
  if (!qrOpen || H.phase === "lobby") { if (el) el.remove(); qrOpen = false; return; }
  if (el && el.isConnected && el.parentElement === $stage) return;
  el = document.createElement("div"); el.id = "qrov"; el.className = "qrov";
  el.innerHTML = `<div class="qrbox"><div class="qrt">QR코드</div>
    <div class="qr big">${typeof qrSVG === "function" ? qrSVG(ctx.joinURL(code)) : ""}</div>
    <div class="qrc">방 번호 <b>${code}</b></div>
    <button class="pill y" data-qx="1">닫기</button></div>`;
  el.onclick = e => { if (e.target === el || e.target.closest("[data-qx]")) { qrOpen = false; el.remove(); } };
  $stage.appendChild(el);
}
function head(extra = "") {
  const qrb = H.phase !== "lobby" ? `<button class="pill sm qrb" data-b="qr" title="튕긴 학생이 다시 들어오는 QR">📱 다시 들어오기</button>` : "";
  return `<div class="bhd"><span class="logo">RYUMI</span><span class="bcode">방 <b>${code}</b></span>${qrb}${extra}
    <span class="conn"><span class="dot ${Net.ok ? "" : "off"}"></span>${Net.kind === "local" ? "시험 모드" : Net.ok ? "연결됨" : "연결 끊김"}</span></div>`;
}
function bbar(extra = "") {
  return `<div class="bbar">${extra}${fsOK() ? `<button class="pill sm" data-b="fs" title="전체 화면">⛶</button>` : ""}<button class="pill sm" data-b="sound">${Sound.bgmOn ? "🔊" : "🔈"}</button><button class="pill sm tbtn" data-b="panel">⚙ 선생님</button></div>`;
}
function zoomBar(T) {
  const multi = Object.keys(H.tables).length > 1;
  if (!multi) return bbar(T.phase !== "end" ? `<button class="pill sm" data-b="pause" id="pz">${H.paused ? "▶ 다시 시작" : "⏸ 멈춤"}</button>` : "");
  return bbar(`<button class="pill sm back" data-b="grid">◀ 전체 보기</button>
    <button class="pill sm ${H.tour ? "on" : ""}" data-b="tour">${H.tour ? "⏹ 순회 멈춤" : "⏵ 자동 순회"}</button>
    ${T.phase !== "end" ? `<button class="pill sm" data-b="tpause" id="pz">${T.paused ? "▶ 이 테이블 다시" : "⏸ 이 테이블 멈춤"}</button>` : ""}`);
}
function wire() {
  $stage.querySelectorAll("[data-b]").forEach(b => b.onclick = () => {
    const k = b.dataset.b;
    if (k === "panel") { tpOpen = !tpOpen; return tpOpen ? renderPanel() : closePanel(); }
    if (k === "sound") { Sound.toggleBgm(); return render(); }
    if (k === "pause") return togglePause();
    if (k === "start" || k === "reshuffle") { if (fsOK() && !fsOn()) fsToggle(true); return startRound(); }
    if (k === "next") { const V = viewTable(); if (fsOK() && !fsOn()) fsToggle(true); return V ? restartTable(V.id) : startRound(); }
    if (k === "grid") { H.view = "grid"; H.tour = false; return afterChange(); }
    if (k === "tour") { H.tour = !H.tour; if (H.tour) tourNext(Net.now()); else { H.view = "grid"; afterChange(); } return; }
    if (k === "tpause") { const V = viewTable(); return V && togglePause(V.id); }
    if (k === "fs") return fsToggle();
    if (k === "tidy") return tidyRoom();
    if (k === "results") { const V = viewTable(); if (V) V.celebrate = false; save(); return afterChange(); }
    if (k === "lobby") return toLobby();
    if (k === "finish") return finishGame();
    if (k === "qr") { qrOpen = true; return renderQR(); }
    if (k === "rules") {
      const m = document.createElement("div"); m.className = "modal on";
      m.innerHTML = `<div class="mbox rulesbox">${rulesHTML()}<button class="pill y">닫기</button></div>`;
      m.onclick = e => { if (e.target === m || e.target.tagName === "BUTTON") m.remove(); };
      $layer.appendChild(m);
    }
  });
}

/* ---------- 대기실 ---------- */
function renderLobby() {
  const ids = Object.keys(seats), on = online();
  const k = E.tableCount(on.length, H.cfg.size);
  const split = k ? Array.from({ length: k }, (_, i) => Math.floor(on.length / k) + (i < on.length % k ? 1 : 0)).join("·") : "";
  $stage.className = "stage lobby"; $stage.dataset.k = "lobby";
  $stage.innerHTML = `${head()}
    <div class="lb-left">
      <div class="qr big">${typeof qrSVG === "function" ? qrSVG(ctx.joinURL(code)) : ""}</div>
      <div class="muted">방 번호</div><div class="codebig">${code}</div>
      <div class="muted small">${esc(ctx.joinURL(code).replace(/^https?:\/\//, ""))}</div>
    </div>
    <div class="lb-right">
      <h2>들어온 사람 <b class="y">${on.length}</b>명${ids.length > on.length || H.round || Object.keys(H.stars).length ? ` <button class="pill sm tidy" data-b="tidy">${ic("tidy")} 방 정리</button>` : ""}</h2>
      <div class="chips">${ids.length ? ids.map(u => `<span class="chip ${seats[u].on ? "" : "off"}">${esc(seats[u].name)}${H.stars[u] ? ` <i>⭐${H.stars[u]}</i>` : ""}</span>`).join("") : `<span class="muted">QR을 찍거나 방 번호를 넣어 들어오세요.</span>`}</div>
      <div class="opt"><span>한 테이블 인원</span><div class="seg">${[2, 3, 4].map(n => `<button data-size="${n}" class="${H.cfg.size === n ? "on" : ""}">${n}명</button>`).join("")}</div></div>
      <div class="lb-sub"><span class="muted small">${H.cfg.limit ? `판 시간 ${H.cfg.limit}분 · 지나면 남은 점수가 적은 순서로 순위` : "누군가 타일을 다 낼 때까지 해요 · 판 시간 제한은 선생님 설정에서"}</span>
        <span class="lb-rules"><span>⏱ 차례 ${E.RULES.turnMs / 1000}초</span><span>🧩 처음 ${E.RULES.firstMeld}점</span><span>⭐ 3·2·1</span></span></div>
      <div class="lb-ex">
        <div class="rex"><div class="tw">${tileHTML(0)}${tileHTML(1)}${tileHTML(2)}</div><span><b>줄</b> 같은 색 · 자음 순서대로</span></div>
        <div class="rex"><div class="tw">${tileHTML(6)}${tileHTML(20)}${tileHTML(48)}</div><span><b>모둠</b> 같은 자음 · 다른 색</span></div>
        <button class="pill sm" data-b="rules">${ic("book")} 규칙 전체</button></div>
      <div class="go">${k ? `<span class="muted">→ 테이블 ${k}개 (${split}명)</span>` : `<span class="muted">두 명 이상 들어오면 시작할 수 있어요.</span>`}
        <button class="pill y xl" data-b="start" ${k ? "" : "disabled"}>게임 시작</button></div>
    </div>${bbar()}`;
  $stage.querySelectorAll("[data-size]").forEach(b => b.onclick = () => { H.cfg.size = +b.dataset.size; afterChange(); });
  $stage.querySelectorAll("[data-lim]").forEach(b => b.onclick = () => { H.cfg.limit = +b.dataset.lim; afterChange(); });
  wire();
}

/* 바닥 세트들 그리기 (칠판·결과 공용). last = 방금 낸 타일 */
function boardHTML(T, cls = "", dr = null) {
  const last = new Set(T.last || []);
  if (dr) {
    const base = new Set(T.board.flat());
    if (!dr.length) return `<div class="bd ${cls} empty"><span>✏ 생각 중…</span></div>`;
    return `<div class="bd ${cls} drafting">${dr.map(s => {
      const a = E.analyze(s), fresh = s.some(i => !base.has(i));
      return `<div class="set ${a ? (fresh ? "dok" : "") : "dbad"}">${s.map(i => tileHTML(i, { jv: a && a.jv[i], cls: base.has(i) ? "" : "draft" })).join("")}</div>`;
    }).join("")}</div>`;
  }
  if (!T.board.length) return `<div class="bd ${cls} empty"><span>아직 바닥이 비었어요 · 처음 내려놓기는 ${E.RULES.firstMeld}점 이상</span></div>`;
  return `<div class="bd ${cls}">${T.board.map(s => {
    const a = E.analyze(s) || { jv: {} };
    return `<div class="set">${s.map(i => tileHTML(i, { jv: a.jv[i], cls: last.has(i) ? "new" : "" })).join("")}</div>`;
  }).join("")}</div>`;
}
/* 판 시간 남은 시계 */
const clockHTML = T => T.endAt ? `<span class="rclock">⏳ <b class="clock" data-dl="${T.endAt}">${secLeft(T.endAt, Net.now())}</b></span>` : "";

/* ---------- 테이블 하나: 큰 판 ---------- */
function renderOne(T) {
  const V = E.publicView(T), multi = Object.keys(H.tables).length > 1, key = rkOf(T) + (H.tour ? "t" : "");
  if ($stage.dataset.k !== key || !document.getElementById("rboard")) {
    $stage.className = "stage one rm"; $stage.dataset.k = key; $stage.dataset.tid = T.id;
    $stage.innerHTML = `${head(`<span class="bround">${multi ? `<b class="tno">${T.id}번 테이블</b> · ` : ""}${T.rnd || 1}판</span><span id="rclock"></span><span class="wait" id="wait"></span>`)}
      ${H.tour ? `<div class="tour"><i id="tourbar"></i></div>` : ""}
      <div class="rpool" id="rpool"></div>
      <div class="rboard" id="rboard"></div><div class="dlabel" id="dlabel"></div>
      <div class="seats" id="seats"></div>
      <div class="toastwrap" id="toast"></div>${zoomBar(T)}`;
    toast = toaster(document.getElementById("toast"));
    lastEv[T.id] = T.evn;
    wire();
  }
  const g = id => document.getElementById(id);
  const waiting = online().filter(u => !tableOf(u)).length;
  if (g("pz")) g("pz").textContent = multi ? (T.paused ? "▶ 이 테이블 다시" : "⏸ 이 테이블 멈춤") : H.paused ? "▶ 다시 시작" : "⏸ 멈춤";
  g("wait").textContent = waiting ? `대기 ${waiting}명` : "";
  g("rclock").innerHTML = clockHTML(T);
  g("rpool").innerHTML = `${backHTML()}<span>더미 <b>${V.pool}</b>장</span>`;
  const dr = draftOf(T);
  const bk = JSON.stringify(dr || T.board) + T.evn + (dr ? "d" : "");
  if (g("rboard").dataset.k !== bk) { g("rboard").dataset.k = bk; g("rboard").innerHTML = boardHTML(T, "big", dr); fitBoard(g("rboard")); }
  g("dlabel").innerHTML = dr ? `✏ <b>${esc(nm(V.turn))}</b> 짜는 중…` : "";
  g("dlabel").classList.toggle("on", !!dr);
  g("seats").innerHTML = V.p.map(p => seatHTML(T, V, p)).join("");
  let best = null;
  newEvents(T, e => { toast(evText(e, nm)); const f = fxOf(e); if (f && (!best || f !== "card")) best = f; });
  if (best) Sound.fx(best);
}
/* 세트가 많으면 타일을 줄여서 한 화면에 */
function fitBoard(el) {
  const bd = el.firstElementChild; if (!bd || bd.classList.contains("empty")) return;
  let tw = 46;
  bd.style.setProperty("--tw", tw + "px");
  while (tw > 22 && bd.scrollHeight > el.clientHeight) { tw -= 2; bd.style.setProperty("--tw", tw + "px"); }
}
function seatHTML(T, V, p) {
  const s = seats[p] || {}, me = V.turn === p, n = V.n[p], opened = V.op.includes(p);
  const tags = [];
  tags.push(opened ? `<i class="tag ok">내려놓음</i>` : `<i class="tag off">아직 ${E.RULES.firstMeld}점 전</i>`);
  if (n === 1) tags.push(`<i class="tag warn">1장!</i>`);
  if (V.winner === p) tags.push(`<i class="tag win">승리</i>`);
  if (H.stars[p]) tags.push(`<i class="tag st">⭐${H.stars[p]}</i>`);
  if (!s.on) tags.push(`<i class="tag off">나감</i>`);
  const bar = me && V.phase === "play" ? `<div class="bar" data-dl="${V.dl}" data-tot="${E.RULES.turnMs}"><i></i></div>` : "";
  return `<div class="seat ${me ? "now" : ""} ${s.on ? "" : "gone"}"><div class="sn">${esc(nm(p))}</div>
    <div class="sc"><span class="fan">${"<i></i>".repeat(Math.min(n, 12))}</span><b>${n}</b>장</div><div class="tags">${tags.join("")}</div>${bar}</div>`;
}
function newEvents(T, fn) {
  const seen = lastEv[T.id] || 0;
  for (const e of T.ev) if (e.n > seen) fn(e);
  lastEv[T.id] = T.evn;
}

/* ---------- 우승 장면 ---------- */
function renderWin(T) {
  const key = "win" + rkOf(T);
  if ($stage.dataset.k === key) return;
  const multi = Object.keys(H.tables).length > 1, how = T.ev.find(e => e.t === "win" || e.t === "timeup") || {};
  $stage.dataset.k = key; $stage.dataset.tid = T.id;
  $stage.className = "stage win rm";
  $stage.innerHTML = `${head(`<span class="bround">${multi ? `<b class="tno">${T.id}번 테이블</b> · ` : ""}${T.rnd || 1}판</span>`)}
    <div class="wglow"></div>
    ${T.board.length ? `<div class="wboard">${boardHTML(T)}</div>` : ""}
    <div class="wtitle"><span class="wtro">🏆</span><b>${esc(nm(T.winner))}</b> ${how.byScore ? "1등!" : "승리!"}</div>
    <div class="wsub">${how.t === "timeup" ? "판 시간이 끝났어요 · 남은 점수가 가장 적어요" : how.byScore ? "더미가 떨어졌어요 · 남은 점수가 가장 적어요" : how.left ? "혼자 남았어요" : "타일을 모두 냈어요!"}</div>
    ${confettiHTML(140, 0, (T.rnd || 1) * 7 + +T.id)}
    <div class="ego"><button class="pill y xl" data-b="next">다음 판</button><button class="pill" data-b="results">결과 보기</button></div>${zoomBar(T)}`;
  wire();
  Sound.fx("win");
}
/* ---------- 새 테이블 발표 ---------- */
function renderReveal(ts) {
  if ($stage.dataset.k === "reveal" + H.round) return;
  $stage.className = "stage reveal"; $stage.dataset.k = "reveal" + H.round; delete $stage.dataset.tid;
  const k = ts.length, n = ts.reduce((a, T) => a + T.players.length, 0), step = Math.min(140, (REVEAL_MS - 900) / Math.max(1, n));
  $stage.innerHTML = `${head(`<span class="bround">${H.round > 1 ? "새로 섞기" : "테이블 나누기"}</span>`)}
    <div class="rvt"><span class="rvd">🔀</span>새 테이블 발표!</div>
    <div class="rvg g${k <= 4 ? 2 : 3} ${k <= 2 ? "r1" : ""}">${ts.map((T, i) => `<div class="rvb" style="animation-delay:${i * 60}ms"><b>${T.id}번 테이블</b>
      <div>${T.players.map((p, j) => `<span style="animation-delay:${(300 + (j * k + i) * step) | 0}ms">${esc(nm(p))}</span>`).join("")}</div></div>`).join("")}</div>
    <div class="rvs">잠시 뒤 타일을 나눠 줄게요!</div>${bbar()}`;
  wire();
}

/* ---------- 테이블 여러 개: 격자 ---------- */
function renderMany(ts) {
  $stage.className = "stage many rm"; $stage.dataset.k = "grid"; delete $stage.dataset.tid;
  const waiting = online().filter(u => !tableOf(u)).length, done = ts.filter(T => T.phase === "end").length;
  let best = null;
  $stage.innerHTML = `${head(`<span class="bround">테이블 ${ts.length}개${done ? ` · 🏆 ${done}개 끝남` : ""}</span>${waiting ? `<span class="wait">대기 ${waiting}명</span>` : ""}`)}
    <div class="grid g${ts.length <= 4 ? 2 : 3} ${ts.length <= 2 ? "r1" : ""} ${ts.length > 6 ? "dense" : ""}">${ts.map(T => panelHTML(T, f => { if (!best || f === "win") best = f; })).join("")}</div>
    ${done === ts.length ? `<div class="allend"><b>🏁 모든 테이블이 끝났어요</b><button class="pill y xl" data-b="reshuffle">🔀 새로 섞어서 다음 판</button><span>칸마다 [다음 판]을 누르면 같은 친구들끼리 한 판 더</span></div>` : ""}
    <div class="ghint">칸을 누르면 그 테이블을 크게 봐요</div>
    ${bbar(`<button class="pill sm" data-b="tour">⏵ 자동 순회</button><button class="pill sm" data-b="pause">${H.paused ? "▶ 모두 다시" : "⏸ 모두 멈춤"}</button>`)}`;
  $stage.querySelectorAll(".panel[data-tid]").forEach(el => el.onclick = e => {
    const rs = e.target.closest("[data-rs]");
    if (rs) return restartTable(rs.dataset.rs);
    H.view = el.dataset.tid; H.tour = false; afterChange();
  });
  wire();
  if (best && best !== "card" && best !== "draw") Sound.fx(best);
}
function panelHTML(T, onFx) {
  const V = E.publicView(T), end = V.phase === "end";
  if (end && !won[T.id]) won[T.id] = Date.now();
  let line = "";
  newEvents(T, e => {
    const x = evText(e, nm);
    if (x) { line = x.big ? `${x.big} ${x.small || ""}` : x.small; flash[T.id] = Date.now(); }
    const k = e.t === "win" || e.t === "timeup" ? "win" : e.t === "one" ? "hot" : e.first ? "uno" : null;
    if (k) alertK[T.id] = { k, at: Date.now() };
    const f = fxOf(e); if (f) onFx(f);
  });
  if (line) flash[T.id + "l"] = line;
  const al = alertK[T.id] && (end || Date.now() - alertK[T.id].at < 2500) ? "al-" + alertK[T.id].k : "";
  const fl = Date.now() - (flash[T.id] || 0) < 1200 ? "flash" : "";
  if (end) return `<div class="panel done ${al}" data-tid="${T.id}">
    <div class="ph"><b>${T.id}번 테이블</b><span class="dirs">${T.rnd || 1}판</span></div>
    <div class="pwin"><span>🏆</span><b>${esc(nm(V.winner))}</b><i>${T.ev.some(e => e.byScore) ? "1등!" : "승리!"}</i></div>
    <div class="pend"><button class="pill y sm" data-rs="${T.id}">다음 판 ▶</button></div>
    ${won[T.id] && Date.now() - won[T.id] < 4500 ? confettiHTML(40, Date.now() - won[T.id], +T.id) : ""}</div>`;
  return `<div class="panel ${fl} ${al} ${T.paused ? "paused" : ""}" data-tid="${T.id}">
    <div class="ph"><b>${T.id}번 테이블</b><span class="dirs">${T.rnd || 1}판 · 더미 ${V.pool}</span>${T.paused ? `<span class="tag off">멈춤</span>` : ""}${clockHTML(T)}
      ${V.turn ? `<div class="bar" data-dl="${V.dl}" data-tot="${E.RULES.turnMs}"><i></i></div>` : ""}</div>
    <div class="pb rmp"><div class="pbd ${draftOf(T) ? "dr" : ""}">${boardHTML(T, "mini", draftOf(T))}${draftOf(T) ? `<span class="pdl">✏ 짜는 중</span>` : ""}</div>
      <ul>${V.p.map(p => `<li class="${V.turn === p ? "now" : ""} ${seats[p] && seats[p].on ? "" : "gone"}"><span>${esc(nm(p))}</span><i>${V.op.includes(p) ? "" : "준비"}</i><b>${V.n[p]}</b></li>`).join("")}</ul></div>
    <div class="pline">${esc(flash[T.id + "l"] || `세트 ${T.board.length}개`)}</div></div>`;
}
/* ---------- 결과 ---------- */
function renderEnd(T) {
  const multi = Object.keys(H.tables).length > 1, R = E.ranking(T), byScore = T.ev.some(e => e.byScore);
  $stage.className = "stage end rm"; $stage.dataset.k = "end" + rkOf(T); $stage.dataset.tid = T.id;
  const top = Object.entries(H.stars).filter(([u]) => seats[u]).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const gave = T.ev.some(e => e.left) ? 0 : Math.min(STAR_BY_RANK.length, R.length - 1);
  $stage.innerHTML = `${head(`<span class="bround">${multi ? `<b class="tno">${T.id}번 테이블</b> · ` : ""}${T.rnd || 1}판 결과</span>`)}
    <h1 class="etitle">🏆 ${esc(nm(T.winner))} ${byScore ? "1등!" : "승리!"}</h1>
    <div class="results g1 ${top.length ? "withstars" : ""}"><div class="res-t">
      <ol>${R.map((p, i) => `<li class="${i === 0 ? "w" : ""}"><span>${i === 0 ? "🏆" : i + 1}</span>${esc(nm(p))}${i < gave ? ` <em>⭐+${STAR_BY_RANK[i]}</em>` : ""}<b>${T.hands[p].length}장 · ${E.handScore(T.hands[p])}점</b></li>`).join("")}</ol></div></div>
    ${top.length ? `<div class="stars"><b>⭐ 별 순위</b>${top.map(([u, n], i) => `<span>${i + 1}. ${esc(nm(u))} <i>${n}</i></span>`).join("")}</div>` : ""}
    <div class="ego"><button class="pill y xl" data-b="next">다음 판</button>${multi ? "" : `<button class="pill" data-b="lobby">대기실로</button>`}</div>${zoomBar(T)}`;
  wire();
}
/* ---------- 최종 별 순위 (게임 마무리) ---------- */
function renderFinal() {
  const key = "final" + (H.finalAt || 0);
  const R = starRank(true);
  if ($stage.dataset.k === key) return;
  $stage.dataset.k = key; delete $stage.dataset.tid;
  $stage.className = "stage final";
  const W = R.filter(r => r.n > 0).slice(0, 3);
  const pod = [W[1], W[0], W[2]];
  const step = [1, 0, 2], delay = { 2: 300, 1: 1300, 0: 2500 };
  const rest = R.slice(W.length);
  $stage.innerHTML = `${head(`<span class="bround">🏁 게임 끝</span>`)}
    <div class="ftitle">⭐ 최종 별 순위</div>${W.length ? "" : `<div class="fnone">아직 별을 받은 학생이 없어요</div>`}
    <div class="podium">${pod.map((r, i) => r ? `<div class="pd p${r.rank > 3 ? 3 : r.rank}" style="animation-delay:${delay[step[i]]}ms">
        <div class="pdn">${r.rank === 1 ? "<i>👑</i>" : ""}${esc(nm(r.u))}</div><div class="pds">⭐ ${r.n}</div>
        <div class="pdb"><b>${r.rank}</b></div></div>` : `<div class="pd empty"></div>`).join("")}</div>
    ${rest.length ? `<div class="frest" style="animation-delay:3300ms">${rest.map(r => `<span><i>${r.rank}</i>${esc(nm(r.u))}<b>⭐${r.n}</b></span>`).join("")}</div>` : ""}
    <div class="fconf" style="animation-delay:2500ms">${confettiHTML(160, 0, 77)}</div>
    <div class="ego fgo"><button class="pill" data-b="lobby">대기실로</button><button class="pill" data-b="tidy">${ic("tidy")} 방 정리 (별 지우기)</button></div>${bbar()}`;
  wire();
  [300, 1300].forEach(ms => setTimeout(() => Sound.fx("rise"), ms));
  setTimeout(() => Sound.fx("win"), 2500);
}

/* ---------- 멈춤 ---------- */
function renderOverlay() {
  let ov = document.getElementById("ov");
  if (!ov) { ov = document.createElement("div"); ov.id = "ov"; }
  $stage.appendChild(ov);
  if (H.phase === "play" && (H.paused || (viewTable() && viewTable().paused))) {
    ov.className = "ov pause on";
    ov.innerHTML = `<div class="pausebox">⏸ ${H.paused ? "잠깐 멈춤" : `${viewTable().id}번 테이블 멈춤`}<span>선생님이 다시 시작하면 이어서 해요</span></div>`;
  } else { ov.className = "ov"; ov.innerHTML = ""; }
}

/* ---------- 선생님 판 ---------- */
let tpTab = "play", tpPress = false, tpWait = false, tpT = null, tpAt = 0;
function closePanel() { tpOpen = false; clearTimeout(tpT); tpT = null; if ($tp) { $tp.remove(); $tp = null; } }
function renderPanelSoon() {
  if (tpT) return;
  tpT = setTimeout(() => { tpT = null; if (tpOpen) renderPanel(); }, Math.max(0, 400 - (Date.now() - tpAt)));
}
function renderPanel() {
  if (!tpOpen) return;
  if (tpPress) { tpWait = true; return; }
  tpAt = Date.now();
  if (!$tp || !$tp.isConnected) buildPanel();
  const play = H.phase === "play", ts = Object.values(H.tables);
  const put = (k, html) => { const el = $tp.querySelector(`[data-s="${k}"]`); if (el && el._h !== html) { el.innerHTML = html; el._h = html; } };
  const rankNow = starRank();
  const nOn = Object.values(seats).filter(x => x && x.on).length, nAll = Object.keys(seats).length;

  put("main", play ? `<button class="pill ${H.paused ? "y" : ""}" data-t="pause">${H.paused ? "▶ 모두 다시" : "⏸ 모두 멈춤"}</button>
      <button class="pill" data-t="again">🔀 새로 나누기</button><button class="pill" data-t="lobby">대기실로</button>`
    : H.phase === "final" ? `<button class="pill y" data-t="again">새 게임 시작</button><button class="pill" data-t="lobby">대기실로</button>`
    : `<button class="pill y" data-t="again">게임 시작</button>`);
  const tab = (k, label) => `<button data-tab="${k}" class="${tpTab === k ? "on" : ""}">${label}</button>`;
  put("tabs", tab("play", `👥 ${play ? "진행" : "학생"} <i>${nOn}${nAll > nOn ? `/${nAll}` : ""}</i>`) + tab("rank", `⭐ 별 순위${rankNow.length ? ` <i>${rankNow.length}</i>` : ""}`) + tab("set", "⚙ 설정"));
  $tp.querySelectorAll("[data-p]").forEach(el => el.classList.toggle("on", el.dataset.p === tpTab));

  const sel = document.activeElement;
  if (!(sel && sel.tagName === "SELECT" && $tp.contains(sel))) put("list", listHTML(play, ts));

  const all = starRank(true);
  put("rank", `<div class="tp-rkhd"><span class="muted">판마다 1등 3 · 2등 2 · 3등 1</span>
      <button class="pill y fin" data-t="finish">🏁 게임 마무리</button></div>
    ${all.length ? `<div class="tp-rk">${all.map(r => `<span class="${r.n ? (r.rank <= 3 ? "m" + r.rank : "") : "z"}"><i>${r.n && r.rank <= 3 ? ["🥇", "🥈", "🥉"][r.rank - 1] : r.rank}</i>${esc(nm(r.u))}<b>⭐${r.n}</b></span>`).join("")}</div>`
      : `<div class="tp-empty">아직 들어온 학생이 없어요.</div>`}
    ${H.history.length ? `<h4 class="tp-h">📋 지난 판</h4><div class="tp-hist">${H.history.slice(-8).reverse().map(h => `<div>${h.multi ? `${h.id}번 · ` : ""}${h.rnd}판 <b>🏆 ${esc(nm(h.winner))}</b></div>`).join("")}</div>` : ""}`);

  const sw = (k, on, label) => `<button class="tgl ${on ? "on" : ""}" data-t="${k}"><i></i>${label}</button>`;
  put("set", `<div class="tp-sec"><h4>⏳ 판 시간 <span class="muted">다음 판부터 적용</span></h4>
      <div class="tp-row"><div class="seg sm">${LIMITS.map(n => `<button data-lim="${n}" class="${H.cfg.limit === n ? "on" : ""}">${n ? n + "분" : "없음"}</button>`).join("")}</div></div></div>
    <div class="tp-sec"><h4>🔊 소리</h4>
      <div class="tp-row">${sw("bgm", Sound.bgmOn, "배경음")}${sw("sfx", Sound.sfxOn, "효과음")}</div>
      <div class="tp-row" style="margin-top:8px"><label class="pill sm">🎵 내 음악 고르기<input type="file" accept="audio/*" data-t="file" hidden></label>
      ${Sound.custom ? `<button class="pill sm" data-t="nofile">기본 음악으로</button>` : `<span class="muted small">지금은 기본 음악</span>`}</div></div>
    <div class="tp-sec"><h4>📏 규칙</h4><div class="tp-rules"><span>🧩 처음 ${E.RULES.firstMeld}점</span><span>⏱ 차례 ${E.RULES.turnMs / 1000}초</span><span>🀄 시작 ${E.RULES.hand}장</span><span>★ 조커 2장</span></div></div>
    <div class="tp-sec danger"><h4>🧹 방</h4>
      <div class="tp-row"><button class="pill sm" data-t="tidy">${ic("tidy")} 방 정리</button><span class="muted small">나간 학생·별·기록 지우기</span></div>
      <div class="tp-row" style="margin-top:6px"><button class="pill sm r" data-t="close-room">방 닫기</button><span class="muted small">모든 학생이 나가요</span></div></div>`);
}
function listHTML(play, ts) {
  const wait = Object.keys(seats).filter(u => !tableOf(u)).sort((a, b) => nm(a).localeCompare(nm(b), "ko"));
  const opts = (u, cur) => `<select data-mv="${u}" title="자리 옮기기"><option value="">${cur ? cur + "번" : "대기"}</option>${ts.filter(t => t.id !== cur).map(t => `<option value="${t.id}">→ ${t.id}번</option>`).join("")}${cur ? `<option value="-">→ 대기</option>` : ""}</select>`;
  const person = (u, T) => {
    const st = seats[u] || {}, n = T && T.hands[u] ? T.hands[u].length : null;
    const now = T && T.phase !== "end" && E.curPid(T) === u;
    return `<div class="tp-p ${st.on ? "" : "gone"} ${now ? "now" : ""}"><span class="tn">${now ? "▶" : ""}</span><button class="nm" data-rn="${u}" title="이름 고치기">${esc(nm(u))}</button>
      ${n != null ? `<span class="cnt">${n}장</span>` : ""}${H.stars[u] ? `<span class="st">⭐${H.stars[u]}</span>` : ""}${st.on ? "" : `<span class="off">나감</span>`}<span class="sp"></span>
      ${T && T.phase !== "end" ? `<button data-gf="${u}" title="타일 1장 주기">+1</button>` : ""}${play ? opts(u, T && T.id) : ""}<button class="r" data-kk="${u}" title="내보내기">✕</button></div>`;
  };
  const tableBox = T => {
    const st = T.phase === "end" ? `🏆 ${esc(nm(T.winner))}` : T.paused ? "⏸ 멈춤" : `더미 ${T.pool.length} · 세트 ${T.board.length}`;
    return `<div class="tp-t ${T.phase === "end" ? "done" : ""}"><div class="tp-th"><b>${T.id}번</b><span>${T.rnd || 1}판 · ${st}</span>
      ${T.phase === "end" ? `<button class="pill sm y" data-rs="${T.id}">다음 판</button>` : `<button class="pill sm" data-tp="${T.id}">${T.paused ? "▶" : "⏸"}</button>`}
      ${ts.length > 1 ? `<button class="pill sm" data-vw="${T.id}">보기</button>` : ""}</div>
      ${T.players.map(u => person(u, T)).join("")}</div>`;
  };
  return `${play ? ts.map(tableBox).join("") : ""}
    ${wait.length ? `<div class="tp-t"><div class="tp-th"><b>${play ? "대기" : "들어온 학생"}</b><span>${wait.length}명${play ? " · 끝난 테이블의 다음 판에 들어가요" : ""}</span></div>${wait.map(u => person(u, null)).join("")}</div>` : ""}
    ${!Object.keys(seats).length ? `<div class="tp-empty">아직 아무도 없어요.</div>` : ""}<div class="muted small tp-tip">이름을 누르면 고칠 수 있어요</div>`;
}
function buildPanel() {
  $tp = document.createElement("div"); $tp.className = "tp";
  $tp.innerHTML = `<div class="tp-hd"><b>⚙ 선생님</b><span class="tp-code">방 <b>${code}</b></span><button class="tp-x" data-t="close" aria-label="닫기">✕</button></div>
    <div class="tp-row tp-main" data-s="main"></div>
    <div class="tp-tabs" data-s="tabs"></div>
    <div class="tp-pane" data-p="play"><div class="tp-list" data-s="list"></div></div>
    <div class="tp-pane" data-p="rank"><div class="tp-scroll" data-s="rank"></div></div>
    <div class="tp-pane" data-p="set"><div class="tp-scroll" data-s="set"></div></div>
    <div class="muted small tp-foot">스페이스바: 모두 멈춤 / 다시 시작</div>`;
  $layer.appendChild($tp);
  $tp.addEventListener("pointerdown", () => { tpPress = true; });
  if (!buildPanel.up) {
    buildPanel.up = true;
    const up = () => { if (!tpPress) return; tpPress = false; if (tpWait) { tpWait = false; setTimeout(renderPanel, 0); } };
    addEventListener("pointerup", up); addEventListener("pointercancel", up);
  }
  $tp.onclick = e => { tpClick(e); if (tpOpen && $tp) renderPanel(); };
  const tpClick = e => {
    const b = e.target.closest("button"); if (!b) return;
    const d = b.dataset;
    if (d.tab) { tpTab = d.tab; return renderPanel(); }
    if (d.t === "close") return closePanel();
    if (d.t === "pause") return togglePause();
    if (d.t === "again") return (H.phase !== "play" || confirm("모든 테이블을 끝내고 새로 나눠 시작할까요?")) && startRound();
    if (d.t === "lobby") return confirm("대기실로 돌아갈까요?") && toLobby();
    if (d.t === "tidy") return tidyRoom();
    if (d.t === "finish") return finishGame();
    if (d.lim != null) { H.cfg.limit = +d.lim; return afterChange(); }
    if (d.t === "bgm") { Sound.toggleBgm(); render(); return renderPanel(); }
    if (d.t === "sfx") { Sound.toggleSfx(); return renderPanel(); }
    if (d.t === "nofile") { Sound.setFile(null); return renderPanel(); }
    if (d.rs) return restartTable(d.rs);
    if (d.tp) return togglePause(d.tp);
    if (d.vw) { H.view = d.vw; H.tour = false; return afterChange(); }
    if (d.rn) return rename(d.rn);
    if (d.gf) return gift(d.gf);
    if (d.kk) return kick(d.kk);
    if (d.t === "close-room") return closeRoom();
  };
  $tp.onchange = e => {
    const t = e.target;
    if (t.dataset.t === "file" && t.files[0]) { Sound.setFile(t.files[0]); renderPanel(); }
    if (t.dataset.mv && t.value) { const v = t.value; t.blur(); moveTo(t.dataset.mv, v === "-" ? null : v); }
  };
}
