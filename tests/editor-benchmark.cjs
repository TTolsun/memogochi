// Run separately from verify.cjs. Each sample uses a fresh, disposable profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { launch } = require('./browser.cjs');

const MiB = 1024 * 1024;
const root = path.resolve(__dirname, '..');
const sizes = [1, 10, 50, 100];
const workingTree = process.argv.includes('--working-tree');

async function sample(extension, size) {
  const session = await launch('', extension);
  const errors = [];
  try {
    const page = await session.tab(null, null);
    page.setDefaultTimeout(90000);
    page.on('pageerror', error => errors.push(error.message));
    await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    const browser = await page.evaluate(async bytes => {
      const handle = await (await navigator.storage.getDirectory()).getFileHandle('benchmark.txt', { create: true });
      const writer = await handle.createWritable();
      const line = 'example data '.padEnd(511, 'a') + '\n';
      const chunk = line.repeat(2048);
      for (let n = 0; n < bytes; n += chunk.length) {
        await writer.write(n + chunk.length === bytes ? chunk.slice(0, -7) + 'needle\n' : chunk);
      }
      await writer.close();
      if ((await handle.getFile()).size !== bytes) throw new Error('Wrong fixture size');
      window.showOpenFilePicker = async () => {
        window.start = performance.now();
        return [handle];
      };
      window.elapsed = () => new Promise(resolve => requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(Math.round(performance.now() - window.start)))));
      return navigator.userAgent.match(/Chrome\/[\d.]+/)[0];
    }, size * MiB);
    const result = { browser, size };
    // Keep historical MEMO_BENCH_REF runs comparable across editor layouts.
    const legacy = await page.locator('#external-input').count() > 0;
    const inputSelector = legacy ? '#external-input' : '#edit-input';
    const find = legacy ? '#external-' : '#';
    await page.keyboard.press('Control+o');
    await page.waitForFunction(() => document.querySelector('#external-error').textContent ||
      document.querySelector(':is(#edit-form, #external-workspace, #external-dialog) .cm-content:focus .cm-line'));
    result.openMs = await page.evaluate(() => window.elapsed());
    const error = await page.textContent('#external-error');
    if (error) {
      assert.ok(process.env.MEMO_BENCH_REF && !workingTree && size > 4 && error.includes('4 MiB'), error);
      result.rejected = error;
    } else {
      const input = [];
      // Replace the first three characters to stay at exactly the original byte size.
      await page.locator(inputSelector).evaluate(field => field.setSelectionRange(0, 3));
      for (const letter of 'xyz') {
        await page.evaluate(() => {
          window.start = NaN;
          document.addEventListener('beforeinput', () => { window.start = performance.now(); },
            { once: true, capture: true });
        });
        await page.keyboard.insertText(letter);
        const ms = await page.evaluate(() => window.elapsed());
        assert.ok(Number.isFinite(ms));
        input.push(ms);
      }
      result.inputMs = input;
      assert.ok(await page.locator(inputSelector).evaluate((field, bytes) => {
        const text = field.value;
        return text.length === bytes && text.startsWith('xyz') && text.endsWith('needle\n');
      }, size * MiB));
      await page.keyboard.press('Control+f');
      await page.locator(find + 'find-text:focus').evaluate(node => {
        node.addEventListener('input',
          () => { window.start = performance.now(); }, { once: true, capture: true });
      });
      await page.keyboard.insertText('needle');
      await page.waitForFunction(selector => {
        const count = document.querySelector(selector).textContent;
        return count && !count.includes('검색 중');
      }, find + 'find-count');
      result.searchMs = await page.evaluate(() => window.elapsed());
      result.matches = await page.textContent(find + 'find-count');
      assert.equal(result.matches, '1곳');
      await page.click(find + 'close-find');
      await page.locator(inputSelector).evaluate(field => field.focus());
      await page.locator('#external-tabs [data-dirty]').waitFor({ state: 'attached' });
      await page.evaluate(() => {
        document.addEventListener('keydown', () => { window.start = performance.now(); }, { capture: true, once: true });
      });
      await page.keyboard.press('Control+s');
      await page.waitForFunction(() => !document.querySelector('#external-tabs [data-dirty]') ||
        document.querySelector('#external-error').textContent);
      result.saveMs = await page.evaluate(() => window.elapsed());
      assert.equal(await page.textContent('#external-error'), '');

      // Reopen without retaining the editor's buffer. Verify all characters in 1 MiB chunks.
      await page.reload();
      await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
      await page.evaluate(() => {
        window.showOpenFilePicker = async () => [await (await navigator.storage.getDirectory()).getFileHandle('benchmark.txt')];
      });
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => document.querySelector('#external-error').textContent ||
        document.querySelector(':is(#edit-form, #external-workspace, #external-dialog) .cm-content:focus .cm-line'));
      assert.equal(await page.textContent('#external-error'), '');
      result.verified = await page.locator(inputSelector).evaluate((field, bytes) => {
        const text = field.value;
        if (text.length !== bytes) return false;
        const chunk = ('example data '.padEnd(511, 'a') + '\n').repeat(2048);
        for (let n = 0; n < bytes; n += chunk.length) {
          let expected = n === 0 ? 'xyz' + chunk.slice(3) : chunk;
          if (n + chunk.length === bytes) expected = expected.slice(0, -7) + 'needle\n';
          if (!text.startsWith(expected, n)) return false;
        }
        return true;
      }, size * MiB);
      assert.equal(result.verified, true);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log(JSON.stringify(result));
  } finally {
    await session.context.close();
  }
}

async function run() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'memo-benchmark-'));
  try {
    if (workingTree) {
      console.log('Working tree', process.version, os.platform(), os.cpus()[0].model);
      for (const size of sizes) await sample(path.join(root, 'extension'), size);
      return;
    }
    const ref = process.env.MEMO_BENCH_REF || 'HEAD';
    const revision = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'],
      { cwd: root, encoding: 'utf8' }).trim();
    console.log(revision, process.version, os.platform(), os.cpus()[0].model);
    const archive = path.join(temp, 'source.tar');
    execFileSync('git', ['archive', '-o', archive, revision, 'extension'], { cwd: root });
    execFileSync('tar', ['-xf', archive, '-C', temp]);
    const extension = path.join(temp, 'extension');
    for (const size of sizes) await sample(extension, size);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
