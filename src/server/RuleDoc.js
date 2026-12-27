/*
 * 학년도별 기재요령 원문(PRD 4.1). 글자는 브라우저가 PDF에서 뽑아 보내고, 여기서는 쪽마다 나누어 저장한다.
 * 쪽 번호는 인쇄된 번호가 아니라 PDF에서 몇 번째 쪽인지다.
 */
App.RuleDoc = (function () {
  const R = App.Repo;
  const CELL = 40000;
  const MAX_PAGES = 1500;
  /* 클로드에 보낼 쪽을 고르는 낱말과 점수. 규정 자체가 아니라 찾는 데만 쓴다. */
  const TOPICS = [
    ['세부능력및특기사항', 3], ['행동특성및종합의견', 3], ['자율활동', 2], ['자율자치활동', 3], ['최대글자', 4], ['글자수', 2], ['바이트', 3],
    ['입력할수없', 3], ['입력하지않', 3], ['기재할수없', 3], ['기재하지않', 3], ['입력불가', 3], ['기재불가', 3], ['금지', 2], ['유의사항', 1],
    ['자격증', 2], ['실무과목', 3], ['전문교과', 2], ['NCS', 2], ['공통과목', 1], ['공인어학', 3], ['기관명', 2], ['서술형', 1], ['날짜', 1], ['누가기록', 1]
  ];
  const TOTAL = 75000;
  const PART = 25000;

  const idOf = function (year) { return '기재요령:' + year; };
  /* 줄바꿈과 기호가 달라도 같은 글이면 같게 본다. */
  const squash = function (text) { return String(text).normalize('NFC').replace(/[^가-힣A-Za-z0-9]/g, ''); };

  function info(year) {
    const saved = R.readSettings()[idOf(year)];
    return saved ? JSON.parse(saved) : null;
  }

  /* { 쪽: 글 } */
  function pages(year) {
    const out = {};
    R.list('문서원문').filter(function (r) { return r['문서ID'] === idOf(year); })
      .sort(function (a, b) { return a['순번'] - b['순번']; })
      .forEach(function (r) { out[r['쪽']] = (out[r['쪽']] || '') + r['내용']; });
    return out;
  }

  function need(year) {
    if (!info(year)) throw new Error(year + '학년도 기재요령 파일을 먼저 등록해 주세요.');
    return pages(year);
  }

  /* 다른 문서나 다른 학년도 파일로 보이면 저장하지 않고 물어볼 말을 돌려준다. */
  function save(args) {
    const year = String(args.year);
    if (App.years().indexOf(year) < 0) throw new Error('등록되지 않은 학년도입니다.');
    const list = (Array.isArray(args.pages) ? args.pages : []).map(function (p) { return String(p).normalize('NFC').trim(); });
    if (!list.length || list.length > MAX_PAGES) throw new Error('1~' + MAX_PAGES + '쪽인 파일을 올려 주세요.');
    const all = squash(list.join(''));
    if (all.length < 1000) throw new Error('PDF에서 글자를 읽지 못했습니다. 글자를 마우스로 긁어 복사할 수 있는 PDF인지 확인해 주세요(종이를 스캔한 PDF는 읽을 수 없습니다).');
    if (all.indexOf('기재요령') < 0) throw new Error('「기재요령」이라는 말이 없는 파일입니다. 학교생활기록부 기재요령이 맞는지 확인해 주세요.');
    const ask = [];
    if (all.indexOf(year + '학년도') < 0) ask.push('이 파일에는 "' + year + '학년도"라는 말이 없습니다.');
    const cover = squash(list.slice(0, 3).join(''));
    if (/초등학교|중학교/.test(cover) && cover.indexOf('고등학교') < 0) ask.push('초등학교나 중학교용 기재요령으로 보입니다.');
    if (ask.length && !args.force) return { ask: ask };
    const rows = [];
    list.forEach(function (text, i) {
      for (let at = 0; at < text.length; at += CELL) {
        rows.push({ '문서ID': idOf(year), '순번': String(rows.length + 1), '쪽': String(i + 1), '내용': text.slice(at, at + CELL) });
      }
    });
    R.withLock(function () {
      R.remove('문서원문', R.list('문서원문').filter(function (r) { return r['문서ID'] === idOf(year); }));
      R.insert('문서원문', rows);
      const setting = {};
      setting[idOf(year)] = JSON.stringify({ name: String(args.name || '').slice(0, 200), pages: list.length, time: R.now() });
      R.saveSettings(setting, false);
    });
    return App.Rules.view(args);
  }

  /* 낱말이 있는 쪽과 앞뒤 글. page를 주면 그 쪽의 글 전체 */
  function find(args) {
    const all = need(String(args.year));
    if (args.page) return { page: Number(args.page), text: all[args.page] || '' };
    const word = String(args.word || '').replace(/\s/g, '');
    if (word.length < 2 || word.length > 40) throw new Error('찾을 말을 2~40자로 적어 주세요.');
    const rule = new RegExp(word.split('').map(function (c) { return c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('\\s*'), 'i');
    const hits = [];
    Object.keys(all).forEach(function (p) {
      const m = all[p].match(rule);
      if (m) hits.push({ page: Number(p), text: all[p].slice(Math.max(0, m.index - 80), m.index + m[0].length + 160).replace(/\s+/g, ' ') });
    });
    return { total: hits.length, hits: hits.slice(0, 30) };
  }

  /* "35-42, 50" → [35, …, 42, 50] */
  function parsePages(text) {
    const out = [];
    String(text || '').split(',').map(function (p) { return p.trim(); }).filter(Boolean).forEach(function (p) {
      const m = p.match(/^(\d+)(?:\s*[-~]\s*(\d+))?$/);
      const end = m && Number(m[2] || m[1]);
      if (!m || end < Number(m[1]) || end - m[1] > 200) throw new Error('쪽은 「35-42, 50」처럼 적어 주세요.');
      for (let n = Number(m[1]); n <= end; n++) out.push(String(n));
    });
    return out;
  }

  /* 규정이 있을 만한 쪽을 골라 한 번에 보낼 크기로 나눈다. 교사가 적은 쪽은 반드시 넣는다. */
  function parts(year, extra) {
    const all = need(year);
    const must = parsePages(extra).filter(function (p) { return all[p]; });
    const scored = Object.keys(all).map(function (p) {
      const text = squash(all[p]);
      const score = TOPICS.reduce(function (sum, t) { return sum + (text.indexOf(t[0]) >= 0 ? t[1] : 0); }, 0);
      return { page: p, score: must.indexOf(p) >= 0 ? 1000 : score };
    }).filter(function (x) { return x.score >= 5; }).sort(function (a, b) { return b.score - a.score || a.page - b.page; });
    let size = 0;
    const chosen = scored.filter(function (x) {
      if (x.score < 1000 && size + all[x.page].length > TOTAL) return false;
      size += all[x.page].length;
      return true;
    }).map(function (x) { return x.page; }).sort(function (a, b) { return a - b; });
    if (!chosen.length) throw new Error('규정이 있을 만한 쪽을 찾지 못했습니다. 「꼭 넣을 쪽」에 쪽 번호를 적어 주세요.');
    const out = [];
    let used = PART;
    chosen.forEach(function (p) {
      if (used + all[p].length > PART) { out.push([]); used = 0; }
      out[out.length - 1].push({ page: Number(p), text: all[p] });
      used += all[p].length;
    });
    return out;
  }

  return { info: info, pages: pages, save: save, find: find, parts: parts, squash: squash };
})();
