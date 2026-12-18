const { launch } = require('../../tests/browser.cjs');
const { liftPet } = require('../../tests/pet-controls.cjs');
const { cast, draw } = require('./cast.cjs');
const { png } = require('./png.cjs');
const poses = ['idle', 'happy', 'sulk', 'sleep', 'surprise', 'feed', 'special'];
const art = (i, pose) => png(draw(i, pose, 2)).toString('base64');

async function preview() {
  const { context, tab } = await launch('');
  try {
    const page = await tab();
    await liftPet(page);
    const shots = [];
    for (const i of [0, 5, 6]) {
      await page.evaluate(async ([name, data]) => {
        const img = document.getElementById('pet-sprite');
        document.getElementById('pet-habitat').dataset.form = 'preview';
        img.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), ch => ch.charCodeAt(0))], { type: 'image/png' }));
        await img.decode();
        document.getElementById('pet-lcd-name').textContent = name;
      }, [cast[i][0], art(i, 'idle')]);
      shots.push((await page.locator('.pet-lcd').screenshot()).toString('base64'));
    }
    const sheet = await context.newPage();
    await sheet.setViewportSize({ width: 1020, height: 1360 });
    await sheet.setContent('<body style="margin:0;background:#faf7ef;font: bold 18px Malgun Gothic;color:#30233e"></body>');
    await sheet.evaluate(({ items, shots }) => {
      const grid = document.createElement('main');
      grid.style.cssText = 'display:grid;grid-template-columns:110px repeat(7,1fr);align-items:center;text-align:center;padding:25px;row-gap:8px';
      document.body.append(grid);
      function add(text, data) {
        const el = document.createElement(data ? 'img' : 'span');
        if (data) {
          el.src = 'data:image/png;base64,' + data;
          el.style.cssText = 'width:96px;image-rendering:pixelated;margin:auto';
        } else el.textContent = text;
        grid.append(el);
      }
      for (const title of ['친구', '평소', '기쁨', '삐침', '잠', '깜짝', '한입', '버릇']) add(title);
      for (const [name, ...frames] of items) {
        add(name);
        for (const frame of frames) add(null, frame);
      }
      for (const shot of shots) {
        const img = document.createElement('img');
        img.src = 'data:image/png;base64,' + shot;
        img.style.cssText = 'width:312px;margin:12px';
        document.body.append(img);
      }
    }, { items: cast.map(([name], i) => [name, ...poses.map(p => art(i, p))]), shots });
    await sheet.screenshot({ path: 'docs/evolution/pixel-faces.png', fullPage: true });
  } finally {
    await context.close();
  }
}

preview();
