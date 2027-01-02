import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const files = new Set(readdirSync('dist', { recursive: true }));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
  page.setDefaultTimeout(20000);
  const modules = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', event => { if (event.type() === 'error') errors.push(event.text()); });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1) || 'index.html';
    if (/\/(scene|three)-.*js$/.test(file)) modules.push(file);
    return url.origin === 'https://game.test' && files.has(file) ? route.fulfill({ path: `dist/${file}` }) : route.abort();
  });
  await page.addInitScript(() => {
    const queue = new Map();
    let serial = 0;
    let time = 0;
    let draws = 0;
    let instances = 0;
    let previous;
    const serialize = XMLSerializer.prototype.serializeToString;
    XMLSerializer.prototype.serializeToString = function(element) {
      if (element.matches?.('.island-art')) window.cleanTerrain = !element.querySelector('[data-flat], ellipse');
      return serialize.call(this, element);
    };
    const mode = localStorage.getItem('test-device');
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: mode === 'full' ? 8 : mode === 'paper' ? 2 : 4 });
    Object.defineProperty(navigator, 'deviceMemory', { value: 8 });
    if (mode === 'save-data') Object.defineProperty(navigator, 'connection', { value: { saveData: true } });
    if (mode === 'no-gl') {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        return type === 'webgl2' ? null : original.call(this, type, ...args);
      };
    }
    let landmarkProgram;
    window.projectLandmark = (left, elevation, front) => {
      const gl = document.querySelector('.game-backdrop canvas').getContext('webgl2');
      const matrix = name => new DOMMatrix(gl.getUniform(landmarkProgram, gl.getUniformLocation(landmarkProgram, name)));
      const point = new DOMPoint(left, elevation, front).matrixTransform(matrix('modelViewMatrix')).matrixTransform(matrix('projectionMatrix'));
      return [(1 + point.x / point.w) * innerWidth / 2, (1 - point.y / point.w) * innerHeight / 2];
    };
    for (const method of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const original = WebGL2RenderingContext.prototype[method];
      WebGL2RenderingContext.prototype[method] = function(...args) {
        draws++;
        if (method.endsWith('Instanced')) {
          if (window.captureLandmark && !instances) landmarkProgram = this.getParameter(this.CURRENT_PROGRAM);
          instances += args.at(-1);
        }
        return original.apply(this, args);
      };
    }
    window.requestAnimationFrame = callback => { queue.set(++serial, callback); return serial; };
    window.cancelAnimationFrame = key => queue.delete(key);
    window.stepWorld = (interval = 44) => {
      draws = instances = 0;
      const start = performance.now();
      time = (time || start) + interval;
      for (const [key, callback] of [...queue]) {
        if (queue.delete(key)) callback(time);
      }
      const submitted = performance.now();
      const canvas = document.querySelector('.game-backdrop canvas, .island canvas');
      if (!draws || !canvas) return { draws };
      const context = canvas.getContext('webgl2');
      const { width, height } = canvas;
      const pixel = new Uint8Array(4);
      context.readPixels(0, 0, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
      const finished = performance.now();
      const data = new Uint8Array(width * height * 4);
      context.readPixels(0, 0, width, height, context.RGBA, context.UNSIGNED_BYTE, data);
      let changes = 0;
      const colors = new Set();
      for (let index = 0; index < data.length; index += 68) {
        colors.add(data[index] * 65536 + data[index + 1] * 256 + data[index + 2]);
        if (previous && Math.abs(previous[index] - data[index]) > 2) changes++;
      }
      previous = data;
      return { draws, instances, width, height, changes, colors: colors.size, error: context.getError(),
        submit: submitted - start, complete: finished - start };
    };
  });
  const ready = selector => page.waitForFunction(query => Boolean(document.querySelector(query)), selector, { polling: 50 });
  const step = () => page.evaluate(() => window.stepWorld());
  const checkScene = async (name, selector = '.game-backdrop[data-live]') => {
    await page.waitForFunction(query => { window.stepWorld(); return !!document.querySelector(query); }, selector, { polling: 80 });
    await step();
    const frames = [];
    for (let index = 0; index < 5; index++) {
      const frame = await step();
      assert.equal(frame.error, 0, name);
      assert.ok(frame.draws > 0 && frame.instances > 0 && frame.colors > 50 && frame.changes > 10, `${name}: ${JSON.stringify(frame)}`);
      frames.push(frame);
    }
    const range = key => {
      const values = frames.map(frame => frame[key]).sort((left, right) => left - right);
      return [values[0],values[2],values[4]].map(value => value.toFixed(1)).join('/');
    };
    const { width, height, draws, instances } = frames.at(-1);
    console.log(`${name}: ${width}×${height}, ${draws} draws, ${instances} instances, submit ${range('submit')} ms, readback ${range('complete')} ms`);
    if (process.env.SHOTS) {
      const url = await page.evaluate(() => {
        window.stepWorld();
        return document.querySelector('.game-backdrop canvas, .island canvas').toDataURL();
      });
      writeFileSync(`${process.env.SHOTS}/${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
    }
    assert.equal(await page.locator('.game-backdrop canvas, .island canvas').count(), 1);
    assert.equal(await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      const frame = window.stepWorld();
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      return frame.draws;
    }), 0);
    assert.ok((await step()).draws > 0);
    return { width, height };
  };
  const device = mode => page.evaluate(value => localStorage.setItem('test-device', value), mode);
  const click = selector => page.locator(selector).first().evaluate(button => button.click());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('https://game.test/');
  await ready('.game-backdrop');
  await page.waitForTimeout(350);
  assert.deepEqual(modules, []);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const mode of ['paper', 'save-data', 'no-gl']) {
    await device(mode);
    await page.reload();
    await ready('.game-backdrop');
    await page.waitForTimeout(400);
    assert.deepEqual(modules, []);
    assert.equal(await page.locator('.game-backdrop canvas').count(), 0);
  }
  await device('light');
  await page.reload();
  const hero = await checkScene('campus-light');
  assert.ok(hero.width > 390 && hero.height > 844 && hero.width * hero.height <= 750000);
  const buffer = await page.evaluate(() => {
    for (let index = 0; index < 5; index++) window.stepWorld(180);
    const canvas = document.querySelector('.game-backdrop canvas');
    return canvas.width * canvas.height;
  });
  assert.ok(buffer > 0 && buffer <= 240000, `Adaptive resolution: ${buffer}`);
  await page.evaluate(() => document.querySelector('.game-backdrop canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await ready('.game-backdrop:not([data-live]):not(:has(canvas))');
  await click('.code-heading button');
  await page.locator('#player-name').evaluate(input => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '林間探險隊');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click('.enter-button');
  await ready('.team-options button');
  await click('.team-options button');
  await click('.enter-button');
  await ready('.map-pin');
  const pinPositions = () => page.locator('.map-pin').evaluateAll(pins => pins.map(pin => [pin.offsetLeft, pin.offsetTop]));
  const flatPositions = await pinPositions();
  const island = await checkScene('map-light', '.island[data-ready=true]');
  assert.ok(await page.evaluate(() => window.cleanTerrain), '2D landmark baked into the map');
  assert.ok(await page.evaluate(() => !getComputedStyle(document.querySelector('.game-backdrop'), '::before').backgroundImage.includes('campus.svg')));
  assert.ok(island.width >= 720 && island.height >= 600 && island.width * island.height <= 750000);
  await page.evaluate(() => {
    for (let index = 0; index < 10; index++) window.stepWorld(180);
  });
  await ready('.island[data-ready=false] .map-pin:enabled');
  assert.equal((await step()).draws, 0);
  assert.deepEqual(await pinPositions(), flatPositions);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await ready('.island[data-ready=false]:not(:has(canvas))');
  const themes = ['campus', 'manor', 'cyber', 'archive'];
  const mobileScene = async (name, selector) => {
    await page.waitForFunction(query => {
      const frame = window.stepWorld();
      return frame.draws && document.querySelector(query);
    }, selector, { polling: 80 });
    const frame = await step();
    assert.ok(frame.draws && frame.instances && frame.colors > 50 && !frame.error, name);
    const size = await page.locator('canvas').evaluate(canvas => [canvas.clientWidth, canvas.clientHeight]);
    assert.deepEqual([frame.width, frame.height], size.map(value => value * 2), name);
    assert.ok(frame.width * frame.height <= 1680000, name);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, animations: 'disabled' });
  };
  await device('full');
  for (const theme of themes) {
    await page.evaluate(skin => {
      const key = 'campus_escape_room_local_db_v1';
      const data = JSON.parse(localStorage.getItem(key));
      const story = data.rooms[0].blueprintSnapshot;
      data.progress = [];
      story.themeId = skin;
      const final = story.stages.at(-1);
      story.stages = Array.from({ length: 17 }, (_, index) => ({ ...story.stages[0],
        id: `island-${index}`, orderIndex: index, title: `探險站${index + 1}`, locationNote: '',
      }));
      story.stages.push({ ...final, orderIndex: 17, locationNote: '', title: '探險站18' });
      localStorage.setItem(key, JSON.stringify(data));
      localStorage.setItem('campus-quest-zhuyin', 'on');
    }, theme);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await ready(`html[data-theme=${theme}] .zhuyin-on .map-pages strong`);
    await page.evaluate(async () => { await document.fonts.ready; });
    const names = new Set();
    const coasts = new Set();
    const visited = [];
    const checkPage = async index => {
      const label = `${theme} ${index + 1}/5`;
      assert.equal(await page.locator('.map-pages > span').textContent(), `${index + 1} / 5`, label);
      assert.equal(await page.locator('.map-pages button').first().isDisabled(), index === 0, label);
      assert.equal(await page.locator('.map-pages button').last().isDisabled(), index === 4, label);
      const issues = await page.evaluate(() => {
        const failures = [];
        const map = document.querySelector('.island');
        const island = map.getBoundingClientRect();
        const parts = [];
        for (const part of document.querySelectorAll('.map-pin, .map-pin small, .map-pin > span, .flat-landmark, .map-pages > *')) {
          const rect = part.getBoundingClientRect();
          if (!rect.width) continue;
          const bounds = part.closest('.island') ? island : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
          if (rect.left < bounds.left || rect.right > bounds.right || rect.top < bounds.top || rect.bottom > bounds.bottom) failures.push(`${part.tagName} clipped`);
          if (part.matches('button')) {
            if (rect.width < 44 || rect.height < 44) failures.push('undersized target');
            if (!part.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))) failures.push('obscured target');
            if (part.matches('.map-pin')) {
              const base = island.top + map.clientTop + part.offsetTop;
              for (const label of part.querySelectorAll(':scope > span, :scope > small')) {
                if (label.getBoundingClientRect().top < base + 1) failures.push('label covers landmark base');
              }
            }
          } else if (part.closest('.island')) parts.push(rect);
        }
        if (parts.some((box, index) => parts.slice(index + 1).some(other =>
          Math.min(box.right, other.right) > Math.max(box.left, other.left) + 1 &&
          Math.min(box.bottom, other.bottom) > Math.max(box.top, other.top) + 1))) failures.push('overlapping labels');
        return failures;
      });
      assert.deepEqual(issues, [], `${label}: ${issues.join(', ')}`);
    };
    for (let index = 0; index < 5; index++) {
      if (index) await click('.map-pages button:last-child');
      await checkPage(index);
      const pins = await page.locator('.map-pin small').allTextContents();
      assert.ok(pins.length === 3 || pins.length === 4);
      visited.push(...pins);
      names.add(await page.locator('.map-pages strong').textContent());
      coasts.add(await page.locator('.island-art #coast').getAttribute('points'));
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${theme}-flat-${index + 1}.png` });
    }
    assert.equal(names.size, 5);
    assert.equal(coasts.size, 5);
    assert.deepEqual(visited, Array.from({ length: 18 }, (_, index) => `探險站${index + 1}`));
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (let index = 4; index >= 0; index--) {
      if (index < 4) await click('.map-pages button:first-child');
      await mobileScene(`${theme}-map-${index + 1}`, '.island[data-ready=true]');
      await checkPage(index);
    }
    console.log(`390×844 ${theme}: ${[...names].join('、')} (SVG + WebGL)`);
  }
  const tablets = [[768, 1024], [1024, 768], [834, 1112], [1112, 834], [834, 1194], [1194, 834]];
  await page.evaluate(() => {
    for (const name of Object.keys(localStorage)) if (name.startsWith('campus_escape_player_session')) localStorage.removeItem(name);
    localStorage.setItem('campus-quest-zhuyin', 'on');
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('https://game.test/#/?room=K7M9P2');
  for (const theme of themes) {
    await page.evaluate(skin => {
      const key = 'campus_escape_room_local_db_v1';
      const data = JSON.parse(localStorage.getItem(key));
      data.rooms[0].blueprintSnapshot.themeId = skin;
      localStorage.setItem(key, JSON.stringify(data));
    }, theme);
    for (const [width, height] of [[390, 844], ...tablets]) {
      await device(width === 390 ? 'full' : 'light');
      await page.setViewportSize({ width, height });
      await page.reload();
      await ready('.zhuyin-on #player-name');
      await page.locator('#player-name').evaluate(input => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '平板探險家');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await click('.enter-button');
      await ready(`html[data-theme=${theme}] .team-options button`);
      await page.evaluate(async () => { await document.fonts.ready; });
      if (width === 390) {
        await mobileScene(`${theme}-join-390`, '.game-backdrop[data-live]');
        continue;
      }
      const sample = await page.waitForFunction(() => {
        window.captureLandmark = true;
        const canvas = document.querySelector('.game-backdrop canvas');
        const frame = window.stepWorld();
        if (!canvas?.isConnected || !frame.draws || !frame.instances || Math.abs(frame.width / frame.height - innerWidth / innerHeight) >= .005) return false;
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const title = rect('.game-logo');
        const art = rect('.campus-art img');
        const sheet = rect('.join-sheet');
        const [center] = window.projectLandmark(0, 1.64, 0);
        const errors = [];
        if (!Number.isFinite(center) || Math.abs(center - title.left - title.width / 2) > 3) errors.push('off-center landmark');
        for (const corner of [[-3.5, 1, 1], [3.5, 1, 1], [0, 6.8, 0]]) {
          const [left, top] = window.projectLandmark(...corner);
          if (left < art.left || left > art.right || top < art.top || top > art.bottom) errors.push(`landmark clipped at ${left}, ${top} outside ${art.left},${art.top}–${art.right},${art.bottom}`);
        }
        if (document.documentElement.scrollHeight > innerHeight + 1 || sheet.bottom > innerHeight) errors.push('join page scroll');
        for (const button of document.querySelectorAll('.expedition-join button')) {
          if (button.scrollWidth > button.clientWidth + 2) errors.push(`overflow: ${button.textContent}`);
        }
        return errors;
      }, null, { polling: 80 });
      const issues = await sample.jsonValue();
      await sample.dispose();
      assert.deepEqual(issues, [], `${theme} ${width}×${height}: ${issues.join('; ')}`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/join-${theme}-${width}x${height}.png` });
    }
  }
  console.log(`Tablet entry: ${themes.length} themes × ${tablets.length} viewports with Zhuyin`);
  await device('full');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const theme of themes) {
    await page.evaluate(skin => {
      const key = 'campus_escape_room_local_db_v1';
      const data = JSON.parse(localStorage.getItem(key));
      data.rooms[0].blueprintSnapshot.themeId = skin;
      localStorage.setItem(key, JSON.stringify(data));
    }, theme);
    await page.goto('https://game.test/#/projector/K7M9P2');
    await page.reload();
    await ready(`html[data-theme=${theme}] .projection .game-backdrop`);
    await checkScene(theme);
  }
  assert.deepEqual(errors, []);
} catch (error) {
  console.error(errors);
  throw error;
} finally { await browser.close(); }
