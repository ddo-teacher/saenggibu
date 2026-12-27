/*
 * 종이 기록지 스캔(PRD 5.2). 파일을 나누고 자르는 일은 모두 이 브라우저 안에서 한다.
 * 원본과 잘라 낸 이미지는 서버로 보내지 않으며, 창을 닫으면 사라진다.
 */
const PDF_TOOL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const PDF_FILES = [
  ['pdf.worker.min.js', 'sha512-BbrZ76UNZq5BhH7LL7pn9A4TKQpQeNCHOo65/akfelcIBbcVvYWOFQKPXIrykE3qZxYjmDX573oa4Ywsc7rpTw=='],
  ['pdf.min.js', 'sha512-q+4liFwdPC/bNdhUpZx6aXDx/h77yEQtn4I1slHydcbZK34nLaR3cAeYSJshoxIOq3mjEf7xJE8YWIUHMn+oCQ==']
];
const PDF_CMAPS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/';
const SCAN_MAX = 60;
const SCAN_SIDE = 2200;
const Scan = {};
scanReset();

/* 네모와 붓 자국은 쪽의 가로·세로를 1로 본 값으로 적는다. */
function scanReset() {
  (Scan.pages || []).forEach(function (p) { URL.revokeObjectURL(p.url); });
  Object.assign(Scan, { activityId: '', pages: [], content: null, name: null, at: 0, mode: 'content', absent: {}, made: [], answer: '', report: null, sure: {} });
}

window.addEventListener('beforeunload', function (e) { if (Scan.pages.length) e.preventDefault(); });

/* ---------- 파일 읽기 ---------- */

async function scanPdfTool() {
  if (!window.pdfjsLib) {
    for (const f of PDF_FILES) {
      await new Promise(function (resolve, reject) {
        const s = UI.el('script');
        Object.assign(s, { src: PDF_TOOL + f[0], integrity: f[1], crossOrigin: 'anonymous', referrerPolicy: 'no-referrer' });
        s.onload = resolve;
        s.onerror = function () { s.remove(); reject(new Error('PDF를 여는 도구를 불러오지 못했습니다. 인터넷 연결을 확인하거나, 스캔을 JPG 이미지로 저장해 올려 주세요.')); };
        document.head.appendChild(s);
      });
    }
  }
  return window.pdfjsLib;
}

/* 한글 글꼴의 글자표는 pdf.js와 같은 버전의 자료만 내려받는다. */
async function openPdf(file) {
  const lib = await scanPdfTool();
  const data = new Uint8Array(await file.arrayBuffer());
  try {
    return await lib.getDocument({ data: data, isEvalSupported: false, cMapUrl: PDF_CMAPS, cMapPacked: true }).promise;
  } catch (e) {
    throw new Error('PDF를 열지 못했습니다: ' + file.name + ' (암호가 걸려 있으면 풀고 다시 올려 주세요)');
  }
}

function scanCanvas(width, height) {
  const canvas = UI.el('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

async function scanAddPage(canvas) {
  if (Scan.pages.length >= SCAN_MAX) throw new Error('한 번에 ' + SCAN_MAX + '쪽까지 넣을 수 있습니다.');
  const blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.92); });
  Scan.pages.push({ url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height, content: null, name: null, strokes: [], skip: false, studentId: '' });
  canvas.width = canvas.height = 0;
}

async function scanLoad(files) {
  const list = Array.from(files).sort(function (a, b) { return a.name.localeCompare(b.name, 'ko', { numeric: true }); });
  for (const f of list) {
    if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
      const pdf = await openPdf(f);
      try {
        for (let n = 1; n <= pdf.numPages; n++) {
          UI.say('쪽을 나누는 중입니다. ' + n + ' / ' + pdf.numPages);
          const page = await pdf.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const view = page.getViewport({ scale: SCAN_SIDE / Math.max(base.width, base.height) });
          const canvas = scanCanvas(view.width, view.height);
          /* print로 그리면 창이 가려져 있어도 멈추지 않는다. */
          await page.render({ canvasContext: canvas.getContext('2d'), viewport: view, intent: 'print' }).promise;
          await scanAddPage(canvas);
          page.cleanup();
        }
      } finally {
        pdf.destroy();
      }
    } else {
      let image;
      try {
        image = await createImageBitmap(f);
      } catch (e) {
        throw new Error('읽을 수 없는 파일입니다: ' + f.name + ' (PDF, JPG, PNG를 써 주세요)');
      }
      const scale = Math.min(1, SCAN_SIDE / Math.max(image.width, image.height));
      const canvas = scanCanvas(image.width * scale, image.height * scale);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
      await scanAddPage(canvas);
    }
  }
}

/* ---------- 자르기 ---------- */

function scanImage(page) {
  return new Promise(function (resolve, reject) {
    const image = new Image();
    image.onload = function () { resolve(image); };
    image.onerror = function () { reject(new Error('이미지를 읽지 못했습니다. 스캔 파일을 다시 넣어 주세요.')); };
    image.src = page.url;
  });
}

function scanRect(page, kind) {
  return page[kind] || Scan[kind];
}

function scanStrokes(ctx, page, width, height) {
  ctx.strokeStyle = ctx.fillStyle = '#000';
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = width * 0.025;
  page.strokes.forEach(function (s) {
    ctx.beginPath();
    s.forEach(function (p, i) { ctx[i ? 'lineTo' : 'moveTo'](p.x * width, p.y * height); });
    if (s.length === 1) ctx.lineTo(s[0].x * width + 0.1, s[0].y * height);
    ctx.stroke();
  });
}

/* 고른 칸만 남긴다. 내용 칸에는 붓으로 가린 자국을, code가 있으면 위쪽에 코드를 넣는다. */
async function scanCut(page, kind, maxWidth, code) {
  const image = await scanImage(page);
  const r = scanRect(page, kind);
  const full = scanCanvas(page.width * r.w, page.height * r.h);
  const ctx = full.getContext('2d');
  ctx.translate(-r.x * page.width, -r.y * page.height);
  ctx.drawImage(image, 0, 0, page.width, page.height);
  if (kind === 'content') scanStrokes(ctx, page, page.width, page.height);
  const scale = Math.min(1, maxWidth / full.width);
  const band = code ? 60 : 0;
  const out = scanCanvas(full.width * scale, full.height * scale + band);
  const o = out.getContext('2d');
  o.fillStyle = '#fff';
  o.fillRect(0, 0, out.width, out.height);
  o.drawImage(full, 0, band, full.width * scale, full.height * scale);
  if (code) {
    o.fillStyle = '#000';
    o.font = 'bold 40px sans-serif';
    o.fillText(code, 10, 44);
  }
  return out;
}

/* 화면에 보여 줄 자른 이미지 */
function scanCrop(page, kind, width) {
  const box = UI.box('crop', []);
  if (!scanRect(page, kind)) return box;
  scanCut(page, kind, width).then(function (canvas) { box.replaceChildren(canvas); }, function (e) { box.textContent = e.message; });
  return box;
}

function scanPageOf(activityId, studentId) {
  return Scan.activityId === activityId && Scan.pages.find(function (p) { return !p.skip && p.studentId === studentId && scanRect(p, 'content'); });
}

function scanOverlap(a, b) {
  return !!a && !!b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/* ---------- 화면 ---------- */

function scanPanel(activity, redraw) {
  const root = UI.box('', []);
  if (Scan.loading) {
    root.appendChild(UI.el('p', '스캔을 읽는 중입니다. 다 읽으면 화면이 바뀝니다.', 'muted'));
    return root;
  }
  if (Scan.pages.length && Scan.activityId !== activity.id) {
    root.append(UI.el('p', '다른 활동의 스캔이 열려 있습니다. 그 활동을 고르거나 스캔을 지워 주세요.', 'bad'), scanClear(redraw));
    return root;
  }
  if (!Scan.pages.length) {
    const files = UI.input('', { type: 'file', accept: '.pdf,application/pdf,image/jpeg,image/png', multiple: true });
    files.addEventListener('change', async function () {
      if (!files.files.length) return;
      files.disabled = true;
      Scan.activityId = activity.id;
      Scan.loading = true;
      try {
        await scanLoad(files.files);
        UI.say(Scan.pages.length + '쪽을 읽었습니다.');
      } catch (e) {
        scanReset();
        UI.say(e.message, true);
      }
      Scan.loading = false;
      if (UI.current === 'activity' && Act.tab === 'scan') UI.show('activity');
    });
    root.appendChild(UI.panel('스캔 파일 고르기', [
      UI.el('p', '이 활동의 기록지를 번호순으로 모아 PDF 하나로 스캔하세요. 휴대폰 사진 여러 장도 됩니다. 파일은 이 브라우저 안에서만 열고, 서버·시트·드라이브에 저장하지 않습니다.', 'muted'),
      UI.field('PDF 또는 이미지', files)
    ]));
    return root;
  }
  if (!Scan.pages[Scan.at]) Scan.at = 0;
  root.append(scanEditor(redraw), scanMatch(activity, redraw));
  if (Scan.made.length) root.appendChild(scanMade());
  root.appendChild(scanImport(redraw));
  return root;
}

function scanClear(redraw) {
  return UI.button('스캔 지우기', function () {
    if (!confirm('이 창에 열어 둔 스캔을 지울까요? 저장한 기록지 글은 그대로 남습니다.')) return;
    scanReset();
    redraw();
  });
}

function scanChanged() {
  Scan.sure = {};
  Scan.made = [];
}

/* 한 쪽을 보며 칸을 지정하고 붓으로 가린다. */
function scanEditor(redraw) {
  const page = Scan.pages[Scan.at];
  const canvas = scanCanvas(1, 1);
  canvas.className = 'scan-page';
  canvas.setAttribute('aria-label', (Scan.at + 1) + '쪽. 끌어서 칸을 지정합니다.');
  let image = null;
  let drag = null;
  const paint = function () {
    if (!image) return;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    scanStrokes(ctx, page, canvas.width, canvas.height);
    [['name', '#b45309'], ['content', '#1d5fa8']].forEach(function (k) {
      const r = drag && drag.rect && Scan.mode === k[0] ? drag.rect : scanRect(page, k[0]);
      if (!r) return;
      ctx.strokeStyle = k[1];
      ctx.lineWidth = 4;
      ctx.strokeRect(r.x * canvas.width, r.y * canvas.height, r.w * canvas.width, r.h * canvas.height);
    });
  };
  scanImage(page).then(function (loaded) {
    image = loaded;
    const width = Math.min(1000, page.width);
    canvas.width = width;
    canvas.height = Math.round(width * page.height / page.width);
    paint();
  }, function (e) { UI.say(e.message, true); });
  const point = function (e) {
    const b = canvas.getBoundingClientRect();
    const fit = function (v) { return Math.min(1, Math.max(0, v)); };
    return { x: fit((e.clientX - b.left) / b.width), y: fit((e.clientY - b.top) / b.height) };
  };
  canvas.addEventListener('pointerdown', function (e) {
    if (!image) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    drag = { from: point(e), rect: null };
    if (Scan.mode === 'brush') page.strokes.push([drag.from]);
    paint();
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!drag) return;
    const p = point(e);
    if (Scan.mode === 'brush') page.strokes[page.strokes.length - 1].push(p);
    else drag.rect = { x: Math.min(p.x, drag.from.x), y: Math.min(p.y, drag.from.y), w: Math.abs(p.x - drag.from.x), h: Math.abs(p.y - drag.from.y) };
    paint();
  });
  const finish = function () {
    if (!drag) return;
    const r = drag.rect;
    drag = null;
    if (Scan.mode !== 'brush') {
      if (!r || r.w < 0.03 || r.h < 0.01) { paint(); return; }
      /* 처음 지정한 칸은 모든 장에, 그 뒤에는 보고 있는 장에만 적용한다. */
      if (Scan[Scan.mode]) page[Scan.mode] = r;
      else Scan[Scan.mode] = r;
    }
    scanChanged();
    redraw();
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
  const modes = [['content', '① 내용 칸 지정'], ['name', '② 이름 칸 지정(확인용)'], ['brush', '③ 붓으로 가리기']].map(function (m) {
    const b = UI.button(m[1], function () { Scan.mode = m[0]; redraw(); }, 'tab');
    b.setAttribute('aria-pressed', String(Scan.mode === m[0]));
    return b;
  });
  const go = function (n) { Scan.at = n; redraw(); };
  const before = UI.button('◀ 앞 장', function () { go(Scan.at - 1); });
  const after = UI.button('다음 장 ▶', function () { go(Scan.at + 1); });
  before.disabled = Scan.at === 0;
  after.disabled = Scan.at === Scan.pages.length - 1;
  const tools = [before, UI.el('span', (Scan.at + 1) + ' / ' + Scan.pages.length + '쪽'), after];
  if (Scan.mode !== 'brush' && page[Scan.mode]) {
    tools.push(UI.button('이 칸을 모든 장에 적용', function () {
      Scan[Scan.mode] = page[Scan.mode];
      Scan.pages.forEach(function (p) { p[Scan.mode] = null; });
      scanChanged();
      redraw();
    }));
  }
  if (page.strokes.length) tools.push(UI.button('붓 자국 하나 지우기', function () { page.strokes.pop(); scanChanged(); redraw(); }));
  tools.push(scanClear(redraw));
  return UI.panel('칸 지정과 가리기', [
    UI.el('p', '첫 장에서 학생이 쓴 내용 칸만 끌어서 지정하세요(파란 네모). 처음 지정한 칸은 모든 장에 적용되고, 다른 장에서 다시 그리면 그 장만 바뀝니다. 내용 속에 이름이 있으면 붓으로 칠해 가립니다.', 'muted'),
    UI.el('p', '이름 칸(주황 네모)은 학생이 맞는지 이 화면에서 확인할 때만 쓰고 내려받지 않습니다.', 'muted'),
    UI.box('row', modes), UI.box('row', tools), canvas
  ]);
}

/* 쪽과 학생을 번호순으로 잇고, 이름 칸과 자른 내용을 눈으로 확인한다. */
function scanMatch(activity, redraw) {
  const joined = joinedStudents(activity);
  const students = joined.filter(function (s) { return !Scan.absent[s.id]; });
  const pages = Scan.pages.filter(function (p) { return !p.skip; });
  const parts = [UI.el('h3', '기록지를 내지 않은 학생'), UI.el('p', '불참한 학생은 이미 빠져 있습니다. 참여했지만 기록지가 없는 학생만 체크하세요.', 'muted'),
    UI.box('people', joined.map(function (s) {
      const c = UI.check(s.number + ' ' + s.name, Scan.absent[s.id]);
      c.box.addEventListener('change', function () { Scan.absent[s.id] = c.box.checked; scanChanged(); redraw(); });
      return c;
    }))];
  const same = pages.length === students.length;
  parts.push(UI.el('p', '쓸 쪽 ' + pages.length + '장 · 학생 ' + students.length + '명' + (same ? '' : ' - 수가 다릅니다. 내지 않은 학생이나 쓰지 않을 쪽을 표시해 주세요.'), same ? 'muted' : 'bad'));
  Scan.pages.forEach(function (p) { p.studentId = ''; });
  pages.forEach(function (p, i) { p.studentId = students[i] ? students[i].id : ''; });
  const mixed = pages.filter(function (p) { return scanOverlap(scanRect(p, 'content'), scanRect(p, 'name')); });
  const list = Scan.pages.map(function (p, i) {
    const s = students.find(function (x) { return x.id === p.studentId; });
    const body = [UI.el('strong', (i + 1) + '쪽 → ' + (p.skip ? '쓰지 않음' : s ? s.number + ' ' + s.name : '학생 없음'), p.skip || s ? '' : 'bad')];
    if (!p.skip) {
      if (mixed.indexOf(p) >= 0) body.push(UI.el('p', '내용 칸과 이름 칸이 겹칩니다. 내용 칸을 다시 지정해 주세요.', 'bad'));
      body.push(UI.box('crops', [scanCrop(p, 'name', 300), scanCrop(p, 'content', 600)]));
    }
    body.push(UI.box('row', [
      UI.button('이 장 고치기', function () { Scan.at = i; redraw(); window.scrollTo(0, 0); }),
      UI.button(p.skip ? '다시 쓰기' : '이 장은 쓰지 않음', function () { p.skip = !p.skip; scanChanged(); redraw(); })
    ]));
    return UI.box('item', body);
  });
  parts.push(UI.box('', list));
  const checks = [['match', Scan.name ? '모든 장의 이름 칸과 학생이 맞습니다' : '쪽 순서와 학생이 맞는지 종이와 비교했습니다'], ['clean', '자른 내용에 이름이나 학번이 보이지 않습니다']].map(function (c) {
    const box = UI.check(c[1], Scan.sure[c[0]]);
    box.box.addEventListener('change', function () { Scan.sure[c[0]] = box.box.checked; refresh(); });
    return box;
  });
  const size = UI.input(String(Pack.size), { type: 'number', min: 1, max: 10 });
  const make = UI.button('옮겨 적기 요청 만들기', async function (b) {
    b.disabled = true;
    const count = Math.min(10, Math.max(1, Math.floor(Number(size.value)) || 5));
    Scan.made = [];
    try {
      for (let i = 0; i < pages.length; i += count) {
        const part = pages.slice(i, i + count);
        const r = await UI.call('createTranscribePackage', Object.assign(UI.term(), { activityId: activity.id, studentIds: part.map(function (p) { return p.studentId; }) }));
        Scan.made.push({ made: r, pages: part.map(function (p) { return { page: p, code: r.codes[p.studentId] }; }) });
      }
      UI.say('요청 ' + Scan.made.length + '개를 만들었습니다.');
    } catch (e) {
      UI.say(e.message, true);
    }
    redraw();
  }, 'action');
  const refresh = function () { make.disabled = !Scan.content || !same || mixed.length > 0 || !checks.every(function (c) { return c.box.checked; }); };
  refresh();
  if (!Scan.content) parts.push(UI.el('p', '위에서 내용 칸을 먼저 지정해 주세요.', 'bad'));
  return UI.panel('쪽과 학생 확인', parts.concat(checks, [UI.box('row', [UI.field('한 꾸러미 인원', size), make])]));
}

function scanMade() {
  return UI.panel('만든 요청 ' + Scan.made.length + '개', [
    UI.el('p', '꾸러미마다 클로드 새 채팅을 열고, 이미지를 모두 첨부한 뒤 요청을 붙여넣으세요. 내려받은 이미지는 확인이 끝나면 지우세요. 한꺼번에 내려받을 때 브라우저가 물으면 허용해 주세요.', 'muted')
  ].concat(Scan.made.map(function (m) {
    const text = UI.el('textarea');
    text.rows = 3;
    text.readOnly = true;
    text.value = m.made.text;
    text.setAttribute('aria-label', m.made.packageId + ' 요청 내용');
    return UI.box('item', [UI.el('strong', m.made.packageId + ' · ' + m.pages.length + '명'), UI.box('row', [
      UI.button('이미지 ' + m.pages.length + '장 받기', async function (b) {
        b.disabled = true;
        try {
          for (const p of m.pages) {
            const canvas = await scanCut(p.page, 'content', 1600, p.code);
            const blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.92); });
            saveBlob(m.made.packageId + '-' + p.code + '.jpg', blob);
            await new Promise(function (resolve) { setTimeout(resolve, 300); });
          }
          UI.say('이미지 ' + m.pages.length + '장을 내려받았습니다. 이름이 보이지 않는지 한 번 더 확인해 주세요.');
        } catch (e) {
          UI.say(e.message, true);
        }
        b.disabled = false;
      }, 'action'),
      copyButton('요청 복사(클로드 채팅)', text),
      UI.button('요청 파일 받기(클로드 코드)', function () { saveFile(m.made.packageId + '.json', m.made.file); })
    ]), text]);
  })));
}

function scanImport(redraw) {
  const text = UI.el('textarea');
  text.rows = 4;
  text.value = Scan.answer;
  text.addEventListener('input', function () { Scan.answer = text.value; });
  const files = UI.input('', { type: 'file', accept: '.json,application/json', multiple: true });
  const run = async function (texts) {
    Scan.report = Scan.report || [];
    try {
      for (const t of texts) {
        const r = await UI.call('importResult', { text: t });
        Scan.report = Scan.report.concat(r.report);
      }
      Scan.answer = '';
      UI.say('결과를 가져왔습니다. 「2. 기록지 입력」에서 원본과 비교해 확인해 주세요.');
    } catch (e) {
      UI.say(e.message, true);
    }
    if (UI.current === 'activity') UI.show('activity');
  };
  files.addEventListener('change', async function () {
    const all = [];
    for (const f of files.files) all.push(await f.text());
    if (all.length) run(all);
  });
  const parts = [UI.field('클로드의 답을 붙여넣으세요', text), UI.box('row', [
    UI.button('결과 가져오기', function (b) { b.disabled = true; run([text.value]); }, 'action'), UI.field('결과 파일 올리기(여러 개 가능)', files)
  ])];
  if (Scan.report) {
    parts.push(UI.table(['학생', '결과', '확인할 점'], Scan.report.map(function (x) { return [x.name, x.state, x.notes.join(' ')]; })),
      UI.button('원본과 비교하러 가기', function () { Act.tab = 'sheets'; UI.show('activity'); }, 'action'));
  }
  return UI.panel('옮겨 적은 결과 가져오기', parts);
}
