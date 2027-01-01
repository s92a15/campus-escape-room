import Three from '../../../vendor/three.js';
import { fireflies, lake, pennant, wind } from './atmosphere.js';

const worldX = left => (left - 320) * .019;
const worldZ = top => (top - 220) * .024;

export function vignette() {
  const rgba = new Uint8Array(64 * 64 * 4);
  for (let pixel = 0; pixel < rgba.length; pixel += 4) {
    const radius = Math.hypot((pixel / 4) % 64 - 31.5, Math.floor(pixel / 256) - 31.5);
    rgba[pixel] = rgba[pixel + 1] = rgba[pixel + 2] = 255;
    rgba[pixel + 3] = 255 * Math.max(0, 1 - (radius / 32) ** 2) ** 2;
  }
  const texture = new Three.DataTexture(rgba, 64, 64);
  texture.magFilter = Three.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function warmInk(shader) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <tonemapping_fragment>', `
    gl_FragColor.rgb = pow(max(vec3(0.), gl_FragColor.rgb), vec3(.96, .99, 1.035)) * vec3(1.05,.99,.89);
    #include <tonemapping_fragment>`);
}

function parchment(shader) {
  warmInk(shader);
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
    #include <map_fragment>
    float fibre = fract(52.982 * fract(dot(floor(vMapUv * vec2(1150.,780.)), vec2(.06711,.00584))));
    float mist = exp(-5.0 * (1.0 - vMapUv.y)) * .78;
    diffuseColor.rgb = mix(diffuseColor.rgb * (.91 + .16 * fibre), vec3(.94,.73,.40), mist);`);
}

function beam(color, clock) {
  return new Three.ShaderMaterial({
    uniforms: { tint: { value: new Three.Color(color) }, time: clock },
    transparent: true, depthWrite: false, side: Three.DoubleSide, blending: Three.AdditiveBlending,
    vertexShader: `varying vec2 tex;
      void main(){ tex = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec2 tex; uniform vec3 tint; uniform float time;
      void main(){ float rays = .57 + .43 * pow(abs(cos(tex.x * 25.1327 - time)), 8.);
        gl_FragColor = vec4(tint, (.55 + .28 * sin(time * 3.)) * rays * pow(1. - tex.y, 2.)); }`,
  });
}

export function populate(scene, map, shore, nodes, low, theme, world, clock) {
  const { strata, brass, wood, accent: flagRed, glow } = world;
  const terminal = theme === 'cyber';
  const campus = theme === 'campus';
  const materials = new Map();
  const paint = color => {
    if (typeof color !== 'string') return color;
    if (!materials.has(color)) {
      const material = new Three.MeshStandardMaterial({ color, roughness: .91 });
      if (campus) material.onBeforeCompile = warmInk;
      materials.set(color, material);
    }
    return materials.get(color);
  };
  const mesh = (parent, geometry, color, left, height, depth) => {
    const part = new Three.Mesh(geometry, paint(color));
    part.position.set(left, height, depth);
    parent.add(part);
    return part;
  };
  const cube = new Three.BoxGeometry();
  const box = (parent, color, size, ...position) => {
    const part = mesh(parent, cube, color, ...position);
    part.scale.set(...size);
    return part;
  };
  const shape = new Three.Shape(shore.map(([left, top]) => new Three.Vector2(worldX(left), -worldZ(top))));
  const coast = shape.getPoints();
  lake(scene, clock, world, low, (left, front) => {
    let closest = 9;
    coast.forEach((from, index) => {
      const to = coast[(index + 1) % coast.length];
      const across = to.x - from.x;
      const along = to.y - from.y;
      const amount = Three.MathUtils.clamp(((left - from.x) * across - (front + from.y) * along) / (across ** 2 + along ** 2), 0, 1);
      closest = Math.min(closest, (left - from.x - amount * across) ** 2 + (front + from.y + amount * along) ** 2);
    });
    return Math.sqrt(closest);
  }, -.43, terminal);
  const cover = new Three.ShapeGeometry(shape);
  const vertices = cover.attributes.position;
  for (let index = 0; index < vertices.count; index++) {
    cover.attributes.uv.setXY(index, .5 + vertices.getX(index) / (.019 * 640), .5 + vertices.getY(index) / (.024 * 440));
  }
  const vellum = terminal ? new Three.MeshBasicMaterial({ map }) : new Three.MeshStandardMaterial({ map, roughness: 1 });
  if (campus) vellum.onBeforeCompile = parchment;
  mesh(scene, cover, vellum, 0, .02, 0).rotation.x = -Math.PI / 2;
  for (const [height, depth, color] of [[-.49,.28,strata[0]],[-.28,.18,strata[1]],[-.12,.075,strata[2]]]) {
    const contour = new Three.ExtrudeGeometry(shape, { depth, bevelSize: .046, bevelThickness: .035, bevelSegments: 1 });
    mesh(scene, contour, color, 0, height, 0).rotation.x = -Math.PI / 2;
  }
  const shade = vignette();
  const form = new Three.Object3D();
  const place = (batch, index, left, height, depth, width, tall, length) => {
    form.position.set(left, height, depth);
    form.scale.set(width, tall, length);
    form.updateMatrix();
    batch.setMatrixAt(index, form.matrix);
  };
  const batch = (geometry, color, instances) => {
    const objects = new Three.InstancedMesh(geometry, paint(color), instances.length);
    instances.forEach((instance, index) => place(objects, index, ...instance));
    scene.add(objects);
    return objects;
  };
  const shadows = [];
  const trunks = [];
  const foliage = [];
  const tips = [];
  const pebbles = [];
  const grasses = [];
  const clumps = [[83,190],[140,127],[225,101],[282,97],[393,104],[429,190],[551,213],[530,309],[356,339],[185,332],[97,310],[385,218],[175,216],[295,277]];
  const clear = (left, top) => nodes.every(node => Math.hypot(left - node.point[0], top - node.point[1]) > 58);
  clumps.forEach(([left, top], index) => {
    for (let offset = 0; offset < (low ? 2 : 4); offset++) {
      const east = left + Math.cos(offset * 2.39) * 22;
      const south = top + Math.sin(offset * 2.39) * 18;
      if (!clear(east, south)) continue;
      const size = .52 + ((index * 7 + offset * 5) % 8) / 14;
      const across = worldX(east);
      const front = worldZ(south);
      shadows.push([across + .04, .03, front + .04, size * 1.24, 1, size * .93]);
      trunks.push([across,.17 * size,front,.065 * size,.32 * size,.065 * size]);
      if (terminal) {
        foliage.push([across,.37 * size,front,.36 * size,.74 * size,.38 * size]);
        tips.push([across,.8 * size,front,.28 * size,.1 * size,.29 * size]);
      } else {
        foliage.push([across,.47 * size,front,.33 * size,.69 * size,.33 * size]);
        tips.push([across,.73 * size,front,.25 * size,.62 * size,.25 * size]);
      }
      pebbles.push([across + .2,.072,front + .22,.15,.11,.1]);
      grasses.push([across - .26,.12,front + .24,.07,.22,.06], [across - .36,.1,front + .22,.06,.18,.05]);
    }
  });
  const cone = new Three.ConeGeometry(1, 1, 7);
  const orb = new Three.IcosahedronGeometry(1, 0);
  batch(new Three.CylinderGeometry(1,1,1,6), campus ? '#785333' : wood, trunks);
  const crown = terminal ? cube : theme === 'archive' ? orb : cone;
  batch(crown, terminal ? world.foliage[0] : wind(world.foliage[0], clock), foliage);
  batch(crown, terminal ? new Three.MeshBasicMaterial({ color: glow }) : wind(world.foliage[1], clock), tips);
  batch(terminal ? cube : cone, wind(world.foliage[2], clock), grasses);
  batch(terminal ? cube : orb, campus ? '#ad8956' : strata[1], pebbles);
  const fog = [];
  const illuminated = new Three.MeshBasicMaterial({ color: glow });
  const landmark = (icon, final, locked) => {
    const light = locked ? '#817a78' : illuminated;
    const trim = locked ? '#73696f' : brass;
    if (theme === 'manor') {
      for (const side of final ? [-1, 0, 1] : [0]) {
        const height = side ? .85 : 1.34;
        const radius = side ? .24 : .4;
        const left = side * .56;
        mesh(icon, new Three.CylinderGeometry(radius, radius * 1.1, height, 8), wood, left, .32 + height / 2, 0);
        mesh(icon, new Three.CylinderGeometry(radius * 1.22, radius, .14, 8), trim, left, .31 + height, 0);
        mesh(icon, new Three.ConeGeometry(radius * 1.35, side ? .6 : .9, 8), locked ? wood : flagRed, left, height + (side ? .65 : .81), 0);
        for (const direction of [-1, 1]) box(icon, light, [.085, height * .38, .08], left + direction * radius * .33, height * .58 + .33, radius * .93);
      }
      mesh(icon, orb, light, 0, 2.63, 0).scale.set(.13, .24, .13);
    } else if (terminal) {
      for (const side of [-1, 1]) box(icon, wood, [.19, 1.6, .26], side * .27, 1.04, 0).rotation.z = side * .29;
      for (const level of [.54, .86, 1.18]) box(icon, trim, [1.7 - level, .085, .3], 0, level, 0);
      box(icon, light, [.06, 1.28, .06], 0, 1.78, 0);
      mesh(icon, orb, locked ? wood : flagRed, 0, 1.95, 0).scale.setScalar(.22);
      for (const radius of final ? [.46, .72, .98] : [.46, .72]) {
        for (const side of [0, Math.PI]) mesh(icon, new Three.TorusGeometry(radius,.052,5,14,1.65), light,0,1.95,0).rotation.z = side - .825;
      }
    } else {
      for (const [level, length, cover, angle] of [[.52, 1.45, wood, -.2], [.95, 1.28, flagRed, .18], [1.38, 1.41, wood, -.1]]) {
        const book = new Three.Group();
        book.rotation.y = angle;
        icon.add(book);
        box(book, locked ? trim : glow, [length - .08, .3, .84], 0, level, 0);
        for (const side of [-1, 1]) box(book, locked ? wood : cover, [length, .07, .95], 0, level + side * .18, 0);
        box(book, trim, [.13, .42, .98], -.42, level, 0);
      }
      mesh(icon, new Three.TorusGeometry(.43, .09, 8, 22), trim, .1, 2, .1);
      box(icon, wood, [.15, .78, .17], -.46, 1.48, .23).rotation.z = -.82;
      if (final) box(icon, light, [.33, .33, .1], .1, 2, .1).rotation.z = Math.PI / 4;
    }
  };
  const objects = nodes.map(({ stage, status, point }) => {
    const root = new Three.Group();
    const locked = status === 'LOCKED';
    const active = status === 'NAVIGATING' || status === 'SOLVING';
    const left = worldX(point[0]);
    const depth = worldZ(point[1]);
    root.position.set(left, .045, depth);
    scene.add(root);
    shadows.push([left + .12, .037, depth + .06, 2.9, 1, 2.5]);
    const sides = terminal ? 6 : theme === 'archive' ? 4 : 12;
    mesh(root, new Three.CylinderGeometry(.78,.92,.2,sides), wood, 0,.115,0);
    mesh(root, new Three.CylinderGeometry(.73,.79,.12,sides), locked ? '#979896' : brass, 0,.26,0);
    const icon = new Three.Group();
    root.add(icon);
    icon.rotation.y = -.24;
    if (!campus && (stage.isFinalStage || status === 'AVAILABLE')) {
      landmark(icon, stage.isFinalStage, locked);
    } else if (stage.isFinalStage) {
      for (const side of [-1,0,1]) {
        const height = side ? .84 : 1.49;
        const width = side ? .38 : .65;
        box(icon, locked ? '#9a978f' : '#ffdf9c', [width,height,width],side * .52,.3 + height / 2,0);
        mesh(icon, new Three.ConeGeometry(width,.7,4), locked ? '#5b6470' : flagRed,side * .52,.63 + height,0).rotation.y = Math.PI / 4;
        box(icon, wood,[.12,.32,.05],side * .52,side ? .79 : .55,width / 2);
      }
      mesh(icon,new Three.CylinderGeometry(.22,.22,.1,20),brass,0,1.42,.34).rotation.x = Math.PI / 2;
      box(icon,wood,[.035,.16,.03],0,1.49,.4);
      box(icon,wood,[.14,.035,.03],.06,1.42,.4);
    }
    const shift = stage.isFinalStage ? .62 : 0;
    if (locked) {
      mesh(icon, new Three.TorusGeometry(.32,.105,7,18,Math.PI), '#484846',0,1,shift);
      box(icon,'#716e69',[.91,.71,.42],0,.69,shift);
      box(icon,'#241d1c',[.12,.28,.03],0,.71,shift + .22);
      for (let index = 0; index < 6; index++) fog.push([left + Math.sin(index * 1.04) * .74,.36,depth + Math.cos(index * 1.04) * .61,.5,.28,.49]);
    } else if (status === 'CLEARED') {
      box(icon,wood,[.16,1.12,.16],0,.79,shift);
      mesh(icon,new Three.CylinderGeometry(.65,.65,.19,24),brass,0,1.39,shift).rotation.x = Math.PI / 2;
      mesh(icon,new Three.TorusGeometry(.55,.055,6,24),'#fff0a0',0,1.39,shift + .11);
      const star = new Three.Shape(Array.from({ length: 10 }, (_, index) => {
        const radius = index % 2 ? .21 : .44;
        return new Three.Vector2(Math.sin(index * Math.PI / 5) * radius, Math.cos(index * Math.PI / 5) * radius);
      }));
      mesh(icon,new Three.ExtrudeGeometry(star,{depth:.05,bevelEnabled:false}),'#ad4b19',0,1.39,shift + .12);
    } else {
      mesh(root, new Three.CylinderGeometry(.03,.81,3.45,20,1,true), beam(campus ? '#ffdf86' : glow,clock),0,2.04,0);
      const ring = mesh(root, new Three.TorusGeometry(.77,.055,6,terminal ? 6 : 32),illuminated,0,.36,0);
      ring.rotation.x = Math.PI / 2;
      if (status === 'SOLVING') {
        const book = new Three.Group();
        book.position.set(0,1.18,shift);
        book.rotation.x = -.64;
        icon.add(book);
        for (const side of [-1,1]) {
          const page = new Three.Group();
          page.rotation.y = -side * .35;
          book.add(page);
          box(page,campus ? '#285946' : flagRed,[.73,1.04,.13],side * .365,0,0);
          box(page,campus ? '#fff2bd' : glow,[.63,.91,.09],side * .325,0,.1);
          for (const line of [-.12,.04,.2]) box(page,wood,[.4,.035,.02],side * .32,line,.15);
        }
        box(book,flagRed,[.11,.6,.05],.11,-.33,.23);
      } else if (status === 'NAVIGATING') {
        mesh(icon, new Three.TorusGeometry(.43,.18,10,20), flagRed,0,1.42,shift);
        mesh(icon, new Three.ConeGeometry(.36,.67,10), flagRed,0,.78,shift).rotation.x = Math.PI;
        mesh(icon, orb, brass,0,1.42,shift).scale.setScalar(.23);
      } else if (campus) {
        const pole = stage.isFinalStage ? 0 : -.4;
        const high = stage.isFinalStage ? 2.92 : 2.12;
        mesh(icon,new Three.CylinderGeometry(.05,.072,high,8),wood,pole,high / 2 + .24,0);
        mesh(icon,orb,brass,pole,high + .29,0).scale.setScalar(.15);
        pennant(icon, clock, flagRed, pole, high + .19, 0);
      }
    }
    return { root, icon, active, id: stage.id };
  });
  batch(new Three.PlaneGeometry().rotateX(-Math.PI / 2), new Three.MeshBasicMaterial({ map: shade, color: '#371b10', transparent:true, depthWrite:false, opacity:.68 }), shadows);
  const puff = new Three.IcosahedronGeometry(1,1);
  if (fog.length) batch(puff, new Three.MeshStandardMaterial({color:'#aaa9a7', transparent:true, depthWrite:false, opacity:.55}), fog);
  const clouds = batch(terminal ? cube : puff,new Three.MeshStandardMaterial({ color:campus ? '#fff3d6' : world.sky, flatShading:true, transparent:true, opacity:terminal ? .16 : .72, depthWrite:false }),
    [[-5,1.4,-3.25],[4.95,1.3,4],[5.7,.9,-2.99],[-5.7,.8,3.52]].flatMap(([left,height,depth]) => [
      [left,height,depth,.64,.4,.46],[left-.52,height-.11,depth,.58,.24,.33],[left+.5,height-.12,depth,.41,.21,.36],
    ]));
  const motes = fireflies(scene, clock, glow, low ? 18 : 56, 5, terminal);
  return { objects, clouds, motes, illuminated };
}
