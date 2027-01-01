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
    for (const method of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const original = WebGL2RenderingContext.prototype[method];
      WebGL2RenderingContext.prototype[method] = function(...args) {
        draws++;
        if (method.endsWith('Instanced')) instances += args.at(-1);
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
  await checkScene('campus-light');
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
  await checkScene('map-light', '.island[data-ready=true]');
  await page.evaluate(() => {
    for (let index = 0; index < 10; index++) window.stepWorld(180);
  });
  await ready('.island[data-ready=false] .map-pin:enabled');
  assert.equal((await step()).draws, 0);
  assert.deepEqual(await pinPositions(), flatPositions);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await ready('.island[data-ready=false]:not(:has(canvas))');
  await device('full');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const theme of ['campus', 'manor', 'cyber', 'archive']) {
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
