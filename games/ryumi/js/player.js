/* ──────────────────────────────────────────────────────────────
   RYUMI · 학생 화면
   - 공개 정보(pub)와 내 손 타일(hands/나)만 구독합니다.
   - 내 차례에는 바닥을 내 화면에서 마음대로 다시 짜 보고(work),
     [완료]를 누르면 바뀐 바닥 전체를 칠판에 보냅니다. 판정은 칠판이 합니다.
   - 타일 옮기기: 타일을 눌러 고르고(여러 장 가능) → 세트 끝의 [＋] 또는 [＋ 새 세트]
   ────────────────────────────────────────────────────────────── */
import { Net, P } from "./net.js?v=202612240925";
import { TILES, COLORS } from "./tiles.js?v=202612240925";
import { analyze, check, RULES } from "./engine.js?v=202612240925";
import { esc, tileHTML, evText, toaster, secLeft, rulesHTML, confettiHTML, fsOK, fsToggle, lastLine, ic } from "./ui.js?v=202612240925";
import { Sound, fxOf } from "./sound.js?v=202612240925";

const CI = Object.fromEntries(COLORS.map((c, k) => [c, k]));
const SORTS = {
  color: i => TILES[i].joker ? 999 : CI[TILES[i].c] * 20 + TILES[i].v,
  jamo: i => TILES[i].joker ? 999 : TILES[i].v * 10 + CI[TILES[i].c]
};
const ls = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};

export function Player(code, name, ctx) {
  const me = Net.uid;
  let pub = null, hand = null, seats = {}, lastN = 0, lastRound = null, pending = 0, sortBy = ls.get("ryumi-sort", "color");
  /* 내 차례 작업판: base = 차례 시작 때 바닥, sets = 내가 고쳐 보는 바닥, sel = 고른 타일 */
  let work = null, sel = new Set(), autoSent = null;
  /* 내 타일 묶음: 남의 차례에도 손 타일을 세트끼리 묶어 둠 (이 폰에만 저장) */
  let rack = [], rackKey = null, draftKey = null, draftT = null;
  const saveRack = () => rackKey && ls.set("ryumi-rack", { k: rackKey, g: rack });
  const keepHandSel = () => { const hs = new Set(myTiles()); sel = new Set([...sel].filter(i => hs.has(i))); };

  document.body.classList.add("player", "rmp");
  const $app = document.getElementById("app");
  $app.innerHTML = `<div class="pl rmpl">
    <header class="ptop"><span class="logo">RYUMI</span><span class="pname" id="pname">${esc(name)}</span><span class="ptbl" id="tbl"></span>
      <span class="pstar" id="star"></span>
      <span class="conn"><button class="hbtn" id="rules" aria-label="규칙">?</button>${fsOK() ? `<button class="hbtn" id="fs" aria-label="전체 화면">⛶</button>` : ""}<button class="hbtn" id="snd" aria-label="소리">${Sound.sfxOn ? "🔊" : "🔈"}</button><span class="dot" id="cdot"></span></span></header>
    <div class="status" id="status"></div>
    <div class="opps" id="opps"></div>
    <div class="rmboard" id="board"></div>
    <div class="lastl" id="lastl"></div>
    <div class="desc" id="desc"></div>
    <div class="acts" id="acts"></div>
    <div class="rmhandwrap"><div class="rmhandhd"><span id="hcount"></span><button class="hsort" id="sort"></button></div><div class="rmhand" id="hand"></div></div>
    <div class="ptoast" id="toast"></div>
    <div class="modal" id="modal"></div>
    <div class="pause" id="pause">⏸ 잠깐 멈춤<span>선생님이 다시 시작하면 이어서 해요</span></div>
  </div>`;
  const g = id => document.getElementById(id);
  const toast = toaster(g("toast"), 1400);
  Sound.unlockOnTouch(false);
  if (g("fs")) g("fs").onclick = e => { e.stopPropagation(); fsToggle(); };
  g("snd").onclick = e => { e.stopPropagation(); g("snd").textContent = Sound.toggleSfx() ? "🔊" : "🔈"; };
  g("rules").onclick = e => { e.stopPropagation(); openRules(); };
  const openRules = () => {
    const m = g("modal"); m.className = "modal on";
    m.innerHTML = `<div class="mbox rulesbox">${rulesHTML()}<button class="pill y" data-close="1">알겠어요</button></div>`;
  };
  Net.onConn(ok => { const d = g("cdot"); if (d) d.classList.toggle("off", !ok); });

  Net.on(P.pub(code), v => { pub = v; draw(); });
  Net.on(P.hand(code, me), v => { hand = v; draw(); });
  let lastErr = null;
  Net.on(P.seats(code), v => {
    seats = v || {};
    const mine = seats[me];
    if (mine && mine.name && g("pname")) g("pname").textContent = mine.name;
    if (mine && mine.err && mine.err !== lastErr) {          // 칠판이 내 [완료]를 받지 않았을 때
      if (lastErr !== null) { toast({ big: "다시 확인해요", small: mine.err.split("|")[0], tone: "hit" }); Sound.fx("bad"); pending = 0; }
      lastErr = mine.err;
    } else if (lastErr === null) lastErr = (mine && mine.err) || "";
    draw();
  });
  setInterval(timers, 250);

  const nm = p => p === me ? "나" : ((seats[p] && seats[p].name) || "?");
  const T = () => {
    if (!pub || !pub.tables || !hand) return null;
    const V = pub.tables[hand.tid];
    return V && V.rk === hand.rk ? V : null;
  };
  const boardOf = V => (V.board || []).map(s => Object.values(s || {}).map(Number));
  const myTiles = () => Object.values((hand && hand.tiles) || {}).map(Number);
  const send = msg => {
    pending = Date.now();
    return Net.push(P.mail(code, me), Object.assign({ at: Net.TS }, msg)).catch(() => { pending = 0; });
  };
  const busy = () => Date.now() - pending < 3000;
  const mineNow = V => V && V.turn === me && V.phase === "play" && !V.paused && !(pub && pub.paused);

  /* ---------- 작업판 ---------- */
  function resetWork(V) {
    const base = boardOf(V);
    work = { seq: V.seq, base, sets: base.map(s => s.slice()) };
    keepHandSel();
  }
  const placedSet = () => new Set(work ? work.sets.flat() : []);
  const handLeft = () => { const on = placedSet(); return myTiles().filter(i => !on.has(i)); };
  const baseSet = () => new Set(work ? work.base.flat() : []);
  const changed = () => work && JSON.stringify(work.sets.filter(s => s.length)) !== JSON.stringify(work.base);
  const verdict = V => work ? check(work.base, work.sets.filter(s => s.length), myTiles(), (V.op || []).includes(me)) : null;
  /* 고른 타일을 어떤 세트(k) 또는 새 세트(k = -1)로 */
  function moveSel(k) {
    if (!sel.size) return;
    const ids = [...sel];
    work.sets = work.sets.map(s => s.filter(i => !sel.has(i)));
    if (k === -1) work.sets.push(ids);
    else work.sets[k].push(...ids);
    /* 올바른 세트는 보기 좋은 순서로 */
    work.sets = work.sets.map(s => { const a = analyze(s); return a ? a.order : s; });
    const keepIdx = k === -1 ? work.sets.length - 1 : k;
    work.sets = work.sets.filter((s, j) => s.length || j === keepIdx);
    sel.clear(); Sound.fx("card"); draw();
  }
  /* 고른 손 타일을 한 묶음으로 */
  function groupSel() {
    const left = new Set(work ? handLeft() : myTiles());
    const ids = [...sel].filter(i => left.has(i));
    if (ids.length < 2) { toast({ big: null, small: "두 장 이상 골라야 묶을 수 있어요", tone: "dim" }); return; }
    rack = rack.map(g => g.filter(i => !ids.includes(i))).filter(g => g.length);
    const a = analyze(ids);
    rack.push(a ? a.order : ids.sort((x, y) => SORTS[sortBy](x) - SORTS[sortBy](y)));
    ids.forEach(i => sel.delete(i)); saveRack(); Sound.fx("card"); draw();
  }
  /* 칠판에 '짜는 중' 판 보내기 (0.3초 모아서) */
  function sendDraft(V) {
    const ch = changed(), b = ch ? JSON.stringify(work.sets.filter(x => x.length)) : "";
    const key = V.seq + ":" + b;
    if (key === draftKey) return;
    const first = !draftKey || !draftKey.startsWith(V.seq + ":");
    draftKey = key;
    if (first && !ch) return;
    clearTimeout(draftT);
    draftT = setTimeout(() => Net.push(P.mail(code, me), { at: Net.TS, t: "draft", seq: V.seq, board: b }).catch(() => {}), 300);
  }
  function toHand() {
    const base = baseSet();
    const mine = [...sel].filter(i => !base.has(i));
    if (!mine.length) { toast({ big: null, small: "바닥에 있던 타일은 손으로 못 가져와요", tone: "dim" }); return; }
    work.sets = work.sets.map(s => s.filter(i => !mine.includes(i))).filter(s => s.length);
    sel.clear(); Sound.fx("draw"); draw();
  }

  /* ---------- 그리기 ---------- */
  function draw() {
    if (!g("status")) return;
    const V = T();
    g("tbl").textContent = V ? `${hand.tid}번 테이블` : "";
    if (pub && pub.phase === "final") return drawFinal();
    if (!pub || pub.phase === "lobby" || !V) {
      g("status").className = "status wait";
      g("status").innerHTML = !pub || pub.phase === "lobby" ? "선생님이 게임을 시작하면 타일이 나와요." : "잠깐 기다려요. 테이블 판이 끝나면 다음 판에 들어가요.";
      ["opps", "desc", "lastl", "board", "hand", "hcount"].forEach(k => g(k).innerHTML = "");
      g("acts").innerHTML = `<button class="pill" data-rules="1">${ic("book")} 규칙 보기</button>`;
      g("sort").style.visibility = "hidden";
      return;
    }
    g("sort").style.visibility = "";
    if (V.rk !== lastRound) {
      lastRound = V.rk; lastN = 0; work = null; sel.clear(); Sound.fx("draw");
      const saved = ls.get("ryumi-rack", null);
      rackKey = code + "/" + V.rk; rack = saved && saved.k === rackKey ? saved.g : [];
    }
    { const hs = new Set(myTiles()); const nr = rack.map(x => x.filter(i => hs.has(i))).filter(x => x.length); if (JSON.stringify(nr) !== JSON.stringify(rack)) { rack = nr; saveRack(); } }
    if (V.seq !== draw.seq) { draw.seq = V.seq; pending = 0; autoSent = null; }

    /* 새 사건 알림 */
    let fx = null;
    for (const e of V.ev || []) if (e.n > lastN) {
      const t = evText(e, nm); if (t && lastN) toast(t);
      const f = fxOf(e); if (f && lastN) fx = f;
    }
    lastN = Math.max(lastN, ...(V.ev || []).map(e => e.n), 0);
    if (draw.star !== (pub.stars || {})[me]) { draw.star = (pub.stars || {})[me]; g("star").textContent = draw.star ? `⭐${draw.star}` : ""; }

    const mine = mineNow(V), opened = (V.op || []).includes(me);
    if (mine && (!work || work.seq !== V.seq)) { resetWork(V); if (!fx) fx = "turn"; }
    if (!mine) { work = null; keepHandSel(); }
    if (fx) Sound.fx(fx);

    /* 상태 띠 */
    const st = g("status");
    if (V.phase === "end") {
      st.className = "status " + (V.winner === me ? "win" : "end");
      st.innerHTML = V.winner === me ? "🏆 내가 1등!" : `${esc(nm(V.winner))} 1등! 다음 판을 기다려요.${V.sc && V.sc[me] != null ? ` <span class="muted">내 남은 점수 ${V.sc[me]}</span>` : ""}`;
    } else if (mine) { st.className = "status mine"; st.innerHTML = `내 차례! <b data-dl="${V.dl}"></b>`; }
    else { st.className = "status"; st.innerHTML = `${esc(nm(V.turn))} 차례 <b data-dl="${V.dl}"></b>`; }
    if (V.endAt && V.phase !== "end") st.innerHTML += ` <span class="rclock">⏳ <b class="clock" data-dl="${V.endAt}"></b></span>`;

    /* 다른 사람들 */
    const at = V.p.indexOf(me), order = (at < 0 ? V.p.slice() : V.p.map((_, k) => V.p[(at + k + 1) % V.p.length])).filter(p => p !== me);
    g("opps").innerHTML = order.map(p => `<div class="opp ${V.turn === p ? "now" : ""} ${seats[p] && seats[p].on ? "" : "gone"}"><span>${esc(nm(p))}</span><b>${V.n[p]}</b>${(V.op || []).includes(p) ? "" : `<i class="tag off">준비</i>`}${V.n[p] === 1 ? `<i class="tag warn">1장!</i>` : ""}</div>`).join("");
    g("lastl").textContent = lastLine(V.ev, nm);

    /* 바닥 */
    const sets = work ? work.sets : boardOf(V);
    const base = work ? baseSet() : new Set(), last = new Set(Object.values(V.last || {}).map(Number));
    const touchable = i => mine && (opened || !base.has(i));     // 처음 내려놓기 전엔 바닥 타일을 못 건드림
    const vd = mine ? verdict(V) : null;
    g("board").innerHTML = (sets.length ? sets.map((s, k) => {
      const a = analyze(s), fresh = s.some(i => !base.has(i));
      const okCls = !work ? "" : !s.length ? "empty" : a ? (fresh ? "ok" : "") : "bad";
      const plus = mine && sel.size && (opened || !s.some(i => base.has(i))) ? `<button class="sadd" data-to="${k}">＋</button>` : "";
      return `<div class="set ${okCls}">${s.map(i => tileHTML(i, { jv: a && a.jv[i], cls: [sel.has(i) ? "sel" : "", work && !base.has(i) ? "mine" : "", !work && last.has(i) ? "new" : "", work && !touchable(i) ? "lock" : ""].join(" "), attr: `data-b="${i}"` })).join("")}${plus}${!opened && work && fresh && a ? `<em>${a.value}</em>` : ""}</div>`;
    }).join("") : `<div class="bempty">바닥이 비었어요${opened ? "" : ` · 처음 내려놓기는 ${RULES.firstMeld}점 이상`}</div>`)
      + (mine && sel.size ? `<button class="snew" data-to="-1">＋ 새 세트</button>` : "");

    /* 단추·설명 */
    const btns = [];
    if (mine) {
      const ch = changed();
      if (sel.size && [...sel].some(i => !base.has(i) && placedSet().has(i))) btns.push(`<button class="pill sm" data-a="hand">↩ 손으로</button>`);
      if (ch) btns.push(`<button class="pill sm" data-a="reset">되돌리기</button>`);
      btns.push(`<button class="pill ${ch ? "sm" : ""}" data-a="draw" ${busy() ? "disabled" : ""}>${ch ? "되돌리고 " : ""}1장 뽑기</button>`);
      btns.push(`<button class="pill y" data-a="done" ${vd && vd.ok && !busy() ? "" : "disabled"}>완료</button>`);
    }
    const selHand = [...sel].filter(i => !(work && placedSet().has(i)));
    if (V.phase === "play" && selHand.length >= 2) btns.unshift(`<button class="pill sm" data-a="group">🔗 묶기</button>`);
    g("acts").innerHTML = btns.join("");
    let desc = "";
    if (V.phase === "end") desc = V.sc ? `남은 점수 · ${V.p.map(p => `${esc(nm(p))} ${V.sc[p]}`).join(" · ")}` : "";
    else if (mine) {
      const meld = vd ? vd.meld : 0;
      if (sel.size) desc = `<b class="y">${sel.size}장 골랐어요.</b> 세트 끝 [＋] 또는 [＋ 새 세트]를 누르세요.`;
      else if (!changed()) desc = opened ? "타일을 눌러 고르고 바닥에 놓아요. 낼 게 없으면 [1장 뽑기]." : `처음 내려놓기: 내 타일로 세트를 만들어 <b>${RULES.firstMeld}점 이상</b>`;
      else if (vd && vd.ok) desc = `<b class="ok">좋아요!</b> ${opened ? "" : `${meld}점 · `}[완료]를 누르세요.`;
      else desc = `<b class="bad">${esc(vd ? vd.err : "")}</b>`;
    } else if (V.phase === "play" && sel.size) desc = `<b class="y">${sel.size}장 골랐어요.</b> [🔗 묶기]로 묶어 두면 내 차례에 ▶ 한 번으로 내요.`;
    else if (V.phase === "play") desc = rack.length ? "묶음은 내 차례에 ▶를 눌러 바로 내요." : `기다리는 동안 타일을 골라 [🔗 묶기]로 세트를 미리 짜 두세요.${opened ? "" : ` (처음 ${RULES.firstMeld}점)`}`;
    g("desc").innerHTML = desc;

    /* 손 */
    const left = (work ? handLeft() : myTiles()).sort((a, b) => SORTS[sortBy](a) - SORTS[sortBy](b));
    g("hcount").innerHTML = `내 타일 <b>${left.length}</b>장`;
    g("sort").textContent = sortBy === "color" ? "색깔순 ⇄" : "자음순 ⇄";
    const leftSet = new Set(left), inG = new Set(rack.flat());
    const tileH = i => tileHTML(i, { cls: sel.has(i) ? "sel" : "", attr: `data-h="${i}"` });
    g("hand").innerHTML = rack.map((gr, k) => {
      const vis = gr.filter(i => leftSet.has(i)); if (!vis.length) return "";
      const a = analyze(vis);
      return `<div class="grp ${a ? "ok" : ""}">${(a ? a.order : vis).map(tileH).join("")}<span class="gbtn">${mine && a ? `<button data-gp="${k}" aria-label="바닥에 내기">▶</button>` : ""}<button data-gx="${k}" aria-label="묶음 풀기">✕</button></span>${a ? `<em>${a.value}</em>` : ""}</div>`;
    }).join("") + left.filter(i => !inG.has(i)).map(tileH).join("");
    if (mine && work) sendDraft(V);

    if (V.phase === "end" && V.winner === me && draw.won !== V.rk) {
      draw.won = V.rk;
      const w = document.createElement("div"); w.className = "winfx";
      w.innerHTML = `${confettiHTML(90, 0, V.p.length * 7)}<div class="wbox"><span>🏆</span><b>내가 1등!</b></div>`;
      document.body.appendChild(w);
      setTimeout(() => w.classList.add("out"), 4200); setTimeout(() => w.remove(), 5000);
      Sound.fx("win");
    }
    timers();
  }

  function drawFinal() {
    const S = pub.stars || {};
    const list = Object.keys(seats).map(u => [u, S[u] || 0]).sort((a, b) => b[1] - a[1]);
    const mineN = S[me] || 0, rank = 1 + list.filter(([, n]) => n > mineN).length;
    const top = list.filter(([, n]) => n > 0).slice(0, 3);
    g("tbl").textContent = "";
    g("status").className = "status final";
    g("status").innerHTML = `🏁 게임 끝! 나는 <em class="rk">${rank}등</em> ⭐${mineN}`;
    g("opps").innerHTML = top.map(([u, n], i) => `<div class="opp ${u === me ? "now" : ""}"><span>${["🥇", "🥈", "🥉"][i]} ${esc(nm(u))}</span><b>⭐${n}</b></div>`).join("");
    ["lastl", "board", "hand", "hcount", "acts"].forEach(k => g(k).innerHTML = "");
    g("desc").textContent = "칠판에서 최종 순위를 확인하세요!";
    if (rank <= 3 && mineN > 0 && draw.finalFx !== pub.round) {
      draw.finalFx = pub.round;
      const w = document.createElement("div"); w.className = "winfx";
      w.innerHTML = `${confettiHTML(70, 0, rank * 13)}<div class="wbox"><span>${["🥇", "🥈", "🥉"][rank - 1]}</span><b>최종 ${rank}등!</b></div>`;
      document.body.appendChild(w);
      setTimeout(() => w.classList.add("out"), 4200); setTimeout(() => w.remove(), 5000);
      Sound.fx("win");
    }
  }

  function timers() {
    const now = Net.now(), V = T();
    const stop = pub && (pub.paused || (V && V.paused));
    g("pause").classList.toggle("on", !!(stop && pub.phase === "play" && V && V.phase !== "end"));
    document.querySelectorAll("#app [data-dl]").forEach(el => {
      if (stop) return;
      const s = secLeft(+el.dataset.dl, now);
      if (el.classList.contains("clock")) { el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; return; }
      el.textContent = s;
      const st = el.closest(".status");
      if (st) st.classList.toggle("low", s > 0 && s <= 5);
    });
    /* 시간이 거의 다 됐는데 올바르게 짜 둔 상태면 그대로 냄 (뽑기로 넘어가지 않게) */
    if (V && mineNow(V) && !stop && work && V.dl - now < 1500 && autoSent !== V.seq && changed()) {
      const vd = verdict(V);
      if (vd && vd.ok) { autoSent = V.seq; commit(V, true); }
    }
  }
  function commit(V, auto) {
    send({ t: "commit", seq: V.seq, board: JSON.stringify(work.sets.filter(s => s.length)) });
    if (auto) toast({ big: "시간 끝 직전!", small: "짜 둔 대로 냈어요", tone: "good" });
    draw();
  }

  /* ---------- 누르기 ---------- */
  $app.addEventListener("click", e => {
    const V = T();
    if (e.target.closest("[data-rules]")) return openRules();
    if (e.target.closest("[data-close]")) { g("modal").className = "modal"; return; }
    if (e.target.closest("#sort")) { sortBy = sortBy === "color" ? "jamo" : "color"; ls.set("ryumi-sort", sortBy); return draw(); }
    const h = e.target.closest("[data-h]"), b = e.target.closest("[data-b]"), to = e.target.closest("[data-to]"), a = e.target.closest("[data-a]");
    const gx = e.target.closest("[data-gx]"), gp = e.target.closest("[data-gp]");
    if (gx) { rack.splice(+gx.dataset.gx, 1); saveRack(); return draw(); }
    if (a && a.dataset.a === "group") return groupSel();
    if (!V || V.phase !== "play") return;
    if (h) { const i = +h.dataset.h; sel.has(i) ? sel.delete(i) : sel.add(i); return draw(); }
    if (!mineNow(V) || !work) return;
    if (gp) {
      const left = new Set(handLeft());
      sel = new Set((rack[+gp.dataset.gp] || []).filter(i => left.has(i)));
      return moveSel(-1);
    }
    if (b) {
      const i = +b.dataset.b, opened = (V.op || []).includes(me);
      if (!opened && baseSet().has(i)) { toast({ big: null, small: `처음 내려놓기 전에는 바닥 타일을 못 움직여요`, tone: "dim" }); return; }
      sel.has(i) ? sel.delete(i) : sel.add(i); return draw();
    }
    if (to) return moveSel(+to.dataset.to);
    if (!a) return;
    const k = a.dataset.a;
    if (k === "hand") return toHand();
    if (k === "reset") { resetWork(V); return draw(); }
    if (k === "draw") { if (busy()) return; resetWork(V); send({ t: "draw", seq: V.seq }); return draw(); }
    if (k === "done") { const vd = verdict(V); if (vd && vd.ok && !busy()) commit(V, false); }
  });
}
