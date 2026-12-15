/* 엔진 시험:  node games/ryumi/tests/engine.test.mjs
   1) 타일 구성  2) 세트 판정  3) 처음 내려놓기·다시 짜기  4) 무작위 자동 대전 */
import assert from "node:assert/strict";
import { TILES, COLORS, isJoker } from "../js/tiles.js";
import { seeded } from "../js/rng.js";
import * as E from "../js/engine.js";

let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; };
const t = (c, v, set = 0) => TILES.find(x => !x.joker && x.c === c && x.v === v && (set ? x.i >= 56 : x.i < 56)).i;
const J1 = 112, J2 = 113;

/* 1. 구성 */
ok(TILES.length === 114, "114장");
ok(TILES.filter(x => x.joker).length === 2, "조커 2");
for (const c of COLORS) ok(TILES.filter(x => x.c === c).length === 28, c + " 28장");

/* 2. 세트 */
const A = E.analyze;
ok(A([t("red",1), t("red",2), t("red",3)]).kind === "run", "ㄱㄴㄷ 빨강 줄");
ok(A([t("red",1), t("red",2), t("red",3)]).value === 6, "ㄱㄴㄷ = 6점");
ok(A([t("red",3), t("red",1), t("red",2)]).order[0] === t("red",1), "순서 정리");
ok(!A([t("red",1), t("red",2), t("blue",3)]), "색 섞인 줄 X");
ok(!A([t("red",1), t("red",2), t("red",4)]), "건너뛴 줄 X");
ok(!A([t("red",13), t("red",14), t("red",1)]), "ㅎ→ㄱ 돌아가기 X");
ok(!A([t("red",1), t("red",2)]), "2장 X");
ok(A([t("red",7), t("blue",7), t("yel",7)]).kind === "group", "ㅅ 모둠");
ok(A([t("red",7), t("blue",7), t("yel",7), t("grn",7)]).value === 28, "ㅅ 4장 28점");
ok(!A([t("red",7), t("red",7,1), t("yel",7)]), "같은 색 모둠 X");
ok(!A([t("red",7), t("blue",7), t("yel",7), t("grn",7), J1]), "모둠 5장 X");
ok(A([t("red",1), J1, t("red",3)]).jv[J1] === 2, "조커가 가운데 ㄴ");
ok(A([t("red",13), t("red",14), J1]).jv[J1] === 12, "끝에서는 조커가 아래쪽(ㅌ)");
ok(A([t("red",5), t("red",6), J1]).jv[J1] === 7, "조커는 위쪽(점수 크게)");
ok(A([t("red",9), J1, J2]).value === 9 * 3 || A([t("red",9), J1, J2]).value === 9 + 10 + 11, "조커 2장");
ok(A([t("red",9), J1, J2]).value === 30, "ㅈ+조커2 = 줄 30점이 모둠 27점보다 큼");
ok(A(Array.from({ length: 14 }, (_, k) => t("blue", k + 1))).value === 105, "ㄱ~ㅎ 한 줄");

/* 3. 차례 판정 */
const C = E.check;
const hand = [t("red",10), t("red",11), t("red",12), t("blue",1), t("yel",1), t("grn",1), t("red",2)];
ok(C([], [[t("red",10), t("red",11), t("red",12)]], hand, false).ok, "ㅊㅋㅌ 33점 처음 내려놓기");
ok(!C([], [[t("blue",1), t("yel",1), t("grn",1)]], hand, false).ok, "ㄱ 모둠 3점은 부족");
ok(C([], [[t("blue",1), t("yel",1), t("grn",1)], [t("red",10), t("red",11), t("red",12)]], hand, false).meld === 36, "두 세트 합 36");
const old = [[t("red",3,1), t("red",4,1), t("red",5,1)]];
ok(!C(old, [[t("red",2), t("red",3,1), t("red",4,1), t("red",5,1)]], hand, false).ok, "처음엔 바닥에 붙이기 X");
ok(C(old, [[t("red",2), t("red",3,1), t("red",4,1), t("red",5,1)]], hand, true).ok, "내려놓은 뒤 붙이기 O");
ok(!C(old, [[t("red",3,1), t("red",4,1)]], hand, true).ok, "바닥 타일 가져가기 X");
ok(!C(old, old, hand, true).ok, "아무것도 안 내면 X");
ok(C(old, [old[0], [t("red",10), t("red",11), t("red",12)]], hand, false).ok, "처음: 바닥 그대로 + 새 세트");
/* 다시 짜기: 빨강 ㄷㄹㅁ + 파랑ㄹ 노랑ㄹ 로 ㄹ 모둠 만들고 ㄷ…? */
const old2 = [[t("red",3), t("red",4), t("red",5), t("red",6)]];
const h2 = [t("blue",6), t("yel",6)];
ok(C(old2, [[t("red",3), t("red",4), t("red",5)], [t("red",6), t("blue",6), t("yel",6)]], h2, true).ok, "줄 끝을 떼어 모둠 만들기");

/* 차례 진행 */
const T = E.newTable("1", ["a", "b", "c"], 0);
ok(Object.values(T.hands).every(h => h.length === 14) && T.pool.length === 114 - 42, "14장씩");
const p0 = E.curPid(T);
ok(E.act(T, p0, { t: "draw", seq: T.seq }, 1).ok && T.hands[p0].length === 15, "뽑기");
ok(!E.act(T, p0, { t: "draw" }, 2).ok, "남의 차례 X");
const p1 = E.curPid(T);
ok(E.tick(T, T.deadline + 1) && T.hands[p1].length === 15 && E.curPid(T) !== p1, "45초 지나면 뽑고 넘김");

/* 4. 자동 대전: 욕심쟁이 봇 (손에서 만들 수 있는 세트를 찾아 냄 + 바닥 세트에 붙이기) */
function findSets(hand) {
  const out = [], used = new Set();
  const real = hand.filter(i => !isJoker(i));
  // 모둠
  for (let v = 1; v <= 14; v++) {
    const byC = {}; real.filter(i => TILES[i].v === v && !used.has(i)).forEach(i => byC[TILES[i].c] ??= i);
    const g = Object.values(byC); if (g.length >= 3) { out.push(g); g.forEach(i => used.add(i)); }
  }
  // 줄
  for (const c of COLORS) {
    let run = [];
    for (let v = 1; v <= 15; v++) {
      const i = real.find(x => TILES[x].c === c && TILES[x].v === v && !used.has(x));
      if (i != null) run.push(i); else { if (run.length >= 3) { out.push(run); run.forEach(x => used.add(x)); } run = []; }
    }
  }
  return out;
}
function botMove(T, pid) {
  const hand = T.hands[pid], opened = !!T.opened[pid];
  let board = T.board.map(s => s.slice());
  const sets = findSets(hand);
  if (!opened) {
    const val = sets.reduce((a, s) => a + E.analyze(s).value, 0);
    if (val >= 30) return { t: "commit", seq: T.seq, board: board.concat(sets) };
    return { t: "draw", seq: T.seq };
  }
  board = board.concat(sets);
  const usedNow = new Set(sets.flat());
  for (const i of hand) if (!usedNow.has(i)) {
    for (const s of board) if (E.analyze(s.concat(i))) { s.push(i); usedNow.add(i); break; }
  }
  if (usedNow.size) return { t: "commit", seq: T.seq, board };
  return { t: "draw", seq: T.seq };
}
let games = 0, wins = 0, byScore = 0, turns = 0, errs = 0;
const R = seeded(42); E.useRng(R);
for (let g = 0; g < 400; g++) {
  const n = 2 + (g % 5);
  const pids = Array.from({ length: n }, (_, k) => "p" + k);
  const T = E.newTable("x", pids, 0);
  let now = 0, guard = 0;
  while (T.phase !== "end" && guard++ < 2000) {
    const pid = E.curPid(T); now += 1000;
    const r = E.act(T, pid, botMove(T, pid), now);
    if (!r.ok) { errs++; E.act(T, pid, { t: "draw", seq: T.seq }, now); }
    turns++;
    const all = T.board.flat().concat(...Object.values(T.hands), T.pool);
    assert.equal(new Set(all).size, 114, "타일이 사라지거나 늘지 않음");
    assert.ok(T.board.every(s => E.analyze(s)), "바닥은 늘 올바름");
  }
  ok(T.phase === "end", "판이 끝남");
  games++; if (T.ev.some(e => e.byScore)) byScore++; else wins++;
}
console.log(`자동 대전 ${games}판 · 다 내서 승리 ${wins} · 점수로 끝 ${byScore} · 평균 ${(turns / games).toFixed(0)}차례 · 봇 오류 ${errs}`);
console.log(`통과 ${pass}개`);
{ const T = E.newTable("t", ["a", "b"], 0, 600000);
  ok(!E.tick(T, 1000) && E.tick(T, 600001) && T.phase === "end" && T.ev.some(e => e.t === "timeup"), "판 시간 끝 → 점수로 끝");
  console.log("시간 제한 시험 통과"); }
