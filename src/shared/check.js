/* 앱과 방식 B 작업 폴더가 함께 쓰는 검사. 시트나 화면을 전혀 쓰지 않는다. */
const Check = (function () {
  /* 나이스 기준: 한글·특수문자 3바이트, 영문·숫자·띄어쓰기·줄바꿈 1바이트 */
  function count(text) {
    const s = String(text).normalize('NFC').replace(/\r\n?/g, '\n');
    let chars = 0;
    let bytes = 0;
    for (const ch of s) {
      chars += 1;
      bytes += ch.codePointAt(0) <= 0x7f ? 1 : 3;
    }
    return { chars: chars, bytes: bytes };
  }

  /* 내용이 바뀌었는지 알아보는 짧은 값 */
  function hash(text) {
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }

  /* 앞뒤에 설명이나 코드 표시가 있어도 결과 JSON을 찾는다. 여러 개면 마지막 것을 쓴다. */
  function extract(text) {
    const s = String(text || '').replace(/^\uFEFF/, '');
    let found = null;
    let broken = false;
    for (let i = s.indexOf('{'); i >= 0; i = s.indexOf('{', i)) {
      const end = closing(s, i);
      if (end < 0) { broken = broken || s.slice(i).indexOf('packageId') >= 0; i += 1; continue; }
      const value = parse(s.slice(i, end + 1));
      if (value && value.packageId) { found = value; i = end + 1; continue; }
      if (!value && s.slice(i, end + 1).indexOf('packageId') >= 0) broken = true;
      i += 1;
    }
    if (found) return found;
    if (broken) throw new Error('결과가 중간에 끊겼거나 형식이 깨졌습니다. 클로드의 답을 처음부터 끝까지 다시 복사해 주세요.');
    if (!s.trim()) throw new Error('붙여넣은 글이 없습니다.');
    throw new Error('결과를 찾지 못했습니다. packageId가 들어 있는 클로드의 답 전체를 붙여넣어 주세요.');
  }

  function closing(s, start) {
    let depth = 0;
    let quoted = false;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (quoted) {
        if (c === '\\') i += 1;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === '{') depth += 1;
      else if (c === '}') { depth -= 1; if (!depth) return i; }
    }
    return -1;
  }

  function parse(text) {
    try {
      return JSON.parse(text);
    } catch (e) {
      return null;
    }
  }

  function withDates(text, dates) {
    return String(text).replace(/\[\[(D:[^\]]+)\]\]/g, function (mark, key) {
      return dates && dates[key] ? dates[key] : mark;
    });
  }

  /* 목표의 95~100%이고 최대 글자와 최대 바이트를 둘 다 지켜야 통과 */
  function length(text, limit) {
    const n = count(text);
    const top = Math.min(limit.targetChars, limit.maxChars);
    const low = Math.ceil(limit.targetChars * 0.95);
    const out = { chars: n.chars, bytes: n.bytes, state: 'ok', guide: '' };
    if (n.chars > top || n.bytes > limit.maxBytes) {
      out.state = 'over';
      out.guide = '현재 ' + n.chars + '자, ' + n.bytes + '바이트. ';
      out.guide += n.chars > top
        ? (n.chars - top) + '~' + Math.max(n.chars - top, n.chars - low) + '자 줄일 것.'
        : (n.bytes - limit.maxBytes) + '바이트 이상 줄일 것.';
      out.guide += ' 새로운 사실 추가 금지.';
    } else if (n.chars < low) {
      out.state = 'short';
      out.guide = '현재 ' + n.chars + '자. ' + (low - n.chars) + '~' + (top - n.chars) + '자 늘릴 것. 근거에 있는 내용만 쓰고 새로운 사실 추가 금지.';
    }
    return out;
  }

  /* 금지 항목은 「설명: 낱말1, 낱말2」 모양이다. */
  function banned(text, rules) {
    const hit = [];
    const body = text.toLowerCase();
    (rules || []).forEach(function (r) {
      if (r.type !== '금지' || r.text.indexOf(':') < 0) return;
      r.text.slice(r.text.lastIndexOf(':') + 1).split(',').forEach(function (w) {
        const word = w.trim();
        if (word && body.indexOf(word.toLowerCase()) >= 0 && hit.indexOf(word) < 0) hit.push(word);
      });
    });
    return hit;
  }

  /* 문장 하나에서 찾는 문제. 앱에서 고친 문장도 같은 기준으로 본다. */
  function flags(text, hasEvidence, rules) {
    const out = [];
    if (!hasEvidence) out.push('근거 없음');
    if (/\[(다른)?학생\d*\]|\[학교\]|\[이름\]|\[\?\]|\[연락처\]|\[\[D:/.test(text)) out.push('가림 표시가 남음');
    banned(text, rules).forEach(function (w) { out.push('금지 표현: ' + w); });
    return out;
  }

  /* ---------- 겹침 검사 ---------- */

  function tokens(text) {
    return text.replace(/[^가-힣A-Za-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  }

  /* 활동명·성취기준에 있는 낱말은 겹칠 수밖에 없으므로 뺀다. */
  function ownTokens(text, common) {
    return tokens(text).filter(function (t) {
      return !common.some(function (c) { return t.indexOf(c) === 0; });
    });
  }

  function commonWords(texts) {
    const out = [];
    texts.forEach(function (t) {
      tokens(t).forEach(function (w) {
        const stem = w.length > 2 ? w.replace(/(으로|에서|하고|하여|한다|하는|을|를|은|는|이|가|의|와|과|에|로)$/, '') : w;
        if (stem.length > 1 && out.indexOf(stem) < 0) out.push(stem);
      });
    });
    return out;
  }

  function grams(list) {
    const out = [];
    for (let i = 0; i + 3 <= list.length; i++) out.push(list.slice(i, i + 3).join(' '));
    return out;
  }

  function opening(text) {
    const t = tokens(text);
    return t.length > 3 ? t[0] + ' ' + t[1] + ' / ' + t[t.length - 1] : '';
  }

  /* 비교에 쓸 모양. 문장마다 한 번만 만들어 여러 번 비교한다. */
  function shape(text, common) {
    const own = ownTokens(text, common);
    return { opening: opening(text), own: own, grams: grams(own) };
  }

  /* 어절 3개 묶음의 60% 이상이 같은 문장이거나, 첫 문장의 구조가 같으면 true. 모두 shape()의 결과다. */
  function similar(mine, theirs, isFirst) {
    if (isFirst && mine.opening && theirs[0] && mine.opening === theirs[0].opening) return true;
    return theirs.some(function (o) {
      if (!mine.grams.length) return mine.own.length > 1 && mine.own.join(' ') === o.own.join(' ');
      return mine.grams.filter(function (x) { return o.grams.indexOf(x) >= 0; }).length / mine.grams.length >= 0.6;
    });
  }

  /* 두 명 이상이 쓴 표현. lists는 학생마다 문장 목록이다. */
  function repeated(lists, common) {
    const seen = {};
    lists.forEach(function (sentences) {
      const mine = {};
      sentences.forEach(function (s, i) {
        grams(ownTokens(s, common)).forEach(function (g) { mine[g] = true; });
        if (!i && tokens(s).length > 3) mine[tokens(s).slice(0, 2).join(' ')] = true;
      });
      Object.keys(mine).forEach(function (g) { seen[g] = (seen[g] || 0) + 1; });
    });
    return Object.keys(seen).filter(function (g) { return seen[g] > 1; })
      .sort(function (a, b) { return seen[b] - seen[a]; }).slice(0, 15);
  }

  /* 본문이 예시와 n자 이상 이어서 같은지 */
  function copied(text, sources, n) {
    for (let i = 0; i + n <= text.length; i++) {
      const part = text.slice(i, i + n);
      if (sources.some(function (s) { return s.indexOf(part) >= 0; })) return true;
    }
    return false;
  }

  /*
   * 학생이 쓴 기록지를 15자 이상 그대로 옮겼는지. 활동 주제가 겹치는 것은 뺀다.
   * evidence의 source(앱)나 kind(요청 파일)가 「활동」, 「기록지」인 것만 본다.
   */
  function copiedSheet(text, evidence) {
    const of = function (name) { return evidence.filter(function (e) { return (e.kind || e.source) === name || e.source === name; }).map(function (e) { return e.text; }); };
    const sheets = of('기록지');
    if (!sheets.length) return false;
    let rest = [text];
    of('활동').forEach(function (t) {
      const topic = t.replace(/^주제: /, '').split(' / ')[0];
      rest = rest.reduce(function (all, r) { return all.concat(topic ? r.split(topic) : r); }, []);
    });
    return rest.some(function (r) { return copied(r, sheets, 15); });
  }

  /* 사실 점검 결과. count는 문장 수. 형식이 틀리면 null */
  function issues(result, count) {
    if (!result || !Array.isArray(result.issues)) return null;
    const bad = result.issues.some(function (x) {
      return !x || typeof x.detail !== 'string' || !x.detail.trim() || !(x.sentence >= 1 && x.sentence <= count && x.sentence % 1 === 0);
    });
    return bad ? null : result.issues.map(function (x) { return { sentence: x.sentence, detail: x.detail.trim().slice(0, 300) }; });
  }

  /*
   * 학생 한 명의 결과 검사
   * pack: { rules, dates, owners: { 근거ID: 학생코드 } }
   * student: { code, targetChars, maxChars, maxBytes }
   * errors가 있으면 저장하지 않는다. problems는 저장하되 고쳐야 할 점이다.
   */
  function student(pack, student, result) {
    const errors = [];
    const problems = [];
    const list = Array.isArray(result.sentences) ? result.sentences : null;
    if (!list || list.some(function (s) { return !s || typeof s.text !== 'string'; })) {
      return { errors: ['문장 형식이 올바르지 않습니다.'], problems: [], sentences: [], missing: [], excluded: [] };
    }
    const sentences = list.map(function (s) {
      const ids = (Array.isArray(s.evidence) ? s.evidence : []).map(String);
      const text = withDates(s.text, pack.dates).normalize('NFC').replace(/\s+/g, ' ').trim();
      const mine = ids.filter(function (id) { return pack.owners[id] === student.code; });
      ids.forEach(function (id) {
        if (pack.owners[id] && pack.owners[id] !== student.code) {
          errors.push('다른 학생 내용 섞임: ' + id + '은 ' + pack.owners[id] + '의 근거입니다.');
        }
      });
      const found = flags(text, mine.length > 0, pack.rules);
      if (copiedSheet(text, student.evidence || [])) found.push('기록지와 15자 이상 같음');
      if (mine.length && mine.length < ids.length) found.unshift('없는 근거 번호');
      return { text: text, evidence: mine, flags: found };
    }).filter(function (s) { return s.text; });

    const texts = function (v) { return (Array.isArray(v) ? v : []).filter(function (x) { return typeof x === 'string' && x.trim(); }); };
    const missing = texts(result.missing);
    const excluded = (Array.isArray(result.excluded) ? result.excluded : []).filter(function (x) {
      return x && pack.owners[x.evidence] === student.code;
    }).map(function (x) { return { evidence: String(x.evidence), reason: String(x.reason || '') }; });
    const text = sentences.map(function (s) { return s.text; }).join(' ');
    const size = length(text, student);
    if (!sentences.length) errors.push(missing.length ? '근거가 부족해 문장을 쓰지 못했습니다.' : '문장이 없습니다.');
    sentences.forEach(function (s, i) {
      s.flags.forEach(function (f) { problems.push((i + 1) + '번째 문장 - ' + f); });
    });
    if (size.state === 'over' || (size.state === 'short' && !missing.length)) problems.push(size.guide);
    return {
      errors: errors.filter(function (e, i) { return errors.indexOf(e) === i; }), problems: problems,
      text: text, sentences: sentences, missing: missing, excluded: excluded, size: size
    };
  }

  /* 요청 파일에서 근거ID → 학생코드 표를 만든다. */
  function owners(students) {
    const out = {};
    students.forEach(function (s) { s.evidence.forEach(function (e) { out[e.id] = s.code; }); });
    return out;
  }

  return {
    count: count, hash: hash, extract: extract, length: length, banned: banned, flags: flags, student: student, owners: owners,
    commonWords: commonWords, shape: shape, similar: similar, repeated: repeated, copied: copied, copiedSheet: copiedSheet, issues: issues
  };
})();

if (typeof module !== 'undefined') module.exports = Check;
