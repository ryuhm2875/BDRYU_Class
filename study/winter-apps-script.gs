/* ══════════════════════════════════════════════════════════════
   겨울방학 국어 20일 — 구글 시트 연결 코드 (Apps Script)

   쓰는 법
   1) 새 구글 시트를 만들고 [확장 프로그램] → [Apps Script]를 엽니다.
   2) 원래 있던 코드를 다 지우고 이 파일 내용을 통째로 붙여 넣습니다.
   3) 위쪽 함수 목록에서 '처음설정'을 고르고 [실행]을 누릅니다.
      → 시트에 '명단', '기록' 탭이 생깁니다.
      → '명단' 탭: A 학번, B 이름, C 과정(기초/심화). C가 비어 있으면 기초반입니다.
   4) [프로젝트 설정(톱니바퀴)] → [스크립트 속성]에
      속성 이름 TEACHER_PW, 값에 교사용 현황판 비밀번호를 넣습니다.
   5) [배포] → [새 배포] → 유형 '웹 앱'
      · 다음 사용자 인증 정보로 실행: 나
      · 액세스 권한이 있는 사용자: 모든 사용자
      → 나온 웹 앱 주소(…/exec)를 winter-data.js 맨 위
        WINTER_SCRIPT_URL='' 따옴표 안에 넣습니다.

   코드를 고친 뒤에는 [배포] → [배포 관리] → 연필 → 버전 '새 버전'으로
   다시 배포해야 반영됩니다. (주소는 그대로 유지됩니다)
   ══════════════════════════════════════════════════════════════ */

const 명단탭 = '명단';
const 기록탭 = '기록';
const 기록머리 = ['보낸 시각', '학번', '이름', '일차', '날짜', '맞힌 수', '문항 수', '걸린 시간(초)', '틀린 문제', '답안'];
const 시간대 = 'Asia/Seoul';

/* ───── 처음 한 번만 실행 ───── */
function 처음설정() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let r = ss.getSheetByName(명단탭) || ss.insertSheet(명단탭);
  if (r.getLastRow() === 0) {
    r.getRange('A:C').setNumberFormat('@');          // 학번·이름·과정을 글자로 저장
    r.getRange(1, 1, 1, 3).setValues([['학번', '이름', '과정']]).setFontWeight('bold');
    r.getRange(2, 1, 1, 3).setValues([['1101', '홍길동', '기초']]);   // 예시 줄 — 지우고 실제 명단을 넣으세요
    r.setFrozenRows(1);
  }
  let g = ss.getSheetByName(기록탭) || ss.insertSheet(기록탭);
  if (g.getLastRow() === 0) {
    g.getRange('B:B').setNumberFormat('@');          // 학번
    g.getRange('E:E').setNumberFormat('@');          // 날짜
    g.getRange(1, 1, 1, 기록머리.length).setValues([기록머리]).setFontWeight('bold');
    g.setFrozenRows(1);
  }
}

/* ───── 도우미 ───── */
function 오늘() { return Utilities.formatDate(new Date(), 시간대, 'yyyy-MM-dd'); }
function 다듬기(v) { return String(v == null ? '' : v).replace(/\s+/g, ''); }
function 날짜글(v) { return v instanceof Date ? Utilities.formatDate(v, 시간대, 'yyyy-MM-dd') : String(v || ''); }
function 응답(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function 시트(이름) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(이름); }

function 명단읽기() {
  const sh = 시트(명단탭);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues()
    .map(function (r) { return { sid: 다듬기(r[0]), name: 다듬기(r[1]), level: 다듬기(r[2]).indexOf('심화') >= 0 ? '심화' : '기초' }; })
    .filter(function (s) { return s.sid && s.name; });
}
function 명단찾기(sid, name) {
  return 명단읽기().filter(function (s) { return s.sid === sid && s.name === name; })[0] || null;
}
function 명단에있나(sid, name) { return !!명단찾기(sid, name); }
function 기록읽기() {
  const sh = 시트(기록탭);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 기록머리.length).getValues().map(function (r) {
    let wrong = [];
    try { wrong = JSON.parse(r[8] || '[]'); } catch (e) {}
    return {
      sid: 다듬기(r[1]), name: String(r[2]), day: Number(r[3]), date: 날짜글(r[4]),
      correct: Number(r[5]), total: Number(r[6]), seconds: Number(r[7]), wrong: wrong
    };
  }).filter(function (x) { return x.sid && x.day; });
}

/* ───── 읽기: 학생 로그인, 교사 현황판 ───── */
function doGet(e) {
  const p = e.parameter || {};
  try {
    if (p.action === 'login') {
      const sid = 다듬기(p.sid), name = 다듬기(p.name);
      const me = 명단찾기(sid, name);
      if (!me) return 응답({ ok: false, error: 'not_in_roster' });
      const t = 오늘();
      const recs = 기록읽기().filter(function (r) { return r.sid === sid; });
      return 응답({ ok: true, today: t, level: me.level, records: recs, doneToday: recs.some(function (r) { return r.date === t; }) });
    }
    if (p.action === 'dashboard') {
      const pw = PropertiesService.getScriptProperties().getProperty('TEACHER_PW');
      if (!pw) return 응답({ ok: false, error: 'TEACHER_PW 스크립트 속성이 비어 있어요' });
      if (String(p.pw || '') !== pw) return 응답({ ok: false, error: 'bad_pw' });
      return 응답({ ok: true, today: 오늘(), students: 명단읽기(), records: 기록읽기() });
    }
    return 응답({ ok: false, error: 'unknown_action' });
  } catch (err) {
    return 응답({ ok: false, error: String(err) });
  }
}

/* ───── 쓰기: 하루 학습 결과 저장 ───── */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const p = JSON.parse(e.postData.contents);
    if (p.action !== 'save') return 응답({ ok: false, error: 'unknown_action' });
    const sid = 다듬기(p.sid), name = 다듬기(p.name), day = Number(p.day);
    if (!명단에있나(sid, name)) return 응답({ ok: false, error: 'not_in_roster' });
    if (!(day >= 1 && day <= 20)) return 응답({ ok: false, error: 'bad_day' });

    const t = 오늘();
    const mine = 기록읽기().filter(function (r) { return r.sid === sid; });
    if (mine.some(function (r) { return r.day === day; })) return 응답({ ok: true, duplicate: true });
    if (mine.some(function (r) { return r.date === t; })) return 응답({ ok: false, error: 'already_today' });
    const next = mine.length ? Math.max.apply(null, mine.map(function (r) { return r.day; })) + 1 : 1;
    if (day !== next) return 응답({ ok: false, error: 'out_of_order' });

    시트(기록탭).appendRow([
      new Date(), sid, name, day, t,
      Number(p.correct) || 0, Number(p.total) || 0, Number(p.seconds) || 0,
      JSON.stringify(p.wrong || []), JSON.stringify(p.answers || [])
    ]);
    return 응답({ ok: true });
  } catch (err) {
    return 응답({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}
