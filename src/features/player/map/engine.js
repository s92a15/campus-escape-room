import Three from '../../../vendor/three.js';

const budgets = {
  backdrop: [[.75, 240000], [1, 480000], [1.75, 1350000]],
  hero: [[1, 240000], [1.5, 750000], [2.5, 1680000]],
  island: [[1.25, 240000], [2, 750000], [3, 1680000]],
};

export function runWorld({ frame, canvas, context, low, show, fallback, hero, region }, world, setup) {
  const budget = region ? budgets.island : hero ? budgets.hero : budgets.backdrop;
  const renderer = new Three.WebGLRenderer({ canvas, context, alpha: true, antialias: !low });
  const scene = new Three.Scene();
  const clock = { value: 0 };
  const resources = new Set();
  let animation;
  let observer;
  let intersection;
  let disposed = false;
  let offscreen = false;
  let visible = false;
  let raf = 0;
  let last = 0;
  let quality = low ? 1 : 2;
  let samples = 0;
  let slow = 0;
  let stalls = 0;
  let deadline = 0;

  function render(now) {
    if (disposed || offscreen || document.hidden) return;
    const period = 1000 / (quality === 2 ? animation.fps : quality ? 24 : 18);
    if (now + 1 < deadline) {
      raf = requestAnimationFrame(render);
      return;
    }
    deadline = (now - deadline < period ? deadline : now) + period;
    const elapsed = Math.max(0, now - last);
    last = now;
    const delta = Math.min(.08, elapsed / 1000);
    clock.value += delta;
    try {
      if (!visible && animation.landmark && frame.clientWidth >= 680) animation.resize(frame.clientWidth, frame.clientHeight, quality);
      animation.update(delta);
      renderer.render(scene, animation.camera);
      if (!visible) { visible = true; show(); }
      stalls = elapsed > 140 ? stalls + 1 : 0;
      if (stalls >= 4) {
        if (!quality) { fallback(); return; }
        quality--;
        resize();
        return;
      }
      if (quality && clock.value > 1) {
        if (elapsed > Math.max(45, period * 1.5)) slow++;
        if (++samples >= 24) {
          if (slow >= 10) { quality--; resize(); return; }
          samples = slow = 0;
        }
      }
    } catch { fallback(); return; }
    raf = requestAnimationFrame(render);
  }
  function resume() {
    cancelAnimationFrame(raf);
    if (disposed) return;
    if (document.hidden || offscreen) { animation.pause?.(); return; }
    last = performance.now();
    deadline = 0;
    raf = requestAnimationFrame(render);
  }
  function resize() {
    const width = Math.max(1, frame.clientWidth);
    const height = Math.max(1, frame.clientHeight);
    const [density, cap] = budget[quality];
    const ratio = Math.min(devicePixelRatio, density, Math.sqrt(cap / (width * height)));
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      renderer.setDrawingBufferSize(width, height, ratio);
    }
    animation.resize(width, height, quality);
    samples = slow = stalls = 0;
    resume();
  }
  function start(view) {
    animation = view;
    observer = new ResizeObserver(resize);
    observer.observe(frame);
    if (view.landmark) observer.observe(view.landmark);
    if (window.IntersectionObserver) {
      intersection = new IntersectionObserver(([entry]) => {
        offscreen = !entry.isIntersecting;
        resume();
      });
      intersection.observe(frame);
    }
    document.addEventListener('visibilitychange', resume);
    resize();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(raf);
    observer?.disconnect();
    intersection?.disconnect();
    document.removeEventListener('visibilitychange', resume);
    animation?.pause?.();
    scene.traverse(part => {
      if (!part.isMesh) return;
      resources.add(part.geometry);
      resources.add(part.material);
      if (part.material.map) resources.add(part.material.map);
      if (part.isInstancedMesh) part.dispose();
    });
    resources.forEach(resource => resource.dispose());
    renderer.dispose();
    if (!context.isContextLost()) renderer.forceContextLoss();
  }
  try {
    renderer.toneMapping = Three.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.debug.onShaderError = () => { throw Error('World shader failed to link'); };
    const sun = new Three.DirectionalLight(world.sun, 2.12);
    sun.position.set(-6,10,4);
    scene.add(sun, new Three.HemisphereLight(world.sky, world.ground, low ? 1.67 : 1.54));
    if (!low) {
      const room = new Three.RoomEnvironment();
      const pmrem = new Three.PMREMGenerator(renderer);
      try {
        const environment = pmrem.fromScene(room, .04, .1, 100, { size: 64 });
        resources.add(environment);
        scene.environment = environment.texture;
        scene.environmentIntensity = .24;
      } finally { room.dispose(); pmrem.dispose(); }
    }
    const actions = setup({ scene, clock, start, resources });
    return {
      dispose,
      approach: id => visible && !offscreen && !disposed && !document.hidden && actions?.approach
        ? actions.approach(id) : Promise.resolve(),
    };
  } catch (error) { dispose(); throw error; }
}
