const { chromium } = require('../../tests/node_modules/playwright-core');
const { cast, draw } = require('./cast.cjs');

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.MEMO_CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 990, height: 1060 } });
    await page.evaluate(items => {
      const canvas = document.createElement('canvas');
      canvas.width = 990;
      canvas.height = 1060;
      document.body.style.margin = '0';
      document.body.append(canvas);
      const ctx = canvas.getContext('2d');
      const ink = '#30233e';
      function rect(x, y, w, h, color) {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
      }
      function label(text, x, y, size, color = ink, bold = true) {
        ctx.font = (bold ? 'bold ' : '') + size + 'px "Malgun Gothic", sans-serif';
        ctx.fillStyle = color;
        ctx.fillText(text, x, y);
      }
      rect(0, 0, 990, 1060, '#faf7ef');
      label('메모고치   /   작은 친구들', 36, 59, 32);
      label('32 × 32 px     •     6배 확대와 원본', 700, 55, 16);
      items.forEach(([name, line, pixels], i) => {
        const row = Math.floor(i / 3);
        const x = 36 + i % 3 * 310;
        const y = 125 + row * 320;
        const accent = ['#9d4924', '#33695f', '#70589b'][row];
        if (!(i % 3)) {
          label(['A    전자완구 속 친구', 'B    엉뚱한 표정', 'C    메모에서 태어난 친구'][row], x, y - 12, 17, accent);
          rect(x + 205, y - 18, 712, 1, accent);
        }
        rect(x, y, 297, 269, ['#ffeaca', '#dbf1e4', '#ece5fa'][row]);
        label('ABC'[row] + (1 + i % 3), x + 16, y + 29, 18, accent);
        pixels.forEach((line, b) => line.forEach((c, a) => {
          if (!c) return;
          rect(x + 52 + a * 6, y + 4 + b * 6, 6, 6, '#' + c);
          rect(x + 248 + a, y + 154 + b, 1, 1, '#' + c);
        }));
        label(name, x + 17, y + 220, 23);
        label(line, x + 17, y + 249, 15, ink, false);
      });
    }, cast.map(([name, line], i) => [name, line, draw(i)]));
    await page.screenshot({ path: 'docs/evolution/pixel-cast.png' });
  } finally {
    await browser.close();
  }
}

main();
