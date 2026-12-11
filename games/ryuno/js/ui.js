/* ──────────────────────────────────────────────────────────────
   RYUNO · 칠판과 학생 화면이 함께 쓰는 그림·글
   ────────────────────────────────────────────────────────────── */
import { DECK, CONS, COLOR_INFO, ACTION_NAME } from "./cards.js?v=202612110913";

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const 이가 = w => /[가-힣]$/.test(w) && (w.charCodeAt(w.length - 1) - 0xAC00) % 28 ? "이" : "가";
export const 을를 = w => /[가-힣]$/.test(w) && (w.charCodeAt(w.length - 1) - 0xAC00) % 28 ? "을" : "를";

/* ---------- 카드 그림 35종 (games/ryuno/img/*.webp, ASCII 이름) ----------
   카드 한 장 = 그림 한 장. 글자는 그림 위에 그대로 얹습니다 */
const CONS_ART = {
  "ㅂ": "cons_b", "ㅃ": "cons_bb", "ㅍ": "cons_p",
  "ㄷ": "cons_d", "ㄸ": "cons_dd", "ㅌ": "cons_t",
  "ㄱ": "cons_g", "ㄲ": "cons_gg", "ㅋ": "cons_k",
  "ㅅ": "cons_s", "ㅆ": "cons_ss", "ㅎ": "cons_h",
  "ㅈ": "cons_j", "ㅉ": "cons_jj", "ㅊ": "cons_ch",
  "ㅁ": "cons_m", "ㄴ": "cons_n", "ㅇ": "cons_ng", "ㄹ": "cons_r"
};
const VOW_ART = {
  "ㅣ": "vow_i", "ㅔ": "vow_e", "ㅐ": "vow_ae", "ㅟ": "vow_wi", "ㅚ": "vow_oe",
  "ㅡ": "vow_eu", "ㅓ": "vow_eo", "ㅏ": "vow_a", "ㅜ": "vow_u", "ㅗ": "vow_o"
};
export const artName = i => {
  const c = DECK[i];
  if (c.k === "n") return CONS_ART[c.j];
  if (c.k === "wild") return VOW_ART[c.j];
  return c.k;                                     // skip · rev · d2 · w4 · swap
};
/* url() 은 이 변수를 쓰는 CSS 파일 위치를 기준으로 풀리므로, 문서 기준 절대 주소로 넘깁니다 */
const artVar = n => `--art:url('${new URL(`img/${n}.webp`, document.baseURI).href}')`;
/* o.attr 에 이미 style="…" 이 있으면(손패의 --k, 바닥의 --fx) 그 안에 이어 붙입니다 */
const withArt = (attr = "", n) => {
  const v = artVar(n);
  return /style="/.test(attr) ? attr.replace(/style="/, `style="${v};`) : `${attr} style="${v}"`;
};

/* ---------- 카드 한 장 ----------
   크기는 감싸는 곳의 --cw(카드 너비)로 정합니다. 글자는 모두 그 비율로 커짐 */
/* 작은 자리용 금빛 아이콘 (이모지 대신) — 승리 트로피·맞바꿈 카드는 이모지 그대로 */
const ICONS = {
  book: '<path d="M3 5c3-1 6-1 8 1v14c-2-2-5-2-8-1zm18 0c-3-1-6-1-8 1v14c2-2 5-2 8-1z"/>',
  shield: '<path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/>',
  tidy: '<path d="M12 4a8 8 0 1 0 8 8h-2.4A5.6 5.6 0 1 1 12 6.4V9l4-4-4-4z"/>',
};
export const ic = n => `<svg class="ic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ICONS[n]}</svg>`;
export function cardHTML(i, o = {}) {
  const c = DECK[i];
  const cls = ["card"];
  if (c.c == null) cls.push("blk"); else cls.push(c.c);
  if (o.cls) cls.push(o.cls);
  const attr = withArt(o.attr, artName(i));
  let mid, corner, badge;
  if (c.k === "n") {
    const x = CONS[c.j];
    mid = c.j; corner = c.j;
    badge = `${x.p}·${x.s || x.sub || "세기 없음"}`;
  } else if (c.k === "wild") {
    mid = c.j; corner = c.j; badge = "단모음 와일드";
  } else if (c.k === "w4") {
    mid = "+4"; corner = "+4"; badge = "+4 와일드";
  } else if (c.k === "swap") {
    mid = "🤝"; corner = "⇆"; badge = "맞바꿈";
  } else {
    mid = { skip: "⊘", rev: "⇄", d2: "+2" }[c.k]; corner = mid; badge = ACTION_NAME[c.k];
  }
  const sym = c.k !== "n" && c.k !== "wild" ? " sym" : "";
  return `<div class="${cls.join(" ")}" ${attr}><b class="ck">${corner}</b><div class="cm"><span class="${sym}">${mid}</span></div><b class="ck r">${corner}</b><i class="cb">${badge}</i></div>`;
}
export const backHTML = (o = {}) => `<div class="card back ${o.cls || ""}" ${withArt("", "back")}><div class="cm"><span>RYUNO</span></div></div>`;

export const colorName = c => c ? `${COLOR_INFO[c].name} · ${COLOR_INFO[c].manner}` : "";

/* ---------- 사건 → 알림 글 ----------
   돌려주는 값 { big, small, tone } 또는 null(알릴 것 없음) */
export function evText(e, nm) {
  const N = p => nm(p) || "누군가";
  switch (e.t) {
    case "play":
      if (e.cnt > 1) return { big: `${e.cnt}장 한꺼번에!`, small: `${N(e.pid)} · 같은 카드 ${e.cnt}장`, tone: "link" };
      if (e.why === "place") return { big: `${e.via}소리끼리!`, small: `${N(e.pid)} · ${DECK[e.card].j}`, tone: "link" };
      if (e.why === "strength") return { big: `${e.via}소리끼리!`, small: `${N(e.pid)} · ${DECK[e.card].j}`, tone: "link" };
      if (e.why === "same") return { big: "같은 글자!", small: N(e.pid), tone: "link" };
      if (e.why === "wild" && DECK[e.card].k === "wild") return { big: "와일드!", small: `${N(e.pid)} → ${colorName(e.color)}`, tone: "wild" };
      return null;
    case "skip": return { big: (e.pids || []).length > 1 ? `${e.pids.length}명 건너뛰기!` : "건너뛰기!", small: `${(e.pids || [e.pid]).map(N).join(" · ")} 차례를 건너뜀`, tone: "act" };
    case "rev": return e.two ? { big: "방향 반대!", small: `둘이라 ${N(e.pid)} 차례를 건너뜀`, tone: "act" } : { big: "방향 반대!", small: e.cnt > 1 && e.cnt % 2 === 0 ? `${e.cnt}장이라 방향 그대로` : e.dir > 0 ? "시계 방향" : "반시계 방향", tone: "act" };
    case "join": return { big: "새 친구!", small: `${N(e.pid)} 이 테이블에 들어옴`, tone: "link" };
    case "swap": return { big: "🤝 맞바꿈!", small: `${N(e.pid)} ⇆ ${N(e.target)} · 이제 ${e.a}장 / ${e.b}장`, tone: "wild" };
    case "atk": return { big: `+${e.n} 공격!`, small: `${N(e.pid)} 받아칠까? 받을까?`, tone: "hit" };
    case "d2": return { big: `+${e.got}!`, small: `${N(e.pid)} +${e.got}장, 차례 쉼${e.stacked ? " (쌓인 공격)" : ""}`, tone: "hit" };
    case "w4": return e.quiz ? { big: `+${e.n || 4}!`, small: `${N(e.pid)} 방어 문제 도전!`, tone: "hit" } : { big: `+${e.got}!`, small: `${N(e.pid)} +${e.got}장`, tone: "hit" };
    case "quizres": return e.ok ? { big: "방어 성공!", small: `${N(e.pid)} ${e.got}장만 받음`, tone: "good" } : { big: "방어 실패…", small: `${N(e.pid)} ${e.got}장 · 정답: ${e.opts ? e.opts[e.a] : ""}`, tone: "hit" };
    case "combo": return { big: `${e.name} 콤보!`, small: `${e.show} · ${e.ex[0]} · ${N(e.pid)} +1장`, tone: "combo" };
    case "uno": return { big: "류노!", small: `${N(e.pid)} 한 장 남음`, tone: "uno" };
    case "catch": return { big: "잡았다!", small: `${N(e.by)}${이가(N(e.by))} ${N(e.pid)}${을를(N(e.pid))} 잡음 · +${e.got}장`, tone: "hit" };
    case "win": return { big: `${N(e.pid)} 승리!`, small: e.last ? "다른 친구들이 모두 파산했어요" : e.left ? "혼자 남았어요" : "카드를 모두 냈어요", tone: "win" };
    case "bust": return { big: "💥 파산!", small: `${N(e.pid)} ${e.n}장 · 이번 판은 구경`, tone: "hit" };
    case "timeout": return { big: null, small: `${N(e.pid)} 시간 초과${e.drew ? " · 1장" : ""}`, tone: "dim" };
    case "recycle": return { big: null, small: "버린 카드를 다시 섞어 더미를 채웠어요", tone: "dim" };
    case "leave": return { big: null, small: `${N(e.pid)} 판에서 나감`, tone: "dim" };
    case "gift": return { big: "선생님 선물!", small: `${N(e.pid)} +${e.got}장`, tone: "hit" };
  }
  return null;
}

/* ---------- 알림 줄 세우기: 한꺼번에 여러 개 와도 차례로 보여 줌 ---------- */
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

/* ---------- 자음 체계표 (카드 색 그대로) ----------
   가로 = 조음 위치, 세로 = 조음 방법, 한 칸 안의 순서 = 예사 · 된 · 거센 */
const PLACES = ["입술", "잇몸", "센입천장", "여린입천장", "목청"];
const ROWS = [["파열음", "red"], ["마찰음", "blue"], ["파찰음", "yel"], ["비음", "grn"], ["유음", "grn"]];
const ORDER_S = { "예사": 0, "된": 1, "거센": 2 };
export function chartHTML() {
  const cell = (manner, place) => Object.entries(CONS)
    .filter(([, x]) => x.p === place && (x.sub ? x.sub === manner : COLOR_INFO[x.c].manner === manner))
    .sort((a, b) => (ORDER_S[a[1].s] ?? 0) - (ORDER_S[b[1].s] ?? 0))
    .map(([j]) => j).join("");
  return `<table class="chart"><tr><th></th>${PLACES.map(p => `<th>${p}</th>`).join("")}</tr>
    ${ROWS.map(([m, c]) => `<tr class="${c}"><th>${m}${m === "비음" || m === "유음" ? "<small>울림</small>" : ""}</th>${PLACES.map(p => { const v = cell(m, p); return `<td class="${v ? "on" : ""}">${v}</td>`; }).join("")}</tr>`).join("")}
  </table><div class="chart-k">색 = 조음 방법 · 가로줄 = 조음 위치 · 한 칸 안 순서 = 예사 · 된 · 거센</div>`;
}

/* ---------- 학생용 규칙 ---------- */
export function rulesHTML() {
  return `<div class="rules">
    <h3>이기는 법</h3><p>손에 든 카드를 가장 먼저 다 내면 이겨요.</p>
    <h3>낼 수 있는 카드</h3>
    <p>바닥 카드와 아래 가운데 <b>하나만</b> 같으면 돼요.</p>
    <ul><li><b>색</b> (조음 방법) — 빨강 파열음 · 파랑 마찰음 · 노랑 파찰음 · 초록 울림소리</li>
      <li><b>조음 위치</b> — ㄷ 위에 ㄴ (둘 다 잇몸소리)</li>
      <li><b>소리 세기</b> — ㄷ 위에 ㅈ (둘 다 예사소리)</li>
      <li>같은 글자, 같은 특수 카드</li></ul>
    ${chartHTML()}
    <h3>소리 세기로 잇기</h3>
    <p>같은 세기끼리는 색이나 위치가 달라도 이어서 낼 수 있어요.</p>
    ${strengthHTML()}
    <p class="note">ㄴ ㄹ ㅁ ㅇ(울림소리)와 ㅎ은 세기를 나누지 않아서, 세기로는 이어지지 않아요.<br>그래서 ㅈ 위에 ㅁ은 낼 수 없어요. (ㅁ은 초록 · 입술소리)</p>
    <h3>카드 구성 (${DECK.length}장)</h3>
    ${deckHTML()}
    <h3>특수 카드</h3>
    <ul><li>⊘ 건너뛰기 · ⇄ 방향 반대 · +2 다음 사람 2장</li>
      <li>단모음 와일드 — 아무 데나 내고 색을 골라요</li>
      <li>+4 — 다음 사람은 <b>방어 문제</b>! 맞히면 2장, 틀리면 4장</li></ul>
    <h3>🤝 맞바꿈</h3><p>와일드처럼 아무 때나 내고 색을 골라요. 그리고 친구 한 명을 골라 <b>손에 든 카드를 모두 바꿔요.</b> 내가 5장, 친구가 1장이면 바꾼 뒤엔 내가 1장! (공격을 받는 중에는 못 내요)</p>
    <h3>여러 장 한꺼번에</h3><p>색과 글자(기호)가 <b>똑같은</b> 카드는 함께 낼 수 있어요. 건너뛰기 2장이면 두 명을 건너뛰고, 방향 반대 2장이면 방향은 그대로, +2 2장이면 4장!</p>
    <h3>받아치기</h3><p>+2를 맞으면 +2나 +4로, +4를 맞으면 +4로 다음 사람에게 넘길 수 있어요. 장수는 쌓여요. 받아치지 못한 사람이 모두 받고, 쌓인 것에 +4가 있으면 방어 문제를 풀어요(맞히면 2장 덜).</p>
    <h3>류노!</h3><p>카드를 내서 1장이 남으면 그때 [류노!]를 눌러요. 미리 누를 수는 없어요. 내가 누르기 전에 친구가 [잡았다!]를 먼저 누르면 2장을 받아요.</p>
    <h3>음운 변동 콤보</h3><p>이어서 내면 다음 사람이 1장! 비음화 ㄱ→ㅇ · ㄷ→ㄴ · ㅂ→ㅁ, 유음화 ㄴ→ㄹ · ㄹ→ㄴ</p>
    <h3>💥 파산</h3><p>손에 든 카드가 <b>24장</b>이 되면 파산! 카드를 모두 내려놓고 그 판은 구경만 해요. 별도 1개 줄어요. 다른 친구가 모두 파산하면 혼자 남은 사람이 이겨요.</p>
    <h3>시간</h3><p>차례마다 20초. 지나면 저절로 1장 뽑고 넘어가요.</p>
    <h3>별 ⭐</h3><p>승리 3개 · 방어 성공 1개 · 선생님 깜짝 문제 정답 1개 · 파산하면 1개 줄어요</p></div>`;
}

/* 소리 세기 표: 카드 정보(CONS)에서 바로 만듦 */
function strengthHTML() {
  const ex = { 예사: "ㅈ 위에 ㅅ", 된: "ㄸ 위에 ㅆ", 거센: "ㅊ 위에 ㅋ" };
  return `<table class="rtab"><tr><th>세기</th><th>카드</th><th>예</th></tr>${["예사", "된", "거센"].map(s =>
    `<tr><td>${s}소리</td><td class="j">${Object.keys(CONS).filter(j => CONS[j].s === s).join(" ")}</td><td>${ex[s]}</td></tr>`).join("")}</table>`;
}
/* 카드 구성표: 덱(DECK)을 세어서 만듦 → 카드를 바꾸면 규칙 설명도 같이 바뀜 */
function deckHTML() {
  const count = f => DECK.filter(f).length;
  const rows = Object.entries(COLOR_INFO).map(([c, info]) => {
    const js = [...new Set(DECK.filter(x => x.k === "n" && x.c === c).map(x => x.j))];
    const each = js.map(j => `<span class="cj">${j}<small>×${count(x => x.k === "n" && x.j === j)}</small></span>`).join("");
    const sp = count(x => x.k !== "n" && x.c === c);
    return `<tr><td class="cn"><i class="dot" style="background:${info.hex}"></i>${info.name}<small>${info.manner}</small></td><td class="j">${each}</td><td>${count(x => x.c === c)}장</td></tr>
      <tr class="sub"><td></td><td>⊘ 건너뛰기 · ⇄ 방향 · +2 각 ${count(x => x.k === "skip" && x.c === c)}장</td><td>${sp}장</td></tr>`;
  }).join("");
  const vw = DECK.filter(x => x.k === "wild").map(x => x.j).join(" ");
  return `<table class="rtab deck"><tr><th>색</th><th>카드</th><th>합</th></tr>${rows}
    <tr><td>단모음 와일드</td><td class="j">${vw}</td><td>${count(x => x.k === "wild")}장</td></tr>
    <tr><td>+4</td><td>방어 문제가 걸린 공격</td><td>${count(x => x.k === "w4")}장</td></tr>
    <tr><td>🤝 맞바꿈</td><td>손패 통째로 바꾸기</td><td>${count(x => x.k === "swap")}장</td></tr>
    <tr class="tot"><td>모두</td><td>자음 ${count(x => x.k === "n")} · 색 특수 ${count(x => ["skip", "rev", "d2"].includes(x.k))} · 색 없는 카드 ${count(x => x.c == null)}</td><td>${DECK.length}장</td></tr></table>`;
}

/* 남은 시간(초) */
export const secLeft = (dl, now) => Math.max(0, Math.ceil((dl - now) / 1000));

/* ---------- 바닥 아래 '방금 일어난 일' 한 줄 (알림을 놓쳐도 보이게) ---------- */
const WHY = { place: v => `${v}소리끼리`, strength: v => `${v}소리끼리`, same: () => "같은 글자", symbol: () => "같은 기호", color: () => "같은 색", wild: () => "와일드", stack: () => "받아치기" };
export function lastLine(ev, N) {
  for (let i = (ev || []).length - 1; i >= 0; i--) {
    const e = ev[i];
    if (e.t === "play") {
      const c = DECK[e.card], label = c.k === "n" || c.k === "wild" ? c.j : ACTION_NAME[c.k];
      const why = WHY[e.why] ? WHY[e.why](e.via) : "";
      return `${N(e.pid)} → ${label}${e.cnt > 1 ? ` ×${e.cnt}` : ""}${why ? ` (${why})` : ""}`;
    }
    if (e.t === "draw") return `${N(e.pid)} → 한 장 뽑음`;
    if (e.t === "pass") return `${N(e.pid)} → 뽑은 카드 안 내고 넘김`;
    if (e.t === "timeout") return `${N(e.pid)} → 시간 초과`;
    if (e.t === "take") return `${N(e.pid)} → 공격 받음`;
  }
  return "";
}

/* ---------- 카드 나눠 주기 시각 (칠판과 학생 화면이 같은 박자로 맞춤) ----------
   r번째 바퀴, s번째 자리 카드 → k = r*N + s 번째로 더미를 떠남 */
export const DEAL = { ms: 3000, fly: 380, hand: 7 };
export const dealLeave = (k, N) => k * (DEAL.ms - DEAL.fly - 500) / (DEAL.hand * N);
export function dealCount(s, N, t) {
  let c = 0;
  for (let r = 0; r < DEAL.hand; r++) if (dealLeave(r * N + s, N) + DEAL.fly <= t) c++;
  return c;
}

/* ---------- 색종이: 다시 그려도 같은 모양으로 이어지게 (elapsed = 시작 뒤 지난 ms) ---------- */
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

/* ---------- 전체 화면 (아이폰 사파리는 막혀 있음 → '홈 화면에 추가'로 대신) ---------- */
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
