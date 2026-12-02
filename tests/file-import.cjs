const assert = require('node:assert/strict');
const {openSection, selectFolder} = require('./browser.cjs');

const folder = '인코딩 문서';

function disk(page, action, filename, value) {
  return page.evaluate(async ({folder, action, filename, value}) => {
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, {create: true});
    if (action === 'list') return Array.fromAsync(directory.keys());
    const handle = await directory.getFileHandle(filename, {create: action === 'write'});
    if (action === 'read') return Array.from(new Uint8Array(await (await handle.getFile()).arrayBuffer()));
    const stream = await handle.createWritable();
    await stream.write(typeof value === 'string' ? value : Uint8Array.from(value));
    await stream.close();
  }, {folder, action, filename, value});
}

// Node decodes the KS X 1001 part of CP949, which is enough to build fixture bytes for common Hangul.
function cp949Fixture(text) {
  const decoder = new TextDecoder('euc-kr');
  const table = new Map();
  for (let lead = 0xa1; lead <= 0xfe; lead++) {
    for (let trail = 0xa1; trail <= 0xfe; trail++) {
      const char = decoder.decode(Uint8Array.of(lead, trail));
      if (char.length === 1 && char !== '�' && !table.has(char)) table.set(char, [lead, trail]);
    }
  }
  return Array.from(text).flatMap(char => char.codePointAt(0) < 0x80 ? [char.codePointAt(0)] : table.get(char));
}

function isUtf8(bytes) {
  try { new TextDecoder('utf-8', {fatal: true}).decode(Uint8Array.from(bytes)); return true; }
  catch { return false; }
}

async function openDocument(page, name) {
  await openSection(page, 'memo-search');
  await page.locator('#archive-search').fill('');
  const row = page.locator('#archive-list button').filter({has: page.getByText(name, {exact: true})});
  if (await row.getAttribute('aria-expanded') !== 'true') await row.click();
  await page.waitForFunction(name => document.querySelector('#detail-path').textContent === name, name);
}

async function memoByPath(page, path) {
  const memos = await page.evaluate(async () => (await (await import('./vault.js')).transact()).memos);
  return memos.find(memo => memo.documentPath === path);
}

async function checkEncodingsAndImport(session) {
  const page = await session.tab('2031-05-12', null);
  const ansi = '윈도우 메모장에서 쓴 첫 줄\r\n둘째 줄\r\n';
  const ansiBytes = cp949Fixture(ansi);
  try {
    await page.locator('#choose-first-folder').waitFor();
    assert.equal(isUtf8(ansiBytes), false);
    await disk(page, 'write', 'ANSI 메모.txt', ansiBytes);
    await disk(page, 'write', '깨진 인코딩.txt', [0x80, 0x80, 0x41]);
    await disk(page, 'write', '바이너리.md', 'abc\0def');
    await disk(page, 'write', '큰 문서.md', 'a'.repeat(4 * 1024 * 1024 + 1));
    await selectFolder(page, folder);

    await openDocument(page, 'ANSI 메모.txt');
    assert.match(await page.locator('#detail-original').textContent(), /윈도우 메모장에서 쓴 첫 줄[\r\n]+둘째 줄/);
    await page.locator('#document-problems').waitFor();
    assert.equal(await page.locator('#document-problems-summary').textContent(), '읽지 못한 폴더 문서 3개');
    const problems = await page.locator('#document-problem-list li').allTextContents();
    assert.equal(problems.length, 3);
    assert.match(problems.find(line => line.startsWith('깨진 인코딩.txt')), /CP949/);
    assert.match(problems.find(line => line.startsWith('바이너리.md')), /널 문자/);
    assert.match(problems.find(line => line.startsWith('큰 문서.md')), /4 MiB/);
    console.log('PASS  CP949 folder documents open and unreadable documents are listed with reasons');

    // 똠 and 똠방각하 sit in the UHC extension of CP949, beyond the KS X 1001 table.
    await page.locator('#edit-memo').click();
    await page.locator('#edit-input').fill('수정한 첫 줄\n똠방각하 ① 漢字\n');
    await page.locator('#edit-save').click();
    await page.locator('#edit-form').waitFor({state: 'hidden'});
    const written = await disk(page, 'read', 'ANSI 메모.txt');
    assert.equal(isUtf8(written), false);
    const decoded = await page.evaluate(bytes => new TextDecoder('euc-kr', {fatal: true}).decode(Uint8Array.from(bytes)), written);
    assert.equal(decoded, '수정한 첫 줄\r\n똠방각하 ① 漢字\r\n');

    await page.locator('#edit-memo').click();
    await page.locator('#edit-input').fill('이모지는 CP949에 없어요 😀\n');
    await page.locator('#edit-save').click();
    await page.locator('#detail-status').filter({hasText: 'CP949(ANSI)'}).waitFor();
    assert.match(await page.locator('#detail-status').textContent(), /「😀」/);
    assert.equal(await page.locator('#edit-input').inputValue(), '이모지는 CP949에 없어요 😀\n');
    assert.deepEqual(await disk(page, 'read', 'ANSI 메모.txt'), written);
    await page.locator('#edit-cancel').click();
    console.log('PASS  CP949 edits keep the encoding and CRLF, and characters outside CP949 are refused');

    const oldTime = Date.UTC(2019, 2, 4, 3);
    await page.evaluate(({ansi, oldTime}) => {
      window.showOpenFilePicker = async () => [
        new File(['# 옛 메모\n\n예전에 쓴 글\n'], '옛 메모.md', {lastModified: oldTime}),
        new File([Uint8Array.from(ansi)], '같은 내용.txt', {lastModified: oldTime}),
        new File(['png'], '사진.png', {lastModified: oldTime})
      ].map(file => ({getFile: async () => file}));
    }, {ansi: await disk(page, 'read', 'ANSI 메모.txt'), oldTime});
    await page.locator('#import-files').click();
    await page.locator('#home-status').filter({hasText: '파일 1개를'}).waitFor();
    const status = await page.locator('#home-status').textContent();
    assert.match(status, /같은 내용\.txt\(이미 폴더에 있음\)/);
    assert.match(status, /사진\.png\(지원하지 않는 형식\)/);
    assert.equal(Buffer.from(await disk(page, 'read', '옛 메모.md')).toString('utf8'), '# 옛 메모\n\n예전에 쓴 글\n');
    const imported = await memoByPath(page, '옛 메모.md');
    assert.equal(imported.createdOn, '2019-03-04');
    assert.equal(imported.createdAt, oldTime);
    assert.ok(!(await disk(page, 'list')).includes('같은 내용.txt'));

    // A source date later than the copy still wins, and the stale status from the first import is cleared first.
    const laterTime = Date.now() + 3 * 24 * 60 * 60 * 1000;
    await page.locator('#home-status').evaluate(node => { node.textContent = ''; });
    await page.evaluate(laterTime => {
      window.showOpenFilePicker = async () => [new File(['이름만 같은 다른 글\n'], '옛 메모.md', {lastModified: laterTime})]
        .map(file => ({getFile: async () => file}));
    }, laterTime);
    await page.locator('#import-files').click();
    await page.locator('#home-status').filter({hasText: '파일 1개를'}).waitFor();
    assert.equal(Buffer.from(await disk(page, 'read', '옛 메모 (2).md')).toString('utf8'), '이름만 같은 다른 글\n');
    assert.equal(Buffer.from(await disk(page, 'read', '옛 메모.md')).toString('utf8'), '# 옛 메모\n\n예전에 쓴 글\n');
    assert.equal((await memoByPath(page, '옛 메모 (2).md')).createdAt, laterTime);
    console.log('PASS  picked files are copied unchanged with their dates; duplicates, names and formats are handled');

    const dropTime = Date.UTC(2020, 4, 6, 3);
    await page.locator('#home-status').evaluate(node => { node.textContent = ''; });
    const prevented = await page.evaluate(dropTime => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['끌어다 놓은 메모\n'], '끌어온 메모.txt', {lastModified: dropTime}));
      const target = document.querySelector('#memo-input');
      const over = new DragEvent('dragover', {dataTransfer: transfer, bubbles: true, cancelable: true});
      target.dispatchEvent(over);
      const drop = new DragEvent('drop', {dataTransfer: transfer, bubbles: true, cancelable: true});
      target.dispatchEvent(drop);
      return over.defaultPrevented && drop.defaultPrevented;
    }, dropTime);
    assert.equal(prevented, true);
    await page.locator('#home-status').filter({hasText: '파일 1개를'}).waitFor();
    assert.equal(await page.locator('#memo-input').inputValue(), '');
    assert.equal((await memoByPath(page, '끌어온 메모.txt')).createdOn, '2020-05-06');
    await openDocument(page, '끌어온 메모.txt');
    console.log('PASS  dropped files are imported instead of replacing the page');

    // A deleted memo keeps a removed binding on its path; a new copy must not land there.
    await page.evaluate(async () => (await import('./vault.js')).transact(state => {
      state.memos = state.memos.filter(memo => memo.documentPath !== '끌어온 메모.txt');
    }));
    await page.evaluate(async folder => {
      const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
      await directory.removeEntry('끌어온 메모.txt');
    }, folder);
    await page.evaluate(() => {
      window.showOpenFilePicker = async () => [new File(['다시 가져온 메모\n'], '끌어온 메모.txt')].map(file => ({getFile: async () => file}));
    });
    await page.locator('#home-status').evaluate(node => { node.textContent = ''; });
    await page.locator('#import-files').click();
    await page.locator('#home-status').filter({hasText: '파일 1개를'}).waitFor();
    assert.ok(!(await disk(page, 'list')).includes('끌어온 메모.txt'));
    assert.equal((await memoByPath(page, '끌어온 메모 (2).txt')).text, '다시 가져온 메모\n');
    console.log('PASS  imports avoid paths held by deleted memos');
  } finally {
    await page.close();
  }
}

module.exports = {checkEncodingsAndImport};
