/* ──────────────────────────────────────────────────────────────
   RYUMI · 규칙 엔진 (화면과 상관없는 순수 계산)
   심판 기기(칠판)만 이 엔진으로 판을 움직입니다. 테이블 하나 = 게임 한 판.

   [고정 규칙]  루미큐브와 같고, 숫자 대신 자음(ㄱ 1 … ㅎ 14)
   · 14장씩 받음
   · 세트는 3장 이상
       줄   : 같은 색, 자음 순서대로 이어짐 (ㄱㄴㄷ …, ㅎ 다음에 ㄱ으로 돌아가지 않음)
       모둠 : 같은 자음, 서로 다른 색 3~4장
     조커는 어느 타일 자리든 대신함
   · 처음 내려놓기: 내 손의 타일로만 새 세트를 만들어 합이 30점 이상
     (조커는 대신한 자음의 점수). 처음 내려놓는 차례에는 바닥 세트를 건드릴 수 없음
   · 처음 내려놓은 뒤에는 바닥 세트를 쪼개고 붙이고 다시 짜도 됨
     단, 차례가 끝날 때 바닥의 모든 세트가 올바르고, 바닥 타일은 하나도 손으로 가져갈 수 없음
   · 한 차례에 타일을 하나도 못 내면 1장 뽑고 끝
   · 차례마다 45초. 지나면 1장 뽑고 넘어감 (학생 화면이 올바르게 짜 둔 상태면 마지막 순간에 자동으로 냄)
   · 손의 타일을 먼저 다 내면 승리
   · 선생님이 판 시간(10·15·20분)을 정했으면 그 시간이 지날 때 판 끝
   · 더미가 떨어진 뒤 모두가 한 바퀴 동안 못 내면 판 끝. 손에 남은 점수가 적은 순서로 순위
     (조커는 30점)
   ────────────────────────────────────────────────────────────── */
import { TILES, MAXV, isJoker, penalty } from "./tiles.js?v=202612151610";
import { shuffle, cryptoInt } from "./rng.js?v=202612151610";

export const RULES = {
  hand: 14,
  firstMeld: 30,
  turnMs: 45000,
  minPlayers: 2,
  maxPlayers: 6
};

let RINT = cryptoInt;
export function useRng(rint) { RINT = rint || cryptoInt; }

/* ================================================================
   세트 판정
   돌려주는 값: null(안 됨) 또는 { kind:'run'|'group', value, order:[타일], jv:{조커:점수} }
   order = 보기 좋게 늘어놓은 순서. 줄과 모둠 둘 다 되면 점수가 큰 쪽
   ================================================================ */
export function analyze(set) {
  if (!Array.isArray(set) || set.length < 3) return null;
  const run = asRun(set), grp = asGroup(set);
  if (run && grp) return grp.value > run.value ? grp : run;
  return run || grp;
}
function asGroup(set) {
  if (set.length > 4) return null;
  const real = set.filter(i => !isJoker(i)), jok = set.filter(isJoker);
  if (!real.length) return null;
  const v = TILES[real[0]].v;
  if (real.some(i => TILES[i].v !== v)) return null;
  const cs = real.map(i => TILES[i].c);
  if (new Set(cs).size !== cs.length) return null;
  const order = real.slice().sort((a, b) => COLOR_ORDER[TILES[a].c] - COLOR_ORDER[TILES[b].c]).concat(jok);
  return { kind: "group", value: v * set.length, order, jv: Object.fromEntries(jok.map(j => [j, v])) };
}
const COLOR_ORDER = { red: 0, blue: 1, yel: 2, grn: 3 };
function asRun(set) {
  const L = set.length;
  if (L > MAXV) return null;
  const real = set.filter(i => !isJoker(i)), jok = set.filter(isJoker);
  if (!real.length) return null;
  const c = TILES[real[0]].c;
  if (real.some(i => TILES[i].c !== c)) return null;
  const vs = real.map(i => TILES[i].v);
  if (new Set(vs).size !== vs.length) return null;
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const sMin = Math.max(1, hi - L + 1), sMax = Math.min(lo, MAXV - L + 1);
  if (sMin > sMax) return null;
  const s = sMax;                                    // 점수가 가장 크게 (조커를 위쪽에)
  const at = {}; real.forEach(i => at[TILES[i].v] = i);
  const order = [], jv = {}, js = jok.slice();
  for (let v = s; v < s + L; v++) {
    if (at[v] != null) order.push(at[v]);
    else { const j = js.shift(); order.push(j); jv[j] = v; }
  }
  return { kind: "run", value: (s + s + L - 1) * L / 2, order, jv };
}

/* 손 타일 점수 합 (판이 끝났을 때) */
export const handScore = hand => hand.reduce((a, i) => a + penalty(i), 0);
const key = set => set.slice().sort((a, b) => a - b).join(",");

/* ================================================================
   차례 하나를 내려 보는 판정 (학생 화면도 같은 함수로 미리 확인)
   old: 지금 바닥 세트들, next: 바꾸려는 바닥 세트들, hand: 내 손, opened: 처음 내려놓기를 했는지
   돌려주는 값: { ok, err, placed:[손에서 낸 타일], meld: 처음 내려놓기 점수, bad:[틀린 세트 번호] }
   ================================================================ */
export function check(old, next, hand, opened) {
  const r = { ok: false, err: null, placed: [], meld: 0, bad: [] };
  if (!Array.isArray(next)) { r.err = "잘못된 판"; return r; }
  const sets = next.filter(s => Array.isArray(s) && s.length);
  const all = sets.flat().map(Number);
  if (all.some(i => !Number.isInteger(i) || !TILES[i])) { r.err = "없는 타일"; return r; }
  if (new Set(all).size !== all.length) { r.err = "같은 타일이 두 번"; return r; }
  const oldT = new Set(old.flat()), handT = new Set(hand), nowT = new Set(all);
  for (const i of oldT) if (!nowT.has(i)) { r.err = "바닥 타일은 손으로 가져올 수 없어요"; return r; }
  r.placed = all.filter(i => !oldT.has(i));
  if (r.placed.some(i => !handT.has(i))) { r.err = "손에 없는 타일"; return r; }
  sets.forEach((s, k) => { if (!analyze(s)) r.bad.push(k); });
  if (!r.placed.length) { r.err = "타일을 하나도 안 냈어요"; return r; }
  if (r.bad.length) { r.err = "올바르지 않은 세트가 있어요"; return r; }
  if (!opened) {
    /* 바닥 세트는 그대로, 새 세트는 내 손 타일로만 */
    const left = new Map();
    old.forEach(s => { const k = key(s); left.set(k, (left.get(k) || 0) + 1); });
    for (const s of sets) {
      const k = key(s);
      if (left.get(k)) { left.set(k, left.get(k) - 1); continue; }
      if (s.some(i => oldT.has(i))) { r.err = "처음 내려놓을 때는 바닥 세트를 건드릴 수 없어요"; return r; }
      r.meld += analyze(s).value;
    }
    if (r.meld < RULES.firstMeld) { r.err = `처음에는 ${RULES.firstMeld}점 이상 (지금 ${r.meld}점)`; return r; }
  }
  r.ok = true;
  return r;
}

/* ---------- 새 판 ---------- */
export function newTable(id, pids, now, limitMs = 0) {
  if (pids.length < RULES.minPlayers || pids.length > RULES.maxPlayers) throw new Error("인원");
  const pool = shuffle(TILES.map(t => t.i), RINT);
  const hands = {};
  pids.forEach(p => hands[p] = []);
  for (let r = 0; r < RULES.hand; r++) for (const p of pids) hands[p].push(pool.pop());
  const T = {
    id, players: pids.slice(), hands, pool, board: [], opened: {},
    turn: RINT(pids.length), phase: "play", seq: 0, deadline: 0, stuck: 0,
    winner: null, last: [], evn: 0, ev: [],
    endAt: limitMs ? now + limitMs : 0              // 판 시간 제한 (0 = 없음). 지나면 점수로 순위
  };
  startTurn(T, now);
  return T;
}

/* ---------- 도우미 ---------- */
export const curPid = T => T.players[T.turn];
function advance(T) { T.turn = (T.turn + 1) % T.players.length; }
function startTurn(T, now) { T.deadline = now + RULES.turnMs; T.seq++; }
function emit(T, e) { T.evn++; T.ev.push(Object.assign({ n: T.evn }, e)); if (T.ev.length > 12) T.ev.shift(); }
const no = err => ({ ok: false, err });
const yes = { ok: true };

/* ================================================================
   행동 처리.  a = { t:'commit', seq, board } | { t:'draw', seq }
   ================================================================ */
export function act(T, pid, a, now) {
  if (T.phase === "end") return no("끝난 판");
  if (!T.players.includes(pid)) return no("이 판 사람이 아님");
  if (curPid(T) !== pid) return no("내 차례가 아님");
  if (a.seq != null && a.seq !== T.seq) return no("이미 바뀐 판");
  if (a.t === "commit") return commit(T, pid, a.board, now);
  if (a.t === "draw") { drawOne(T, pid, false); finishTurn(T, now); return yes; }
  return no("모르는 행동");
}

function commit(T, pid, board, now) {
  const r = check(T.board, board, T.hands[pid], !!T.opened[pid]);
  if (!r.ok) return no(r.err);
  const first = !T.opened[pid];
  T.board = board.filter(s => Array.isArray(s) && s.length).map(s => analyze(s.map(Number)).order);
  const placed = new Set(r.placed);
  T.hands[pid] = T.hands[pid].filter(i => !placed.has(i));
  T.opened[pid] = true; T.stuck = 0; T.last = r.placed;
  emit(T, { t: "play", pid, cnt: r.placed.length, first, meld: first ? r.meld : 0, sets: T.board.length });
  if (!T.hands[pid].length) {
    T.phase = "end"; T.winner = pid; T.seq++;
    emit(T, { t: "win", pid });
    return yes;
  }
  if (T.hands[pid].length === 1) emit(T, { t: "one", pid });
  advance(T); startTurn(T, now);
  return yes;
}

/* 1장 뽑기. 더미가 비었으면 그냥 넘김 (한 바퀴 내내 그러면 판 끝) */
function drawOne(T, pid, timeout) {
  if (T.pool.length) {
    T.hands[pid].push(T.pool.pop());
    emit(T, { t: timeout ? "timeout" : "draw", pid, got: 1 });
  } else {
    T.stuck++;
    emit(T, { t: timeout ? "timeout" : "pass", pid, got: 0 });
  }
}
function finishTurn(T, now) {
  if (!T.pool.length && T.stuck >= T.players.length) return endByScore(T);
  advance(T); startTurn(T, now);
}
function endByScore(T, why = "win") {
  T.phase = "end"; T.seq++;
  T.winner = ranking(T)[0] || null;
  emit(T, { t: why, pid: T.winner, byScore: true });
}

/* ---------- 시간 흐름: 심판이 0.25초마다 부름. 바뀐 게 있으면 true ---------- */
export function tick(T, now) {
  if (T.phase !== "play") return false;
  if (T.endAt && now > T.endAt) { endByScore(T, "timeup"); return true; }
  if (now <= T.deadline) return false;
  drawOne(T, curPid(T), true);
  finishTurn(T, now);
  return true;
}

/* 선생님이 타일을 더 줄 때 */
export function forceGive(T, pid, n) {
  if (T.phase === "end" || !T.hands[pid]) return 0;
  let got = 0;
  for (let k = 0; k < n && T.pool.length; k++) { T.hands[pid].push(T.pool.pop()); got++; }
  T.seq++;
  emit(T, { t: "gift", pid, got });
  return got;
}

export function shiftTime(T, ms) { T.deadline += ms; if (T.endAt) T.endAt += ms; }

/* 판 중간에 사람이 들어올 때. 지금 차례 바로 앞 자리(한 바퀴 돌고 마지막)에 앉아 14장 */
export function addPlayer(T, pid) {
  if (T.phase === "end" || T.players.includes(pid) || T.players.length >= RULES.maxPlayers) return false;
  T.players.splice(T.turn, 0, pid);
  T.turn++;
  T.hands[pid] = [];
  for (let k = 0; k < RULES.hand && T.pool.length; k++) T.hands[pid].push(T.pool.pop());
  T.seq++;
  emit(T, { t: "join", pid });
  return true;
}

/* 사람이 빠질 때. 손의 타일은 더미 밑으로 */
export function removePlayer(T, pid, now) {
  const at = T.players.indexOf(pid);
  if (at < 0 || T.phase === "end") return false;
  const wasTurn = at === T.turn;
  T.pool.unshift(...T.hands[pid]);
  delete T.hands[pid]; delete T.opened[pid];
  T.players.splice(at, 1);
  if (T.players.length < 2) {
    T.phase = "end"; T.winner = T.players[0] || null; T.seq++;
    emit(T, { t: "win", pid: T.winner, left: true });
    return true;
  }
  if (at < T.turn) T.turn--;
  if (T.turn >= T.players.length) T.turn = 0;
  if (wasTurn) startTurn(T, now); else T.seq++;
  emit(T, { t: "leave", pid });
  return true;
}

/* 테이블 수 정하기 (류노와 같음): 정한 인원을 넘지 않게, 2명짜리 테이블은 피함 */
export function tableCount(n, size) {
  if (n < 2) return 0;
  let k = Math.ceil(n / size);
  while (k > 1 && Math.floor(n / k) < 3) k--;
  while (Math.ceil(n / k) > RULES.maxPlayers) k++;
  return k;
}

/* 순위: 승자 먼저, 나머지는 손 점수가 적은 순 (같으면 장수가 적은 순) */
export function ranking(T) {
  return T.players.slice().sort((a, b) => {
    if (T.winner && !T.ev.some(e => e.byScore)) { if (a === T.winner) return -1; if (b === T.winner) return 1; }
    return handScore(T.hands[a]) - handScore(T.hands[b]) || T.hands[a].length - T.hands[b].length;
  });
}

/* 칠판·학생 모두가 보는 공개 정보 (손 타일 내용은 빠짐) */
export function publicView(T) {
  const end = T.phase === "end";
  return {
    p: T.players,
    n: Object.fromEntries(T.players.map(p => [p, T.hands[p].length])),
    op: T.players.filter(p => T.opened[p]),
    board: T.board, last: T.last || [], pool: T.pool.length,
    turn: end ? null : curPid(T),
    phase: T.phase, seq: T.seq, dl: T.deadline, endAt: T.endAt || 0,
    winner: T.winner, ev: T.ev.slice(-6),
    sc: end ? Object.fromEntries(T.players.map(p => [p, handScore(T.hands[p])])) : null
  };
}
