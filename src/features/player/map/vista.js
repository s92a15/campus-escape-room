import Three from '../../../vendor/three.js';
import { runWorld } from './engine.js';
import { worlds } from './worlds';
import { buildLandmark, miniatures } from './landmarks.js';
import { fireflies, lake } from './atmosphere.js';

const { clamp, smoothstep, damp } = Three.MathUtils;
const noise = new Three.ImprovedNoise();

function field(left, front) {
  let amplitude = .58;
  let value = 0;
  for (let octave = 0; octave < 4; octave++) {
    value += amplitude * noise.noise(left, front, 3.42);
    left *= 2.09;
    front *= 2.09;
    amplitude *= .51;
  }
  return value;
}

function elevation(left, front) {
  const radius = Math.hypot(left * .85, front * 1.15);
  if (radius > 6.5) return -2;
  const relief = field(left * .46, front * .46);
  const garden = .59 + .71 * relief * smoothstep(radius, 2.6, 4.1);
  return garden - 1.55 * smoothstep(radius + .65 * relief, 3.9, 5.85);
}

function garden(scene, kit, world, theme, low) {
  const count = low ? 34 : 56;
  const grid = new Three.PlaneGeometry(14, 11, count, count).rotateX(-Math.PI / 2);
  const vertices = grid.attributes.position;
  const colors = new Float32Array(vertices.count * 3);
  const grass = new Three.Color(world.foliage[1]);
  const meadow = new Three.Color(world.foliage[2]);
  const sand = new Three.Color(world.strata[2]);
  const cliff = new Three.Color(world.strata[0]);
  const tint = new Three.Color();
  for (let index = 0; index < vertices.count; index++) {
    const left = vertices.getX(index);
    const front = vertices.getZ(index);
    vertices.setY(index, elevation(left, front));
  }
  grid.computeVertexNormals();
  for (let index = 0; index < vertices.count; index++) {
    const height = vertices.getY(index);
    const slope = 1 - grid.attributes.normal.getY(index);
    tint.copy(grass).lerp(meadow, clamp(.12 + height * .68, 0, 1));
    tint.lerp(cliff, smoothstep(slope, .13, .44)).lerp(sand, 1 - smoothstep(height, .05, .34));
    tint.toArray(colors, index * 3);
  }
  grid.setAttribute('color', new Three.BufferAttribute(colors, 3));
  scene.add(new Three.Mesh(grid, new Three.MeshStandardMaterial({ flatShading: true, vertexColors: true })));
  const { box, light, jewel, pillar, stone, pine, crown, shadow } = kit;
  const digital = theme === 'cyber';
  const random = index => Three.MathUtils.euclideanModulo(Math.sin(index * 917 + 193) * 43879.25, 1);
  for (let index = 1; index <= (low ? 105 : 230); index++) {
    const angle = index * 2.4;
    const radius = 2.39 + 2.85 * random(index);
    const left = Math.cos(angle) * radius * 1.16;
    const front = Math.sin(angle) * radius * .87;
    if (Math.abs(left) < 3.17 && Math.abs(front) < 1.44 || front > 0 && Math.abs(left) < 1.04) continue;
    const bottom = elevation(left, front);
    const size = .38 + random(index + 410) * .75;
    if (bottom < .27) {
      stone(world.strata[index % 2],left,bottom - .21,front,size,.43 * size,size * .64,angle);
    } else if (index < 68 && (Math.abs(left) > 2.57 || front < 0)) {
      const tall = size * (front > 1 ? 1.17 : 2.03);
      shadow(left,bottom,front,size * 1.55,size * 1.23);
      if (digital) {
        box(world.wood,left,bottom - .15,front,size * .42,tall,size * .42);
        light(world.glow,left,bottom + tall - .14,front,size * .42,.06,size * .42);
      } else {
        pillar(world.wood,left,bottom - .1,front,.11,tall * .46,.11);
        const broad = theme === 'archive' || (theme === 'campus' && index % 2);
        const tree = broad ? crown : pine;
        tree(world.foliage[index % 3],left,bottom + tall * .23,front,size,tall * .81,size,angle);
        tree(world.foliage[(index + 1) % 3],left + .07,bottom + tall * .56,front,size * .71,tall * .66,size * .71,angle);
      }
    } else {
      crown(world.foliage[index % 3],left,bottom - .08,front,size * .46,size * .36,size * .49);
      if (!(index % 3)) jewel(world.glow,left,bottom + size * .25,front,.09,.11,.09);
    }
  }
  for (let index = 0; index < 17; index++) {
    const front = 2.13 + index * .26;
    const height = .64 - .38 * smoothstep(index, 3, 11);
    box(index < 6 ? world.strata[2] : world.wood,0,height,front,1.36,.11,.235);
    if (index % 3 === 1) for (const left of [-.65,.65]) {
      pillar(world.wood,left,-.08,front,.095,height + .53,.095);
      if (index % 6 === 1) {
        light(world.glow,left,height + .45,front,.16,.23,.16);
        box(world.brass,left,height + .68,front,.22,.06,.22);
      }
    }
  }
  for (let index = 0; index < 43; index++) {
    const distance = 13 + 13 * random(index + 81);
    const left = (random(index + 194) - .5) * 88;
    const height = 2 + 7.5 * random(index + 231);
    const silhouette = digital ? box : stone;
    silhouette(world.foliage[0],left,-1,-distance,digital ? 3 : 14,height,6);
  }
}

function sky(scene, clock, world, theme, resources) {
  const size = 128;
  const data = new Uint8Array(size * size);
  for (let index = 0; index < data.length; index++) {
    const angle = index % size * 2 * Math.PI / size;
    data[index] = clamp(128 + 228 * noise.noise(2 * Math.cos(angle), 2 * Math.sin(angle), 7 * Math.floor(index / size) / size),0,255);
  }
  const clouds = new Three.DataTexture(data,size,size,Three.RedFormat);
  clouds.wrapS = Three.RepeatWrapping;
  clouds.minFilter = clouds.magFilter = Three.LinearFilter;
  clouds.needsUpdate = true;
  resources.add(clouds);
  const aspect = { value: 1 };
  const horizon = { value: .5 };
  const material = new Three.ShaderMaterial({
    uniforms: {
      time: clock, aspect, horizon, clouds: { value: clouds },
      high: { value: new Three.Color(world.zenith) }, low: { value: new Three.Color(world.horizon) },
      sun: { value: new Three.Color(world.sun) },
    },
    depthTest: false, depthWrite: false,
    vertexShader: `varying vec2 tex; void main(){ tex=uv; gl_Position=vec4(position.xy,1.,1.); }`,
    fragmentShader: `varying vec2 tex; uniform float time, aspect, horizon; uniform vec3 high, low, sun; uniform sampler2D clouds;
      void main(){
        float height = clamp((tex.y - horizon) / max(.1, 1. - horizon),0.,1.);
        vec2 pos = vec2(tex.x * aspect,height);
        float distanceToSun = length((tex - vec2(.14,horizon + (1. - horizon)*.46)) * vec2(aspect,1.));
        float radius = min(.067,(1.-horizon)*.16);
        vec3 sky = mix(low, high, pow(height,.68));
        sky += sun * (.42 * exp(-9. * distanceToSun) + .15 * exp(-3. * distanceToSun));
        sky = mix(sky, sun, 1. - smoothstep(radius, radius + .002, distanceToSun));
        ${theme === 'manor' || theme === 'cyber' ? `
        vec2 stars = tex * vec2(aspect,1.) * 38.;
        float seed = fract(52.982 * fract(dot(floor(stars), vec2(.06711,.00584))));
        float star = 1. - smoothstep(.005, .073, length(fract(stars) - .5));
        sky += sun * star * step(.82, seed) * height * (.58 + .4 * cos(time * 1.6 + seed * 52.));` : ''}
        ${theme === 'cyber' ? `sky += sun * .24 * (1. - smoothstep(.0007,.002,abs(distanceToSun - radius * 1.32)));` : ''}
        float cloud = texture2D(clouds, vec2(pos.x * .45 - .008 * time, pos.y)).r;
        cloud += .36 * texture2D(clouds, vec2(pos.x * 1.4 - .016 * time, pos.y * .82)).r;
        sky = mix(sky,low,smoothstep(.76,.95,cloud) * .54 * smoothstep(.0,.35,height));
        gl_FragColor = vec4(sky,1.);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new Three.Mesh(new Three.PlaneGeometry(2,2), material);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  scene.add(dome);
  return { aspect, horizon };
}

export function createVista(options) {
  const { theme, low, hero } = options;
  const world = worlds[theme];
  return runWorld(options, world, ({ scene, clock, start, resources }) => {
    const camera = new Three.PerspectiveCamera(38, 1, .35, 145);
    scene.fog = new Three.Fog(world.horizon, 25, 48);
    const skyView = sky(scene, clock, world, theme, resources);
    const kit = miniatures(scene, world, clock);
    garden(scene, kit, world, theme, low);
    const rotor = buildLandmark(scene, kit, theme, world, clock);
    kit.flush();
    lake(scene, clock, world, low, (left, front) => -elevation(left, front), 0, theme === 'cyber');
    const motes = fireflies(scene, clock, world.glow, low ? 35 : 120, 11, theme === 'cyber');
    let distance = 20;
    let pitch = .23;
    let target = 0;
    let turn = 0;
    const aim = event => { target = (event.clientX / innerWidth - .5) * .18; };
    const center = () => { target = 0; };
    if (!low) {
      window.addEventListener('pointermove', aim);
      window.addEventListener('pointerleave', center);
      resources.add({ dispose() {
        window.removeEventListener('pointermove', aim);
        window.removeEventListener('pointerleave', center);
      } });
    }
    const landmark = hero && options.frame.parentElement.querySelector('.campus-art img');
    start({
      camera, fps: 30, landmark,
      resize(width, height, quality) {
        const aspect = width / height;
        const narrow = width <= 860;
        const slot = landmark && getComputedStyle(landmark).getPropertyValue('--frame-landmark') && landmark.getBoundingClientRect();
        const framed = slot && slot.height > 0 && slot.width > 0;
        const across = framed ? (slot.left + slot.width / 2) / width
          : hero && !narrow ? Math.max(.28, .5 - 290 / width) : narrow ? .11 : .16;
        const down = framed ? (slot.top + slot.height * .72) / height
          : hero && narrow ? .249 : hero ? .69 : .64;
        const span = framed ? Math.max(7.8 * height / slot.height, 10 * height / slot.width)
          : hero && narrow ? 24 : Math.max(13.6, (hero ? 20.8 : 15) / aspect);
        distance = span / (2 * Math.tan(19 * Math.PI / 180));
        pitch = framed ? .105 : hero && narrow ? .059 : .208;
        camera.setViewOffset(width, height, (.5 - across) * width, (.5 - down) * height, width, height);
        scene.fog.near = distance + 3;
        scene.fog.far = distance + 26;
        skyView.aspect.value = aspect;
        skyView.horizon.value = 1 - down + Math.tan(pitch) / (2 * Math.tan(19 * Math.PI / 180));
        motes.count = Math.min(motes.instanceMatrix.count, [14,35,120][quality]);
      },
      update(delta) {
        const time = clock.value;
        turn = damp(turn, target + .069 * Math.sin(time * .23), 2.4, delta);
        const yaw = .31 + turn;
        const reach = distance * Math.cos(pitch);
        camera.position.set(reach * Math.sin(yaw), 1.64 + distance * Math.sin(pitch) + .17 * Math.sin(time * .4), reach * Math.cos(yaw));
        camera.lookAt(0,1.64,0);
        if (rotor) rotor.rotation.z = time * .46;
      },
    });
  });
}
