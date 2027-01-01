import coreUrl from '../fonts/campus-zhuyin-core.woff2?url';
import commonUrl from '../fonts/campus-zhuyin-common.woff2?url';

export { glyphRuns } from './zhuyin';

const extended = import.meta.glob<string>('../fonts/campus-zhuyin-[0-9A-F]*.woff2', {
  eager: true, query: '?url', import: 'default',
});

function registerSubset(family: string, url: string, unicodeRange: string) {
  const face = new FontFace(family, `url("${url}")`, { unicodeRange, display: 'swap' });
  document.fonts.add(face);
  const worker = import.meta.env.PROD && navigator.serviceWorker;
  if (worker && !worker.controller && !url.startsWith('data:')) {
    void face.loaded.then(() => worker.ready).then(registration => {
      registration.active?.postMessage({ type: 'zhuyin', url: new URL(url, document.baseURI).href });
    }).catch(() => undefined);
  }
}

async function registerFonts() {
  const core = new FontFace('Campus Zhuyin', `url("${coreUrl}")`);
  await core.load();
  document.fonts.add(core);
  registerSubset('Campus Zhuyin Common', commonUrl, 'U+4E00-9FFF');
  for (const [path, url] of Object.entries(extended)) {
    const range = path.match(/([0-9A-F]+-[0-9A-F]+)\.woff2$/)?.[1];
    if (!range) throw new Error(`Invalid font range: ${path}`);
    registerSubset('Campus Zhuyin Extended', url, `U+${range}`);
  }
}

let ready: Promise<void> | undefined;

export function loadFont() {
  ready ??= registerFonts().catch(error => {
    ready = undefined;
    throw error;
  });
  return ready;
}
