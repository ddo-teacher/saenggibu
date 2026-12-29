/*
 * 평가계획서 파일(HWPX, PDF, DOCX, TXT)에서 글자만 꺼낸다(PRD 5.1).
 * 이 브라우저 안에서만 읽으며 파일은 서버로 보내지 않는다.
 */
const DOC_MAX = 50 * 1024 * 1024;

/* 상자를 빗나가 놓은 파일 때문에 화면이 바뀌어 쓰던 글이 사라지지 않게 한다. */
['dragover', 'drop'].forEach(function (type) {
  window.addEventListener(type, function (e) {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).indexOf('Files') >= 0) e.preventDefault();
  });
});

/* 파일을 끌어다 놓거나 고르는 상자. take에 고른 파일들을 넘긴다. */
function fileDrop(note, label, options, take) {
  const file = UI.input('', Object.assign({ type: 'file' }, options));
  file.addEventListener('change', function () { if (file.files.length) take(Array.from(file.files)); });
  const drop = UI.box('drop', [UI.el('p', note), UI.field(label, file)]);
  drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('on'); });
  drop.addEventListener('dragleave', function () { drop.classList.remove('on'); });
  drop.addEventListener('drop', function (e) {
    e.preventDefault();
    drop.classList.remove('on');
    if (e.dataTransfer.files.length) take(Array.from(e.dataTransfer.files));
  });
  return drop;
}

async function docText(file) {
  const kind = (/\.([a-z]+)$/i.exec(file.name) || ['', ''])[1].toLowerCase();
  if (kind === 'hwp') throw new Error('예전 한글(HWP) 파일은 읽을 수 없습니다. 한글에서 「다른 이름으로 저장하기」로 HWPX나 PDF로 저장한 뒤 넣어 주세요: ' + file.name);
  if (['hwpx', 'pdf', 'docx', 'txt'].indexOf(kind) < 0) throw new Error('HWPX, PDF, DOCX, TXT 파일만 읽을 수 있습니다: ' + file.name);
  if (file.size > DOC_MAX) throw new Error('50MB보다 큰 파일은 읽을 수 없습니다: ' + file.name);
  let text;
  if (kind === 'pdf') text = (await ruleDocText(file)).join('\n');
  else if (kind === 'txt') text = docDecode(await file.arrayBuffer());
  else {
    try {
      text = await docZipText(await file.arrayBuffer(), kind);
    } catch (e) {
      throw new Error('파일을 열지 못했습니다: ' + file.name + ' (암호가 걸렸거나 배포용 문서이면 PDF로 저장해 넣어 주세요)');
    }
  }
  text = text.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new Error('글자를 읽지 못했습니다: ' + file.name + ' (스캔한 이미지로 된 파일은 읽을 수 없습니다)');
  return text;
}

/* 메모장 파일은 UTF-8이 아니면 예전 한글 방식으로 읽는다. */
function docDecode(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch (e) {
    return new TextDecoder('euc-kr').decode(buffer);
  }
}

/* HWPX와 DOCX는 XML을 묶은 압축 파일이다. */
async function docZipText(buffer, kind) {
  const want = kind === 'hwpx' ? /^Contents\/section(\d+)\.xml$/i : /^word\/document(\d*)\.xml$/i;
  const parts = docZipList(buffer).filter(function (e) { return want.test(e.name); })
    .sort(function (a, b) { return Number(want.exec(a.name)[1]) - Number(want.exec(b.name)[1]); });
  if (!parts.length) throw new Error('본문 없음');
  const out = [];
  for (const p of parts) {
    const xml = new DOMParser().parseFromString(await docUnzip(buffer, p), 'application/xml');
    if (xml.getElementsByTagName('parsererror').length) throw new Error('본문을 읽지 못함');
    out.push(docWalk(xml.documentElement));
  }
  return out.join('\n');
}

function docZipList(buffer) {
  const v = new DataView(buffer);
  let end = v.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('압축 파일이 아님');
  const list = [];
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error('목록이 깨짐');
    const nameSize = v.getUint16(at + 28, true);
    list.push({
      name: new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameSize)),
      method: v.getUint16(at + 10, true), packed: v.getUint32(at + 20, true), size: v.getUint32(at + 24, true), start: v.getUint32(at + 42, true)
    });
    at += 46 + nameSize + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return list;
}

async function docUnzip(buffer, entry) {
  if (entry.size > DOC_MAX || (entry.method !== 0 && entry.method !== 8)) throw new Error('풀 수 없음');
  const v = new DataView(buffer);
  const from = entry.start + 30 + v.getUint16(entry.start + 26, true) + v.getUint16(entry.start + 28, true);
  const bytes = new Uint8Array(buffer, from, entry.packed);
  if (entry.method === 0) return new TextDecoder().decode(bytes);
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
}

/*
 * HWPX와 DOCX는 문단(p), 글자(t), 표의 줄(tr)과 칸(tc)의 태그 이름이 같다.
 * 머리말·꼬리말(학교명이 자주 들어감), 메모, 겹쳐 저장된 내용은 뺀다.
 */
const DOC_SKIP = ['header', 'footer', 'fieldBegin', 'hiddenComment', 'Fallback'];

function docWalk(node, inText) {
  if (node.nodeType === 3 || node.nodeType === 4) return inText ? node.nodeValue : '';
  if (node.nodeType !== 1 || DOC_SKIP.indexOf(node.localName) >= 0) return '';
  const name = node.localName;
  if (name === 'lineBreak' || name === 'br') return '\n';
  if (name === 'tab' || name === 'fwSpace' || name === 'nbSpace') return ' ';
  const inner = Array.from(node.childNodes).map(function (c) { return docWalk(c, inText || name === 't'); }).join('');
  if (name === 'p') return inner + '\n';
  if (name === 'tc') return inner.trim().replace(/\s*\n\s*/g, ' ') + ' | ';
  if (name === 'tr') return inner.replace(/ \| $/, '') + '\n';
  if (name === 'tbl') return '\n' + inner;
  return inner;
}
