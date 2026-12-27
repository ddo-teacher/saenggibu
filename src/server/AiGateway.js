/*
 * 클로드와 주고받는 유일한 곳(AI_RULES 8장).
 * 근거 모으기 → 민감한 내용 거르기 → 이름 가리기 → 꾸러미 만들기 → 결과 검사 → 저장
 */
App.AiGateway = (function () {
  const R = App.Repo;
  const MAX_STUDENTS = 10;
  const KINDS = ['draft', 'revise', 'factcheck'];
  const CANDIDATE_COUNT = 8;
  /* 행특의 부정적 기록을 다루는 방식. 첫 번째가 기본값이다. */
  const HANDLING = ['순화', '제외', '사실 중심'];

  function requireRules(key) {
    const rules = App.Rules.forArea(key.year, key.area);
    if (!rules) throw new Error(key.year + '학년도 ' + key.area + '의 기재규정이 모두 승인되지 않았습니다. 「기재규정」 메뉴에서 확인해 주세요.');
    return rules;
  }

  /* ---------- 요청 만들기 ---------- */

  /* 이름 가리기. decisions: { "근거ID|낱말": 'keep' | 'mask' } */
  function masker(mask, decisions) {
    return function (ref, text, own) {
      const m = mask.text(text, own || '', function (word) { return decisions[ref + '|' + word]; });
      return { ref: ref, original: text, text: m.text, suspects: m.suspects };
    };
  }

  const ASKS = {
    sentence: function (n) { return n + '번째 문장만 같은 근거로 다르게 다시 쓸 것. 나머지 문장은 그대로 둘 것.'; },
    all: function () { return '같은 근거로 전개 순서와 표현을 바꾸어 전체를 다르게 다시 쓸 것.'; }
  };

  function asksOf(list, count) {
    return list.map(function (x) {
      if (x.type === 'all') return ASKS.all();
      if (x.type !== 'sentence' || !(x.sentence >= 1 && x.sentence <= count)) throw new Error('다시 쓸 문장을 찾지 못했습니다.');
      return ASKS.sentence(Number(x.sentence));
    });
  }

  /*
   * 보낼 내용을 준비한다. 시트에는 아무것도 쓰지 않는다.
   * asks: { 학생ID: [{ type: 'sentence' | 'all', sentence: 번호 }] } 교사가 고른 다시 쓰기
   * activities: 자율활동에서 이번 글에 넣을 활동ID. 없으면 앞 문안에서 고른 것이나 범위 안의 전부
   * handling: { 관찰ID: '순화' | '제외' | '사실 중심' } 행특의 부정적 기록마다 교사가 고른 방식
   */
  function prepare(args) {
    const key = App.Work.keyOf(args);
    const kind = KINDS.indexOf(args.kind) >= 0 ? args.kind : 'draft';
    const rules = requireRules(key);
    const target = Number(args.targetChars) || rules.maxChars;
    if (target < 50 || target > rules.maxChars || target % 1) {
      throw new Error('목표 글자 수는 50~' + rules.maxChars + '자로 정해 주세요.');
    }
    const ids = args.studentIds || [];
    const known = App.Work.studentsOf(key);
    const c = App.Work.context(key);
    const mask = c.mask;
    const masked = masker(mask, args.decisions || {});
    const asks = args.asks || {};
    const levels = key.subjectId ? App.Materials.levels(key.subjectId) : {};
    const isSensitive = c.sensitive;
    const behavior = key.area === '행특';
    const chosen = args.handling || {};
    const activity = key.area === '자율활동';
    const dates = {};
    if (activity) {
      const format = App.Activities.format();
      App.Activities.list(key.year).forEach(function (a) { dates['D:' + a.id] = App.Activities.write(a.date, format); });
    }
    const real = ids.some(function (id) { return id.indexOf('TEST') !== 0; });
    if (real && rules.testOnly) throw new Error('기재규정을 승인하기 전에는 실제 학생의 요청을 만들 수 없습니다.');
    if (real && !mask.hasSchool) throw new Error('「설정」에 학교명을 먼저 적어 주세요. 학교명을 가리는 데 필요합니다.');

    const students = ids.map(function (id) {
      const s = known.find(function (k) { return k.id === id; });
      if (!s) throw new Error('명단에 없는 학생이 있습니다. 화면을 새로 고쳐 주세요.');
      const limit = c.limitOf(id);
      const saved = c.latest[id];
      const past = saved ? saved.handling : {};
      const sent = [];
      const dropped = [];
      const negatives = [];
      const scenes = [];
      const cautions = [];
      const only = Array.isArray(args.activities) ? args.activities : kind !== 'draft' && saved ? saved.activities : null;
      let observed = false;
      let onlyTraits = true;
      (c.evidence[id] || []).forEach(function (o) {
        if (o.act && only && only.indexOf(o.act) < 0) return;
        const word = o.source === '활동' ? '' : isSensitive(o.text, o.topic);
        if (word) { dropped.push({ text: o.text, word: word }); return; }
        const item = { tone: o.tone };
        if (o.act) Object.assign(item, { kind: o.source, activity: o.act }, o.source === '활동' ? { date: '[[D:' + o.act + ']]' } : {});
        if (o.source === '기록지') {
          const same = isSensitive(o.text);
          if (same) cautions.push({ text: o.text, word: same });
        }
        if (behavior && o.tone === '부정') {
          /* 점검은 이미 쓴 문안을 보는 것이므로 저장된 방식만 쓴다. */
          const choice = (kind !== 'factcheck' && chosen[o.id]) || past[o.id];
          if (choice && HANDLING.indexOf(choice) < 0) throw new Error('부정적 기록의 처리 방식을 확인해 주세요.');
          item.handling = choice || HANDLING[0];
          negatives.push({ ref: o.id, text: o.text, date: o.date, handling: item.handling, was: past[o.id] || HANDLING[0], decided: !!choice });
          if (item.handling === '제외' && kind !== 'factcheck') return;
        } else if (App.Observations.isTrait(o)) scenes.push(o.text);
        else onlyTraits = false;
        observed = observed || o.observed;
        sent.push(Object.assign(masked(o.id, o.text, id), item));
      });
      const out = {
        id: id, name: s.name, all: App.Work.versionOf(c.evidence[id]), evidence: sent, dropped: dropped, negatives: negatives, cautions: cautions, activities: only,
        scenes: behavior && kind === 'draft' && onlyTraits ? scenes : [], current: [], problems: [], avoid: [],
        level: levels[id] || '', maxChars: limit.maxChars, maxBytes: limit.maxBytes, target: Math.min(target, limit.maxChars), skip: ''
      };
      if (!observed) out.skip = negatives.some(function (n) { return n.handling === '제외'; }) && kind !== 'factcheck' ? '제외한 기록을 빼면 보낼 관찰 기록이 없습니다.' : '보낼 관찰 기록이 없습니다.';
      else if (limit.maxChars < 50 && kind !== 'factcheck') out.skip = '다른 학기 문안을 빼면 남은 글자가 ' + limit.maxChars + '자뿐입니다.';
      if (kind === 'draft') return out;
      if (!saved) { out.skip = '고칠 문안이 없습니다.'; return out; }
      const d = App.Work.inspect(c, saved);
      const secret = d.sentences.find(function (x) { return isSensitive(x.text, c.topics[id]); });
      if (secret) out.skip = '문안에 민감한 내용이 있어 보낼 수 없습니다: ' + isSensitive(secret.text, c.topics[id]);
      out.doc = { id: d.docId, version: d.version };
      out.current = d.sentences.map(function (x, i) {
        return Object.assign(masked(d.docId + '-' + d.version + '-' + i, x.text, id), { evidence: x.evidence });
      });
      if (activity) out.current.forEach(function (x) { x.text = toMarks(x, c.evidence[id] || [], dates); });
      if (kind === 'factcheck') return out;
      const changed = handlingAsks(negatives, d.sentences);
      if (asks[id]) out.problems = asksOf(asks[id], d.sentences.length).concat(changed);
      else {
        /* 목표 글자 수를 바꿨을 수 있으므로 분량은 다시 계산한다. */
        const size = Check.length(d.text, { targetChars: out.target, maxChars: limit.maxChars, maxBytes: limit.maxBytes });
        out.problems = d.problems.filter(function (x) { return x.indexOf('번째 문장') > 0; });
        if (size.state === 'over' || (size.state === 'short' && !d.missing.length)) out.problems.push(size.guide);
        out.problems = out.problems.concat(changed);
        if (!out.problems.length) out.skip = out.skip || '고칠 점이 없습니다.';
      }
      return out;
    });
    if (kind !== 'factcheck') students.forEach(function (s) { s.avoid = avoidOf(c, s.id); });
    const words = students.map(function (s) { return s.evidence.map(function (e) { return e.text; }).join(' '); }).join(' ');
    const check = kind === 'factcheck';
    const picked = check ? { card: '', examples: [] } : App.Style.forWriting(key.area, key.subjectId, words, real, args.exampleIds);
    const style = {
      card: picked.card ? masked('card', picked.card) : null,
      examples: picked.examples.map(function (e) { return masked(e.id, e.text); }),
      materials: check ? [] : c.materials.map(function (m) { return Object.assign(masked(m.id, m.text), { type: m.type, code: m.code }); })
    };
    return { key: key, kind: kind, rules: rules, mask: mask, students: students, style: style, dates: dates };
  }

  /* 문안에 들어간 날짜를 자리표시로 되돌린다. 날짜가 같은 활동이 있으면 그 문장의 근거인 활동을 먼저 쓴다. */
  function toMarks(sentence, evidence, dates) {
    const mine = evidence.filter(function (e) { return e.source === '활동'; });
    const used = function (e) { return sentence.evidence.some(function (id) { return id === e.id || id === e.id + 'S'; }) ? 0 : 1; };
    return mine.sort(function (a, b) { return used(a) - used(b); }).reduce(function (text, e) {
      const mark = 'D:' + e.act;
      /* 「11월 2일」 안의 「1월 2일」은 다른 날짜다. */
      return dates[mark] ? text.replace(new RegExp('(?<!\\d)' + dates[mark].replace(/[.()]/g, '\\$&'), 'g'), '[[' + mark + ']]') : text;
    }, sentence.text);
  }

  /* 처리 방식을 바꾼 부정적 기록 때문에 고칠 점 */
  function handlingAsks(negatives, sentences) {
    const out = [];
    negatives.filter(function (n) { return n.handling !== n.was; }).forEach(function (n) {
      let used = false;
      sentences.forEach(function (x, i) {
        if (x.evidence.indexOf(n.ref) < 0) return;
        used = true;
        out.push((i + 1) + '번째 문장 - ' + (n.handling === '제외' ? '이번 글에서 빼기로 한 내용이므로 뺄 것' : '연결된 부정적 근거를 "' + n.handling + '" 방식으로 다시 쓸 것'));
      });
      if (!used && n.handling !== '제외') out.push('아직 쓰지 않은 부정적 근거를 handling의 방식대로 반영할 것');
    });
    return out.filter(function (x, i) { return out.indexOf(x) === i; });
  }

  /* 다른 학생 두 명 이상이 이미 쓴 표현. 이름일 수 있는 낱말이 든 것은 보내지 않는다. */
  function avoidOf(c, id) {
    const lists = Object.keys(c.latest).filter(function (o) { return o !== id; })
      .map(function (o) { return c.latest[o].sentences.map(function (s) { return s.text; }); });
    return Check.repeated(lists, c.common).filter(function (x) {
      const m = c.mask.text(x, '', function () { return ''; });
      return m.text === x && !m.suspects.length;
    });
  }

  function preview(args) {
    const p = prepare(args);
    return { students: p.students, style: p.style };
  }

  function nextPackageId() {
    const day = R.now().slice(0, 10).replace(/-/g, '');
    let max = 0;
    R.list('꾸러미', true).forEach(function (r) {
      const m = r['꾸러미ID'].match(/^P-\d{8}-(\d+)$/);
      if (m && r['꾸러미ID'].indexOf('P-' + day) === 0) max = Math.max(max, Number(m[1]));
    });
    return 'P-' + day + '-' + ('000' + (max + 1)).slice(-4);
  }

  function requireChosen(where, items) {
    items.forEach(function (e) {
      const open = e.suspects.find(function (x) { return !x.choice; });
      if (open) throw new Error(where + '의 "' + open.word + '"이 이름인지 먼저 골라 주세요.');
    });
  }

  /* 등록한 예시로 문체 카드를 만드는 요청 */
  function createStyle(args) {
    const key = App.Style.keyOf(args);
    const decisions = args.decisions || {};
    return R.withLock(function () {
      const mask = App.Mask.prepare();
      const items = App.Style.view(args).examples.map(function (e) {
        const m = mask.text(e.text, '', function (word) { return decisions[e.id + '|' + word]; });
        return { ref: e.id, original: e.text, text: m.text, suspects: m.suspects };
      });
      if (!items.length) throw new Error('문체 예시를 먼저 등록해 주세요.');
      /* 저장한 뒤 등록된 학생의 이름과 같은 낱말이 있으면 화면에서 다시 묻는다. */
      if (items.some(function (e) { return e.suspects.some(function (x) { return !x.choice; }); })) return { ask: items };
      const pack = {
        packageId: nextPackageId(), kind: 'style', area: key.area, instructions: App.Prompts.style,
        examples: items.map(function (e) { return e.text; })
      };
      if (mask.findName(pack.examples)) throw new Error('이름이나 학교명이 남아 있어 요청을 만들지 않았습니다.');
      R.insert('꾸러미', [{
        '꾸러미ID': pack.packageId, '종류': 'style', '상태': '대기', '근거버전': Check.hash(pack.examples.join('|')),
        '학생코드연결JSON': JSON.stringify({ area: key.area, subjectId: key.subjectId, year: String(args.year), students: {} })
      }]);
      return { packageId: pack.packageId, count: items.length, text: chatText(pack) };
    });
  }

  /* 등록한 기재요령에서 규정이 있을 만한 쪽을 골라 정리를 부탁한다. 공개 문서지만 등록된 이름과 같은 글자는 가린다. */
  function createRules(args) {
    const year = String(args.year);
    return R.withLock(function () {
      const mask = App.Mask.prepare();
      const made = App.RuleDoc.parts(year, args.pages).map(function (part) {
        const pack = {
          packageId: nextPackageId(), kind: 'rules', area: '기재규정', instructions: App.Prompts.rules,
          pages: part.map(function (p) { return { page: p.page, text: hideNames(mask, p.text) }; })
        };
        if (mask.findName(pack.pages)) throw new Error('이름이나 학교명이 남아 있어 요청을 만들지 않았습니다.');
        const pages = part.map(function (p) { return p.page; });
        R.insert('꾸러미', [{
          '꾸러미ID': pack.packageId, '종류': 'rules', '상태': '대기', '근거버전': '',
          '학생코드연결JSON': JSON.stringify({ area: '기재규정', year: year, pages: pages, students: {} })
        }]);
        return { packageId: pack.packageId, pages: pages, text: chatText(pack) };
      });
      return { made: made };
    });
  }

  function hideNames(mask, text) {
    return mask.text(text, '', function () { return 'mask'; }).text;
  }

  function importRules(row, link, answer) {
    if (row['상태'] === '완료') throw new Error('이미 가져온 결과입니다. 다시 하려면 새 요청을 만들어 주세요.');
    const all = App.RuleDoc.pages(link.year);
    const mask = App.Mask.prepare();
    const known = {};
    /* 가려서 보낸 글과 원래 글 가운데 어느 쪽을 인용해도 찾을 수 있게 한다. */
    link.pages.forEach(function (p) { if (all[p]) known[p] = all[p] + '\n' + hideNames(mask, all[p]); });
    const n = App.Rules.addFound(link.year, answer.results, known);
    R.update('꾸러미', [{ i: row._i, values: { '상태': '완료', '가져온일시': R.now() } }]);
    return { packageId: row['꾸러미ID'], saved: n.saved, report: n.report };
  }

  /*
   * 과목 단위 요청. 평가계획서 정리(materials)와 기록이 없는 학생용 후보(candidates).
   * 이름인지 물어볼 낱말이 있으면 요청 대신 ask를 돌려준다.
   */
  function createSubject(args) {
    const activity = args.area === '자율활동';
    const key = App.Work.keyOf(Object.assign({}, args, activity ? {} : { area: '세특' }));
    const owner = activity ? App.Materials.activityKey(key.year) : key.subjectId;
    const isPlan = args.kind === 'materials' && !activity;
    if (!isPlan && args.kind !== 'candidates') throw new Error('요청 종류를 확인해 주세요.');
    return R.withLock(function () {
      const mask = App.Mask.prepare();
      const masked = masker(mask, args.decisions || {});
      const list = activity ? App.Activities.list(key.year).filter(function (a) { return key.range === '1년' || a.semester === key.range; }) : [];
      const test = activity ? list.every(function (a) { return a.id.indexOf('TEST') === 0; }) : key.subjectId.indexOf('TEST') === 0;
      if (!mask.hasSchool && !test) throw new Error('「설정」에 학교명을 먼저 적어 주세요. 학교명을 가리는 데 필요합니다.');
      let items;
      if (isPlan) {
        const text = String(args.text || '').normalize('NFC').replace(/\r/g, '').trim();
        if (!text) throw new Error('평가계획서나 성취기준을 붙여넣어 주세요.');
        if (text.length > 30000) throw new Error('한 번에 30,000자까지 넣을 수 있습니다. 나누어 넣어 주세요.');
        items = [masked('plan', text)];
      } else if (activity) {
        items = list.map(function (a) { return Object.assign(masked(a.id, a.topic + (a.goal ? ' / 학습목표: ' + a.goal : '')), { type: '활동' }); });
        if (!items.length) throw new Error('이 범위에 등록한 활동이 없습니다.');
      } else {
        items = App.Materials.confirmed(key.subjectId).map(function (m) { return Object.assign(masked(m.id, m.text), { type: m.type }); });
        if (!items.some(function (m) { return m.type !== '성취기준'; })) throw new Error('확인한 평가과제나 활동이 있어야 후보를 만들 수 있습니다.');
      }
      if (!args.confirmed || items.some(function (e) { return e.suspects.some(function (x) { return !x.choice; }); })) return { ask: items };
      const pack = { packageId: nextPackageId(), kind: args.kind, area: key.area };
      if (isPlan) Object.assign(pack, { instructions: App.Prompts.materials, text: items[0].text });
      else {
        Object.assign(pack, {
          instructions: App.Prompts.candidates.replace('{{개수}}', CANDIDATE_COUNT),
          materials: items.map(function (m, i) { return { id: 'M' + (i + 1), type: m.type, text: m.text }; })
        });
      }
      if (mask.findName(isPlan ? pack.text : pack.materials)) throw new Error('이름이나 학교명이 남아 있어 요청을 만들지 않았습니다.');
      R.insert('꾸러미', [{
        '꾸러미ID': pack.packageId, '종류': pack.kind, '상태': '대기', '근거버전': Check.hash(JSON.stringify(pack.text || pack.materials)),
        '학생코드연결JSON': JSON.stringify({ area: key.area, subjectId: owner, year: key.year, semester: key.semester, students: {} })
      }]);
      return { packageId: pack.packageId, text: chatText(pack) };
    });
  }

  /*
   * 종이 기록지 옮겨 적기 요청. 이미지는 브라우저에만 있고 서버는 코드와 학생의 연결만 저장한다.
   * 이미지에는 codes의 코드를 적어 내려받는다.
   */
  function createTranscribe(args) {
    const key = App.Work.keyOf(Object.assign({}, args, { area: '자율활동', range: '1년' }));
    const ids = args.studentIds || [];
    if (!ids.length || ids.length > MAX_STUDENTS) throw new Error('한 꾸러미에는 1~' + MAX_STUDENTS + '명을 넣을 수 있습니다.');
    const rules = requireRules(key);
    if (rules.testOnly && ids.some(function (id) { return id.indexOf('TEST') !== 0; })) {
      throw new Error('기재규정을 승인하기 전에는 실제 학생의 요청을 만들 수 없습니다.');
    }
    return R.withLock(function () {
      const activity = App.Activities.find(key.year, args.activityId);
      const rows = App.Activities.rowsFor(activity.id);
      const packageId = nextPackageId();
      const link = { area: key.area, subjectId: '', year: key.year, semester: key.semester, range: key.range, activityId: activity.id, students: {} };
      const codes = {};
      const students = ids.map(function (id, i) {
        if (!rows[id] || ids.indexOf(id) !== i) throw new Error('참여하지 않은 학생이 있습니다. 화면을 새로 고쳐 주세요.');
        const code = 'S' + ('0' + (i + 1)).slice(-2);
        link.students[code] = { id: id };
        codes[id] = code;
        return { code: code, image: packageId + '-' + code + '.jpg' };
      });
      const pack = { packageId: packageId, kind: 'transcribe', area: key.area, instructions: App.Prompts.transcribe, students: students };
      R.insert('꾸러미', [{
        '꾸러미ID': packageId, '종류': 'transcribe', '상태': '대기', '근거버전': '', '학생코드연결JSON': JSON.stringify(link)
      }]);
      return { packageId: packageId, codes: codes, file: JSON.stringify(pack, null, 1), text: chatText(pack) };
    });
  }

  /* 꾸러미 하나를 만든다. 이름이 남았거나 고르지 않은 낱말이 있으면 내용을 돌려주지 않는다. */
  function create(args) {
    const ids = args.studentIds || [];
    if (!ids.length) throw new Error('학생을 골라 주세요.');
    if (ids.length > MAX_STUDENTS) throw new Error('한 꾸러미에는 ' + MAX_STUDENTS + '명까지 넣을 수 있습니다.');
    return R.withLock(function () {
      const p = prepare(args);
      requireChosen('함께 보낼 자료', p.style.examples.concat(p.style.card || [], p.style.materials));
      p.students.forEach(function (s) {
        if (s.skip) throw new Error(s.name + ': ' + s.skip);
        requireChosen(s.name + ' 학생 기록', s.evidence.concat(s.current));
        if (p.kind !== 'factcheck' && s.negatives.some(function (n) { return !n.decided; })) {
          throw new Error(s.name + ': 부정적 기록을 어떻게 쓸지 먼저 확인해 주세요.');
        }
        if (s.cautions.length && !args.cautionOk) throw new Error(s.name + ': 기록지의 "' + s.cautions[0].word + '"이 학생 본인의 일이 아닌지 먼저 확인해 주세요.');
      });

      const packageId = nextPackageId();
      const link = {
        area: p.key.area, subjectId: p.key.subjectId, year: p.key.year, range: p.key.range,
        semester: p.key.semester, students: {}
      };
      if (p.key.area === '자율활동') Object.assign(link, { dates: p.dates });
      let n = 0;
      const students = p.students.map(function (s, i) {
        const code = 'S' + ('0' + (i + 1)).slice(-2);
        const alias = {};
        const saved = { activities: s.activities, id: s.id, target: s.target, all: s.all, evidence: {}, handling: {} };
        s.negatives.forEach(function (x) { saved.handling[x.ref] = x.handling; });
        if (s.doc) saved.doc = s.doc;
        const evidence = s.evidence.map(function (e) {
          n += 1;
          alias[e.ref] = 'O' + n;
          saved.evidence['O' + n] = e.ref;
          return Object.assign({ id: 'O' + n, text: e.text, tone: e.tone }, e.handling ? { handling: e.handling } : {},
            e.kind ? { kind: e.kind, activity: e.activity } : {}, e.date ? { date: e.date } : {});
        });
        link.students[code] = saved;
        const out = {
          code: code, targetChars: s.target, maxChars: s.maxChars, maxBytes: s.maxBytes, level: s.level,
          evidence: evidence, avoid: s.avoid
        };
        if (p.kind !== 'draft') {
          out.current = s.current.map(function (c) {
            return { text: c.text, evidence: c.evidence.map(function (id) { return alias[id]; }).filter(Boolean) };
          });
          if (p.kind === 'revise') out.problems = s.problems;
        }
        return out;
      });
      const parts = [App.Prompts.common, '[' + p.key.area + ']\n' + App.Prompts[p.key.area]];
      if (p.kind === 'revise') parts.push('[고치기]\n' + App.Prompts.revise);
      const pack = {
        packageId: packageId, kind: p.kind, area: p.key.area,
        instructions: p.kind === 'factcheck' ? App.Prompts.factcheck : parts.join('\n\n'), rules: p.rules.rules,
        style: { card: p.style.card ? p.style.card.text : '', examples: p.style.examples.map(function (e) { return e.text; }) },
        materials: p.key.subject ? [{ type: '과목', text: p.mask.text(p.key.subject.name, '', function () { return 'keep'; }).text }].concat(p.style.materials.map(function (m) {
          return { type: m.type, code: m.code, text: m.text };
        })) : [],
        dates: p.dates, students: students
      };
      if (p.mask.findName([pack.materials, pack.style, students])) throw new Error('이름이나 학교명이 남아 있어 요청을 만들지 않았습니다.');
      R.insert('꾸러미', [{
        '꾸러미ID': packageId, '종류': p.kind, '학생코드연결JSON': JSON.stringify(link),
        '근거버전': Check.hash(JSON.stringify(link.students)), '상태': '대기'
      }]);
      return { packageId: packageId, count: students.length, file: JSON.stringify(pack, null, 1), text: chatText(pack) };
    });
  }

  function chatText(pack) {
    const data = Object.assign({}, pack);
    delete data.instructions;
    return pack.instructions + '\n\n[자료]\n' + JSON.stringify(data, null, 1) +
      '\n\n설명 없이 JSON 코드 블록 하나로만 답할 것.';
  }

  /* ---------- 결과 가져오기 ---------- */

  function importResult(args) {
    const answer = Check.extract(args.text);
    const packageId = String(answer.packageId);
    if (!Array.isArray(answer.results)) throw new Error('결과에 results가 없습니다. 클로드의 답 전체를 붙여넣어 주세요.');
    return R.withLock(function () {
      const row = R.list('꾸러미').find(function (r) { return r['꾸러미ID'] === packageId; });
      if (!row) throw new Error('이 앱에서 만든 꾸러미가 아닙니다: ' + packageId);
      const link = JSON.parse(row['학생코드연결JSON']);
      if (row['종류'] === 'style') {
        const card = answer.results[0] && answer.results[0].card;
        if (answer.results.length !== 1 || typeof card !== 'string' || !card.trim()) throw new Error('결과에 문체 카드가 없습니다. 클로드의 답 전체를 붙여넣어 주세요.');
        if (row['상태'] === '완료') throw new Error('이미 가져온 문체 카드입니다. 새 요청을 만들어 주세요.');
        App.Style.putCard(link.area, link.subjectId, card);
        R.update('꾸러미', [{ i: row._i, values: { '상태': '완료', '가져온일시': R.now() } }]);
        return { packageId: packageId, saved: 1, report: [{ name: '문체 카드', state: '저장됨', notes: ['「나의 문체」에서 확인하고 고쳐 주세요.'] }] };
      }
      if (row['종류'] === 'materials' || row['종류'] === 'candidates') {
        if (row['상태'] === '완료') throw new Error('이미 가져온 결과입니다. 새 요청을 만들어 주세요.');
        App.Materials.requireOpen(link.subjectId, link.year);
        const n = App.Materials.addAnswer(link.subjectId, answer.results, row['종류'] === 'candidates');
        if (!n.saved) throw new Error('결과에 새로 넣을 내용이 없습니다. 클로드의 답을 확인해 주세요.');
        R.update('꾸러미', [{ i: row._i, values: { '상태': '완료', '가져온일시': R.now() } }]);
        return {
          packageId: packageId, saved: n.saved,
          report: [{ name: row['종류'] === 'candidates' ? '후보 문장' : '수업 자료', state: n.saved + '개 저장됨', notes: n.skipped ? ['형식이 다르거나 이미 있는 ' + n.skipped + '개는 뺐습니다.'] : [] }]
        };
      }
      if (row['종류'] === 'rules') return importRules(row, link, answer);
      if (row['종류'] === 'transcribe') return importTranscript(row, link, answer);
      const key = App.Work.keyOf(link);
      if (row['종류'] === 'factcheck') return importFacts(row, link, key, answer);
      const rules = requireRules(key);
      const limitOf = App.Work.limits(key, rules);
      const real = Object.keys(link.students).some(function (code) { return link.students[code].id.indexOf('TEST') !== 0; });
      if (real && rules.testOnly) throw new Error('승인하지 않은 기재규정이 있습니다. 「기재규정」에서 모두 승인한 뒤 결과를 가져와 주세요.');
      const done = App.Drafts.imported(packageId);
      const names = App.Mask.prepare();
      const people = {};
      R.list('학생').forEach(function (s) { people[s['학생ID']] = s['이름']; });
      const now = App.Work.evidenceOf(key);
      const pack = { rules: rules.rules, dates: link.dates || {}, owners: {} };
      Object.keys(link.students).forEach(function (code) {
        Object.keys(link.students[code].evidence).forEach(function (id) { pack.owners[id] = code; });
      });

      const report = [];
      const items = [];
      const codes = answer.results.map(function (r) { return r && String(r.code); });
      codes.forEach(function (code, i) {
        if (!link.students[code] && codes.indexOf(code) === i) report.push({ name: code || '코드 없음', state: '거절', notes: ['이 꾸러미에 없는 학생 코드입니다.'] });
      });
      Object.keys(link.students).forEach(function (code) {
        const s = link.students[code];
        const line = { studentId: s.id, name: people[s.id] || '삭제된 학생', state: '거절', notes: [] };
        report.push(line);
        const mine = answer.results.filter(function (r) { return r && String(r.code) === code; });
        if (done[code]) { line.state = '이미 가져옴'; return; }
        if (!people[s.id]) { line.notes.push('명단에서 지워진 학생입니다.'); return; }
        if (!mine.length) { line.state = '빠짐'; line.notes.push('결과에 이 학생이 없습니다. 다시 요청해 주세요.'); return; }
        if (mine.length > 1) { line.notes.push('같은 학생의 결과가 두 개 있습니다.'); return; }
        const limit = limitOf(s.id);
        const c = Check.student(pack, { code: code, targetChars: s.target, maxChars: limit.maxChars, maxBytes: limit.maxBytes, evidence: now[s.id] || [] }, mine[0]);
        if (c.sentences.length && names.findName(c.text)) c.errors.push('문안에 이름이나 학교명이 있습니다.');
        if (c.errors.length) { line.notes = c.errors.concat(c.missing); return; }
        if (App.Work.versionOf(now[s.id]) !== s.all) c.problems.push(App.Work.STALE);
        const realId = function (id) { return s.evidence[id]; };
        items.push({
          studentId: s.id, text: c.text, chars: c.size.chars, bytes: c.size.bytes, target: s.target,
          extra: {
            from: packageId + ':' + code, handling: s.handling || {}, activities: s.activities || null, problems: c.problems, missing: c.missing,
            sentences: c.sentences.map(function (x) { return { text: x.text, evidence: x.evidence.map(realId), flags: x.flags }; }),
            excluded: c.excluded.map(function (x) { return { evidence: realId(x.evidence), reason: x.reason }; })
          }
        });
        line.state = c.problems.length ? '저장됨 - 고칠 점 있음' : '저장됨';
        line.size = c.size.chars + '자 / ' + c.size.bytes + '바이트';
        line.notes = c.problems.concat(c.missing.map(function (m) { return '있으면 좋은 관찰: ' + m; }));
        done[code] = true;
      });
      App.Drafts.add(link, items);
      const all = Object.keys(link.students).every(function (code) { return done[code]; });
      R.update('꾸러미', [{ i: row._i, values: { '상태': all ? '완료' : '일부 가져옴', '가져온일시': R.now() } }]);
      return { packageId: packageId, saved: items.length, report: report };
    });
  }

  /* 옮겨 적은 글을 「확인 전」으로 저장한다. 교사가 원본과 비교해 확인해야 근거가 된다. */
  function importTranscript(row, link, answer) {
    if (row['상태'] === '완료') throw new Error('이미 가져온 결과입니다. 다시 하려면 새 요청을 만들어 주세요.');
    App.Activities.find(link.year, link.activityId);
    const names = {};
    R.list('학생').forEach(function (s) { names[s['학생ID']] = s['이름']; });
    const codes = Object.keys(link.students);
    const report = answer.results.filter(function (r) { return !r || codes.indexOf(String(r.code)) < 0; }).map(function (r) {
      return { name: String((r && r.code) || '코드 없음'), state: '거절', notes: ['이 꾸러미에 없는 학생 코드입니다.'] };
    });
    const items = [];
    const lines = [];
    codes.forEach(function (code) {
      const id = link.students[code].id;
      const line = { studentId: id, name: names[id] || '삭제된 학생', state: '거절', notes: [] };
      report.push(line);
      const mine = answer.results.filter(function (r) { return r && String(r.code) === code; });
      if (!mine.length) { line.state = '빠짐'; line.notes.push('결과에 이 학생이 없습니다.'); return; }
      if (mine.length > 1 || typeof mine[0].text !== 'string') { line.notes.push('결과의 형식이 올바르지 않습니다.'); return; }
      if (!mine[0].text.trim()) { line.state = '빈칸'; line.notes.push('읽은 글이 없습니다. 원본을 확인해 주세요.'); return; }
      items.push({ studentId: id, text: mine[0].text });
      lines.push(line);
    });
    let saved = 0;
    App.Activities.addTranscript(link.activityId, items).forEach(function (problem, i) {
      if (problem) { lines[i].notes.push(problem); return; }
      const n = items[i].text.split('[?]').length - 1;
      saved += 1;
      lines[i].state = '확인 전';
      if (n) lines[i].notes.push('읽지 못한 글자 ' + n + '곳');
    });
    const all = report.every(function (r) { return r.state === '확인 전' || r.state === '빈칸'; });
    R.update('꾸러미', [{ i: row._i, values: { '상태': all ? '완료' : '일부 가져옴', '가져온일시': R.now() } }]);
    return { packageId: row['꾸러미ID'], saved: saved, report: report };
  }

  /* 사실 점검 결과를 점검한 그 버전의 문장에 붙인다. 그 사이 문안이 바뀌었으면 버린다. */
  function importFacts(row, link, key, answer) {
    if (row['상태'] === '완료') throw new Error('이미 가져온 점검 결과입니다. 새 요청을 만들어 주세요.');
    const latest = App.Drafts.latest(key);
    const names = {};
    R.list('학생').forEach(function (s) { names[s['학생ID']] = s['이름']; });
    let saved = 0;
    const codes = Object.keys(link.students);
    const report = answer.results.filter(function (r) { return !r || codes.indexOf(String(r.code)) < 0; }).map(function (r) {
      return { name: String((r && r.code) || '코드 없음'), state: '거절', notes: ['이 꾸러미에 없는 학생 코드입니다.'] };
    });
    codes.forEach(function (code) {
      const s = link.students[code];
      const line = { studentId: s.id, name: names[s.id] || '삭제된 학생', state: '거절', notes: [] };
      report.push(line);
      const d = latest[s.id];
      if (!d || d.docId !== s.doc.id || d.version !== s.doc.version) { line.notes.push('점검을 요청한 뒤 문안이 바뀌었습니다. 다시 점검해 주세요.'); return; }
      const mine = answer.results.filter(function (r) { return r && String(r.code) === code; });
      if (!mine.length) { line.state = '빠짐'; line.notes.push('결과에 이 학생이 없습니다.'); return; }
      const issues = mine.length === 1 ? Check.issues(mine[0], d.sentences.length) : null;
      if (!issues) { line.notes.push('점검 결과의 형식이 올바르지 않습니다.'); return; }
      App.Drafts.mark(d.docId, d.version, function (extra) {
        extra.factChecked = true;
        extra.sentences.forEach(function (x, i) {
          const found = issues.filter(function (e) { return e.sentence === i + 1; });
          if (found.length) x.issue = found.map(function (e) { return e.detail; }).join(' / ');
          else delete x.issue;
        });
      });
      saved += 1;
      line.state = issues.length ? '확인할 문장 ' + issues.length + '개' : '이상 없음';
      line.notes = issues.map(function (e) { return e.sentence + '번째 문장: ' + e.detail; });
    });
    R.update('꾸러미', [{ i: row._i, values: { '상태': saved === codes.length ? '완료' : '일부 가져옴', '가져온일시': R.now() } }]);
    return { packageId: row['꾸러미ID'], saved: saved, report: report };
  }

  return { preview: preview, create: create, createStyle: createStyle, createSubject: createSubject, createTranscribe: createTranscribe, createRules: createRules, importResult: importResult };
})();
