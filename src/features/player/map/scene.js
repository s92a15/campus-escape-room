import Three from '../../../vendor/three.js';
import { populate } from './terrain.js';
import { worlds } from './worlds';

const { MathUtils, Vector3 } = Three;
const spring = time => 1 - Math.exp(-7 * time) * (Math.cos(12 * time) + .58 * Math.sin(12 * time));

export function createIsland({ frame, canvas, context, illustration, shore, low, nodes, unlocked, show, fallback, theme }) {
  const world = worlds[theme];
  const scene = new Three.Scene();
  scene.fog = new Three.Fog(world.fog, 24.4, 32);
  const camera = new Three.PerspectiveCamera(22, 640 / 440, .5, 55);
  const renderer = new Three.WebGLRenderer({ canvas, context, alpha: true, antialias: !low });
  const pins = frame.querySelectorAll('.map-pin');
  const position = new Vector3();
  const focus = new Vector3(0,.44,0);
  const image = new Image();
  const map = new Three.Texture(image);
  let environment;
  let observer;
  let intersection;
  let offscreen = false;
  let objects;
  let clouds;
  let motes;
  let raf = 0;
  let time = 0;
  let last = 0;
  let disposed = false;
  let visible = false;
  let target = 0;
  let rotation = 0;
  let flight;
  let textureUrl;

  function render(now) {
    if (document.hidden || disposed || offscreen || !objects) return;
    if (low && visible && now - last < 32) {
      raf = requestAnimationFrame(render);
      return;
    }
    const delta = Math.min(.06, (now - last) / 1000);
    last = now;
    time += delta;
    const previousRotation = rotation;
    rotation = Math.abs(target - rotation) < .0001 ? target : MathUtils.damp(rotation, target, 4.6, delta);
    const advance = flight ? Math.min(1, (time - flight.start) / .42) : 0;
    const zoom = 1 - (1 - advance) ** 3;
    focus.set(0,.44,0);
    if (flight) focus.lerp(flight.point, .62 * zoom);
    const distance = 24 - 3.4 * zoom;
    const fov = 22 - 1.65 * zoom;
    const cameraMoved = !visible || previousRotation !== rotation || camera.fov !== fov;
    scene.fog.near = distance + .4;
    scene.fog.far = distance + 8;
    camera.position.set(Math.sin(rotation) * distance * .66, distance * .751, Math.cos(rotation) * distance * .66).add(focus);
    camera.fov = fov;
    camera.lookAt(focus);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    objects.forEach(({ root, icon, active, id }, index) => {
      const arriving = unlocked.includes(id) && time < 1.06;
      if (arriving && time < .22) {
        root.rotation.z = Math.sin(82 * time) * .095;
        root.scale.setScalar(.75);
      } else {
        root.rotation.z = 0;
        root.scale.setScalar(arriving ? .75 + spring((time - .22) * 1.2) * .25 : 1);
        root.position.y = arriving ? .045 + .53 * (1 - spring((time - .22) * 1.2)) * -1 : .045;
      }
      if (active) {
        const phase = time % 2.1;
        icon.position.y = phase < .52 ? .51 * spring(phase / .52) : .51 * (1 - spring((phase - .52) / .94));
      }
      if (!cameraMoved) return;
      position.set(root.position.x, .045, root.position.z).project(camera);
      pins[index].style.setProperty('--project-x', `${(position.x + 1) * 50}%`);
      pins[index].style.setProperty('--project-y', `${(1 - position.y) * 50}%`);
    });
    clouds.position.x = Math.sin(time * .29) * .46;
    if (motes) {
      motes.position.y = Math.sin(time * 1.3) * .21;
      motes.rotation.y = Math.sin(time * .16) * .23;
    }
    try {
      renderer.render(scene, camera);
    } catch {
      fallback();
      return;
    }
    if (!visible) { visible = true; show(); }
    if (flight && advance >= 1) finish();
    raf = requestAnimationFrame(render);
  }

  function finish() {
    flight?.resolve();
    flight = undefined;
  }
  function resume() {
    cancelAnimationFrame(raf);
    if (document.hidden || offscreen) { finish(); return; }
    last = performance.now();
    raf = requestAnimationFrame(render);
  }
  function size() {
    renderer.setPixelRatio(low ? 1 : Math.min(2, devicePixelRatio));
    renderer.setSize(frame.clientWidth, frame.clientHeight, false);
    resume();
  }
  function aim(event) {
    const bounds = frame.getBoundingClientRect();
    target = ((event.clientX - bounds.left) / bounds.width - .5) * .26;
  }
  function center() { target = 0; }
  function dispose() {
    if (disposed) return;
    disposed = true;
    finish();
    cancelAnimationFrame(raf);
    observer?.disconnect();
    intersection?.disconnect();
    frame.removeEventListener('pointermove', aim);
    frame.removeEventListener('pointerleave', center);
    document.removeEventListener('visibilitychange', resume);
    image.onload = image.onerror = null;
    if (textureUrl) URL.revokeObjectURL(textureUrl);
    const resources = new Set([map]);
    scene.traverse(part => {
      if (!part.isMesh) return;
      resources.add(part.geometry);
      resources.add(part.material);
      if (part.material.map) resources.add(part.material.map);
      if (part.isInstancedMesh) part.dispose();
    });
    resources.forEach(resource => resource.dispose());
    environment?.dispose();
    scene.clear();
    renderer.dispose();
    if (!context.isContextLost()) renderer.forceContextLoss();
  }

  try {
    renderer.toneMapping = Three.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.outputColorSpace = Three.SRGBColorSpace;
    const drawing = illustration.cloneNode(true);
    drawing.removeAttribute('xmlns');
    drawing.querySelectorAll('[data-flat]').forEach(group => group.remove());
    textureUrl = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(drawing)], { type: 'image/svg+xml' }));
    map.colorSpace = Three.SRGBColorSpace;
    image.onerror = fallback;
    image.onload = () => {
      if (disposed) return;
      try {
        map.needsUpdate = true;
        const sun = new Three.DirectionalLight(world.sun, 2.12);
        sun.position.set(-6,10,4);
        scene.add(sun, new Three.HemisphereLight(world.sky,world.ground,low ? 1.67 : 1.54));
        if (!low) {
          const room = new Three.RoomEnvironment();
          const pmrem = new Three.PMREMGenerator(renderer);
          try {
            environment = pmrem.fromScene(room, .04, .1, 100, {size: 128});
            scene.environment = environment.texture;
            scene.environmentIntensity = .24;
          } finally { room.dispose(); pmrem.dispose(); }
        }
        ({ objects, clouds, motes } = populate(scene, map, shore, nodes, low, theme, world));
        observer = new ResizeObserver(size);
        observer.observe(frame);
        if ('IntersectionObserver' in window) {
          intersection = new IntersectionObserver(([entry]) => {
            offscreen = !entry.isIntersecting;
            resume();
          });
          intersection.observe(frame);
        }
        if (!low) {
          frame.addEventListener('pointermove', aim);
          frame.addEventListener('pointerleave', center);
        }
        document.addEventListener('visibilitychange', resume);
        size();
      } catch { fallback(); }
    };
    image.src = textureUrl;
  } catch (error) { dispose(); throw error; }
  return {
    dispose,
    approach(id) {
      const selected = objects?.find(object => object.id === id);
      if (!visible || disposed || offscreen || !selected || document.hidden) return Promise.resolve();
      finish();
      return new Promise(resolve => { flight = { point: selected.root.position, start: time, resolve }; });
    },
  };
}
