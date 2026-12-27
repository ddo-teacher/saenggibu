/*
 * 클로드와 주고받는 유일한 곳(AI_RULES 8장).
 * 근거 모으기 → 민감한 내용 거르기 → 이름 가리기 → 꾸러미 만들기 → 결과 검사 → 저장
 */
App.AiGateway = (function () {
  const R = App.Repo;
  const MAX_STUDENTS = 10;
  const AREAS = ['세특', '행특'];
  /* 설정 시트에 「민감낱말」이 있으면 그것을 쓴다. */
  const SENSITIVE = '학교폭력,학폭,따돌림,왕따,가정폭력,우울,자해,자살,정신과,ADHD,병원,질병,질환,투병,장애,이혼,한부모,조손,기초생활,다문화,임신,상담';

  /* 행특은 1년 단위이므로 두 학기 기록을 모두 쓴다. */
  function keyOf(args) {
    const year = String(args.year);
    const semester = String(args.semester);
    App.requireTerm(year, semester);
    if (AREAS.indexOf(args.area) < 0) throw new Error('아직 만들지 않은 영역입니다.');
    let subject = null;
    if (args.area === '세특') {
      subject = App.Subjects.list(year).find(function (s) { return s.id === args.subjectId && s.semester === semester; });
      if (!subject) throw new Error('과목을 골라 주세요.');
    }
    return {
      year: year, area: args.area, subjectId: subject ? subject.id : '', subject: subject,
      range: args.area === '행특' ? '1년' : semester
    };
  }

  function studentsOf(key) {
    const ids = key.subjectId ? App.Subjects.enrollments()[key.subjectId] || [] : null;
    return App.Roster.students(key.year).filter(function (s) {
      return s.status !== '전출' && (ids ? ids.indexOf(s.id) >= 0 : s.homeroom);
    });
  }

  function evidenceOf(key) {
    const out = {};
    R.list('관찰').forEach(function (o) {
      if (o['학년도'] !== key.year || o['영역'] !== key.area || o['과목ID'] !== key.subjectId) return;
      if (key.range !== '1년' && o['학기'] !== key.range) return;
      (out[o['학생ID']] = out[o['학생ID']] || []).push({ id: o['관찰ID'], text: o['내용'], tone: o['성향'] });
    });
    return out;
  }

  function versionOf(o) {
    return Check.hash(o.tone + '|' + o.text);
  }

  /* 학생의 기록 전체. 추가·수정·삭제 중 하나라도 있으면 값이 달라진다. */
  function allVersion(list) {
    return Check.hash((list || []).map(function (o) { return o.id + versionOf(o); }).join());
  }

  function requireRules(key) {
    const rules = App.Rules.forArea(key.year, key.area);
    if (!rules) throw new Error(key.year + '학년도 ' + key.area + '의 승인된 기재규정이 없습니다. 지금은 가상 학생으로만 시험할 수 있습니다. 「설정」에서 가상 학생을 만들어 주세요.');
    return rules;
  }

  /* 화면에 보여 줄 학생별 상태 */
  function getWork(args) {
    const key = keyOf(args);
    const rules = App.Rules.forArea(key.year, key.area);
    const evidence = evidenceOf(key);
    const drafts = App.Drafts.latest(key);
    return {
      limit: rules && { maxChars: rules.maxChars, maxBytes: rules.maxBytes, testOnly: rules.testOnly },
      students: studentsOf(key).map(function (s) {
        return { id: s.id, name: s.name, place: s, count: (evidence[s.id] || []).length, draft: drafts[s.id] || null };
      })
    };
  }

  /* ---------- 요청 만들기 ---------- */

  /*
   * 보낼 내용을 준비한다. 시트에는 아무것도 쓰지 않는다.
   * decisions: { "관찰ID|낱말": 'keep' | 'mask' }
   */
  function prepare(args) {
    const key = keyOf(args);
    const kind = args.kind === 'revise' ? 'revise' : 'draft';
    const rules = requireRules(key);
    const target = Number(args.targetChars) || rules.maxChars;
    if (target < 50 || target > rules.maxChars || target % 1) {
      throw new Error('목표 글자 수는 50~' + rules.maxChars + '자로 정해 주세요.');
    }
    const ids = args.studentIds || [];
    const known = studentsOf(key);
    const evidence = evidenceOf(key);
    const drafts = kind === 'revise' ? App.Drafts.latest(key) : {};
    const mask = App.Mask.prepare();
    const decisions = args.decisions || {};
    const sensitive = (R.readSettings()['민감낱말'] || SENSITIVE).split(',').map(function (w) { return w.trim(); }).filter(Boolean);
    const real = ids.some(function (id) { return id.indexOf('TEST') !== 0; });
    if (real && rules.testOnly) throw new Error('기재규정을 승인하기 전에는 실제 학생의 요청을 만들 수 없습니다.');
    if (real && !mask.hasSchool) throw new Error('「설정」에 학교명을 먼저 적어 주세요. 학교명을 가리는 데 필요합니다.');

    const students = ids.map(function (id) {
      const s = known.find(function (k) { return k.id === id; });
      if (!s) throw new Error('명단에 없는 학생이 있습니다. 화면을 새로 고쳐 주세요.');
      const sent = [];
      const dropped = [];
      const masked = function (ref, text) {
        const m = mask.text(text, id, function (word) { return decisions[ref + '|' + word]; });
        return { ref: ref, original: text, text: m.text, suspects: m.suspects };
      };
      (evidence[id] || []).forEach(function (o) {
        const word = sensitive.find(function (w) { return o.text.toUpperCase().indexOf(w.toUpperCase()) >= 0; });
        if (word) { dropped.push({ text: o.text, word: word }); return; }
        sent.push(Object.assign(masked(o.id, o.text), { tone: o.tone }));
      });
      const out = { id: id, name: s.name, all: allVersion(evidence[id]), evidence: sent, dropped: dropped, current: [], problems: [], skip: '' };
      if (!sent.length) out.skip = '보낼 관찰 기록이 없습니다.';
      if (kind === 'revise') {
        const d = drafts[id];
        if (!d) out.skip = '고칠 문안이 없습니다.';
        else {
          out.current = d.sentences.map(function (x, i) {
            return Object.assign(masked(d.docId + '-' + d.version + '-' + i, x.text), { evidence: x.evidence });
          });
          const size = Check.length(d.text, { targetChars: target, maxChars: rules.maxChars, maxBytes: rules.maxBytes });
          out.problems = d.problems.filter(function (p) { return p.indexOf('번째 문장') > 0; });
          if (size.state === 'over' || (size.state === 'short' && !d.missing.length)) out.problems.push(size.guide);
          if (!out.problems.length) out.skip = '고칠 점이 없습니다.';
        }
      }
      return out;
    });
    return { key: key, kind: kind, rules: rules, target: target, mask: mask, students: students };
  }

  function preview(args) {
    const p = prepare(args);
    return { students: p.students };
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

  /* 꾸러미 하나를 만든다. 이름이 남았거나 고르지 않은 낱말이 있으면 내용을 돌려주지 않는다. */
  function create(args) {
    const ids = args.studentIds || [];
    if (!ids.length) throw new Error('학생을 골라 주세요.');
    if (ids.length > MAX_STUDENTS) throw new Error('한 꾸러미에는 ' + MAX_STUDENTS + '명까지 넣을 수 있습니다.');
    return R.withLock(function () {
      const p = prepare(args);
      p.students.forEach(function (s) {
        if (s.skip) throw new Error(s.name + ': ' + s.skip);
        s.evidence.concat(s.current).forEach(function (e) {
          const open = e.suspects.find(function (x) { return !x.choice; });
          if (open) throw new Error(s.name + ' 학생 기록의 "' + open.word + '"이 이름인지 먼저 골라 주세요.');
        });
      });

      const packageId = nextPackageId();
      const link = {
        area: p.key.area, subjectId: p.key.subjectId, year: p.key.year, range: p.key.range,
        semester: String(args.semester), students: {}
      };
      let n = 0;
      const students = p.students.map(function (s, i) {
        const code = 'S' + ('0' + (i + 1)).slice(-2);
        const alias = {};
        const saved = { id: s.id, target: p.target, all: s.all, evidence: {} };
        const evidence = s.evidence.map(function (e) {
          n += 1;
          alias[e.ref] = 'O' + n;
          saved.evidence['O' + n] = e.ref;
          return { id: 'O' + n, text: e.text, tone: e.tone };
        });
        link.students[code] = saved;
        const out = {
          code: code, targetChars: p.target, maxChars: p.rules.maxChars, maxBytes: p.rules.maxBytes, level: '',
          evidence: evidence, avoid: []
        };
        if (p.kind === 'revise') {
          out.current = s.current.map(function (c) {
            return { text: c.text, evidence: c.evidence.map(function (id) { return alias[id]; }).filter(Boolean) };
          });
          out.problems = s.problems;
        }
        return out;
      });
      const parts = [App.Prompts.common, '[' + p.key.area + ']\n' + App.Prompts[p.key.area].replace('{{처리방식}}', '순화')];
      if (p.kind === 'revise') parts.push('[고치기]\n' + App.Prompts.revise);
      const pack = {
        packageId: packageId, kind: p.kind, area: p.key.area, instructions: parts.join('\n\n'), rules: p.rules.rules,
        style: { card: '', examples: [] },
        materials: p.key.subject ? [{ type: '과목', text: p.mask.text(p.key.subject.name, '', function () { return 'keep'; }).text }] : [],
        dates: {}, students: students
      };
      if (p.mask.findName([pack.materials, students])) throw new Error('이름이나 학교명이 남아 있어 요청을 만들지 않았습니다.');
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
      const rules = requireRules({ year: link.year, area: link.area });
      const done = App.Drafts.imported(packageId);
      const names = App.Mask.prepare();
      const people = {};
      R.list('학생').forEach(function (s) { people[s['학생ID']] = s['이름']; });
      const now = evidenceOf(link);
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
        const c = Check.student(pack, { code: code, targetChars: s.target, maxChars: rules.maxChars, maxBytes: rules.maxBytes }, mine[0]);
        if (c.sentences.length && names.findName(c.text)) c.errors.push('문안에 이름이나 학교명이 있습니다.');
        if (c.errors.length) { line.notes = c.errors.concat(c.missing); return; }
        if (allVersion(now[s.id]) !== s.all) c.problems.push('관찰 기록이 바뀌기 전의 결과입니다. 바뀐 기록과 맞는지 확인하거나 다시 요청해 주세요.');
        const real = function (id) { return s.evidence[id]; };
        items.push({
          studentId: s.id, text: c.text, chars: c.size.chars, bytes: c.size.bytes, target: s.target,
          extra: {
            from: packageId + ':' + code, problems: c.problems, missing: c.missing,
            sentences: c.sentences.map(function (x) { return { text: x.text, evidence: x.evidence.map(real), flags: x.flags }; }),
            excluded: c.excluded.map(function (x) { return { evidence: real(x.evidence), reason: x.reason }; })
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

  return { getWork: getWork, preview: preview, create: create, importResult: importResult };
})();
