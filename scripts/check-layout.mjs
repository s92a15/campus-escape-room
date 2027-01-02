import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { setupFullscreen, toggleFullscreen } from './fullscreen.mjs';

const sizes = [[390, 844], [540, 800], [768, 1024], [834, 1112], [1024, 768], [1112, 834], [1280, 720], [1440, 900]];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
const files = new Set(readdirSync('dist', { recursive: true }));
const problems = new Set();
let checks = 0;
try {
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  context.setDefaultTimeout(5000);
  context.on('page', tab => tab.on('pageerror', error => problems.add(error.message)));
  const page = await context.newPage();
  await setupFullscreen(page);
  let delayed;
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1) || 'index.html';
    if (delayed && file.startsWith(`assets/${delayed.chunk}-`)) await delayed.gate;
    return url.origin === 'https://game.test' && files.has(file) ? route.fulfill({ path: `dist/${file}` }) : route.abort();
  });
  const activate = async locator => {
    await locator.waitFor({ state: 'visible' });
    await locator.evaluate(control => {
      const box = control.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (control.disabled || !control.contains(hit)) throw Error(`Unavailable: ${control.textContent}`);
      control.click();
    });
  };
  const click = name => activate(page.getByRole('button', { name, exact: true }).first());
  const ready = selector => page.locator(selector).first().waitFor({ state: 'visible' });
  const reveal = selector => async () => {
    await ready(selector);
    await page.locator(selector).first().evaluate(control => control.scrollIntoView({ block: 'center' }));
  };
  const loadingBounds = new Map();
  const frames = {
    dashboard: ['.library-bar', '.library-modes', '.library-tools', '.library-filters', '.journal-shelf'],
    studio: ['.workshop-bar', '.workbench', '.editor-tabs'],
    room: ['.desk-title', '.desk-actions', '.desk-stats'],
  };
  const measure = (selectors, documentSpace = false) => page.evaluate(({ queries, documentSpace }) => queries.map(query => {
    const element = document.querySelector(query);
    if (!element) throw Error(`Missing layout: ${query}`);
    const { x, y, width, height } = element.getBoundingClientRect();
    return [x, documentSpace ? y + scrollY : y, width, height].map(Math.round);
  }), { queries: selectors, documentSpace });
  const checkPendingRoute = async (chunk, destination, start) => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    delayed = { chunk, gate };
    try {
      await start();
      await ready(`.host-loading[data-page="${destination}"] .loading-layout`);
      assert.equal(await page.locator('.host-library,.host-login,.workshop').count(), 0);
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        loadingBounds.set(`${destination}-${width}`, await measure(frames[destination]));
        if (destination === 'room') {
          assert.ok(await page.locator('.loading-progress .loading-row').last().isVisible());
          assert.equal(await page.locator('.loading-rescue').isVisible(), width >= 740);
          assert.equal(await page.locator('.loading-qr').isVisible(), width >= 1024);
          assert.equal(await page.locator('.loading-clock').isVisible(), width < 740);
        }
      }
    } finally {
      delayed = undefined;
      release();
    }
  };
  const enter = (selector, text, tab = page) => tab.locator(selector).evaluate((input, value) => {
    if (!input.checkVisibility() || input.matches(':disabled, :read-only')) throw Error(`Unavailable: ${input.id}`);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, text);
  const check = async (name, selectors, beforeCheck) => {
    if (!beforeCheck) await ready(selectors[0]);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      if (beforeCheck) await beforeCheck();
      const destination = { library: 'dashboard', '劇本': 'studio', desk: 'room' }[name];
      if (destination) {
        const selectors = frames[destination];
        const skeleton = loadingBounds.get(`${destination}-${width}`);
        const actual = await measure(selectors);
        selectors.forEach((selector, index) => {
          const count = selector === '.journal-shelf' ? 2 : 4;
          if (actual[index].slice(0, count).some((value, axis) => Math.abs(value - skeleton[index][axis]) > 2)) {
            problems.add(`${width} ${selector} shifted: ${skeleton[index]} → ${actual[index]}`);
          }
        });
      }
      await toggleFullscreen(page, name, true);
      const errors = await page.evaluate(async targets => {
        await document.fonts.ready;
        const errors = [];
        const scope = document.querySelector('dialog[open]') ?? document;
        if (document.documentElement.scrollWidth > innerWidth) errors.push('horizontal page scroll');
        if (document.querySelector('.workshop,.command-desk,.player-shell,.projection') && document.documentElement.scrollHeight > innerHeight + 1) errors.push('vertical page scroll');
        const actions = scope.querySelector('.publish-actions,.settings-actions');
        if (actions && actions.getBoundingClientRect().top < actions.previousElementSibling.getBoundingClientRect().bottom) errors.push('dialog actions cover settings');
        if (scope !== document && scope.querySelector('.publish-actions') && scope.lastElementChild.scrollHeight > scope.lastElementChild.clientHeight + 1) errors.push('publish requires scrolling');
        const clock = scope.querySelector('.desk-clock');
        if (clock && innerWidth < 740) {
          const bar = clock.getBoundingClientRect();
          const content = scope.querySelector('.command-desk > main').getBoundingClientRect();
          if (Math.abs(content.bottom - bar.top) > 1 || Math.abs(bar.bottom - innerHeight) > 1) errors.push('clock detached from workspace');
        }
        const comparison = scope.querySelector('.draft-compare');
        if (comparison) {
          for (const style of [getComputedStyle(scope), getComputedStyle(scope, '::backdrop'), getComputedStyle(comparison.querySelector('thead th'))]) {
            if (style.opacity !== '1' || !style.backgroundColor.startsWith('rgb(')) errors.push('translucent comparison');
          }
          const [local, latest] = [...comparison.querySelectorAll('thead th')].map(cell => cell.getBoundingClientRect());
          if (local.top !== latest.top || local.right > latest.left + 1 || comparison.scrollWidth > comparison.clientWidth + 1) {
            errors.push('versions not side by side');
          }
        }
        const panel = scope.querySelector('.journal-menu[open] > div, .desk-actions:has([aria-controls="desk-more"]) > .desk-more');
        if (panel) {
          const bar = panel.closest('.journal-tools, .desk-actions');
          const box = panel.getBoundingClientRect();
          if (box.top < bar.getBoundingClientRect().bottom) errors.push('menu covers its action bar');
          if (box.bottom > innerHeight + 1 || box.left < -1 || box.right > innerWidth + 1) errors.push('menu outside viewport');
          const card = bar.closest('.journal');
          if (card) {
            const header = card.querySelector('.journal-subtitle');
            if (!header?.querySelector('time') || !header.textContent.includes('關')) errors.push('missing script identity');
            else if (header.getBoundingClientRect().bottom > box.top) errors.push('menu covers script identity');
          }
          for (const control of bar.querySelectorAll('button,summary')) {
            const rect = control.getBoundingClientRect();
            const covered = [0.2, 0.5, 0.8].some(fraction => !control.contains(document.elementFromPoint(
              rect.left + rect.width * fraction, rect.top + rect.height / 2)));
            if (covered) errors.push(`menu action obscured: ${control.textContent.trim()}`);
          }
        }
        const rescue = scope.querySelector('.rescue');
        if (rescue && innerWidth >= 1024) {
          if (rescue.getBoundingClientRect().top > scope.querySelector('.desk-stats').getBoundingClientRect().top + 1) errors.push('rescue below stats');
          if (parseFloat(getComputedStyle(scope.querySelector('.desk-code')).fontSize) < 28) errors.push('small room code');
          const invite = scope.querySelector('.desk-invite canvas');
          if (invite.clientWidth > 152) errors.push('oversized desk invitation');
          if (invite.clientHeight > scope.querySelector('.progress-matrix').clientHeight + 1) errors.push('QR taller than matrix');
          if (invite.clientHeight !== invite.clientWidth) errors.push('distorted QR');
          if (invite.clientHeight && invite.getBoundingClientRect().top - scope.querySelector('.progress-matrix').getBoundingClientRect().bottom > 24) errors.push('QR detached from matrix');
          if (invite.clientHeight && invite.parentElement.parentElement.getBoundingClientRect().bottom - invite.getBoundingClientRect().bottom > 12) errors.push('empty space below QR');
          for (const button of rescue.querySelectorAll('button:disabled')) {
            if (getComputedStyle(button).opacity !== '1') errors.push('faded rescue action');
            if (button.closest('.rescue-stages') && !document.getElementById(button.getAttribute('aria-describedby'))?.innerText) errors.push('missing rescue reason');
          }
        }
        const steps = scope.querySelector('.editor-tabs');
        if (steps) {
          const numbers = [...steps.querySelectorAll('.step-number')].map(number => number.dataset.step);
          if (numbers.join('') !== '1234567' || steps.querySelectorAll('[aria-pressed=true]').length !== 1) errors.push('unclear step sequence');
          if (innerWidth >= 740) {
            const proof = scope.querySelector('.skin-proof').getBoundingClientRect();
            const reward = scope.querySelector('.preview-reward').getBoundingClientRect();
            if (!reward.height || proof.bottom - reward.bottom > 24 || reward.top < scope.querySelector('.preview-content').getBoundingClientRect().bottom) errors.push('missing or overlapping preview reward');
            const last = scope.querySelector('.preview-content > :last-child');
            if (last && reward.top - last.getBoundingClientRect().bottom > 32) errors.push('empty gap above preview reward');
          }
        }
        for (const card of scope.querySelectorAll('.station-sheet')) {
          const [heading, body, footer] = [...card.children].map(child => child.getBoundingClientRect());
          if (body.top - heading.bottom > 44 || footer.top - body.bottom > 44) errors.push('excess station whitespace');
          if (card.scrollWidth > card.clientWidth + 1) errors.push('wide station sheet');
        }
        const qr = scope.querySelector('dialog[open] .desk-qr canvas');
        if (qr && innerWidth >= 1024 && Math.min(qr.clientWidth, qr.clientHeight) <= 240) errors.push('small QR');
        const board = scope.querySelector('.live-board');
        if (board) {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const box = selector => scope.querySelector(selector).getBoundingClientRect();
          const join = box('.qr-sign');
          const ranking = box('.projection-ranking');
          const progress = box('.class-progress');
          const code = box('.qr-sign canvas');
          if (Math.abs(code.width - code.height) > 1 || code.width < .75 * Math.min(join.width, join.height - 88)) errors.push('small or distorted projector QR');
          if (innerWidth > innerHeight) {
            const total = join.width + ranking.width + progress.width;
            if (join.right > ranking.left || ranking.right > progress.left || [join, ranking, progress].some((panel, index) =>
              Math.abs(panel.width - total * [.20, .48, .32][index]) > 1 || panel.top !== join.top)) errors.push('incorrect projector columns');
          } else if (join.right > progress.left || Math.max(join.bottom, progress.bottom) > ranking.top || ranking.width < join.width + progress.width) {
            errors.push('incorrect portrait projector layout');
          } else {
            const lastPlace = board.querySelector('.standings li:last-child') ?? board.querySelector('.plinth > div');
            if (lastPlace && lastPlace.getBoundingClientRect().bottom < ranking.bottom - ranking.height * .1) errors.push('unused portrait ranking space');
          }
          const text = scope.querySelector('.broadcast-window p');
          const line = parseFloat(getComputedStyle(text).lineHeight);
          const pages = Math.ceil(Math.round(text.getBoundingClientRect().height / line) / 2);
          if (box('.projection-broadcast').bottom > box('.projection header').top || Math.abs(box('.broadcast-window').height - 2 * line) > 1 ||
              pages < 3 || !scope.querySelector('.projection-broadcast span')?.textContent.endsWith(`/${pages}`)) errors.push('incorrect broadcast paging');
        }
        for (const code of scope.querySelectorAll('.desk-qr canvas, .desk-invite canvas')) {
          if (!code.clientWidth) continue;
          const image = code.getBoundingClientRect();
          const number = code.parentElement.querySelector('strong').getBoundingClientRect();
          if (image.width > 288 || image.right > number.left || image.bottom < number.top || image.top > number.bottom) errors.push('QR not beside room code');
        }
        for (const selector of targets) {
          const target = scope.querySelector(selector);
          if (!target) { errors.push(`missing ${selector}`); continue; }
          const rect = target.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          if (!target.contains(hit) || rect.top < -1 || rect.bottom > innerHeight + 1 || rect.left < -1 || rect.right > innerWidth + 1) {
            errors.push(`${selector} obscured (${Math.round(rect.top)}–${Math.round(rect.bottom)})`);
          }
        }
        for (const item of scope.querySelectorAll('button,summary,select,.editor-fields,.stage-editor,.desk-workspace,.preview-content,.rescue-stages,.join-sheet')) {
          if (!item.clientWidth) continue;
          if (item.scrollWidth > item.clientWidth + 2) errors.push(`${item.className || item.tagName} horizontal overflow`);
          if (item.matches('button,summary,select') && (item.offsetHeight < 44 || item.offsetWidth < 44)) errors.push(`${item.className || item.tagName} under 44px`);
        }
        return errors;
      }, selectors);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` });
      await toggleFullscreen(page, name, false);
      for (const error of errors) problems.add(`${name} ${width}: ${error}`);
    }
    checks++;
  };

  await page.goto('https://game.test/#/host');
  await check('login', ['#host-email', '#host-password', '.host-login [type=submit]', '.auth-modes button:last-child']);
  await click('申請主持人帳號');
  await check('apply', ['#host-name', '#host-password', '.host-login [type=submit]']);
  await click('一鍵體驗老師後台');
  await ready('.journal');
  await checkPendingRoute('HostDashboardPage', 'dashboard', () => page.reload({ waitUntil: 'commit' }));
  await check('library', ['.library-tools .btn-primary', '.journal .btn-primary', '.library-modes button:last-child']);
  await click('AI 與金鑰設定');
  const providerSwitch = 'dialog[open] [role=switch]';
  await check('settings', [providerSwitch], reveal(providerSwitch));
  await check('question template', ['#questionDraftPrompt'], reveal('#questionDraftPrompt'));
  await check('prop template', ['#propDesignPrompt'], reveal('#propDesignPrompt'));
  await check('save settings', ['.settings-actions .btn-primary'], reveal('.settings-actions .btn-primary'));
  await reveal(providerSwitch)();
  if (!await page.locator(providerSwitch).isChecked()) await activate(page.locator(providerSwitch));
  await check('provider', ['input[type=password]', 'select', '.settings-actions .btn-primary']);
  await click('關閉視窗');
  await click('發布並建立房間');
  await check('publish', ['.publish-actions .btn-primary', '#team-rule', '#team-list', '#team-preview', '#time-limit-min']);
  await enter('#team-list', '第一隊\n 第二隊\n\n第三隊');
  assert.deepEqual(await page.locator('#team-preview li').allTextContents(), ['第一隊', '第二隊', '第三隊']);
  await enter('#team-list', '第一隊\n第一隊');
  assert.ok(await page.locator('.publish-actions .btn-primary').isDisabled());
  await click('取消');
  await check('library actions', ['.journal-menu[open] summary', '.journal-menu [aria-label="刪除劇本"]'], async () => {
    const trigger = page.locator('.journal-menu summary').first();
    if (await page.locator('.journal-menu[open]').count()) await trigger.evaluate(control => control.click());
    await trigger.evaluate(control => control.scrollIntoView({ block: 'nearest' }));
    const journalBounds = () => measure(['.journal', '.journal-tools', '.journal-menu summary'], true);
    const before = await journalBounds();
    await activate(trigger);
    await page.waitForFunction(() => {
      const panel = document.querySelector('.journal-menu[open] > div');
      return panel && panel.getBoundingClientRect().bottom <= innerHeight + 1;
    }, null, { polling: 40 });
    assert.deepEqual(await journalBounds(), before, 'journal menu moved the card');
  });
  const menuTrigger = page.locator('.journal-menu summary').first();
  const menuAction = page.locator('.journal-menu[open] button').first();
  await menuAction.focus();
  await menuAction.dispatchEvent('keydown', { key: 'Escape' });
  assert.equal(await page.locator('.journal-menu[open]').count(), 0);
  assert.ok(await page.locator('.journal-menu summary:focus').count());
  await activate(menuTrigger);
  await ready('.journal-menu[open] button');
  await page.locator('.journal h2').first().dispatchEvent('pointerdown', { pointerType: 'touch' });
  await page.locator('.journal-menu[open]').waitFor({ state: 'hidden' });
  await activate(menuTrigger);
  const deleteScript = page.locator('.journal-menu[open] [aria-label="刪除劇本"]');
  await deleteScript.focus();
  await activate(deleteScript);
  await check('delete script', ['dialog[open] .btn-outline', 'dialog[open] .btn-danger']);
  assert.match(await page.innerText('dialog[open]'), /刪除劇本.*無法復原/s);
  await click('取消');
  await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  assert.ok(await page.locator('.journal-menu summary:focus').count(), 'focus should return to the actions menu');
  await activate(page.locator('.journal-menu summary').first());
  await checkPendingRoute('BlueprintEditorPage', 'studio', () => click('編輯'));
  const tools = ['[aria-label="儲存劇本"]', '.editor-tabs button:last-child', '.skin-proof', '.skin-proof .zhuyin-button', '.preview-content', '.stage-index button'];
  for (const [tab, field] of [['劇本', '.editor-fields input'], ['關卡', '#stage-title'], ['抵達', '#route-riddle'], ['題目', '#question-content'], ['答案', '[aria-label="題型"]'], ['提示', '[aria-label="提示 1 內容"]'], ['過關', '.editor-fields textarea'], ['AI 助手', '.copilot-body .btn-primary']]) {
    await activate(page.locator('.editor-tabs').getByRole('button', { name: tab, exact: true }));
    if (tab === '題目') {
      await check('question-idea', ['#question-idea', '.question-step .btn-primary', ...tools], reveal('#question-idea'));
      await check(tab, [field, '.field-assist button', ...tools], reveal(field));
      assert.equal(await page.locator('.image-prompt').count(), 0);
      assert.ok(await page.locator('#stage-props .field-assist button').isDisabled());
      await enter('#question-idea', '讓玩家數一數公園裡的 6 隻藍色海星');
      await reveal('.question-step .btn-primary')();
      await click('AI 產生題目草稿');
      await ready('#stage-props .image-prompt');
      assert.match(await page.inputValue('#stage-props .image-prompt textarea'), /公園.*6 隻藍色海星/);
      assert.equal(await page.locator('.image-prompt').count(), 1);
      await check('prop-workshop', ['#stage-props .field-assist button', ...tools], reveal('#stage-props .field-assist button'));
      await check('attachment prompt', ['#stage-props .image-prompt .question-action', ...tools], reveal('#stage-props .image-prompt .question-action'));
      await check('question-upload', ['.question-upload', ...tools], reveal('.question-upload'));
      await page.getByRole('button', { name: '復原題目' }).click();
      await enter('#question-idea', '');
      continue;
    }
    await check(tab, [field, ...(['答案', 'AI 助手'].includes(tab) ? [] : ['.field-assist button']), ...tools]);
    if (tab === '劇本') {
      await activate(page.getByRole('switch', { name: '注音', checked: false }));
      await ready('.preview-content .reading');
      await check('annotated preview', [field, ...tools]);
      assert.equal(await page.locator('.editor-fields .reading').count(), 0);
      await activate(page.getByRole('switch', { name: '注音', checked: true }));
    }
    if (tab === '關卡') await check('stage-score', ['#stage-place', '.stage-points label:first-child input', '.stage-points label:last-child input', ...tools]);
    if (tab === '抵達') {
      const original = await page.inputValue(field);
      const row = '.review-warning:has([aria-label="重新生成抵達謎語"])';
      await enter(field, '鐘樓、雕像、噴水池和花圃在等誰？去圖書館。');
      await check('route warning', [`${row} summary`, `${row} button`, ...tools], async () => {
        await reveal(row)();
        const collapsed = await page.locator(row).evaluate(warning => {
          const summary = warning.querySelector('summary').getBoundingClientRect();
          const button = warning.querySelector('button').getBoundingClientRect();
          return !warning.querySelector('details').open && warning.scrollWidth <= warning.clientWidth + 1
            && Math.abs(summary.top - button.top) <= 1 && summary.right <= button.left && summary.height <= button.height + 1;
        });
        assert.ok(collapsed, `route warning not on one row at ${page.viewportSize().width}px`);
      });
      await enter(field, original);
    }
    if (tab === '答案') await check('choices', ['[aria-label="新選項文字"]', '.editor-fields button[aria-label^="刪除選項"]', ...tools]);
    if (tab === '提示') {
      const preview = page.locator('.preview-content');
      const original = await preview.innerText();
      await click('新增提示');
      await check('new-hint', ['.hint-row:not([hidden]) textarea', '.hint-row:not([hidden]) button', '[aria-label="編輯提示"]', ...tools]);
      assert.equal(await page.locator('.hint-row:visible').count(), 1);
      const picker = page.locator('[aria-label="編輯提示"]');
      const added = await picker.inputValue();
      await enter('.hint-row:visible textarea', '抬頭看時鐘');
      assert.match(await preview.innerText(), /抬頭看時鐘/);
      const choose = value => picker.evaluate((select, option) => {
        select.value = option;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
      await choose('0');
      assert.equal(await preview.innerText(), original);
      await choose(added);
      await activate(page.locator('.hint-row:visible [aria-label^="移除提示"]'));
    }
  }
  await click('完整度檢查');
  await check('checklist', ['.copilot-body .btn-primary', ...tools]);
  await click('題目');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.locator('.editor-fields').evaluate(frame => {
    frame.scrollTop = frame.scrollHeight;
    return frame.scrollTop > 0;
  }));
  await check('editor-scrolled', tools);
  await reveal('#question-content')();
  await enter('#question-content', '找出校園的鐘聲。');
  await click('AI 輔助：解謎題目內容');
  const rewritten = await page.inputValue('#question-content');
  assert.notEqual(rewritten, '找出校園的鐘聲。');
  assert.match(rewritten, /校園的鐘聲/);
  await click('答案');
  assert.match(await page.innerText('.preview-content'), /校園的鐘聲/);
  await click('題目');
  assert.equal(await page.inputValue('#question-content'), rewritten);
  await click('返回');
  await click('不儲存');
  await activate(page.locator('.journal-menu summary').first());
  await click('編輯');
  await activate(page.locator('.stage-directory button').nth(1));
  await click('提示');
  await click('A4 列印包');
  await check('print', ['.kit-bar .btn-primary', '.kit-bar .btn-outline']);
  await page.emulateMedia({ media: 'print' });
  assert.ok(await page.locator('.checklist-items').evaluate(list => {
    const pageHeight = list.closest('.print-sheet').getBoundingClientRect().height;
    const last = list.lastElementChild.getBoundingClientRect();
    return parseFloat(getComputedStyle(list).fontSize) >= 20 && last.top - list.getBoundingClientRect().top > pageHeight / 2;
  }));
  await page.pdf({ preferCSSPageSize: true, path: process.env.PRINT_PDF });
  await page.emulateMedia({ media: 'screen' });
  await click('返回編輯器');
  await ready('.editor-tabs');
  assert.equal(await page.locator('.stage-directory button').nth(1).getAttribute('aria-current'), 'step');
  assert.equal(await page.locator('.editor-tabs [aria-pressed=true]').innerText(), '提示');
  await click('返回');
  await activate(page.locator('.library-modes button:last-child'));
  await check('rooms', ['.paired-actions .btn-primary']);
  await checkPendingRoute('HostConsolePage', 'room', () => click('進入控場台'));
  const clock = ['.desk-clock .btn-primary', '.desk-clock .btn-outline', '.desk-title .font-mono-code', '.desk-title .font-mono-code:last-child', '.desk-stats'];
  await check('desk', [...clock, '.progress-matrix th button', '.desk-actions .btn-secondary']);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.locator('.progress-matrix').evaluate(frame => {
    frame.scrollTop = frame.scrollHeight;
    return frame.scrollTop > 0;
  }));
  await check('scrolled', clock);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.progress-matrix').evaluate(frame => { frame.scrollTop = 0; });
  await activate(page.locator('.progress-matrix th button').first());
  await check('rescue', [...clock, '.rescue-title', '.rescue-stages button', '.rescue-stages + div button:last-child']);
  await click('暫停全場');
  await ready('.desk-clock .btn-primary:not(:disabled)');
  await check('pause', clock);
  await click('繼續遊戲');
  await ready('.desk-clock .btn-outline:not(:disabled)');
  await click('結束');
  await check('end-confirm', ['.btn-outline', '.btn-primary']);
  await click('取消');
  await click('加入 QR／接續');
  await check('qr', ['.desk-qr canvas', '.desk-qr strong', '[aria-label="關閉視窗"]']);
  await click('關閉視窗');
  await click('發送廣播');
  await check('broadcast', ['textarea', '.btn-primary']);
  await enter('dialog[open] textarea', '請各隊留意集合時間。\n請慢走，勿奔跑。\n' + '圖書館前集合。'.repeat(30) + '\n記得帶上地圖。\n謝謝大家！');
  await click('立即廣播');
  await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  await check('more', [...clock, '.desk-more button:last-child'], async () => {
    if (await page.locator('.desk-more').count()) await click('更多');
    const before = await measure(['.desk-stats', '.progress-matrix', '.rescue']);
    await click('更多');
    await ready('.desk-more');
    assert.deepEqual(await measure(['.desk-stats', '.progress-matrix', '.rescue']), before, 'desk menu moved the workspace');
  });
  const deskAction = page.locator('.desk-more button').first();
  await deskAction.focus();
  await deskAction.dispatchEvent('keydown', { key: 'Escape' });
  assert.equal(await page.locator('.desk-more').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.title || document.activeElement.className), '更多');
  await click('更多');
  await click('投影大螢幕看板');
  await check('projector', ['.clock-plaque', '.projection-broadcast', '.qr-sign canvas', '.standings h2', '.class-progress h2']);
  await page.waitForFunction(() => {
    const windowBox = document.querySelector('.broadcast-window');
    const text = windowBox.querySelector('p');
    const offset = windowBox.getBoundingClientRect().top - text.getBoundingClientRect().top;
    return document.querySelector('.projection-broadcast span')?.textContent.startsWith('2/') &&
      Math.abs(offset - 2 * parseFloat(getComputedStyle(text).lineHeight)) < 1;
  }, undefined, { timeout: 10000 });
  await page.goBack();
  await click('結束');
  await click('確認結束遊戲');
  await check('ended', ['.standings h2', '.standings li', '.desk-stats', '.progress-matrix tbody th', '.desk-more button:last-child']);
  assert.equal(await page.locator('.desk-invite,.desk-clock,.rescue').count(), 0);
  await page.goto('https://game.test/#/host/dashboard');
  await click('發布並建立房間');
  await enter('#team-list', '天文探險隊');
  await activate(page.locator('.publish-actions .btn-primary'));
  await ready('.desk-invite canvas');
  const singleTeamDesk = page.url();
  const invite = await page.locator('.desk-invite canvas').getAttribute('aria-label');
  await page.goto(invite.replace('QR Code: ', ''));
  await enter('#player-name', '星星');
  await activate(page.locator('.enter-button'));
  await activate(page.locator('.team-options button'));
  await activate(page.locator('.enter-button'));
  await ready('.lobby');
  await page.goto(singleTeamDesk);
  await ready('.progress-matrix');
  assert.equal(await page.locator('.progress-matrix tbody tr').count(), 1);
  for (const [width, height] of sizes.filter(([width]) => width >= 1024)) {
    await page.setViewportSize({ width, height });
    await ready('.desk-invite canvas');
    assert.ok(await page.locator('.desk-invite canvas').evaluate(qr => {
      const matrix = document.querySelector('.progress-matrix').getBoundingClientRect();
      const bounds = qr.getBoundingClientRect();
      return bounds.height <= matrix.height && bounds.top >= matrix.bottom && bounds.top - matrix.bottom <= 24;
    }), `single-team QR at ${width}`);
  }
  await page.goto('https://game.test/#/host/dashboard');
  await click('新增劇本');
  await ready('#script-title');
  assert.equal(await page.locator('.step-number svg').count(), 0, 'blank scripts cannot have completed steps');
  const other = await context.newPage();
  await other.goto(page.url());
  await other.locator('#script-title').waitFor({ state: 'visible' });
  await enter('#script-description', '本機三關冒險');
  await click('新增關卡');
  await click('新增關卡');
  assert.ok(await page.locator('.final-setting input').isChecked());
  await click('完整度檢查');
  await activate(page.locator('[aria-label="第 3 關 · 填寫題目"]'));
  assert.equal(await page.evaluate(() => document.activeElement.id), 'question-content');
  await enter('#question-content', '最後的線索');
  await click('答案');
  await enter('#script-title', '另一分頁的標題', other);
  await activate(other.getByRole('button', { name: '儲存劇本' }));
  await other.locator('.studio-toast').waitFor();
  await other.close();
  await click('儲存劇本');
  await check('conflict', ['.draft-compare', '.paired-actions .btn-primary', '.paired-actions .btn-outline', '.paired-actions + div > button:last-child']);
  await page.reload();
  await ready('.draft-compare');
  assert.match(await page.innerText('.draft-compare'), /另一分頁的標題[\s\S]*最後的線索/);
  await click('保留草稿並返回');
  await ready('[aria-label="搜尋劇本"]');
  await enter('[aria-label="搜尋劇本"]', '本機三關冒險');
  await ready('.journal');
  assert.match(await page.innerText('.journal'), /本機草稿待還原[\s\S]*共 3 關/);
  await check('recoverable', ['.journal .btn-primary', '.journal-menu summary']);
  await click('還原本機草稿');
  await click('合併變更');
  await click('答案');
  await click('儲存劇本');
  await ready('.studio-toast');
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    assert.ok(await page.evaluate(() => {
      const toast = document.querySelector('.studio-toast').getBoundingClientRect();
      const preview = document.querySelector('.skin-proof').getBoundingClientRect();
      const tabs = document.querySelector('.editor-tabs').getBoundingClientRect();
      return toast.top >= preview.top && toast.right <= preview.right && toast.left >= preview.left
        && (toast.top >= tabs.bottom || toast.left >= tabs.right);
    }), `toast overlaps tabs or leaves preview at ${width}`);
  }
  assert.deepEqual(await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('campus_escape_room_local_db_v1'));
    const script = data.blueprints.find(item => item.id === location.hash.split('/').at(-1));
    return [script.title, script.stages.length, script.stages[2].questionContent];
  }), ['另一分頁的標題', 3, '最後的線索']);
  console.log(`${checks} screens × ${sizes.length} viewports`);
  assert.deepEqual([...problems], []);
} finally {
  await browser.close();
}
