import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { setupFullscreen, toggleFullscreen } from './fullscreen.mjs';

const files = new Set(readdirSync('dist', { recursive: true }));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
const sizes = [[390, 844], [540, 800], [601, 960], [740, 960], [768, 1024], [834, 1112], [1024, 768], [1112, 834], [1280, 720], [1440, 900]];
const problems = new Set();
let screens = 0;

try {
  const page = await browser.newPage({ reducedMotion: 'reduce', serviceWorkers: 'block', hasTouch: true });
  page.setDefaultTimeout(6000);
  await setupFullscreen(page);
  page.on('pageerror', error => problems.add(error.message));
  const downloads = [];
  let rejectFont = false;
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1) || 'index.html';
    if (url.origin !== 'https://game.test' || !files.has(file)) return route.abort();
    if (file.startsWith('assets/zhuyinFont-') || file.endsWith('.woff2')) downloads.push(file);
    if (rejectFont && file.endsWith('.woff2')) return route.abort();
    return route.fulfill({ path: `dist/${file}` });
  });

  const ready = selector => page.waitForFunction(query => Boolean(document.querySelector(query)), selector, { polling: 40 });
  const title = '音樂銀行重要長大';
  const lobbyTitle = `${title}第十二輪音樂銀行`;
  async function checkWords(selector, expected = title) {
    const label = page.locator(selector).first();
    assert.ok((await label.textContent()).includes(expected), selector);
    const readings = await label.evaluate(element => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const features = [];
      while (walker.nextNode()) {
        if (walker.currentNode.parentElement.closest('.reading-plain')) continue;
        const style = getComputedStyle(walker.currentNode.parentElement);
        for (const character of walker.currentNode.data) {
          if ('樂行重長'.includes(character)) features.push([character, style.fontFeatureSettings]);
        }
      }
      return features;
    });
    assert.deepEqual(readings, Array.from(expected).filter(char => '樂行重長'.includes(char))
      .map(char => [char, '樂行'.includes(char) ? '"ss01"' : 'normal']), selector);
  }
  const press = async selector => {
    await ready(selector);
    await page.locator(selector).first().evaluate(control => {
      control.scrollIntoView({ block: 'center' });
      if (control.disabled) throw Error(`Disabled: ${control.className}`);
      control.click();
    });
  };
  const enter = (selector, text) => page.locator(selector).evaluate((input, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, text);
  async function keyboard(height, top) {
    await page.evaluate(({ height, top }) => {
      if (height) Object.defineProperties(visualViewport, {
        height: { configurable: true, value: height }, offsetTop: { configurable: true, value: top },
      });
      else {
        delete visualViewport.height;
        delete visualViewport.offsetTop;
      }
      visualViewport.dispatchEvent(new Event('resize'));
    }, { height, top });
    await ready(height ? '.player-nav[hidden]' : '.player-nav:not([hidden])');
  }

  async function check(name, selector, targets = []) {
    await ready(selector);
    const viewports = name === 'lobby' ? [[320, 960], [375, 960], [480, 960], ...sizes] : sizes;
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await toggleFullscreen(page, name, true);
      const errors = await page.evaluate(async ({ primary, screen }) => {
        await document.fonts.ready;
        if (document.querySelector('.stage-title-text')) await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const failures = [];
        const scope = document.querySelector('dialog[open]') ?? document;
        const rect = element => element.getBoundingClientRect();
        const visible = selector => [...scope.querySelectorAll(selector)].filter(element => rect(element).width > 0);
        if (document.querySelector('ruby,rt')) failures.push('external annotation');
        if (document.documentElement.scrollWidth > innerWidth) failures.push('page overflow');
        for (const name of visible('.report-identity strong, .standings strong')) {
          const label = name.querySelector('.reading') ?? name;
          const style = getComputedStyle(label);
          if (label.clientHeight > parseFloat(style.lineHeight) + 1) failures.push('wrapped team name');
          if (label.scrollWidth > label.clientWidth && (style.textOverflow !== 'ellipsis' || name.title !== label.textContent)) failures.push('lost team name');
        }
        if (['default', 'join', 'return'].includes(screen)) {
          if (document.documentElement.scrollHeight > innerHeight) failures.push(`join page scroll ${document.documentElement.scrollHeight - innerHeight}px`);
          const title = scope.querySelector('.ornament-title');
          if (rect(title).height > parseFloat(getComputedStyle(title).lineHeight) * 1.25 || title.scrollWidth > title.clientWidth) failures.push('wrapped join title');
          if (innerWidth >= 740 && innerWidth < 1200) {
            const logo = rect(scope.querySelector('.game-logo'));
            const art = rect(scope.querySelector('.campus-art img'));
            const sheet = rect(scope.querySelector('.join-sheet'));
            const tools = visible('.join-tools button').map(rect);
            if (Math.abs(tools[0].left + tools.at(-1).right - innerWidth) > 2 || tools.some(tool => Math.abs(tool.width - tools[0].width) > 1)) failures.push('unbalanced toolbar');
            if (Math.abs(logo.left + logo.width / 2 - art.left - art.width / 2) > 2 || Math.min(logo.bottom, art.bottom) > Math.max(logo.top, art.top) + 1) failures.push('landmark detached from title');
            if (innerWidth < innerHeight && (Math.abs(art.left + art.right - innerWidth) > 2 || sheet.top - logo.bottom > 32 || logo.bottom > sheet.top || innerHeight - sheet.bottom > innerHeight * .07)) failures.push('unbalanced portrait entry');
          }
        }
        const enter = scope.querySelector('.enter-button');
        if (enter) {
          const button = rect(enter);
          const field = rect(scope.querySelector('.team-options') ?? scope.querySelector('#player-name'));
          const resume = rect(scope.querySelector('.join-resume'));
          if (button.top < field.bottom || button.bottom > resume.top || Math.abs(button.left - field.left) > 1 || Math.abs(button.right - field.right) > 1) {
            failures.push('enter button outside form flow');
          }
        }
        for (const label of visible('.player-nav .reading, .enter-button .reading')) {
          const bounds = rect(label.closest('button'));
          if (bounds.bottom - rect(label).bottom < 6 || rect(label).left - bounds.left < 4 || bounds.right - rect(label).right < 4) failures.push(`label against button edge: ${label.textContent}`);
        }
        if (document.querySelector('.player-shell') && document.documentElement.scrollHeight > innerHeight + 1) failures.push('page scroll');
        for (const heading of visible('.lobby h1,.map-heading h1,.stage-page h1,.report-identity')) {
          if (heading.scrollWidth > heading.clientWidth + 1 || getComputedStyle(heading).textOverflow === 'ellipsis') failures.push('clipped player title');
        }
        for (const label of visible('.stage-page h1,.map-pin small')) {
          const lines = parseFloat(getComputedStyle(label).lineHeight);
          if (label.clientHeight > lines * 1.5 || label.scrollWidth > label.clientWidth + 1) failures.push('wrapped or clipped stage name');
        }
        if (screen === 'lobby' || screen === 'plain lobby') {
          const tools = visible('.lobby .sound-button,.lobby .zhuyin-button,.lobby .fullscreen-button');
          if (tools.some(button => Math.abs(rect(button).top - rect(tools[0]).top) > 1)) failures.push('wrapped lobby controls');
          const bar = rect(scope.querySelector('.lobby-tools'));
          if (tools.some(button => rect(button).left < bar.left - 1 || rect(button).right > bar.right + 1)) failures.push('overflowing lobby controls');
          const fullscreen = scope.querySelector('.lobby-tools .fullscreen-button');
          if (fullscreen) {
            const [label] = visible('.lobby-tools .fullscreen-button .reading');
            if (screen === 'lobby' && innerWidth >= 375 && label?.textContent !== fullscreen.getAttribute('aria-label')) failures.push('missing fullscreen reading');
            if (!visible('.lobby-tools .fullscreen-button > :is(svg,span)').length) failures.push('empty fullscreen button');
          }
          const heading = scope.querySelector('.lobby h1');
          const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
          const lines = [];
          const range = document.createRange();
          while (walker.nextNode()) {
            const node = walker.currentNode;
            for (let index = 0; index < node.length; index++) {
              range.setStart(node, index);
              range.setEnd(node, index + 1);
              lines.push(range.getBoundingClientRect().top);
            }
          }
          if (lines.some((top, index) => index % 2 && Math.abs(top - lines[index - 1]) > 1)) failures.push('lobby broke a word');
          const round = heading.textContent.indexOf('第十二輪');
          if (round < 0 || Math.abs(lines[round] - lines[round + 3]) > 1) failures.push('split round number');
        }
        const ending = scope.querySelector('.report-scroll h1');
        if (ending && parseFloat(getComputedStyle(ending).fontSize) < 24) failures.push('small result heading');
        const player = document.querySelector('.zhuyin-on .player-content');
        if (player && ['map', 'route', 'choices', 'reward', 'arrival code', 'password', 'badges'].includes(screen)) {
          if (player.scrollHeight > player.clientHeight) failures.push(`player scroll ${player.scrollHeight - player.clientHeight}px`);
        }
        if (innerWidth >= 1024) {
          for (const heading of visible('.game-logo h1,.map-heading h1,.stage-page h1,.report-scroll h1')) {
            if (heading.clientHeight > parseFloat(getComputedStyle(heading).lineHeight) * 1.25) failures.push('wrapped desktop title');
          }
        }
        for (const query of primary) {
          const items = visible(query);
          if (!items.length) failures.push(`missing ${query}`);
          for (const item of items) {
            const box = rect(item);
            const middle = box.left + box.width / 2;
            if (![box.top + 2, box.top + box.height / 2, box.bottom - 2].every(position => item.contains(document.elementFromPoint(middle, position)))) {
              failures.push(`${query} obscured (${Math.round(box.top)}–${Math.round(box.bottom)})`);
            }
          }
        }
        if (innerWidth === 390 && document.querySelector('.zhuyin-on')) {
          const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const node = walker.currentNode;
            if (!/\p{Unified_Ideograph}/u.test(node.data) || node.parentElement.closest('.reading,.sr-only,.code-slots,svg')) continue;
            if (rect(node.parentElement).width) failures.push(`unannotated: ${node.data.slice(0, 24)}`);
          }
        }
        for (const element of visible('button,summary,input,.code-slots,.reading,.map-pin small,.player-dock')) {
          const box = rect(element);
          const label = element.className || element.textContent.slice(0, 12);
          if (box.left < -1 || box.right > innerWidth + 1) failures.push(`${label} outside viewport`);
          if (element.matches('button,summary,input') && (box.height < 43.9 || box.width < 43.9)) failures.push(`${label} touch ${box.width}×${box.height}`);
          if (element.matches('button,summary,.code-slots') && element.scrollWidth > element.clientWidth + 2) failures.push(`${label} overflow ${element.scrollWidth}/${element.clientWidth}`);
          if (element.matches('button') && parseFloat(getComputedStyle(element).fontSize) < 14) failures.push(`${label} font`);
          const button = element.matches('.reading') && element.closest('button:not(.map-pin)');
          if (button) {
            const bounds = rect(button);
            if (box.left < bounds.left - 1 || box.right > bounds.right + 1 || box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1) failures.push(`${label} outside button`);
          }
          if (element.matches('.map-pin small')) {
            const bounds = rect(element.closest('.island'));
            if (box.bottom > bounds.bottom || box.left < bounds.left || box.right > bounds.right) failures.push(`${label} clipped pin`);
            if (element.scrollWidth > element.clientWidth + 1) failures.push('truncated pin label');
          }
        }
        const island = scope.querySelector('.island');
        if (island) {
          if (scope.querySelector('.stage-choices,.map-heading button')) failures.push('non-map stage selection');
          if (innerWidth === 390 && (rect(island).width < 360 || rect(island).height < 300)) failures.push('undersized phone map');
          if (innerWidth === 390 && ['map', 'plain map'].includes(screen) && (visible('.map-pages button').length || visible('.map-pin').length !== 4)) failures.push('unexpected map pagination');
          if (innerWidth === 390 && scope.querySelector('.hud-row [title="已同步"]') && scope.querySelector('.sync-chip')) failures.push('redundant sync row');
          for (const pin of visible('.map-pin')) {
            const box = rect(pin);
            const bounds = rect(island);
            if (box.left < bounds.left || box.right > bounds.right || box.top < bounds.top || box.bottom > bounds.bottom) failures.push('clipped pin target');
          }
        }
        const pins = visible('.map-pin small,.map-pin > span,.map-pin .flat-landmark').map(rect);
        if (pins.some((box, index) => pins.slice(index + 1).some(other =>
          Math.min(box.right, other.right) > Math.max(box.left, other.left) + 1 &&
          Math.min(box.bottom, other.bottom) > Math.max(box.top, other.top) + 1))) failures.push('pin overlap');
        const submit = scope.querySelector('.answer-bar button, .arrival-bar .btn-primary, .enter-button');
        if (submit) {
          const box = rect(submit);
          if (box.bottom > innerHeight || box.top < 0 || !submit.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) failures.push('submit obscured');
          const dock = scope.querySelector('.player-dock');
          if (dock && rect(dock).height > innerHeight / 3) failures.push('answer dock too tall');
          const stage = scope.querySelector('.stage-page');
          if (stage && submit.closest('.answer-bar') && rect(dock).top - rect(stage).bottom > 12) failures.push('answer separated from stage');
          const arrival = submit.closest('.arrival-bar');
          if (stage && arrival) {
            const gap = rect(arrival).top - rect(stage).bottom;
            if (gap < 0 || gap > 24) failures.push('arrival separated from stage');
          }
          const nav = scope.querySelector('.player-nav:not([hidden])');
          if (nav && Math.abs(innerHeight - rect(nav).bottom) > 1) failures.push('navigation detached from bottom');
        }
        return failures;
      }, { primary: targets, screen: name });
      await toggleFullscreen(page, name, false);
      for (const error of errors) problems.add(`${width} ${name}: ${error}`);
    }
    screens++;
  }

  async function room(status) {
    await page.evaluate(({ next, title, lobbyTitle }) => {
      const key = 'campus_escape_room_local_db_v1';
      const data = JSON.parse(localStorage.getItem(key));
      const current = data.rooms[0];
      current.status = ['timeout', 'complete', 'crowded'].includes(next) ? 'PLAYING' : next;
      current.startedAt = next === 'WAITING' ? null : new Date(Date.now() - 90000).toISOString();
      current.pausedAt = next === 'PAUSED' ? new Date().toISOString() : null;
      current.endedAt = next === 'ENDED' ? new Date().toISOString() : null;
      current.timeLimitSec = next === 'timeout' ? 60 : 3600;
      const stages = current.blueprintSnapshot.stages;
      if (next === 'WAITING') {
        data.progress = [];
        current.blueprintSnapshot.title = lobbyTitle;
        current.blueprintSnapshot.outroSuccessContent = `${title}。樂ㄩㄝˋ、行（ㄏㄤˊ）、音樂（ㄧㄣ ㄩㄝˋ）、銀行【ㄧㄣˊ　ㄏㄤˊ】`;
        stages[0].title = `第1關 · ${title}`;
        current.blueprintSnapshot.introContent = '音樂快樂、銀行行走、重要重複、長大長短。';
        stages[0].choices.push('穿過長廊，繞過大操場後到音樂教室前面集合。');
        stages[1].arrivalCode = 'SCHOOL'.repeat(4);
        stages[1].title = '穿過長廊尋找生態池旁消失的音樂教室';
        stages[1].acceptedAnswers = ['校園音樂教室'];
        stages[2].title = '圖書館長與消失的音樂教室之謎';
        stages[2].locationNote = '穿過圖書館二樓的長廊，在音樂教室旁尋找 QR Code。';
      }
      if (next === 'crowded' || next === 'PLAYING') {
        current.blueprintSnapshot.title = title;
        const final = stages.pop();
        const regular = stages.filter(stage => !stage.id.startsWith('map-extra-'));
        if (next === 'crowded') {
          data.broadcasts.unshift({ id: 'notice', roomId: current.id, createdAt: new Date().toISOString(),
            content: '請各隊沿著走廊慢慢走，抵達圖書館後再打開地圖，找到下一關的地點線索。' });
          for (let index = 0; index < 9; index++) {
            regular.push({ ...stages[2], id: `map-extra-${index}`, orderIndex: regular.length, title: `圖書館的長廊與音樂教室之謎 ${index}` });
          }
        }
        if (next === 'PLAYING') data.broadcasts = data.broadcasts.filter(item => item.id !== 'notice');
        current.blueprintSnapshot.stages = [...regular, { ...final, orderIndex: regular.length }];
      }
      if (next === 'complete') {
        for (const team of data.teams) team.name += '圖書館與音樂教室的超級校園探險隊'.repeat(2);
        const cleared = data.progress.find(item => item.status === 'CLEARED');
        if (!cleared) throw Error('No cleared stage to complete the adventure');
        data.progress = stages.map(stage => ({ ...cleared, id: stage.id, stageId: stage.id }));
      }
      localStorage.setItem(key, JSON.stringify(data));
      for (const name of Object.keys(localStorage)) if (name.startsWith('expedition:v1:')) localStorage.removeItem(name);
    }, { next: status, title, lobbyTitle });
    await page.reload();
    await ready('.zhuyin-on .reading');
  }

  await page.goto('https://game.test/');
  const joinControls = ['.scan-button', '#player-name', '.enter-button', '.join-resume button', '.join-manual button'];
  await check('default', '.zhuyin-button[role=switch][aria-checked=false]', joinControls);
  assert.deepEqual(downloads, []);
  rejectFont = true;
  const readingSwitch = page.getByRole('switch', { name: '注音', exact: true });
  const thumbPosition = () => readingSwitch.locator('.ui-switch').evaluate(track =>
    new DOMMatrix(getComputedStyle(track, '::before').transform).m41);
  assert.equal(await readingSwitch.textContent(), '注音');
  assert.equal(await thumbPosition(), 0);
  await readingSwitch.evaluate(control => { control.focus(); control.click(); });
  await ready('.reading-error');
  assert.equal(await thumbPosition(), 20);
  assert.equal(await page.locator('.reading, .zhuyin-on').count(), 0);
  assert.equal(await page.locator('.ornament-title').innerText(), '加入遊戲');
  await press('.reading-error button');
  rejectFont = false;
  downloads.length = 0;
  await press('.zhuyin-button');
  await check('join', '.join-intro .reading', joinControls);
  assert.equal(downloads.length, 1, downloads.join(', '));
  assert.match(downloads[0], /campus-zhuyin-core-.*\.woff2/);
  const client = await page.context().newCDPSession(page);
  await client.send('DOM.enable');
  await client.send('CSS.enable');
  const { root } = await client.send('DOM.getDocument');
  const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.ornament-title .reading' });
  const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId });
  assert.ok(fonts.some(font => font.isCustomFont && font.glyphCount === 4 && font.familyName.startsWith('Campus Zhuyin')), JSON.stringify(fonts));
  await client.detach();
  await page.evaluate(async () => {
    await document.fonts.load('20px "Campus Zhuyin Common"', '貓');
    await document.fonts.load('20px "Campus Zhuyin Extended"', '龘');
  });
  assert.equal(downloads.length, 3, downloads.join(', '));
  assert.match(downloads[1], /campus-zhuyin-common-/);
  assert.match(downloads[2], /campus-zhuyin-9000-9FFF-/);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 460 });
    await page.locator('.enter-button').evaluate(button => {
      window.scrollTo(0, 0);
      const start = button.getBoundingClientRect().top;
      window.scrollBy(0, 120);
      const box = button.getBoundingClientRect();
      if (!scrollY || Math.abs(start - box.top - scrollY) > 1 || box.bottom > innerHeight || !button.contains(document.elementFromPoint(box.left + box.width / 2, box.bottom - 2))) {
        throw Error(`Enter button detached or obscured after scrolling at ${innerWidth}px`);
      }
      window.scrollTo(0, 0);
    });
  }
  await press('.enter-button');
  await check('missing fields', '#room-error', ['#room-error', '#name-error', '.enter-button']);
  await page.reload();
  await ready('.zhuyin-button[aria-checked=true] .reading');
  await press('.join-manual button');
  await check('manual', '.player-manual .reading', ['.player-manual h1', '.atlas-page .btn-outline']);
  await press('.atlas-page .btn-outline');
  await press('.code-heading button');
  await press('.join-form .entry-link');
  await check('resume', '#resume-list summary .reading', ['#resume-list summary', '#resume-list button:first-child', '.join-form .entry-link']);
  assert.equal(await page.locator('#player-name,.enter-button').count(), 0);
  await press('.join-form .entry-link');
  await enter('#player-name', '松果夥伴音樂銀行');
  await check('team', '#team-prompt .reading', ['#team-prompt', '.team-options button']);
  assert.ok(await page.locator('.team-options button .reading:first-child').count() > 0);
  await press('.enter-button');
  await check('missing team', '#team-error:focus', ['#team-prompt', '#team-error', '.team-options button', '.enter-button']);
  await room('WAITING');
  await press('.enter-button');
  await press('.join-form button[aria-pressed]');
  await press('.enter-button');
  await check('lobby', '.lobby .reading', ['.lobby > strong', '.lobby .zhuyin-button', '.lobby > button']);
  const flag = page.locator('.squad-flag p:first-of-type .reading');
  assert.match(await flag.innerText(), /松果夥伴音樂銀行/);
  await checkWords('.squad-flag p:first-of-type .reading', '松果夥伴音樂銀行');
  await checkWords('.lobby h1 .reading', lobbyTitle);
  assert.match(await flag.evaluate(name => getComputedStyle(name).fontFamily), /Campus Zhuyin/);
  await press('.lobby .zhuyin-button');
  await check('plain lobby', '.lobby .zhuyin-button[aria-checked=false]', ['.lobby h1', '.lobby .zhuyin-button']);
  await page.setViewportSize({ width: 390, height: 844 });
  const needle = page.locator('.lobby .needle');
  assert.equal(await needle.evaluate(element => element.getAnimations().length), 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const pivots = await needle.evaluate(element => {
    const animation = element.getAnimations()[0];
    animation.pause();
    return [0, .25, .55, .85, 1].map(progress => {
      animation.currentTime = progress * animation.effect.getTiming().duration;
      const dial = element.ownerSVGElement.querySelector('circle').getBoundingClientRect();
      const hub = element.querySelector('circle').getBoundingClientRect();
      const dx = hub.x + hub.width / 2 - dial.x - dial.width / 2;
      const dy = hub.y + hub.height / 2 - dial.y - dial.height / 2;
      return { offset: Math.hypot(dx, dy), angle: element.getScreenCTM().b };
    });
  });
  assert.ok(pivots.every(({ offset }) => offset < .5), `Needle drift: ${JSON.stringify(pivots)}`);
  assert.ok(pivots[0].angle < 0 && pivots[2].angle > 0, 'needle should rotate across north');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await press('.lobby .zhuyin-button');
  await press('.lobby-roster summary');
  await check('roster', '.lobby-roster[open] p .reading', ['.lobby-roster summary']);
  const expected = await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('campus_escape_room_local_db_v1'));
    return data.players.filter(player => player.roomId === data.rooms[0].id && !player.isKicked)
      .map(player => [data.teams.find(team => team.id === player.teamId)?.name, player.displayName]);
  });
  const groups = await page.locator('.lobby-roster p').allInnerTexts();
  for (const [team, nickname] of expected) assert.ok(groups.some(row => row.startsWith(`${team}：`) && row.includes(nickname)));
  await page.goto('https://game.test/');
  await check('return', '.join-resume button .reading', ['.join-resume button', '.enter-button']);
  assert.equal(await page.locator('.join-resume button').count(), 1);
  const code = await page.evaluate(() => JSON.parse(localStorage.getItem('campus_escape_room_local_db_v1')).rooms[0].roomCode);
  await page.goto(`https://game.test/#/?room=${code}`);
  await check('saved game', '.join-sheet section .btn-primary .reading', ['.join-sheet section button']);
  await press('.join-sheet section .btn-primary');
  await ready('.lobby .reading');
  await room('crowded');
  await check('crowded map', '.map-pin .reading', ['.map-pin', '.map-pages button']);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => document.querySelector('.map-pages > span')?.textContent === '1 / 4');
  for (const enabled of [true, false]) {
    await ready(`.zhuyin-button[aria-checked=${enabled}]`);
    assert.equal(await page.locator('.map-pages > span').textContent(), '1 / 4');
    assert.equal(await page.locator('.map-pin small').nth(2).textContent(), '圖書館長與消失的音樂教室之謎');
    assert.ok(await page.locator('.player-broadcast [role=status]').evaluate(async message => {
      await document.fonts.ready;
      const style = getComputedStyle(message);
      return parseFloat(style.lineHeight) >= parseFloat(style.fontSize) * 1.5 && message.scrollWidth <= message.clientWidth;
    }));
    await press('.hud-row .zhuyin-button');
  }
  await press('.player-broadcast button');
  assert.equal(await page.locator('.player-broadcast').count(), 0);
  const visited = new Set();
  for (let index = 0; index < 4; index++) {
    for (const name of await page.locator('.map-pin').evaluateAll(pins => pins.map(pin => pin.getAttribute('aria-label')))) visited.add(name);
    if (index < 3) await press('.map-pages > button:last-child');
  }
  assert.equal(visited.size, 13);
  assert.equal(await page.locator('.map-pages > button:last-child').isDisabled(), true);
  await room('PLAYING');
  await check('map', '.map-pin .reading', ['.map-heading h1', '.map-pin', '.player-nav button']);
  await checkWords('.map-heading h1 .reading');
  assert.match(await page.locator('.map-pin').nth(2).getAttribute('aria-label'), /圖書館長與消失的音樂教室之謎/);
  await press('.zhuyin-button');
  await check('plain map', '.zhuyin-button[aria-checked=false]', ['.map-heading h1', '.map-pin', '.player-nav button']);
  await page.setViewportSize({ width: 390, height: 844 });
  await press('.zhuyin-button');
  await press('.map-intro summary');
  await ready('.map-pin[aria-label^="最終壓軸關"]');
  await check('intro and final pin', '.map-intro[open] p .reading');
  const intro = page.locator('.map-intro p .reading');
  assert.equal(await intro.textContent(), '音樂快樂、銀行行走、重要重複、長大長短。');
  assert.deepEqual(await intro.locator('bdi').evaluateAll(nodes => nodes.map(node => [node.textContent, getComputedStyle(node).fontFeatureSettings])),
    ['樂', '行', '重', '長'].map(char => [char, '"ss01"']));
  await press('.map-pin[aria-label^="第 1 關"]');
  await check('route', '.puzzle-note .reading', ['.puzzle-note > p', '.hint-strip button']);
  await checkWords('.stage-page h1 .reading');
  assert.equal((await page.locator('.stage-page h1').textContent()).replaceAll(' ', ''), `第1關·${title}`);
  await press('.arrival-bar .btn-primary');
  const puzzle = ['.stage-page h1', '.puzzle-note > p', '.puzzle-choices button', '.puzzle-hints > button'];
  await check('choices', '.answer-bar .reading', puzzle);
  await page.setViewportSize({ width: 390, height: 420 });
  await ready('.player-scroll-cue');
  const scrollCue = page.locator('.player-scroll-cue');
  assert.equal(await scrollCue.evaluate(cue => getComputedStyle(cue).pointerEvents), 'none');
  assert.equal(await scrollCue.evaluate(cue => cue.getAnimations({ subtree: true }).length), 0);
  const panel = page.locator('.player-content');
  await panel.evaluate(element => element.scrollTop = element.scrollHeight);
  await scrollCue.waitFor({ state: 'detached' });
  await panel.evaluate(element => element.scrollTop = 0);
  await ready('.player-scroll-cue');
  await page.setViewportSize({ width: 390, height: 844 });
  await scrollCue.waitFor({ state: 'detached' });
  await press('.zhuyin-button');
  await check('plain choices', '.zhuyin-button[aria-checked=false]', puzzle);
  await press('.zhuyin-button');
  await press('.puzzle-hints > button');
  await press('.hint-strip button');
  await check('confirm hint', 'dialog[open] .btn-primary .reading');
  await press('dialog[open] .btn-primary');
  await check('hint', '.hint-strip p .reading');
  await press('.stage-page button[aria-pressed]');
  await press('.answer-bar button');
  await check('reward', '.reward-note .reading', ['.reward-score summary', '.reward-note .font-bold']);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await press('.reward-score summary');
  assert.equal(await page.locator('.star-pool').evaluate(pool => pool.checkVisibility()), false);
  await press('.reward-score summary');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.locator('.arrival-bar .btn-primary').innerText(), '繼續冒險');
  await press('.arrival-bar .btn-primary');
  await ready('.map-pin[data-stage="CLEARED"]');
  assert.equal(await page.locator('.map-pin[data-stage="CLEARED"] .cleared-label').first().textContent(), '已過關');
  assert.doesNotMatch(await page.locator('.player-hud').textContent(), /徽章/);
  assert.match(await page.locator('.player-nav').textContent(), /徽章牆/);
  assert.equal(await page.locator('.map-pin[data-stage="NAVIGATING"], #arrival-code-input').count(), 0);
  await press('.map-pin[aria-label^="第 2 關"]');
  await check('arrival code', '#arrival-code-input', ['.stage-page h1', '.puzzle-note > p', '.hint-strip button', '.arrival-bar label']);
  assert.equal(await page.locator('.answer-bar').count(), 0);
  await enter('#arrival-code-input', 'SCHOOL'.repeat(4));
  await check('long code', '#arrival-code-input', ['#arrival-code-input', '.arrival-bar .btn-primary']);
  await page.setViewportSize({ width: 320, height: 844 });
  await page.locator('#arrival-code-input').focus();
  await keyboard(290, 36);
  const exposed = element => {
    const bounds = element.getBoundingClientRect();
    return bounds.top >= visualViewport.offsetTop && bounds.bottom <= visualViewport.offsetTop + visualViewport.height
      && [bounds.top + 2, bounds.bottom - 2].every(top => element.contains(document.elementFromPoint(bounds.left + bounds.width / 2, top)));
  };
  for (const selector of ['.stage-page h1', '#arrival-code-input', '.arrival-bar .btn-primary']) {
    assert.ok(await page.locator(selector).evaluate(exposed), `${selector} covered during code entry`);
  }
  await press('.arrival-bar .btn-primary');
  await ready('#puzzle-answer-input');
  assert.ok(await page.locator('.stage-page h1').evaluate(exposed), 'stage name covered after unlock');
  await keyboard();
  assert.equal(await panel.evaluate(element => element.scrollTop), 0);
  assert.ok(await page.locator('.stage-page h1').evaluate(exposed), 'stage name covered after keyboard closes');
  await check('password', '#puzzle-answer-input', ['.puzzle-note > p', '.puzzle-hints > button', '.answer-bar label']);
  assert.equal(await page.locator('.answer-bar .code-slots > div').count(), 6);
  assert.equal(await page.locator('#puzzle-answer-input').inputValue(), '');
  await enter('#puzzle-answer-input', 'BA');
  await press('.player-nav button:first-child');
  await press('.player-nav button:nth-child(2)');
  assert.equal(await page.locator('#puzzle-answer-input').inputValue(), '');
  assert.ok(await page.locator('.answer-bar button').isDisabled());
  assert.equal(await page.locator('.answer-bar label').textContent(), '輸入通關答案');
  await enter('#puzzle-answer-input', '樹');
  for (const [width, height, top] of [[320, 290, 36], [390, 450, 0], [390, 450, 394]]) {
    await page.setViewportSize({ width, height: 844 });
    await page.locator('#puzzle-answer-input').focus();
    const slots = page.locator('.answer-bar .code-slots > div');
    const slotSizes = () => slots.evaluateAll(items => items.map(item => [item.offsetWidth, item.offsetHeight]));
    const before = await slotSizes();
    await keyboard(height, top);
    assert.deepEqual(await slotSizes(), before);
    assert.ok(before.every(([width, height]) => width >= 44 && height >= 44));
    for (const selector of ['#puzzle-answer-input', '.answer-bar button']) {
      assert.ok(await page.locator(selector).evaluate((element, { height, top }) => {
        const box = element.getBoundingClientRect();
        return box.top >= top && box.bottom <= top + height && box.left >= 0 && box.right <= innerWidth
          && element.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
      }, { height, top }), `${width}px ${selector} obscured by keyboard`);
    }
    await keyboard();
  }
  const compose = (value, type, options) => page.locator('#puzzle-answer-input').evaluate((input, { value, type, options }) => {
    if (type === 'compositionstart') input.setSelectionRange(Math.max(0, input.value.length - 1), input.value.length);
    else Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    const NativeEvent = type === 'input' ? InputEvent : CompositionEvent;
    input.dispatchEvent(new NativeEvent(type, { bubbles: true, ...options }));
  }, { value, type, options });
  await compose('ㄧㄝˋ', 'input', { inputType: 'insertCompositionText', isComposing: true });
  await compose('葉', 'compositionend', { data: '葉' });
  assert.equal(await page.locator('#puzzle-answer-input').inputValue(), '樹葉');
  await compose('葉', 'input', { inputType: 'insertFromComposition', data: '葉' });
  assert.equal(await page.locator('#puzzle-answer-input').inputValue(), '樹葉');
  assert.deepEqual((await page.locator('.answer-bar .code-slots > div').allTextContents()).slice(0, 2), ['樹', '葉']);
  await enter('#puzzle-answer-input', '');
  for (const [phonetics, character] of [['ㄒㄧㄠˋ', '校'], ['ㄩㄢˊ', '園'], ['ㄇㄣˊ', '門']]) {
    await compose('', 'compositionstart');
    await compose(phonetics, 'input', { inputType: 'insertCompositionText', isComposing: true, data: phonetics });
    await compose(character, 'compositionend', { data: character });
    await compose(character, 'input', { inputType: 'insertText', data: character });
  }
  assert.equal(await page.locator('#puzzle-answer-input').inputValue(), '校園門');
  assert.deepEqual((await page.locator('.answer-bar .code-slots > div').allTextContents()).slice(0, 3), ['校', '園', '門']);
  await enter('#puzzle-answer-input', '樹葉樹葉樹葉');
  await press('.zhuyin-button');
  assert.equal(await page.locator('.reading').count(), 0);
  assert.equal(await page.locator('#puzzle-answer-input').inputValue(), '樹葉樹葉樹葉');
  await press('.zhuyin-button');
  await press('.answer-bar button');
  await check('feedback', '.answer-bar [data-feedback] .reading', ['.answer-bar [data-feedback]', '.answer-bar label']);
  await press('.player-nav button:last-child');
  await check('badges', '.player-content .grid .emblem');
  await press('.player-nav button:first-child');
  await press('.map-pin[aria-label^="第 3 關"]');
  await press('.arrival-bar .btn-outline');
  await check('manual QR', 'dialog[open] form .reading', ['dialog[open] input[type=text]', 'dialog[open] button[type=submit]']);
  assert.equal(await page.locator('dialog[open] .scanner-preview').count(), 0);
  await press('dialog[open] [aria-label="關閉視窗"]');
  await press('.arrival-bar .btn-primary');
  await check('scanner', 'dialog[open] form .reading');
  await press('dialog[open] [aria-label="關閉視窗"]');
  await press('.hud-row button[aria-label="離開房間"]');
  await check('leave', 'dialog[open] .btn-primary .reading');
  await room('PAUSED');
  await check('paused', '.fixed .surface-panel .reading', ['.fixed h1', '.fixed .entry-link']);
  assert.equal(await page.locator('.answer-bar, .arrival-bar').count(), 0);
  await room('timeout');
  await check('timeout', 'main section[role=status] .reading', ['.timeout-page h1', '.timeout-page .btn-outline']);
  await room('complete');
  await check('success', '.report-summary .whitespace-pre-wrap .reading', ['.final-score', '.report-summary .btn-secondary']);
  await checkWords('.report-identity > .reading');
  await checkWords('.report-summary .whitespace-pre-wrap .reading');
  const handwritten = page.locator('.report-summary .whitespace-pre-wrap .reading-plain');
  assert.deepEqual(await handwritten.allTextContents(), ['樂ㄩㄝˋ', '行（ㄏㄤˊ）', '音樂（ㄧㄣ ㄩㄝˋ）', '銀行【ㄧㄣˊ　ㄏㄤˊ】']);
  assert.ok(await handwritten.evaluateAll(nodes => nodes.every(node => !getComputedStyle(node).fontFamily.includes('Campus Zhuyin'))));
  assert.match(await page.locator('.report-identity strong').textContent(), /超級校園探險隊/);
  await room('ENDED');
  await press('.report-details > button');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal(await page.locator('.star-pool').evaluate(pool => pool.checkVisibility()), false);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await check('report', '.report-details .score-lines .reading');
  await checkWords('.report-identity > .reading');
  await checkWords('.stage-scores dt .reading');
  assert.ok(await page.locator('.standings li strong .reading').count() > 0);
  await press('.zhuyin-button');
  await page.reload();
  await ready('.report-scroll .zhuyin-button[aria-checked=false]');
  assert.equal(await page.locator('.reading').count(), 0);
  console.log(`${screens} screens × ${sizes.map(size => size.join('×')).join(', ')} px`);
  assert.deepEqual([...problems], []);
} finally {
  await browser.close();
}
