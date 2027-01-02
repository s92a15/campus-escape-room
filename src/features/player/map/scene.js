import Three from '../../../vendor/three.js';
import { baseRadius, populate, worldX, worldZ } from './terrain.js';
import { buildLandmark, miniatures } from './landmarks.js';
import { landmarkSite } from './regions';
import { runWorld } from './engine.js';
export { createVista } from './vista.js';

const spring = time => 1 - Math.exp(-7 * time) * (Math.cos(12 * time) + .58 * Math.sin(12 * time));

export function createIsland(options) {
  const { frame, illustration, region, low, nodes, unlocked, fallback, theme } = options;
  const { world, layout } = region;
  return runWorld(options, world, ({ scene, clock, start, resources }) => {
    const camera = new Three.PerspectiveCamera(22, 640 / 440, .5, 55);
    scene.fog = new Three.Fog(world.fog, 24.4, 32);
    const pins = frame.querySelectorAll('.map-pin');
    const position = new Three.Vector3();
    const front = new Three.Vector3();
    const focus = new Three.Vector3();
    let view;
    let markerScale = 1;
    let target = 0;
    let rotation = 0;
    let flight;
    const finish = () => { flight?.resolve(); flight = undefined; };
    const aim = event => {
      const bounds = frame.getBoundingClientRect();
      target = ((event.clientX - bounds.left) / bounds.width - .5) * .24;
    };
    const center = () => { target = 0; };

    function update(delta) {
      const time = clock.value;
      const angle = target + .028 * Math.sin(time * .32);
      rotation = Three.MathUtils.damp(rotation, angle, 4.6, delta);
      const advance = flight ? Math.min(1, (time - flight.start) / .42) : 0;
      const zoom = 1 - (1 - advance) ** 3;
      focus.set(0,.44,0);
      if (flight) focus.lerp(flight.point, .62 * zoom);
      const distance = 24 - 3.4 * zoom;
      scene.fog.near = distance + .4;
      scene.fog.far = distance + 8;
      front.set(Math.sin(rotation), 0, Math.cos(rotation));
      camera.position.copy(front).multiplyScalar(distance * .54).setY(distance * .842).add(focus);
      camera.fov = 22 - 1.65 * zoom;
      camera.lookAt(focus);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      view.objects.forEach(({ root, icon, active, id }, index) => {
        const arriving = unlocked.includes(id) && time < 1.06;
        const lift = arriving ? spring(Math.max(0, time - .22) * 1.2) : 1;
        root.rotation.z = arriving && time < .22 ? Math.sin(82 * time) * .095 : 0;
        root.scale.setScalar(markerScale * (.75 + lift * .25));
        root.position.y = .045 - .53 * (1 - lift);
        if (active) icon.position.y = .26 + .22 * Math.sin(time * 3.1 + index);
        position.set(root.position.x, .045, root.position.z).addScaledVector(front, baseRadius * markerScale).project(camera);
        const left = `${((position.x + 1) * 50).toFixed(2)}%`;
        const top = `${((1 - position.y) * 50).toFixed(2)}%`;
        const style = pins[index].style;
        if (style.getPropertyValue('--project-x') !== left) style.setProperty('--project-x', left);
        if (style.getPropertyValue('--project-y') !== top) style.setProperty('--project-y', top);
      });
      view.illuminated.color.set(world.glow).multiplyScalar(.85 + .31 * Math.sin(time * 3));
      if (flight && advance >= 1) finish();
    }

    const drawing = illustration.cloneNode(true);
    drawing.removeAttribute('xmlns');
    drawing.querySelectorAll('[data-flat]').forEach(group => group.remove());
    if (!low && frame.clientWidth * devicePixelRatio > 1280) {
      drawing.setAttribute('width', '1600');
      drawing.setAttribute('height', '1100');
    }
    const textureUrl = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(drawing)], { type: 'image/svg+xml' }));
    const image = new Image();
    const map = new Three.Texture(image);
    resources.add(map);
    resources.add({ dispose() {
      image.onload = image.onerror = null;
      URL.revokeObjectURL(textureUrl);
      frame.removeEventListener('pointermove', aim);
      frame.removeEventListener('pointerleave', center);
    } });
    map.colorSpace = Three.SRGBColorSpace;
    map.anisotropy = low ? 1 : 2;
    image.onerror = fallback;
    image.onload = () => {
      try {
        map.needsUpdate = true;
        const site = landmarkSite(layout, nodes.length);
        view = populate(scene, map, layout, nodes, low, theme, world, clock, site);
        const landmark = new Three.Group();
        const scale = .36 * site.scale;
        landmark.scale.setScalar(scale);
        landmark.rotation.y = -.24;
        landmark.position.set(worldX(site.left), .02 - .41 * scale, worldZ(site.top + 30 * site.scale));
        const kit = miniatures(landmark, world, clock);
        buildLandmark(landmark, kit, theme, world, clock);
        kit.flush();
        scene.add(landmark);
        if (!low) {
          frame.addEventListener('pointermove', aim);
          frame.addEventListener('pointerleave', center);
        }
        start({ camera, update, fps: 30, pause: finish, resize: (_width, height, quality) => {
          markerScale = Math.min(.88, .5 + height / 1200);
          view.motes.count = Math.min(view.motes.instanceMatrix.count, [8, 18, 56][quality]);
        } });
      } catch { fallback(); }
    };
    image.src = textureUrl;
    return { approach(id) {
      const selected = view.objects.find(object => object.id === id);
      if (!selected) return Promise.resolve();
      finish();
      return new Promise(resolve => { flight = { point: selected.root.position, start: clock.value, resolve }; });
    } };
  });
}
