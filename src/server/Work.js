/*
 * 문안 작성과 검토(PRD 4.5~4.8).
 * 근거 모으기, 남은 분량 계산, 자동 검사, 교사의 수정과 검토 완료를 맡는다.
 */
App.Work = (function () {
  const R = App.Repo;
  const AREAS = ['세특', '행특', '자율활동'];
  const RANGES = ['1', '2', '1년'];
  const CHECKS = ['내가 관찰·평가한 사실과 일치한다', '과장되거나 다른 학생의 내용이 섞이지 않았다'];
  const NEGATIVE_CHECK = '부정적 기록과 반대로 읽히는 문장이 없다';
  const DONE = '검토 완료';
  const ENTERED = '나이스 입력 완료';
  const STALE = '관찰 기록이 바뀌기 전의 결과입니다. 바뀐 기록과 맞는지 확인하거나 다시 요청해 주세요.';

  /* 행특은 1년 단위이므로 두 학기 기록을 모두 쓴다. 자율활동은 교사가 범위를 고른다. */
  function keyOf(args) {
    const year = String(args.year);
    const semester = String(args.semester);
    App.requireTerm(year, semester);
    if (AREAS.indexOf(args.area) < 0) throw new Error('아직 만들지 않은 영역입니다.');
    if (args.area === '자율활동' && RANGES.indexOf(args.range) < 0) throw new Error('작성 범위를 골라 주세요.');
    let subject = null;
    if (args.area === '세특') {
      subject = App.Subjects.list(year).find(function (s) { return s.id === args.subjectId && s.semester === semester; });
      if (!subject) throw new Error('과목을 골라 주세요.');
    }
    return {
      year: year, semester: semester, area: args.area, subjectId: subject ? subject.id : '', subject: subject,
      range: args.area === '행특' ? '1년' : args.area === '자율활동' ? args.range : semester
    };
  }

  function studentsOf(key) {
    const ids = key.subjectId ? App.Subjects.enrollments()[key.subjectId] || [] : null;
    return App.Roster.students(key.year).filter(function (s) {
      return s.status !== '전출' && (ids ? ids.indexOf(s.id) >= 0 : s.homeroom);
    });
  }

  /* 관찰 기록과 수행한 활동. 수행한 활동만으로는 초안을 쓰지 않는다. */
  function evidenceOf(key) {
    const out = key.area === '자율활동' ? App.Activities.evidence(key.year, key.range) : {};
    const put = function (id, e) { (out[id] = out[id] || []).push(e); };
    R.list('관찰').forEach(function (o) {
      if (o['학년도'] !== key.year || o['영역'] !== key.area || o['과목ID'] !== key.subjectId) return;
      if (key.range !== '1년' && o['학기'] !== key.range) return;
      put(o['학생ID'], { id: o['관찰ID'], text: o['내용'], tone: o['성향'], source: o['출처'], observed: true,
        date: o['날짜'], kind: o['분류'], semester: o['학기'] });
    });
    if (key.subjectId) {
      App.Materials.works(key.subjectId).forEach(function (w) {
        put(w.studentId, { id: w.id, text: w.text, tone: '', source: '수행한 활동', observed: false });
      });
    }
    return out;
  }

  /* 학생의 기록 전체. 추가·수정·삭제 중 하나라도 있으면 값이 달라진다. */
  function versionOf(list) {
    return Check.hash((list || []).map(function (o) { return o.id + Check.hash(o.tone + '|' + o.text + (o.act ? '|' + o.date : '')); }).join());
  }

  /* 문안이 근거로 쓴 기록만의 값 */
  function usedVersion(sentences, list) {
    return versionOf((list || []).filter(function (o) {
      return sentences.some(function (s) { return s.evidence.indexOf(o.id) >= 0; });
    }));
  }

  /* 합산 그룹이 같은 다른 과목이나 자율활동의 다른 학기 문안 분량을 뺀 학생별 한도 */
  function limits(key, rules) {
    const used = {};
    if (key.area === '자율활동' && key.range !== '1년') {
      const docs = App.Drafts.latest({ year: key.year, range: key.range === '1' ? '2' : '1', area: key.area, subjectId: '' });
      /* 두 학기 글을 이어 붙일 때 들어갈 한 칸도 뺀다. */
      Object.keys(docs).forEach(function (id) { used[id] = { chars: docs[id].chars + 1, bytes: docs[id].bytes + 1 }; });
    }
    const group = key.subject && key.subject.group;
    if (group) {
      App.Subjects.list(key.year).filter(function (s) { return s.id !== key.subjectId && s.group === group; }).forEach(function (s) {
        const docs = App.Drafts.latest({ year: key.year, range: s.semester, area: '세특', subjectId: s.id });
        Object.keys(docs).forEach(function (id) {
          const u = used[id] || (used[id] = { chars: 0, bytes: 0 });
          u.chars += docs[id].chars;
          u.bytes += docs[id].bytes;
        });
      });
    }
    return function (id) {
      const u = used[id] || { chars: 0, bytes: 0 };
      return {
        maxChars: Math.max(0, rules.maxChars - u.chars), maxBytes: Math.max(0, rules.maxBytes - u.bytes),
        usedChars: u.chars, usedBytes: u.bytes
      };
    };
  }

  const squeeze = function (text) { return text.replace(/\s+/g, ''); };

  /* 검사에 필요한 자료를 한 번만 읽어 둔다. */
  function context(key) {
    const rules = App.Rules.forArea(key.year, key.area);
    const versions = App.Drafts.all(key);
    const materials = key.subjectId ? App.Materials.confirmed(key.subjectId) : [];
    const latest = App.Drafts.latest(key, versions);
    const evidence = evidenceOf(key);
    const topics = {};
    Object.keys(evidence).forEach(function (id) {
      topics[id] = evidence[id].map(function (e) { return e.topic || ''; }).join(' ');
    });
    const common = Check.commonWords(materials.map(function (m) { return m.text; }).concat(key.subject ? key.subject.name : [], key.area === '자율활동' ? App.Activities.list(key.year).map(function (a) { return a.topic + ' ' + a.goal; }) : []));
    const shapes = {};
    Object.keys(latest).forEach(function (id) {
      shapes[id] = latest[id].sentences.map(function (s) { return Check.shape(s.text, common); });
    });
    return {
      key: key, rules: rules, versions: versions, latest: latest, shapes: shapes, common: common, evidence: evidence, topics: topics,
      limitOf: rules ? limits(key, rules) : null, mask: App.Mask.prepare(), materials: materials,
      examples: App.Style.textsOf(key.area, key.subjectId), sensitive: App.Mask.sensitive()
    };
  }

  /* 행특과 자율활동에서 교사가 더 확인할 것. 자동으로 판단할 수 없는 내용이다. */
  function moreChecks(c, d) {
    if (c.key.area === '세특') return [];
    const out = c.key.area === '행특' && (c.evidence[d.studentId] || []).some(function (e) { return e.tone === '부정'; }) ? [NEGATIVE_CHECK] : [];
    const word = c.sensitive(d.text, c.topics[d.studentId]);
    return word ? out.concat('민감할 수 있는 내용("' + word + '")을 적어도 되는지 기재요령에서 확인했다') : out;
  }

  /*
   * 문안 하나의 자동 검사.
   * problems: 고치기 요청에 쓸 말(다른 학생 이름을 넣지 않는다), blockers: 검토 완료를 막는 이유
   */
  function inspect(c, d) {
    const id = d.studentId;
    const mineAll = c.evidence[id] || [];
    const known = mineAll.map(function (e) { return e.id; });
    const problems = [];
    const blockers = [];
    const block = function (text) { if (blockers.indexOf(text) < 0) blockers.push(text); };
    const sentences = d.sentences.map(function (s, i) {
      const alive = s.evidence.filter(function (e) { return known.indexOf(e) >= 0; });
      const flags = Check.flags(s.text, alive.length > 0, c.rules ? c.rules.rules : []);
      const mine = Check.shape(s.text, c.common);
      const near = Object.keys(c.shapes).filter(function (o) { return o !== id && Check.similar(mine, c.shapes[o], i === 0); });
      if (flags.length) block('빨간색으로 표시된 문장을 고쳐 주세요(근거 없음, 금지 표현, 가림 표시).');
      if ((s.flags || []).indexOf('없는 근거 번호') >= 0 && alive.length) flags.push('없는 근거 번호');
      if (near.length) flags.push('다른 학생 문안과 비슷함');
      if (Check.copied(s.text, c.examples, 15)) flags.push('문체 예시와 15자 이상 같음');
      if (c.key.area === '자율활동') {
        if (Check.copiedSheet(s.text, mineAll)) flags.push('기록지와 15자 이상 같음');
        App.Activities.wrongDates(s.text, mineAll.filter(function (e) { return e.act && alive.indexOf(e.id) >= 0; }).map(function (e) { return e.date; }))
          .forEach(function (x) { flags.push('이 문장의 활동 날짜가 아님: ' + x); });
      }
      if (s.issue) flags.push('근거에 없는 세부 사실일 수 있음: ' + s.issue);
      flags.forEach(function (f) { problems.push((i + 1) + '번째 문장 - ' + f); });
      return { text: s.text, evidence: alive, flags: flags, near: near };
    });
    const out = Object.assign({}, d, { sentences: sentences, words: [], checks: CHECKS.concat(moreChecks(c, d)) });
    if (d.problems.indexOf(STALE) >= 0) problems.push(STALE);
    if (!c.rules) block('기재규정이 승인되지 않았습니다.');
    else {
      const limit = c.limitOf(id);
      const size = Check.length(d.text, { targetChars: Math.min(d.target, limit.maxChars), maxChars: limit.maxChars, maxBytes: limit.maxBytes });
      if (size.state === 'over' || (size.state === 'short' && !d.missing.length && d.author === 'AI')) problems.push(size.guide);
      if (d.chars > limit.maxChars || d.bytes > limit.maxBytes) block('글자 수나 바이트가 한도를 넘었습니다.');
      if (c.rules.testOnly && id.indexOf('TEST') !== 0) block('기재규정이 승인되지 않았습니다.');
    }
    if (!sentences.length) block('문장이 없습니다.');
    if (c.mask.findName(d.text)) { problems.push('문안에 이름이나 학교명이 있습니다.'); block('문안에 이름이나 학교명이 있습니다.'); }
    else out.words = c.mask.text(d.text, id, function () { return ''; }).suspects.map(function (s) { return s.word; });
    const same = c.versions.some(function (v) { return v.docId === d.docId && v.author === 'AI' && squeeze(v.text) === squeeze(d.text); });
    if (same) block('AI 초안 그대로입니다. 직접 읽고 고친 뒤 검토해 주세요.');
    const finished = d.status === DONE || d.status === ENTERED;
    if (finished && d.reviewed !== usedVersion(sentences, c.evidence[id])) block('검토한 뒤 근거로 쓴 기록이 바뀌었습니다. 다시 확인해 주세요.');
    out.problems = problems;
    out.blockers = blockers;
    out.canCopy = finished && !blockers.length;
    delete out.reviewed;
    return out;
  }

  /* 화면에 보여 줄 학생별 상태 */
  function get(args) {
    const key = keyOf(args);
    const c = context(key);
    const style = App.Style.forWriting(key.area, key.subjectId, '', false);
    const people = studentsOf(key);
    const pending = key.area === '자율활동' ? App.Activities.pending(key.year, key.range, people.map(function (s) { return s.id; })) : {};
    const levels = key.subjectId ? App.Materials.levels(key.subjectId) : {};
    return {
      materials: c.materials.length,
      candidates: key.subjectId ? App.Materials.candidates(key.subjectId) : key.area === '자율활동' ? App.Materials.candidates(App.Materials.activityKey(key.year)) : [],
      style: { card: !!style.card, examples: style.examples.length },
      limit: c.rules && { maxChars: c.rules.maxChars, maxBytes: c.rules.maxBytes, testOnly: c.rules.testOnly },
      activities: key.area === '자율활동' ? App.Activities.list(key.year).filter(function (a) { return key.range === '1년' || a.semester === key.range; })
        .map(function (a) { return { id: a.id, topic: a.topic, date: a.date }; }) : [],
      students: people.map(function (s) {
        const evidence = (c.evidence[s.id] || []).map(function (e) {
          return Object.assign({ sensitive: key.area !== '세특' && e.source !== '활동' && c.sensitive(e.text, e.topic) || '' }, e);
        });
        return {
          id: s.id, name: s.name, place: { grade: s.grade, klass: s.klass, number: s.number }, level: levels[s.id] || '', pending: pending[s.id] || null,
          count: evidence.filter(function (e) { return e.observed; }).length, evidence: evidence,
          limit: c.rules ? c.limitOf(s.id) : null,
          draft: c.latest[s.id] ? inspect(c, c.latest[s.id]) : null
        };
      })
    };
  }

  /* ---------- 교사의 수정 ---------- */

  function open(args) {
    const key = keyOf(args);
    const id = String(args.studentId);
    if (!studentsOf(key).some(function (s) { return s.id === id; })) throw new Error('명단에 없는 학생입니다. 화면을 새로 고쳐 주세요.');
    const c = context(key);
    const d = c.latest[id];
    if ((d ? d.version : 0) !== Number(args.baseVersion)) {
      throw new Error('다른 곳에서 문안이 바뀌었습니다. 고친 글을 따로 복사해 두고 화면을 새로 고쳐 주세요.');
    }
    return { key: key, id: id, c: c, d: d };
  }

  function cleanText(value) {
    return String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  }

  function observationId(i) {
    return 'O' + Date.now().toString(36) + 'f' + i.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  }

  /*
   * 고친 문안을 새 버전으로 저장한다. sentences: [{ text, evidence, fact }]
   * fact(「사실임」)인 문장은 교사 확인 관찰로 저장하고 그 ID를 근거로 붙인다.
   */
  function save(args) {
    R.withLock(function () {
      const o = open(args);
      const known = (o.c.evidence[o.id] || []).map(function (e) { return e.id; });
      const list = Array.isArray(args.sentences) ? args.sentences : [];
      if (list.length > 60) throw new Error('문장이 너무 많습니다.');
      const facts = [];
      const sentences = list.map(function (s, i) {
        const text = cleanText(s && s.text);
        if (text.length > 1000) throw new Error((i + 1) + '번째 문장이 너무 깁니다. 1,000자까지 쓸 수 있습니다.');
        const evidence = (Array.isArray(s.evidence) ? s.evidence : []).filter(function (e, at, all) {
          return known.indexOf(e) >= 0 && all.indexOf(e) === at;
        });
        const old = o.d && o.d.sentences.find(function (x) { return x.text === text; });
        if (text && s.fact && !evidence.length) {
          const id = observationId(i);
          facts.push({
            '관찰ID': id, '학년도': o.key.year, '학기': o.key.range === '1년' ? o.key.semester : o.key.range, '학생ID': o.id, '영역': o.key.area,
            '과목ID': o.key.subjectId, '내용': text, '성향': '보통', '출처': '사실확인'
          });
          evidence.push(id);
        }
        const out = { text: text, evidence: evidence };
        if (old && old.issue) out.issue = old.issue;
        return out;
      }).filter(function (s) { return s.text; });
      if (!sentences.length) throw new Error('문장이 없습니다.');
      const text = sentences.map(function (s) { return s.text; }).join(' ');
      const size = Check.count(text);
      if (size.chars > 5000) throw new Error('문안이 너무 깁니다.');
      R.insert('관찰', facts);
      App.Drafts.add(o.key, [{
        studentId: o.id, text: text, chars: size.chars, bytes: size.bytes, target: o.d ? o.d.target : o.c.rules ? o.c.rules.maxChars : 0,
        status: '수정 중', author: '교사수정',
        extra: { sentences: sentences, missing: o.d ? o.d.missing : [], excluded: o.d ? o.d.excluded : [], handling: o.d ? o.d.handling : {}, activities: o.d ? o.d.activities : null, problems: [] }
      }]);
    });
    return get(args);
  }

  function versions(args) {
    const key = keyOf(args);
    key.studentId = String(args.studentId);
    return App.Drafts.all(key).map(function (d) {
      return { version: d.version, author: d.author, status: d.status, time: d.time, chars: d.chars, text: d.text,
        sentences: d.sentences.map(function (s) { return { text: s.text, evidence: s.evidence }; }) };
    });
  }

  /* ---------- 검토 ---------- */

  function review(args) {
    R.withLock(function () {
      const o = open(args);
      if (!o.d) throw new Error('문안이 없습니다.');
      /* 앞선 검토의 상태는 지우고 처음부터 다시 본다. */
      const seen = inspect(o.c, Object.assign({}, o.d, { status: '수정 중' }));
      if (seen.blockers.length) throw new Error(seen.blockers[0]);
      const checks = args.checks || [];
      if (!seen.checks.every(function (x, i) { return checks[i] === true; })) throw new Error('확인 항목을 모두 체크해 주세요.');
      const notNames = args.notNames || [];
      const left = seen.words.find(function (w) { return notNames.indexOf(w) < 0; });
      if (left) throw new Error('"' + left + '"이 이름이 아닌지 확인해 주세요.');
      const time = R.now();
      R.insert('검토기록', seen.checks.concat(seen.words.map(function (w) { return '이름 아님: ' + w; })).map(function (text) {
        return { '문안ID': o.d.docId, '버전': o.d.version, '확인항목': text, '확인일시': time };
      }));
      App.Drafts.mark(o.d.docId, o.d.version, function (extra) {
        extra.reviewed = usedVersion(seen.sentences, o.c.evidence[o.id]);
        return DONE;
      });
    });
    return get(args);
  }

  /* 나이스 입력 완료로 바꾸거나 검토 완료를 취소한다. */
  function setStatus(args) {
    R.withLock(function () {
      const o = open(args);
      if (!o.d) throw new Error('문안이 없습니다.');
      if (args.status === ENTERED) {
        if (!inspect(o.c, o.d).canCopy) throw new Error('검토 완료된 문안만 입력 완료로 바꿀 수 있습니다.');
      } else if (args.status !== '수정 중') throw new Error('바꿀 수 없는 상태입니다.');
      App.Drafts.mark(o.d.docId, o.d.version, function (extra) {
        if (args.status !== ENTERED) delete extra.reviewed;
        return args.status;
      });
    });
    return get(args);
  }

  return {
    STALE: STALE, keyOf: keyOf, studentsOf: studentsOf, evidenceOf: evidenceOf, versionOf: versionOf, limits: limits,
    context: context, inspect: inspect, get: get, save: save, versions: versions, review: review, setStatus: setStatus
  };
})();
