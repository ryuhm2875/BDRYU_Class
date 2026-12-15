/* ──────────────────────────────────────────────────────────────
   RYUMI · 타일 데이터
   루미큐브의 숫자 1~13 자리에 자음 14개(ㄱ~ㅎ, 사전 순서)를 넣었습니다.
   자음 14 × 4색 × 2벌 = 112장 + 조커 2장 = 114장.
   타일 번호(0~113)로 주고받습니다.
   ────────────────────────────────────────────────────────────── */

export const COLORS = ["red", "blue", "yel", "grn"];
export const COLOR_INFO = {
  red:  { name: "빨강", hex: "#E5322D" },
  blue: { name: "파랑", hex: "#1F6FD1" },
  yel:  { name: "노랑", hex: "#F2B705" },
  grn:  { name: "초록", hex: "#22A447" }
};

/* 자음 순서 = 점수 (ㄱ 1점 … ㅎ 14점) */
export const JAMO = ["ㄱ", "ㄴ", "ㄷ", "ㄹ", "ㅁ", "ㅂ", "ㅅ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
export const MAXV = JAMO.length;           // 14
export const JOKER_PENALTY = 30;           // 판이 끝났을 때 손에 남은 조커 벌점

/* TILES[i] = { i, c: 색, v: 1~14 } · 조커 = { i, joker: true } */
export const TILES = [];
for (let set = 0; set < 2; set++)
  for (const c of COLORS)
    for (let v = 1; v <= MAXV; v++) TILES.push({ i: TILES.length, c, v });
TILES.push({ i: TILES.length, joker: true }, { i: TILES.length + 1, joker: true });

export const isJoker = i => !!(TILES[i] && TILES[i].joker);
export const jamo = v => JAMO[v - 1];
/* 손에 남았을 때 벌점 */
export const penalty = i => isJoker(i) ? JOKER_PENALTY : TILES[i].v;
