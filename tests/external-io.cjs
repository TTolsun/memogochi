const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkExternalIO() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const results = await page.evaluate(async () => {
      const { readExternalFile, saveExternalFile } = await import('./external-file.js');
      const { encodeCp949, MAX_DOCUMENT_BYTES } = await import('./documents.js');
      const root = await navigator.storage.getDirectory();
      const file = await root.getFileHandle('external.js', { create: true });
      async function write(data) {
        const stream = await file.createWritable();
        await stream.write(data);
        await stream.close();
      }
      async function rejected(fn) {
        try { await fn(); return false; }
        catch (error) { return Boolean(error.message); }
      }
      const results = {};
      for (const [name, encode, ending] of [
        ['UTF-8', value => new TextEncoder().encode('\uFEFF' + value), '\r\n'],
        ['CP949', encodeCp949, '\r'],
        ['UTF-16', value => new Uint16Array([0xfeff, ...value.split('').map(c => c.charCodeAt(0))]), '\n']
      ]) {
        await write(encode('한글' + ending));
        const opened = await readExternalFile(file);
        const updated = await saveExternalFile(opened, '다음\n');
        await saveExternalFile(updated, '그다음\n');
        const actual = new Uint8Array(await (await file.getFile()).arrayBuffer());
        const expected = new Uint8Array(encode('그다음' + ending).buffer);
        results[name] = opened.text === '한글\n' && expected.length === actual.length &&
          actual.every((byte, index) => byte === expected[index]);
      }

      await write('first');
      const original = await readExternalFile(file);
      await write('other');
      results.conflict = await rejected(() => saveExternalFile(original, 'mine')) && await (await file.getFile()).text() === 'other';
      const large = 'a'.repeat(MAX_DOCUMENT_BYTES + 1);
      await write(large);
      await saveExternalFile(await readExternalFile(file), large + '한');
      results.large = (await readExternalFile(file)).text === large + '한';
      for (const [key, data] of [
        ['binary', 'text\0data'], ['mixed', 'a\r\nb\n'],
        ['vault', JSON.stringify({ format: 2, mode: 'plain', revision: 1, epoch: 1 })]
      ]) {
        await write(data);
        results[key] = await rejected(() => readExternalFile(file));
      }
      return results;
    });
    for (const [key, passed] of Object.entries(results)) assert.ok(passed, key);
    console.log('PASS  external file encoding, line endings, consecutive saves, conflicts and unsafe inputs');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkExternalIO };
