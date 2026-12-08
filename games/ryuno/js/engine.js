/* ──────────────────────────────────────────────────────────────
   RYUNO · 규칙 엔진 (화면과 상관없는 순수 계산)
   심판 기기(칠판)만 이 엔진으로 판을 움직입니다.
   테이블 하나 = 게임 한 판. 상태는 JSON 으로 저장할 수 있는 값만 씁니다.

   [고정 규칙]
   · 7장씩. 첫 바닥 카드는 자음 카드가 나올 때까지 다시 뒤집기
   · 같은 색 / 같은 조음 위치 / 같은 소리 세기 / 같은 글자 / 같은 특수 기호면 낼 수 있음
   · 낼 카드가 없으면 1장 뽑기. 뽑은 카드를 낼 수 있으면 바로 내거나 넘기기
   · 건너뛰기, 방향 반대(2명이면 건너뛰기), +2(받고 쉼), 와일드(색 고름),
     +4(색 고름, 다음 사람은 방어 문제: 맞히면 2장 · 틀리면 4장, 그리고 쉼)
   · 같은 카드(색·글자·기호가 모두 같음)는 여러 장을 한꺼번에 낼 수 있음
     건너뛰기 2장 = 두 사람 건너뜀, 방향 반대 2장 = 방향 그대로, +2 2장 = 4장
   · 받아치기: +2 위엔 +2나 +4, +4 위엔 +4. 장수는 쌓임.
     받아칠 카드가 없는 사람이 다 받음. 쌓인 것에 +4가 있으면 방어 문제(맞히면 2장 덜)
   · +4 이의 제기 없음
   · 1장 남으면 류노! (카드를 낸 뒤에만 외칠 수 있음, 미리 외치기 없음)
     다음 사람이 움직이기 전에 남이 먼저 [잡았다] → 2장
   · 음운 변동 콤보(비음화·유음화) → 다음 사람 1장
   · 차례마다 20초. 지나면 자동으로 1장 뽑고 넘어감
   · 파산: 손패가 24장 이상이 되면 카드를 모두 더미에 돌려놓고 그 판은 구경(참관)
     한 명만 남으면 그 사람이 승리
   ────────────────────────────────────────────────────────────── */
import { DECK, CONS, COLORS, findCombo } from "./cards.js?v=202612080937";
import { shuffle, cryptoInt } from "./rng.js?v=202612080937";

export const RULES = {
  hand: 7,
  turnMs: 20000,
  afterDrawMs: 10000,
  quizMs: 12000,
  unoPenalty: 2,
  w4: 4,
  w4Defended: 2,
  minPlayers: 2,
  maxPlayers: 6,
  bust: 24
};

let RINT = cryptoInt;
export function useRng(rint) { RINT = rint || cryptoInt; }

/* ---------- 낼 수 있는지와 그 까닭 ----------
   돌려주는 값: 'wild' 'same' 'color' 'place' 'strength' 'symbol' 또는 null */
export function matchReason(cardIdx, topIdx, color) {
  const c = DECK[cardIdx], t = topIdx == null ? null : DECK[topIdx];
  if (c.k === "wild" || c.k === "w4" || c.k === "swap") return "wild";
  if (t && c.k === "n" && t.k === "n" && c.j === t.j) return "same";
  if (c.c === color) return "color";
  if (!t) return null;
  if (c.k !== "n" && c.k === t.k) return "symbol";
  if (c.k === "n" && t.k === "n") {
    const a = CONS[c.j], b = CONS[t.j];
    if (a.p === b.p) return "place";
    if (a.s && a.s === b.s) return "strength";
  }
  return null;
}
/* 받아칠 공격(atk = { n, w4 })이 걸려 있으면 공격 카드만 낼 수 있음 */
export function canPlay(cardIdx, topIdx, color, atk) {
  if (atk) {
    const k = DECK[cardIdx].k;
    if (k === "w4") return "stack";
    if (k === "d2" && !atk.w4) return "stack";
    return null;
  }
  return matchReason(cardIdx, topIdx, color);
}
/* 함께 낼 수 있는 '같은 카드': 종류·색·글자가 모두 같음 (모음 와일드는 한 장씩) */
export function sameFace(a, b) {
  const A = DECK[a], B = DECK[b];
  return A.k !== "wild" && A.k !== "swap" && A.k === B.k && A.c === B.c && A.j === B.j;
}
export const REASON_TEXT = {
  wild: "와일드!",
  same: "같은 글자!",
  color: null,                        // 색이 같을 때는 따로 말하지 않음 (아래 colorText)
  place: p => `${p}소리끼리 연결!`,
  strength: s => `${s}소리끼리 연결!`,
  symbol: "같은 기호!"
};

/* ---------- 새 판 ---------- */
export function newTable(id, pids, now) {
  if (pids.length < RULES.minPlayers || pids.length > RULES.maxPlayers) throw new Error("인원");
  const draw = shuffle(DECK.map(c => c.i), RINT);
  const hands = {};
  pids.forEach(p => hands[p] = []);
  for (let r = 0; r < RULES.hand; r++) for (const p of pids) hands[p].push(draw.pop());
  /* 첫 바닥 카드: 자음 카드가 나올 때까지. 아니면 더미 아무 곳에 다시 넣음 */
  let top = draw.pop();
  while (DECK[top].k !== "n") {
    draw.splice(RINT(draw.length + 1), 0, top);
    top = draw.pop();
  }
  const T = {
    id, players: pids.slice(), hands, draw, disc: [top],
    color: DECK[top].c, dir: 1, turn: RINT(pids.length),
    phase: "play", seq: 0, deadline: 0, drawn: null,
    uno: null, ready: {}, quiz: null, attack: null, winner: null, evn: 0, ev: [], out: []
  };
  startTurn(T, now);
  return T;
}

/* ---------- 도우미 ---------- */
const N = T => T.players.length;
export const curPid = T => T.players[T.turn];
const idxAfter = (T, steps) => ((T.turn + T.dir * steps) % N(T) + N(T) * 2) % N(T);
const nextPid = T => T.players[idxAfter(T, 1)];
const topIdx = T => T.disc[T.disc.length - 1];
function advance(T, steps) { T.turn = idxAfter(T, steps); }
function startTurn(T, now) {
  T.deadline = now + RULES.turnMs;
  T.drawn = null;
  T.seq++;
}
function emit(T, e) { T.evn++; T.ev.push(Object.assign({ n: T.evn }, e)); if (T.ev.length > 12) T.ev.shift(); }

/* 더미가 떨어지면 맨 위 한 장만 남기고 버린 카드를 섞어 새 더미로 */
function recycle(T) {
  if (T.disc.length <= 1) return false;
  const top = T.disc.pop();
  T.draw = shuffle(T.disc, RINT);
  T.disc = [top];
  emit(T, { t: "recycle", count: T.draw.length });
  return true;
}
function give(T, pid, n) {
  let got = 0;
  for (let i = 0; i < n; i++) {
    if (!T.draw.length && !recycle(T)) break;
    T.hands[pid].push(T.draw.pop()); got++;
  }
  if (T.hands[pid].length > 1) delete T.ready[pid];
  if (T.hands[pid].length >= RULES.bust && T.players.includes(pid)) {      // 파산은 행동이 끝난 뒤 한꺼번에 처리
    T.bustQ = T.bustQ || [];
    if (!T.bustQ.includes(pid)) T.bustQ.push(pid);
  }
  return got;
}

/* ---------- 파산 처리 ----------
   손패를 더미에 섞어 넣고, 판에서 빠져 구경꾼(out)이 됨. 차례였다면 다음 사람에게.
   남은 사람이 한 명이면 그 사람이 승리 */
function settleBust(T, now) {
  const q = T.bustQ; T.bustQ = null;
  if (!q || T.phase === "end") return;
  T.out = T.out || [];
  for (const pid of q) {
    const at = T.players.indexOf(pid);
    if (at < 0) continue;
    const n = T.hands[pid].length, wasTurn = at === T.turn;
    T.draw = shuffle(T.draw.concat(T.hands[pid]), RINT);
    T.hands[pid] = [];
    delete T.ready[pid];
    if (T.uno && T.uno.pid === pid) T.uno = null;
    if (T.quiz && T.quiz.target === pid) { T.quiz = null; T.phase = "play"; }
    if (wasTurn) { T.attack = null; T.drawn = null; }
    T.players.splice(at, 1); T.out.push(pid);
    emit(T, { t: "bust", pid, n });
    if (T.players.length < 2) {
      T.phase = "end"; T.winner = T.players[0] || null; T.uno = null; T.attack = null; T.seq++;
      emit(T, { t: "win", pid: T.winner, last: true });
      return;
    }
    const L = T.players.length;
    if (at < T.turn) T.turn--;
    else if (wasTurn && T.dir < 0) T.turn--;              // 반시계면 다음 사람은 한 칸 앞
    T.turn = ((T.turn % L) + L) % L;
    if (wasTurn) startTurn(T, now); else T.seq++;
  }
}
/* 다른 사람이 움직이면 류노 빈틈은 닫힘 */
function closeUno(T, byPid) { if (T.uno && T.uno.pid !== byPid) T.uno = null; }

export function playable(T, pid) {
  if (T.phase !== "play" || curPid(T) !== pid) return [];
  const pool = T.drawn != null ? [T.drawn] : T.hands[pid];
  return pool.filter(i => canPlay(i, topIdx(T), T.color, T.attack));
}

/* ================================================================
   행동 처리.  a = { t, seq, card, color, uno, choice }
   돌려주는 값: { ok:true } 또는 { ok:false, err }
   ================================================================ */
export function act(T, pid, a, now, quizPick) {
  const r = act0(T, pid, a, now, quizPick);
  if (r.ok) settleBust(T, now);
  return r;
}
function act0(T, pid, a, now, quizPick) {
  if (T.phase === "end") return no("끝난 판");
  if (!T.players.includes(pid)) return no("이 판 사람이 아님");
  switch (a.t) {
    case "play":   return play(T, pid, a, now, quizPick);
    case "draw":   return draw(T, pid, a, now);
    case "pass":   return pass(T, pid, a, now);
    case "uno":    return uno(T, pid);
    case "catch":  return catchUno(T, pid);
    case "answer": return answer(T, pid, a, now);
    case "take":   return take(T, pid, a, now, quizPick);
  }
  return no("모르는 행동");
}
const no = err => ({ ok: false, err });
const yes = { ok: true };

function myTurn(T, pid, a) {
  if (T.phase !== "play") return "지금은 낼 수 없음";
  if (curPid(T) !== pid) return "내 차례가 아님";
  if (a.seq != null && a.seq !== T.seq) return "이미 바뀐 판";   // 두 번 누름·늦은 요청 막기
  return null;
}

function play(T, pid, a, now, quizPick) {
  const bad = myTurn(T, pid, a); if (bad) return no(bad);
  const hand = T.hands[pid];
  const cards = Array.isArray(a.cards) && a.cards.length ? a.cards.map(Number) : [a.card];
  if (new Set(cards).size !== cards.length) return no("같은 카드를 두 번 고름");
  if (cards.some(c => hand.indexOf(c) < 0)) return no("손에 없는 카드");
  if (T.drawn != null && (cards.length > 1 || cards[0] !== T.drawn)) return no("뽑은 카드만 낼 수 있음");
  const lead = cards[0], top = topIdx(T);
  const why = canPlay(lead, top, T.color, T.attack);
  if (!why) return no("낼 수 없는 카드");
  if (cards.some(c => !sameFace(lead, c) && c !== lead)) return no("같은 카드만 함께 낼 수 있음");
  const C = DECK[lead], cnt = cards.length;
  if (C.c == null && !COLORS.includes(a.color)) return no("색을 골라야 함");
  if (C.k === "swap" && (a.target === pid || !T.players.includes(a.target))) return no("바꿀 친구를 골라야 함");

  closeUno(T, pid);
  for (const c of cards) { hand.splice(hand.indexOf(c), 1); T.disc.push(c); }
  T.color = C.c || a.color;
  const combo = (C.k === "n" && DECK[top].k === "n") ? findCombo(DECK[top].j, C.j) : null;
  const ev = { t: "play", pid, card: lead, why, color: T.color };
  if (cnt > 1) ev.cnt = cnt;
  if (why === "place") ev.via = CONS[C.j].p;
  if (why === "strength") ev.via = CONS[C.j].s;
  emit(T, ev);

  /* 다 냈으면 승리 */
  if (!hand.length) {
    T.phase = "end"; T.winner = pid; T.uno = null; T.attack = null; T.seq++;
    emit(T, { t: "win", pid });
    return yes;
  }
  /* 1장 남음: 늘 빈틈으로 시작. 본인이 [류노!]를 먼저 누를지, 친구가 [잡았다!]를 먼저 누를지 */
  if (hand.length === 1 && C.k !== "swap") T.uno = { pid, safe: false };
  delete T.ready[pid];

  switch (C.k) {
    case "skip": skipMany(T, cnt, "skip"); break;
    case "rev": {
      if (N(T) === 2) skipMany(T, cnt, "rev");
      else {
        if (cnt % 2) T.dir *= -1;              // 짝수 장이면 방향 그대로
        advance(T, 1); emit(T, { t: "rev", dir: T.dir, cnt });
      }
      break;
    }
    case "d2": return attack(T, pid, 2 * cnt, false, now, quizPick);
    case "w4": return attack(T, pid, RULES.w4 * cnt, true, now, quizPick);
    case "wild":
      advance(T, 1);
      break;
    case "swap": {                    // 맞바꿈: 나와 고른 친구의 손패를 통째로 바꿈
      const v = a.target;
      [T.hands[pid], T.hands[v]] = [T.hands[v], T.hands[pid]];
      T.uno = null; delete T.ready[pid]; delete T.ready[v];
      emit(T, { t: "swap", pid, target: v, a: T.hands[pid].length, b: T.hands[v].length });
      if (T.hands[pid].length === 1) T.uno = { pid, safe: false };          // 바꾼 뒤 1장이면 류노 빈틈
      else if (T.hands[v].length === 1) T.uno = { pid: v, safe: false };
      advance(T, 1);
      break;
    }
    default: {                        // 자음 카드
      if (combo) {
        const v = nextPid(T); const got = give(T, v, 1);
        emit(T, { t: "combo", pid: v, got, name: combo.name, show: combo.show, ex: combo.ex });
      }
      advance(T, 1);
    }
  }
  startTurn(T, now);
  return yes;
}

/* 건너뛰기 cnt장: cnt명을 건너뜀 (다른 사람 수보다 많이 건너뛰지는 않음) */
function skipMany(T, cnt, t) {
  const k = Math.min(cnt, N(T) - 1);
  const pids = Array.from({ length: k }, (_, i) => T.players[idxAfter(T, i + 1)]);
  advance(T, k + 1);
  emit(T, t === "rev" ? { t: "rev", two: true, pid: pids[0], pids } : { t: "skip", pid: pids[0], pids });
}

/* 공격(+2·+4): 다음 사람에게 쌓임. 받아칠 카드가 있으면 그 사람 차례, 없으면 바로 받음 */
function attack(T, pid, add, isW4, now, quizPick) {
  const A = T.attack || { n: 0, w4: false, k: 0 };
  T.attack = null;
  A.n += add; A.w4 = A.w4 || isW4; A.by = pid; A.k++;
  advance(T, 1);
  const v = curPid(T);
  if (T.hands[v].some(i => canPlay(i, topIdx(T), T.color, A))) {
    T.attack = A;
    emit(T, { t: "atk", pid: v, by: pid, n: A.n, w4: A.w4 });
    startTurn(T, now);
    return yes;
  }
  return takeAttack(T, v, A, now, quizPick);
}
/* 공격을 받음 (지금 차례 = 받는 사람). +4가 섞였으면 방어 문제 */
function takeAttack(T, v, A, now, quizPick) {
  T.attack = null; T.drawn = null;
  if (A.w4) {
    const q = quizPick ? quizPick(v) : null;
    if (q) {
      T.phase = "quiz";
      T.quiz = { target: v, by: A.by, n: A.n, id: q.id, q: q.q, opts: q.opts, a: q.a, ex: q.ex, deadline: now + RULES.quizMs };
      T.seq++;
      emit(T, { t: "w4", pid: v, quiz: true, n: A.n, stacked: A.k > 1 });
      return yes;
    }
    const got = give(T, v, A.n);
    emit(T, { t: "w4", pid: v, got, stacked: A.k > 1 });
  } else {
    const got = give(T, v, A.n);
    emit(T, { t: "d2", pid: v, got, stacked: A.k > 1 });
  }
  advance(T, 1);                         // 받은 사람은 차례를 쉼
  startTurn(T, now);
  return yes;
}
function take(T, pid, a, now, quizPick) {
  const bad = myTurn(T, pid, a); if (bad) return no(bad);
  if (!T.attack) return no("받을 공격이 없음");
  closeUno(T, pid);
  return takeAttack(T, pid, T.attack, now, quizPick);
}

function draw(T, pid, a, now) {
  const bad = myTurn(T, pid, a); if (bad) return no(bad);
  if (T.drawn != null) return no("이미 뽑았음");
  if (T.attack) return no("공격을 받거나 받아쳐야 함");
  closeUno(T, pid);
  const got = give(T, pid, 1);
  emit(T, { t: "draw", pid, got });
  if (!got) { advance(T, 1); startTurn(T, now); return yes; }
  const c = T.hands[pid][T.hands[pid].length - 1];
  if (matchReason(c, topIdx(T), T.color)) {
    T.drawn = c; T.deadline = now + RULES.afterDrawMs; T.seq++;
  } else {
    advance(T, 1); startTurn(T, now);
  }
  return yes;
}

function pass(T, pid, a, now) {
  const bad = myTurn(T, pid, a); if (bad) return no(bad);
  if (T.drawn == null) return no("뽑기 전에는 넘길 수 없음");
  emit(T, { t: "pass", pid });
  advance(T, 1); startTurn(T, now);
  return yes;
}

function uno(T, pid) {
  if (T.uno && T.uno.pid === pid) {
    if (T.uno.safe) return no("이미 외침");
    T.uno.safe = true; emit(T, { t: "uno", pid }); return yes;
  }
  return no("지금은 류노를 외칠 때가 아님");   // 카드를 내 1장이 된 뒤에만
}

function catchUno(T, pid) {
  const u = T.uno;
  if (!u || u.safe || u.pid === pid || T.hands[u.pid].length !== 1) return no("늦었음");
  const got = give(T, u.pid, RULES.unoPenalty);
  T.uno = null;
  emit(T, { t: "catch", pid: u.pid, by: pid, got });
  return yes;
}

function answer(T, pid, a, now) {
  if (T.phase !== "quiz" || !T.quiz || T.quiz.target !== pid) return no("문제를 풀 차례가 아님");
  return resolveQuiz(T, a.choice === T.quiz.a, a.choice, now);
}
function resolveQuiz(T, ok, choice, now) {
  const Q = T.quiz, v = Q.target, n = Q.n || RULES.w4;
  const got = give(T, v, ok ? n - (RULES.w4 - RULES.w4Defended) : n);
  emit(T, { t: "quizres", pid: v, ok, got, n, choice: choice ?? null, a: Q.a, ex: Q.ex, q: Q.q, opts: Q.opts });
  T.quiz = null; T.phase = "play";
  T.turn = T.players.indexOf(v);
  advance(T, 1);                       // 문제를 푼 사람은 차례를 쉼
  startTurn(T, now);
  return yes;
}

/* ---------- 시간 흐름: 심판이 0.25초마다 부름. 바뀐 게 있으면 true ---------- */
export function tick(T, now, quizPick) {
  const ch = tick0(T, now, quizPick);
  if (ch) settleBust(T, now);
  return ch;
}
function tick0(T, now, quizPick) {
  if (T.phase === "quiz" && T.quiz && now > T.quiz.deadline) {
    resolveQuiz(T, false, null, now);
    return true;
  }
  if (T.phase === "play" && now > T.deadline) {
    const pid = curPid(T);
    closeUno(T, pid);
    if (T.attack) {                                   // 받아치지 않고 시간이 지나면 그대로 받음
      emit(T, { t: "timeout", pid, drew: false });
      takeAttack(T, pid, T.attack, now, quizPick);
      return true;
    }
    if (T.drawn != null) {
      emit(T, { t: "timeout", pid, drew: false });
    } else {
      const got = give(T, pid, 1);
      emit(T, { t: "timeout", pid, drew: !!got });
    }
    advance(T, 1); startTurn(T, now);
    return true;
  }
  return false;
}

/* 선생님이 카드를 더 줄 때 */
export function forceGive(T, pid, n, now = Date.now()) {
  if (T.phase === "end" || !T.hands[pid]) return 0;
  if (T.uno && T.uno.pid === pid) T.uno = null;
  const got = give(T, pid, n);
  T.seq++;
  emit(T, { t: "gift", pid, got });
  settleBust(T, now);
  return got;
}

/* 일시 정지 뒤 다시 시작: 남은 시간을 그대로 이어 가도록 마감 시각을 미룸 */
export function shiftTime(T, ms) {
  T.deadline += ms;
  if (T.quiz) T.quiz.deadline += ms;
}

/* 판 중간에 사람이 들어올 때 (자리 옮기기·대기 학생). 지금 차례 바로 앞 자리에 앉아 7장을 받음 */
export function addPlayer(T, pid, now) {
  if (T.phase === "end" || T.players.includes(pid) || T.players.length >= RULES.maxPlayers) return false;
  const at = T.dir > 0 ? T.turn : T.turn + 1;           // 한 바퀴 돌고 맨 마지막에 차례가 옴
  T.players.splice(at, 0, pid);
  if (T.dir > 0) T.turn++;
  T.hands[pid] = [];
  give(T, pid, RULES.hand);
  T.seq++;
  emit(T, { t: "join", pid });
  return true;
}

/* 사람이 판에서 빠질 때 (선생님이 내보내기 등). 그 사람 카드는 더미 밑으로 */
export function removePlayer(T, pid, now) {
  if (T.out && T.out.includes(pid)) { T.out = T.out.filter(u => u !== pid); delete T.hands[pid]; T.seq++; return true; }
  const at = T.players.indexOf(pid);
  if (at < 0 || T.phase === "end") return false;
  const wasTurn = at === T.turn;
  T.draw.unshift(...T.hands[pid]);
  delete T.hands[pid]; delete T.ready[pid];
  if (T.uno && T.uno.pid === pid) T.uno = null;
  T.players.splice(at, 1);
  let quizGone = null;
  if (T.quiz && T.quiz.target === pid) { quizGone = T.quiz.by; T.quiz = null; T.phase = "play"; }
  if (wasTurn) T.attack = null;          // 공격을 받을 사람이 나가면 공격은 없어짐
  if (T.players.length < 2) {
    T.phase = "end"; T.winner = T.players[0] || null; T.seq++;
    emit(T, { t: "win", pid: T.winner, left: true });
    return true;
  }
  if (at < T.turn) T.turn--;
  if (T.turn >= T.players.length) T.turn = 0;
  if (quizGone != null && T.players.includes(quizGone)) {
    T.turn = T.players.indexOf(quizGone); advance(T, 1); startTurn(T, now);   // +4 낸 사람 다음으로
  } else if (wasTurn) {
    if (T.dir < 0) T.turn = (T.turn - 1 + T.players.length) % T.players.length;
    startTurn(T, now);
  } else T.seq++;
  emit(T, { t: "leave", pid });
  return true;
}

/* 테이블 수 정하기: 정한 인원(size)을 넘지 않게 나누되,
   3명 이상이면 2명짜리 테이블이 생기지 않게 테이블 수를 줄임 (그때는 size+1 명까지) */
export function tableCount(n, size) {
  if (n < 2) return 0;
  let k = Math.ceil(n / size);
  while (k > 1 && Math.floor(n / k) < 3) k--;
  while (Math.ceil(n / k) > RULES.maxPlayers) k++;
  return k;
}

/* 남은 카드 수 순위 (우승자 먼저) */
export function ranking(T) {
  const live = T.players.slice().sort((a, b) => (a === T.winner ? -1 : b === T.winner ? 1 : T.hands[a].length - T.hands[b].length));
  return live.concat((T.out || []).slice().reverse());          // 파산한 사람은 맨 뒤 (늦게 파산할수록 앞)
}
export const isOut = (T, pid) => !!(T.out && T.out.includes(pid));

/* 칠판·학생 모두가 보는 공개 정보 (손패 내용은 빠짐) */
export function publicView(T) {
  return {
    p: T.players,
    n: Object.fromEntries(T.players.map(p => [p, T.hands[p].length])),
    turn: T.phase === "end" ? null : curPid(T),
    dir: T.dir, top: topIdx(T), color: T.color, deck: T.draw.length,
    phase: T.phase, seq: T.seq, dl: T.deadline,
    drawn: T.drawn != null ? curPid(T) : null,
    uno: T.uno, ready: Object.keys(T.ready),
    quiz: T.quiz ? { target: T.quiz.target, by: T.quiz.by, n: T.quiz.n || RULES.w4, q: T.quiz.q, opts: T.quiz.opts, dl: T.quiz.deadline } : null,
    atk: T.attack ? { n: T.attack.n, w4: T.attack.w4, by: T.attack.by } : null,
    winner: T.winner, ev: T.ev.slice(-6), out: T.out || [], bust: RULES.bust
  };
}
