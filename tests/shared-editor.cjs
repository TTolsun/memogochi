const assert = require('node:assert/strict');
const { launch, openSection, selectFolder } = require('./browser.cjs');

async function checkSharedEditor() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.locator('#memo-form .cm-content:focus').waitFor();
    const sources = {
      'Prompt.md': '# Prompt\n사과 배 사과 사과즙\n배',
      '다이어그램.mmd': 'graph TD\nA --> B',
      '다이어그램.puml': '@startuml\nA -> B\n@enduml'
    };
    await page.evaluate(async sources => {
      const root = await navigator.storage.getDirectory();
      const folder = await root.getDirectoryHandle('shared-editor', { create: true });
      for (const [name, text] of Object.entries(sources)) {
        const file = await folder.getFileHandle(name, { create: true });
        const writer = await file.createWritable();
        await writer.write(text);
        await writer.close();
      }
    }, sources);
    await selectFolder(page, 'shared-editor');
    // Preserve both on-disk diagrams, but remove their memo bindings from the archive.
    await page.evaluate(async () => {
      const { transact } = await import('./vault.js');
      await transact(state => {
        state.memos = state.memos.filter(memo => memo.documentPath === 'Prompt.md');
      });
    });
    await page.reload();
    await page.locator('#memo-form .cm-content').waitFor();
    await openSection(page, 'folder-files');
    assert.equal(await page.locator('.archive-entry').count(), 1);
    const input = page.locator('#edit-input');
    const open = async (name, expected = sources[name]) => {
      await page.locator('#file-list').getByRole('button', { name, exact: true }).dblclick();
      await page.waitForFunction(text => document.querySelector('#edit-input').value === text, expected);
      await page.locator('#edit-form .cm-content:focus').waitFor();
      assert.equal(await page.locator('#desk .cm-editor:visible').count(), 1);
      assert.equal(await page.locator('#external-workspace, #external-input, #external-tools, dialog[open]').count(), 0);
      assert.equal(await page.locator('#memo-tabs [aria-current]').count(), 1);
    };
    await open('Prompt.md');
    const shared = await page.evaluateHandle(() =>
      ['#desk-tools', '#edit-form .cm-editor', '#edit-input', '#desk-footer', '#editor-language', '#edit-save']
        .map(selector => document.querySelector(selector)));
    const snapshot = () => page.evaluate(async nodes => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const editor = document.querySelector('#edit-form .cm-editor');
      if (editor !== nodes[1] || nodes.some(node => !node?.isConnected || !node.getClientRects().length)) {
        throw new Error('Switching tabs replaced or hid the main editing controls');
      }
      const style = getComputedStyle(editor.querySelector('.cm-content'));
      const geometry = nodes.slice(0, 4).map(node => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return [x, y, width, height].map(Math.round);
      });
      return { geometry, font: [style.fontFamily, style.fontSize, style.lineHeight] };
    }, shared);
    const layout = await snapshot();
    assert.ok(layout.geometry[1][2] > 400 && layout.geometry[1][3] > 180);
    const press = key => page.keyboard.press(key);
    const drag = async (start, end) => {
      const [a, b] = await input.evaluate(async (field, offsets) => {
        const { EditorView } = await import('./vendor/editor-engine.mjs');
        const view = EditorView.findFromDOM(field.parentElement.querySelector('.cm-content'));
        return offsets.map(offset => {
          const { left, top, bottom } = view.coordsAtPos(offset);
          return { x: left + 1, y: (top + bottom) / 2 };
        });
      }, [start, end]);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 5 });
      await page.mouse.up();
      await page.mouse.move(a.x + 4, a.y);
    };
    const rightClick = async () => {
      await page.mouse.down({ button: 'right' });
      await page.mouse.up({ button: 'right' });
    };
    const hits = color => page.locator('#edit-form .word-' + color).allTextContents();
    const menu = page.locator('.word-menu:popover-open');
    await drag(9, 11);
    assert.deepEqual(await hits('auto'), ['사과']);
    await rightClick();
    await menu.locator('.word-yellow').click();
    await press('ArrowRight');
    assert.deepEqual(await hits('yellow'), ['사과', '사과']);
    await drag(12, 13);
    await rightClick();
    await menu.locator('.word-green').click();
    assert.deepEqual(await hits('green'), ['배', '배']);
    await open('다이어그램.mmd');
    assert.equal(await page.locator('#edit-form .word-hit').count(), 0);
    await open('Prompt.md');
    assert.deepEqual(await hits('yellow'), ['사과', '사과']);
    await drag(9, 11);
    await rightClick();
    await menu.locator('.word-blue').click();
    assert.deepEqual(await hits('blue'), ['사과', '사과']);
    await press('Control+End');
    await page.keyboard.insertText(' 사과');
    assert.deepEqual(await hits('blue'), ['사과', '사과', '사과']);
    await press('Control+z');
    assert.deepEqual(await hits('blue'), ['사과', '사과']);
    await drag(9, 11);
    await rightClick();
    await menu.getByText('이 단어 강조 지우기').click();
    await press('ArrowRight');
    assert.deepEqual(await hits('blue'), []);
    assert.deepEqual(await hits('green'), ['배', '배']);
    await drag(12, 13);
    await rightClick();
    await menu.getByText('모든 강조 지우기').click();
    await press('ArrowRight');
    assert.equal(await page.locator('#edit-form .word-hit').count(), 0);
    assert.equal(await input.inputValue(), sources['Prompt.md']);
    console.log('PASS  drag matches, per-tab colors, recolor and clear without changing text');
    await press('Control+End');
    await page.keyboard.insertText(' draft');
    const promptDraft = sources['Prompt.md'] + ' draft';
    await open('다이어그램.mmd');
    assert.deepEqual(await snapshot(), layout);
    await page.click('#show-preview');
    await page.locator('#detail-preview .diagram-image').waitFor({ timeout: 30000 });
    await page.click('#show-preview');
    await page.locator('#edit-form .cm-content').focus();
    assert.equal(await input.inputValue(), sources['다이어그램.mmd']);
    const client = await session.context.newCDPSession(page);
    await press('Control+End');
    for (const text of ['ㅎ', '하', '한']) {
      await client.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
    }
    await client.send('Input.insertText', { text: '한' });
    const diagramDraft = sources['다이어그램.mmd'] + '한';
    assert.equal(await input.inputValue(), diagramDraft);
    await open('다이어그램.puml');
    assert.deepEqual(await snapshot(), layout);
    await press('Control+z');
    assert.equal(await input.inputValue(), sources['다이어그램.puml']);
    await open('Prompt.md', promptDraft);
    await press('Control+z');
    assert.equal(await input.inputValue(), sources['Prompt.md']);
    await open('다이어그램.mmd', diagramDraft);
    await press('Control+z');
    assert.equal(await input.inputValue(), sources['다이어그램.mmd']);
    await press('Control+y');
    assert.equal(await input.inputValue(), diagramDraft);
    await page.click('#edit-save');
    await page.waitForFunction(async expected => {
      const { folderConnection } = await import('./vault.js');
      const folder = folderConnection().directory;
      const handle = await folder.getFileHandle('다이어그램.mmd');
      return await (await handle.getFile()).text() === expected;
    }, diagramDraft);
    assert.equal(await page.locator('.archive-entry').count(), 1);
    await open('Prompt.md');
    await press('Control+y');
    assert.equal(await input.inputValue(), promptDraft);
    await page.click('#edit-save');
    await page.waitForFunction(async expected => {
      const { folderConnection } = await import('./vault.js');
      const folder = folderConnection().directory;
      const handle = await folder.getFileHandle('Prompt.md');
      return await (await handle.getFile()).text() === expected;
    }, promptDraft);
    // Completing a slow memo save must not replace a file opened meanwhile.
    await press('Control+n');
    await page.fill('#memo-input', '첫 저장 대기');
    await page.evaluate(() => {
      const proto = FileSystemFileHandle.prototype;
      const original = proto.createWritable;
      proto.createWritable = async function(...args) {
        proto.createWritable = original;
        await new Promise(resolve => { window.finishSave = resolve; });
        return original.apply(this, args);
      };
    });
    await press('Control+s');
    await page.waitForFunction(() => Boolean(window.finishSave));
    await page.locator('#external-tabs').getByText('다이어그램.puml', { exact: true }).click();
    await input.fill('저장 중 변경한 다이어그램');
    await page.evaluate(() => window.finishSave());
    await page.waitForFunction(() => !document.querySelector('#memo-save').disabled);
    assert.equal(await input.inputValue(), '저장 중 변경한 다이어그램');
    assert.equal(await page.textContent('#external-tabs [aria-current]'), '다이어그램.puml');
    await page.locator('#memo-tabs').getByText('첫 저장 대기', { exact: true }).click();
    assert.equal(await input.inputValue(), '첫 저장 대기');
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  Prompt and detached diagrams share one editor, geometry, font and controls with independent IME and undo');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkSharedEditor };
