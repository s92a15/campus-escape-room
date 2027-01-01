import assert from 'node:assert/strict';

const mode = process.env.FULLSCREEN_CHECK;
const screens = new Set(['login', 'library', '關卡', 'print', 'desk', 'projector', 'default', 'join', 'lobby', 'map',
  'plain map', 'route', 'choices', 'reward', 'arrival code', 'password', 'badges', 'paused', 'timeout', 'success']);

export async function setupFullscreen(page) {
  if (!mode) return;
  assert.ok(['native', 'simulated'].includes(mode));
  console.log(`Fullscreen checks: ${mode}`);
  if (mode === 'native') return;
  await page.addInitScript(() => {
    let current = null;
    const change = element => {
      current = element;
      document.dispatchEvent(new Event('fullscreenchange'));
    };
    Object.defineProperties(document, {
      fullscreenEnabled: { value: true }, fullscreenElement: { get: () => current },
      exitFullscreen: { value: async () => change(null) },
    });
    Element.prototype.requestFullscreen = async function() { change(this); };
  });
}

export async function toggleFullscreen(page, name, enter) {
  if (!mode || !screens.has(name)) return;
  const button = page.locator('.fullscreen-button');
  await button.evaluate(control => {
    const box = control.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    if (!control.contains(hit) || box.width < 44 || box.height < 44) throw Error(`Unreachable fullscreen control at ${innerWidth}`);
    control.click();
  });
  await page.waitForFunction(active => {
    const button = document.querySelector('.fullscreen-button');
    return document.fullscreenElement === (active ? document.documentElement : null)
      && button?.getAttribute('aria-pressed') === String(active)
      && button.getAttribute('aria-label') === (active ? '退出全螢幕' : '全螢幕');
  }, enter, { polling: 40 });
}
