import assert from 'node:assert/strict';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = 'https://game.test';
const destination = 'docs/screenshots';
const desktop = { width: 1440, height: 900 };
const mobile = { width: 430, height: 932 };
const teams = [
  ['晨光小隊', '晴豆', '阿芽'],
  ['飛魚小隊', '泡泡', '小浪'],
  ['松果小隊', '小栗', '阿鹿'],
  ['星河小隊', '阿星', '小滿'],
];
const players = teams.flatMap(([team, ...members]) => members.map(name => ({ team, name })));

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const click = async locator => {
  await locator.waitFor({ state: 'visible' });
  await locator.evaluate(control => {
    if (control.matches(':disabled')) throw Error('操作尚未開放');
    control.click();
  });
};
const enter = (locator, text) => locator.evaluate((field, value) => {
  const prototype = field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}, text);

async function capture(browser) {
  const files = new Set(await readdir('dist', { recursive: true }));
  assert(files.has('index.html') && files.has('offline.js'));
  const context = await browser.newContext({
    locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: desktop, deviceScaleFactor: 2,
    serviceWorkers: 'block', reducedMotion: 'reduce',
  });
  context.setDefaultTimeout(30000);
  let failed = false;
  context.on('page', page => page.on('pageerror', () => { failed = true; }));
  await context.routeWebSocket('**/*', socket => {
    failed = true;
    return socket.close();
  });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1) || 'index.html';
    if (url.origin === origin && files.has(file)) return route.fulfill({ path: `dist/${file}` });
    failed = true;
    return route.abort();
  });

  const images = new Map();
  const shot = async (page, name, target) => {
    await target.waitFor({ state: 'visible' });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(Array.from(document.images, image => image.decode()));
      if (document.documentElement.scrollWidth > innerWidth) throw Error('畫面超出視窗');
    });
    assert(await target.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      return bounds.top >= 0 && bounds.bottom <= innerHeight;
    }));
    const { width, height } = page.viewportSize();
    const isMobile = width === mobile.width;
    const ratio = isMobile ? 2 : 1;
    const png = await page.screenshot({ animations: 'disabled', caret: 'hide', scale: isMobile ? 'device' : 'css' });
    assert(!failed);
    assert.equal(png.readUInt32BE(16), width * ratio);
    assert.equal(png.readUInt32BE(20), height * ratio);
    images.set(`${name}.png`, png);
    console.log(`已擷取 ${name}`);
  };

  const host = await context.newPage();
  await host.goto(`${origin}/#/host`);
  await click(button(host, '一鍵體驗老師後台'));
  await shot(host, '01-library', host.locator('.journal h2'));
  await click(host.locator('.journal-menu summary'));
  await click(button(host, '編輯'));
  await click(host.locator('.stage-directory button').nth(2));
  await click(button(host.locator('.editor-tabs'), '題目'));
  await host.locator('.editor-fields img').first().waitFor();
  await shot(host, '02-editor', host.locator('#question-content'));
  await click(button(host.locator('.editor-tabs'), '抵達'));
  const riddle = host.locator('#route-riddle');
  const original = await riddle.inputValue();
  await click(button(host, 'AI 輔助：前往目的地謎語'));
  await host.waitForFunction(before => document.querySelector('#route-riddle').value !== before, original);
  await shot(host, '03-assistant', riddle);
  await enter(riddle, original);
  await click(button(host, 'A4 列印包'));
  await host.locator('.setup-checklist').evaluate(sheet => sheet.scrollIntoView({ block: 'start' }));
  await shot(host, '04-checklist', host.locator('.setup-checklist h1'));
  await click(button(host, '返回編輯器'));
  await click(button(host, '返回'));
  await click(button(host, '發布並建立房間'));
  await enter(host.locator('#team-list'), teams.map(([team]) => team).join('\n'));
  await shot(host, '05-publish', host.locator('#team-preview li').nth(3));
  await click(host.locator('.publish-actions .btn-primary'));
  const invite = await host.locator('.desk-invite canvas').getAttribute('aria-label');
  const joinUrl = invite.replace('QR Code: ', '');
  assert(new URL(joinUrl).origin === origin);

  const player = await context.newPage();
  await player.goto(origin);
  await shot(player, '06-join', player.locator('#player-name'));
  await player.setViewportSize(mobile);
  for (const [index, { team, name }] of players.entries()) {
    await player.goto(joinUrl);
    if (index > 0) await click(button(player, '重新開始'));
    await enter(player.locator('#player-name'), name);
    await click(player.locator('.enter-button'));
    await click(player.locator('.team-options button').filter({ hasText: team }));
    if (index === players.length - 1) await shot(player, '07-team', player.locator('.team-options [aria-pressed=true]'));
    await click(player.locator('.enter-button'));
    await player.locator('.squad-flag').filter({ hasText: name }).waitFor();
  }
  await click(player.locator('.lobby-roster summary'));
  await shot(player, '08-lobby', player.locator('.lobby-roster[open] summary').filter({ hasText: `已加入 ${players.length} 人` }));
  await click(button(host, '統一開始遊戲'));
  await player.locator('.island').waitFor();
  await player.emulateMedia({ reducedMotion: 'no-preference' });
  await shot(player, '09-map', player.locator('.island[data-ready=true] canvas'));
  await player.emulateMedia({ reducedMotion: 'reduce' });
  await click(player.locator('.island button').filter({ hasText: '校門石碑' }));
  await click(player.locator('.hud-row .zhuyin-button'));
  await shot(player, '10-route', player.locator('.puzzle-note > p .reading').first());
  await click(player.locator('.hud-row .zhuyin-button'));
  await click(player.locator('.arrival-bar .btn-primary'));
  await shot(player, '11-question', player.locator('.puzzle-choices button').last());
  await click(player.locator('.puzzle-hints > button'));
  await click(player.locator('.hint-strip button').first());
  await click(button(player, '確定開啟'));
  await player.locator('dialog[open]').waitFor({ state: 'hidden' });
  await click(player.locator('.puzzle-choices button').filter({ hasText: '誠毅勤樸' }));
  await shot(player, '12-hint', player.locator('.hint-strip p').first());
  await click(button(player, '提交答案'));
  await click(player.locator('.reward-score summary'));
  await shot(player, '13-reward', player.locator('.reward-score[open] .score-lines'));

  const selectTeam = async team => {
    await click(host.locator('.progress-matrix th button').filter({ hasText: team }));
    await host.locator('.rescue-title h2').filter({ hasText: team }).waitFor();
  };
  for (const [team, count] of [['晨光小隊', 3], ['飛魚小隊', 1], ['星河小隊', 1]]) {
    await selectTeam(team);
    for (let step = 0; step < count; step++) {
      await click(host.locator('.rescue-stages button').filter({ hasText: '判定過關' }).first());
      await click(button(host.locator('dialog[open]'), '確認判定過關'));
      await host.locator('dialog[open]').waitFor({ state: 'hidden' });
    }
  }
  await click(player.locator('.player-nav button').last());
  await shot(player, '14-badges', player.getByText(/已收集 2 \/ 4 枚/));
  await selectTeam('松果小隊');
  await shot(host, '15-console', host.locator('.rescue-title h2').filter({ hasText: '松果小隊' }));
  await click(button(host, '發送廣播'));
  await enter(host.locator('dialog[open] textarea'), '各隊請在走廊慢走，留意圖書館迴廊的線索！');
  await click(button(host, '立即廣播'));
  await host.locator('dialog[open]').waitFor({ state: 'hidden' });
  await click(button(host, '更多'));
  await click(button(host, '投影大螢幕看板'));
  await host.setViewportSize({ width: 1920, height: 1080 });
  await host.locator('.projection-broadcast').filter({ hasText: '各隊請在走廊慢走' }).waitFor();
  await host.locator('.podium .plinth').nth(2).waitFor();
  await shot(host, '16-projector', host.locator('.standings li').filter({ hasText: '松果小隊' }));
  await host.goBack();
  await click(button(host, '結束'));
  await click(button(host, '確認結束遊戲'));
  await shot(player, '17-results', player.locator('.final-score').filter({ hasText: '最終分數' }));

  assert.equal(images.size, 17);
  await mkdir(destination, { recursive: true });
  for (const [name, png] of images) await writeFile(`${destination}/${name}`, png);
}

let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
  await capture(browser);
} catch (error) {
  const location = error.stack?.match(/capture-screenshots\.mjs:\d+/g)?.join(' ← ') || '啟動瀏覽器';
  console.error(`截圖未完成（${location}，${error.name}）。請確認使用本機示範版及對應的 Chromium。`);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
