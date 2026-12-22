import fs from 'node:fs';
import path from 'node:path';

// Keep the same font cuts on every machine. Only the artwork process fetches
// fonts. The popup preview can only access its own local origin.
async function fontFace(family, weight, src) {
  const response = await fetch('https://fonts.gstatic.com/s/' + src);
  if (!response.ok) throw new Error('Could not load ' + family);
  const data = Buffer.from(await response.arrayBuffer()).toString('base64');
  return `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/ttf;base64,${data})}`;
}

export async function renderGallery(browser, repo, product, destination) {
  const font = (
    await Promise.all([
      fontFace(
        'Bricolage Grotesque',
        800,
        'bricolagegrotesque/v10/3y9U6as8bTXq_nANBjzKo3IeZx8z6up5BeSl5jBNz_19PpbpMXuECpwUxJBOm_OJWiaaD30YfKfjZZoLvZvlyM0.ttf'
      ),
      fontFace('DM Sans', 500, 'dmsans/v17/rP2tp2ywxg089UriI5-g4vlH9VoD8CmcqZG40F9JadbnoEwAkJxhTg.ttf')
    ])
  ).join('\n');
  const png = (f) =>
    'data:image/png;base64,' + fs.readFileSync(path.join(product, f + '.png')).toString('base64');
  const image = (f) => `<img alt="" class="shot" src="${png(f)}">`;
  const title = (h, sub) => `<section><h1>${h}</h1><p>${sub}</p></section>`;
  const exportHero = (h, f) => `<div class="full"><h1>${h}</h1>${image(f)}</div>`;
  const designs = [
    [
      '01-schedule',
      'dark',
      'Sample schedule',
      title('From PUP SIS<br>to Google<br>Calendar', 'Import a semester of classes without typing them in.') +
        image('popup-week-grid')
    ],
    [
      '02-check-and-color',
      'light',
      'Sample class',
      title('Pick a color<br>for each class', 'Click a class to edit its color, label or meeting time.') +
        image('popup-editor')
    ],
    [
      '03-event-preview',
      'light',
      'Sample schedule',
      exportHero('Check the events before you import', 'popup-events')
    ],
    ['04-week-image', 'dark', 'Sample schedule', title('Share your<br>week', 'Save the grid and every class meeting in one image for your block chat.') + image('export-week')],
    [
      '05-gwa',
      'light',
      'Sample grades',
      title(
        'Check your<br>GWA',
        'See your estimated Latin honors standing. Your registrar makes the final decision.'
      ) + image('popup-gwa-magna')
    ]
  ];
  const css = `${font}
*{box-sizing:border-box}body{margin:0;font:500 30px/1.33 'DM Sans';background:#f7f2f3;color:#29151a}
main{height:800px;width:1280px;position:relative;overflow:hidden}
.dark{background:#7a0019;color:#fffaf6}
.brand{position:absolute;left:68px;top:62px;display:flex;align-items:center;gap:14px;font:800 38px/1 'Bricolage Grotesque';letter-spacing:-1.45px}
.brand svg{height:53px;width:53px}
.sample{position:absolute;left:68px;bottom:58px;font-size:23px;color:#6e3a45}
.dark .sample{color:#f4d2da}
h1{font:800 80px/.99 'Bricolage Grotesque';letter-spacing:-.038em;color:#7a0019;margin:0}
.dark h1{color:#fffaf6}
section{position:absolute;left:68px;top:50%;transform:translateY(-46%);width:640px}
section p{margin:27px 0 0;max-width:510px;font-size:32px;color:#5a454a;line-height:1.33;text-wrap:pretty}
.dark p{color:#fae7e9}
.shot{display:block;position:absolute;border-radius:22px;box-shadow:0 10px 18px #36121c0b,0 24px 56px #420b1924}
.dark .shot{box-shadow:0 22px 50px #30000d40}
.s1{background:#f3ecee}.s1::before{content:"";position:absolute;inset:0 auto 0 0;width:530px;background:#7a0019;clip-path:polygon(0 0,100% 0,100% 90%,calc(100% - 80px) 100%,0 100%)}.s1::after{content:"";position:absolute;bottom:0;left:450px;width:80px;height:80px;background:#ffbf47;border-radius:24px 0 0 0;clip-path:polygon(0 0,100% 0,0 100%)}.s1 section{width:495px}
.s1 h1{font-size:65px}
main>.shot{top:50%;left:72%;transform:translate(-50%,-50%);max-height:710px;max-width:510px}
.s1>.shot{left:70.7%;max-width:650px;max-height:704px}
.s2>.shot{border-radius:16px}
.s1 p{max-width:422px;font-size:31px}
.s2 h1{font-size:86px}
.s2 p{max-width:482px}
.s4 h1,.s5 h1{font-size:96px}
.s4>.shot{left:71%;max-width:628px;max-height:710px}
.s4 p{max-width:480px}
.s5 p{max-width:525px}
.s3 .brand{top:31px;left:66px;font-size:31px;gap:12px}
.s3 .brand svg{width:40px;height:40px}
.s3 .sample{left:auto;right:66px;top:38px;bottom:auto}
.full{text-align:center;padding-top:114px}
.full h1{font-size:65px;line-height:1.06}
.full .shot{position:static;margin:34px auto 0;border-radius:17px;max-height:532px;max-width:1110px}
.s3 h1{font-size:61px}
.s3 .shot{max-width:1100px}
`;
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const thumbs = [];
  for (const [i, [file, tone, sample, html]] of designs.entries()) {
    const logo = fs.readFileSync(
      path.join(repo, 'pupsync', tone === 'dark' ? 'icons/on-maroon.svg' : 'popup/logo.svg'),
      'utf8'
    );
    await page.setContent(
      `<!doctype html><meta charset="UTF-8"><style>${css}</style><main class="${tone} s${i + 1}"><div class="brand">${logo}PUPSync</div><div class="sample">${sample}</div>${html}</main>`
    );
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((im) => im.decode()));
      for (const el of document.querySelectorAll('h1, p, img')) {
        const box = el.getBoundingClientRect();
        if (box.bottom > innerHeight || box.right > innerWidth || box.top < 0 || box.left < 0) {
          throw new Error('Gallery element clipped: ' + el.tagName);
        }
      }
    });
    const data = await page.screenshot({ path: path.join(destination, file + '.png') });
    thumbs.push('data:image/png;base64,' + data.toString('base64'));
    console.log('  screenshots/', file);

    // Reuse the opening composition at the website's link preview ratio.
    if (file === '01-schedule') {
      await page.addStyleTag({ content: `
        main { width:1200px; height:630px }
        .s1>.shot { left:72%; max-height:556px; max-width:580px }
        .s1::before { clip-path:polygon(0 0,100% 0,100% 550px,450px 100%,0 100%) }
        .s1 .brand { top:50px }
        .s1 section { transform:translateY(-44%) }
        .s1 .sample { bottom:43px }
      ` });
      await page.locator('main').screenshot({ path: path.join(repo, 'site', 'assets', 'share.png') });
    }
  }
  await page.setViewportSize({ width: 928, height: 1220 });
  await page.setContent(
    `<style>body{background:#eee9e9;display:grid;grid-template-columns:repeat(2,446px);align-content:start;gap:12px;margin:12px}img{display:block;width:100%;border-radius:5px}img:first-child{grid-column:1/3;grid-row:1/2}</style>${thumbs.map((src) => '<img src="' + src + '">').join('')}`
  );
  const preview = await page.evaluate(() => document.images[4].getBoundingClientRect().bottom + 12);
  await page.screenshot({
    path: path.join(repo, 'store', 'gallery-preview.png'),
    clip: { x: 0, y: 0, width: 928, height: Math.ceil(preview) }
  });
}
