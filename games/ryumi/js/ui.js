/* ──────────────────────────────────────────────────────────────
   RYUMI · 칠판과 학생 화면이 함께 쓰는 그림·글
   ────────────────────────────────────────────────────────────── */
import { TILES, COLOR_INFO, jamo } from "./tiles.js?v=202612151610";
import { RULES } from "./engine.js?v=202612151610";

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ICONS = {
  book: '<path d="M3 5c3-1 6-1 8 1v14c-2-2-5-2-8-1zm18 0c-3-1-6-1-8 1v14c2-2 5-2 8-1z"/>',
  tidy: '<path d="M12 4a8 8 0 1 0 8 8h-2.4A5.6 5.6 0 1 1 12 6.4V9l4-4-4-4z"/>'
};
export const ic = n => `<svg class="ic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ICONS[n]}</svg>`;

/* ---------- 타일 한 장 ----------
   크기는 감싸는 곳의 --tw(타일 너비). jv = 조커가 대신하는 점수(있으면 작게 표시) */
export function tileHTML(i, o = {}) {
  const t = TILES[i];
  const cls = ["tile", t.joker ? "jk" : t.c, o.cls || ""].join(" ");
  const attr = o.attr || "";
  if (t.joker) return `<div class="${cls}" ${attr}><b>★</b>${o.jv ? `<i>${jamo(o.jv)}</i>` : `<i>조커</i>`}</div>`;
  return `<div class="${cls}" ${attr}><b>${jamo(t.v)}</b><i>${t.v}</i></div>`;
}
export const backHTML = () => `<div class="tile bk"><b>R</b></div>`;
export const colorName = c => c ? COLOR_INFO[c].name : "";

/* ---------- 알림 글: 사건 → { big, small, tone } ---------- */
export function evText(e, N) {
  switch (e.t) {
    case "play":
      if (e.first) return { big: "처음 내려놓기!", small: `${N(e.pid)} · ${e.meld}점 (${e.cnt}장)`, tone: "good" };
      return { big: null, small: `${N(e.pid)} → ${e.cnt}장 냄`, tone: "" };
    case "draw": return { big: null, small: `${N(e.pid)} → 1장 뽑음`, tone: "dim" };
    case "pass": return { big: null, small: `${N(e.pid)} → 더미가 없어 넘김`, tone: "dim" };
    case "timeout": return { big: "시간 초과", small: `${N(e.pid)} ${e.got ? "1장 뽑음" : "넘김"}`, tone: "hit" };
    case "one": return { big: "1장 남음!", small: N(e.pid), tone: "hit" };
    case "win": return e.byScore
      ? { big: "판 끝!", small: `더미가 떨어졌어요 · 점수가 가장 적은 ${N(e.pid)} 1등`, tone: "win" }
      : { big: "승리!", small: `${N(e.pid)}${e.left ? " (혼자 남음)" : " 타일을 모두 냈어요"}`, tone: "win" };
    case "timeup": return { big: "판 시간 끝!", small: `점수가 가장 적은 ${N(e.pid)} 1등`, tone: "win" };
    case "join": return { big: null, small: `${N(e.pid)} 들어옴 (14장)`, tone: "dim" };
    case "leave": return { big: null, small: `${N(e.pid)} 판에서 나감`, tone: "dim" };
    case "gift": return { big: "선생님 선물!", small: `${N(e.pid)} +${e.got}장`, tone: "hit" };
  }
  return null;
}
/* 바닥 아래 '방금 일어난 일' 한 줄 */
export function lastLine(ev, N) {
  for (let i = (ev || []).length - 1; i >= 0; i--) {
    const x = evText(ev[i], N);
    if (x && ev[i].t !== "one") return x.big ? `${x.big} ${x.small || ""}` : x.small;
  }
  return "";
}

/* ---------- 알림 줄 세우기 ---------- */
export function toaster(el, ms = 1300) {
  const q = []; let busy = false;
  const run = () => {
    if (!q.length) { busy = false; return; }
    busy = true;
    const t = q.shift();
    el.innerHTML = `<div class="toast ${t.tone || ""}">${t.big ? `<b>${esc(t.big)}</b>` : ""}${t.small ? `<span>${esc(t.small)}</span>` : ""}</div>`;
    el.classList.remove("show"); void el.offsetWidth; el.classList.add("show");
    setTimeout(run, t.big ? ms : 900);
  };
  return t => { if (!t) return; q.push(t); if (q.length > 2) q.splice(0, q.length - 2); if (!busy) run(); };
}

/* ---------- 규칙 ---------- */
export function rulesHTML() {
  const T = (c, v) => tileHTML(TILES.find(x => x.c === c && x.v === v).i);
  return `<div class="rules"><h2>류미큐브 규칙</h2>
    <p>루미큐브와 같아요. 숫자 대신 <b>자음 순서</b>를 써요.</p>
    <div class="rjamo">${"ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ".split("").map((j, k) => `<span><b>${j}</b><i>${k + 1}</i></span>`).join("")}</div>
    <h3>세트 (3장 이상)</h3>
    <div class="rex"><div class="tw">${T("red", 1)}${T("red", 2)}${T("red", 3)}</div><span><b>줄</b> 같은 색, 자음 순서대로</span></div>
    <div class="rex"><div class="tw">${T("red", 7)}${T("blue", 7)}${T("grn", 7)}</div><span><b>모둠</b> 같은 자음, 다른 색 3~4장</span></div>
    <p>★ 조커는 아무 타일 자리나 대신해요. ㅎ 다음에 ㄱ으로 돌아갈 수는 없어요.</p>
    <h3>처음 내려놓기</h3>
    <p>내 타일로만 세트를 만들어 합이 <b>${RULES.firstMeld}점 이상</b>이어야 해요. (ㄱ 1점 … ㅎ 14점)</p>
    <h3>그다음부터</h3>
    <p>바닥 세트에 붙이거나, 쪼개서 다시 짜도 돼요. 차례가 끝날 때 바닥의 모든 세트가 올바르기만 하면 돼요. 바닥 타일을 내 손으로 가져올 수는 없어요.</p>
    <h3>차례</h3>
    <p>${RULES.turnMs / 1000}초 안에 타일을 내고 [완료]. 못 내면 [1장 뽑기]. 시간이 지나면 1장 뽑고 넘어가요.</p>
    <h3>이기기</h3>
    <p>타일을 먼저 다 내면 이겨요. 판이 먼저 끝나면 손에 남은 점수가 적은 사람이 앞 순위예요. (★ 조커는 30점)</p>
    <h3>별</h3>
    <p>판마다 1등 ⭐3 · 2등 ⭐2 · 3등 ⭐1</p></div>`;
}

export const secLeft = (dl, now) => Math.max(0, Math.ceil((dl - now) / 1000));

/* ---------- 색종이 ---------- */
const CF = ["#E5322D", "#1F6FD1", "#F2B705", "#22A447", "#FEE500", "#ffffff"];
export function confettiHTML(n, elapsed = 0, seed = 1) {
  let x = (seed * 7919) % 233280;
  const R = () => (x = (x * 9301 + 49297) % 233280) / 233280;
  let h = "";
  for (let i = 0; i < n; i++) {
    const left = R() * 100, dx = (R() - .5) * 260, rot = R() * 900 - 450, dur = 2300 + R() * 1700,
      delay = R() * 900 - elapsed, w = 8 + R() * 9, c = CF[Math.floor(R() * CF.length)], round = R() < .3;
    h += `<i style="left:${left.toFixed(1)}%;--dx:${dx | 0}px;--rot:${rot | 0}deg;width:${w | 0}px;height:${(round ? w : w * 1.6) | 0}px;background:${c};${round ? "border-radius:50%;" : ""}animation-duration:${dur | 0}ms;animation-delay:${delay | 0}ms"></i>`;
  }
  return `<div class="confetti" aria-hidden="true">${h}</div>`;
}

/* ---------- 전체 화면 ---------- */
export const fsOK = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
export const fsOn = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
export function fsToggle(on = !fsOn()) {
  const d = document.documentElement;
  try {
    const r = on ? (d.requestFullscreen || d.webkitRequestFullscreen).call(d)
                 : (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    if (r && r.catch) r.catch(() => {});
  } catch (e) {}
}
