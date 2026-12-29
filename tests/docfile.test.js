const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');

/* 브라우저의 DOMParser 대신 쓰는 작은 해석기(시험용) */
class DOMParser {
  parseFromString(xml) {
    const root = { nodeType: 1, localName: '', childNodes: [] };
    const stack = [root];
    let bad = false;
    for (const m of xml.replace(/<\?.*?\?>/g, '').matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>|([^<]+)/g)) {
      const top = stack[stack.length - 1];
      if (m[4]) { top.childNodes.push({ nodeType: 3, nodeValue: m[4] }); continue; }
      if (m[1]) { stack.pop(); continue; }
      const node = { nodeType: 1, localName: m[2].split(':').pop(), childNodes: [] };
      top.childNodes.push(node);
      if (!m[3]) stack.push(node);
    }
    if (stack.length !== 1 || !root.childNodes.some((n) => n.nodeType === 1)) bad = true;
    return { documentElement: root.childNodes.find((n) => n.nodeType === 1), getElementsByTagName: () => (bad ? [1] : []) };
  }
}

function zip(files, method = 8) {
  const bodies = [], heads = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), raw = Buffer.from(text), data = method ? zlib.deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(method, 8); local.writeUInt16LE(n.length, 26); local.writeUInt16LE(4, 28);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(method, 10); head.writeUInt32LE(data.length, 20);
    head.writeUInt32LE(raw.length, 24); head.writeUInt16LE(n.length, 28); head.writeUInt32LE(at, 42);
    bodies.push(local, n, Buffer.alloc(4), data);
    heads.push(head, n);
    at += 34 + n.length + data.length;
  }
  const dir = Buffer.concat(heads), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...bodies, dir, end]);
}
const file = (name, data) => new File([data], name);

const box = vm.createContext({
  window: { addEventListener() {} }, DOMParser, TextDecoder, DataView, Uint8Array, Response, Blob, DecompressionStream,
  ruleDocText: async () => ['1쪽 글', '', '2쪽 글']
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/client/pages/docfile.js'), 'utf8'), box);
const read = (name, data) => box.docText(file(name, data));

const p = (t) => `<hp:p><hp:run><hp:t>${t}</hp:t></hp:run></hp:p>`;
const cell = (t) => `<hp:tc><hp:subList>${p(t)}</hp:subList></hp:tc>`;
const S0 = `<?xml version="1.0"?><hs:sec>${p('평가계획<hp:tab/>표')}<hp:p><hp:run><hp:ctrl><hp:header><hp:subList>${p('가상학교')}</hp:subList></hp:header></hp:ctrl>
<hp:tbl><hp:tr>${cell('성취기준')}${cell('평가과제')}</hp:tr><hp:tr>${cell('줄<hp:lineBreak/>바꿈')}${cell('회로 제작')}</hp:tr></hp:tbl></hp:run></hp:p></hs:sec>`;

test('HWPX의 문단과 표를 구역 순서대로 읽고 머리말은 뺀다', async () => {
  const files = [['mimetype', 'application/hwp+zip'], ['Contents/section10.xml', `<s>${p('열')}</s>`], ['Contents/section2.xml', `<s>${p('둘')}</s>`], ['Contents/section0.xml', S0]];
  const want = '평가계획 표\n\n성취기준 | 평가과제\n줄 바꿈 | 회로 제작\n\n둘\n\n열';
  for (const method of [8, 0]) {
    const text = await read('계획.hwpx', zip(files, method));
    assert.strictEqual(text.replace(/\n+/g, '\n'), want.replace(/\n+/g, '\n'));
    assert.ok(!text.includes('가상학교'));
  }
});

test('DOCX, PDF, TXT도 읽는다', async () => {
  const docx = '<w:document><w:body><w:p><w:r><w:t>첫 줄</w:t><w:br/><w:t>둘째</w:t></w:r></w:p><w:p><w:r><w:instrText>PAGE</w:instrText></w:r></w:p></w:body></w:document>';
  assert.strictEqual(await read('a.docx', zip([['word/document.xml', docx]])), '첫 줄\n둘째');
  assert.strictEqual(await read('a.PDF', 'x'), '1쪽 글\n\n2쪽 글');
  assert.strictEqual(await read('a.txt', '\ufeff성취기준\r\n\r\n\r\n\r\n과제'), '성취기준\n\n과제');
  assert.strictEqual(await read('a.txt', Buffer.from([0xb0, 0xa1, 0xb3, 0xaa])), '가나');
});

test('읽을 수 없는 파일은 이유를 알려 준다', async () => {
  await assert.rejects(read('a.hwp', 'x'), /HWPX나 PDF로 저장/);
  await assert.rejects(read('a.xlsx', 'x'), /만 읽을 수 있습니다/);
  await assert.rejects(read('a.hwpx', '압축 파일이 아님'), /암호가 걸렸거나/);
  await assert.rejects(read('a.hwpx', zip([['Contents/section0.xml', '깨진 글']])), /암호가 걸렸거나/);
  await assert.rejects(read('a.hwpx', zip([['Contents/header.xml', '<a/>']])), /암호가 걸렸거나/);
  await assert.rejects(read('a.hwpx', zip([['Contents/section0.xml', `<s>${p(' ')}</s>`]])), /글자를 읽지 못했습니다/);
});
