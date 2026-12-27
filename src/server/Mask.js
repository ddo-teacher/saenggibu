/*
 * 이름 가리기.
 * 성까지 붙은 이름, 학교명, 연락처는 예외 없이 가린다.
 * 성 없는 이름과 같은 낱말, 학번과 같은 숫자는 교사가 하나씩 고르기 전에는 내보내지 않는다.
 */
App.Mask = (function () {
  const R = App.Repo;
  const LONG_FAMILY = ['남궁', '황보', '제갈', '사공', '선우', '서문', '독고', '동방'];
  /* 설정 시트에 「민감낱말」이 있으면 그것을 쓴다. */
  const SENSITIVE = '학교폭력,학폭,따돌림,왕따,가정폭력,우울,자해,자살,정신과,ADHD,병원,질병,질환,투병,장애,이혼,한부모,조손,기초생활,다문화,임신,상담';
  const PRIVATE = [
    /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    /(?<!\d)\d{6}\s*-\s*[1-8]\d{6}(?!\d)/g,
    /(?<!\d)0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/g
  ];

  function escape(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function givenNames(name) {
    if (/^[가-힣]+$/.test(name)) {
      if (name.length < 2) return [];
      const long = name.length > 2 && LONG_FAMILY.indexOf(name.slice(0, 2)) >= 0;
      return [name.slice(long ? 2 : 1)];
    }
    return name.split(/\s+/).filter(function (p) { return p.length > 1 && p !== name; });
  }

  /* 한 글자 이름은 "솔이가", "솔은"처럼 이름으로 쓰인 모양만 찾는다. */
  function wordRule(word) {
    if (/^\d+$/.test(word)) return new RegExp('(?<!\\d)' + word + '(?!\\d)');
    if (word.length === 1) {
      return new RegExp('(?<![가-힣])' + escape(word) + '(?=(이|아|야)?(가|는|은|를|을|와|과|랑|의|도|에게|한테)?(?![가-힣]))');
    }
    return new RegExp(escape(word), 'i');
  }

  function prepare() {
    /* 지운 학생의 이름도 이름이므로 함께 가린다. */
    const people = R.list('학생', true).filter(function (s) { return s['이름']; }).map(function (s) {
      return { id: s['학생ID'], name: s['이름'].normalize('NFC') };
    });
    const names = {};
    const words = {};
    const add = function (table, key, id) {
      if (!key) return;
      const list = table[key] || (table[key] = []);
      if (list.indexOf(id) < 0) list.push(id);
    };
    people.forEach(function (p) {
      add(names, p.name, p.id);
      givenNames(p.name).forEach(function (w) { add(words, w, p.id); });
    });
    R.list('학적').forEach(function (e) {
      const two = function (v) { return ('0' + v).slice(-2); };
      add(words, e['학년'] + two(e['반']) + two(e['번호']), e['학생ID']);
      if (e['반'].length === 1) add(words, e['학년'] + e['반'] + two(e['번호']), e['학생ID']);
    });
    const longest = function (table) {
      return Object.keys(table).sort(function (a, b) { return b.length - a.length; });
    };
    const schools = (R.readSettings()['학교명'] || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    const others = [];

    function token(ids, own) {
      if (ids.indexOf(own) >= 0) return '[학생]';
      let at = others.indexOf(ids[0]);
      if (at < 0) at = others.push(ids[0]) - 1;
      return '[다른학생' + (at + 1) + ']';
    }

    const nameList = longest(names);
    const wordList = longest(words);
    const schoolList = schools.reduce(function (all, s) {
      const short = s.replace(/등학교$/, '');
      return all.concat(short === s ? [s] : [s, short]);
    }, []).sort(function (a, b) { return b.length - a.length; });

    return {
      hasSchool: schools.length > 0,

      /* decide(word)는 'keep'(이름 아님), 'mask'(이름임), 그 밖(아직 고르지 않음)을 돌려준다. */
      text: function (value, own, decide) {
        let text = String(value).normalize('NFC');
        schoolList.forEach(function (s) { text = text.split(s).join('[학교]'); });
        PRIVATE.forEach(function (rule) { text = text.replace(rule, '[연락처]'); });
        nameList.forEach(function (n) {
          text = text.replace(new RegExp(escape(n), 'gi'), token.bind(null, names[n], own));
        });
        const suspects = [];
        wordList.forEach(function (w) {
          const rule = wordRule(w);
          const plain = text.replace(/\[[^\]]*\]/g, '[]');
          if (!rule.test(plain)) return;
          const choice = decide(w);
          suspects.push({ word: w, choice: choice || '' });
          if (choice === 'mask') text = text.replace(new RegExp(rule.source, rule.flags + 'g'), token.bind(null, words[w], own));
        });
        return { text: text, suspects: suspects };
      },

      /* 내보내기 직전의 마지막 확인. 어떤 경로로든 이름이 남았으면 멈춘다. */
      findName: function (value) {
        const text = JSON.stringify(value).normalize('NFC').toLowerCase();
        return nameList.concat(schoolList).some(function (n) { return text.indexOf(n.toLowerCase()) >= 0; });
      }
    };
  }

  /* 글에 든 민감한 낱말을 찾는 함수를 돌려준다. allowed에 있는 낱말은 넘어간다. 자동 감지는 놓칠 수 있다. */
  function sensitive() {
    const words = (R.readSettings()['민감낱말'] || SENSITIVE).split(',').map(function (w) { return w.trim(); }).filter(Boolean);
    const has = function (text, w) { return text.toUpperCase().indexOf(w.toUpperCase()) >= 0; };
    return function (text, allowed) {
      return words.find(function (w) { return has(text, w) && !(allowed && has(allowed, w)); });
    };
  }

  return { prepare: prepare, sensitive: sensitive };
})();
