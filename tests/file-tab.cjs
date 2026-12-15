async function openTestFile(page, name = 'sample.txt') {
  await page.locator('#desk:visible').waitFor();
  await page.evaluate(async name => {
    const root = await navigator.storage.getDirectory();
    const file = await root.getFileHandle(name, { create: true });
    window.showOpenFilePicker = async () => [file];
  }, name);
  await page.keyboard.press('Control+o');
  await page.locator('#external-tabs [aria-current]', { hasText: name }).waitFor();
}

module.exports = { openTestFile };
