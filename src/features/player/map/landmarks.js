import Three from '../../../vendor/three.js';
import { pennant, wind } from './atmosphere.js';
import { vignette } from './terrain.js';

export function miniatures(scene, world, clock) {
  const batches = new Map();
  const transform = new Three.Object3D();
  const colors = new Three.Color();
  const instance = (name, geometry, material) => {
    const parts = [];
    batches.set(name, { geometry, material, parts });
    return (color, left, bottom, front, width, height, length, yaw = 0, pitch = 0, roll = 0) => {
      transform.position.set(left, bottom + height / 2, front);
      transform.rotation.set(pitch, yaw, roll, 'YXZ');
      transform.scale.set(width, height, length);
      transform.updateMatrix();
      parts.push([transform.matrix.clone(), color]);
    };
  };
  const enamel = new Three.MeshStandardMaterial({ flatShading: true, roughness: .84 });
  enamel.onBeforeCompile = shader => {
    shader.vertexShader = 'varying float mist;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      float elevation = (instanceMatrix * vec4(transformed, 1.)).y;
      mist = (1. - smoothstep(.0, 3.4, elevation)) * smoothstep(7., 14., -instanceMatrix[3].z);`);
    shader.fragmentShader = 'varying float mist;\n' + shader.fragmentShader.replace('#include <fog_fragment>', `
      #include <fog_fragment>
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, mist * .65);`);
  };
  const leaves = wind('white', clock);
  const lamp = new Three.MeshBasicMaterial({ toneMapped: false });
  const cube = new Three.BoxGeometry();
  const orb = new Three.IcosahedronGeometry(.5, 0);
  const box = instance('wall', cube, enamel);
  const light = instance('window', cube, lamp);
  const jewel = instance('finial', orb, lamp);
  const pillar = instance('column', new Three.CylinderGeometry(.5,.5,1,12), enamel);
  const roof = instance('eave', new Three.CylinderGeometry(.27,.71,1,4).rotateY(Math.PI / 4), enamel);
  const peak = instance('spire', new Three.ConeGeometry(.5,1,8), enamel);
  const disk = instance('clock', new Three.CylinderGeometry(.5,.5,1,24).rotateX(Math.PI / 2), lamp);
  const pine = instance('pine', new Three.ConeGeometry(.5,1,7), leaves);
  const crown = instance('crown', orb, leaves);
  const stone = instance('stone', orb, enamel);
  const shade = instance('shade', new Three.PlaneGeometry().rotateX(-Math.PI / 2), new Three.MeshBasicMaterial({
    map: vignette(), transparent: true, depthWrite: false, opacity: .56,
  }));
  const shadow = (left, bottom, front, width, length) => shade(world.wood, left + .09, bottom + .04, front, width, .01, length);
  const flush = () => {
    for (const { geometry, material, parts } of batches.values()) {
      if (!parts.length) continue;
      const batch = new Three.InstancedMesh(geometry, material, parts.length);
      parts.forEach(([matrix, color], index) => {
        batch.setMatrixAt(index, matrix);
        batch.setColorAt(index, colors.set(color));
      });
      scene.add(batch);
    }
  };
  return { box, light, jewel, pillar, roof, peak, disk, pine, crown, stone, shadow, flush };
}

export function buildLandmark(scene, kit, theme, world, clock) {
  const { box, light, jewel, pillar, roof, peak, disk, shadow } = kit;
  const { masonry, wood, roof: tile, accent, brass, glow, strata } = world;
  const flag = (left, bottom, front) => {
    pillar(brass,left,bottom,front,.045,.94,.045);
    jewel(brass,left,bottom + .87,front,.14,.14,.14);
    pennant(scene, clock, accent, left, bottom + .85, front);
  };
  const portal = (left, bottom, front, width, height, color) => {
    const arch = Math.min(height * .52, width);
    disk(color,left,bottom + height - arch,front,width,arch,.05);
    light(color,left,bottom,front,width,height - arch / 2,.05);
  };
  shadow(0,.6,0,8,4.3);
  box(strata[0],0,.41,0,5.98,.36,2.38);
  box(strata[2],0,.77,0,6.12,.14,2.48);
  for (let step = 0; step < 4; step++) box(masonry,0,.48,1.39 + step * .21,1.75,.43 - step * .09,.24);
  if (theme === 'campus') {
    for (const side of [-1,1]) {
      const wing = side * 1.78;
      box(masonry,wing,.91,-.1,2.27,1.72,1.62);
      for (const level of [.97,1.78,2.58]) box(wood,wing,level,-.1,2.33,.075,1.71);
      roof(tile,wing,2.65,-.1,2.76,.66,2.02);
      box(accent,wing,3.3,-.1,1.17,.07,.17);
      for (const level of [1.13,1.94]) {
        for (let index = -1; index <= 1; index++) {
          const left = wing + index * .65;
          portal(left,level,.73,.37,.55,world.water[0]);
          box(masonry,left,level,.77,.032,.48,.05);
          box(wood,left,level - .025,.78,.46,.05,.14);
        }
      }
      for (const front of [-.52,.22]) portal(side * 2.927,1.94,front,.08,.56,wood);
      box(wood,side * .64,.9,.93,.13,2.75,.19);
    }
    box(masonry,0,.91,0,1.34,2.92,1.86);
    portal(0,.92,.95,.8,1.39,wood);
    box(brass,0,.92,.99,.042,1.1,.04);
    for (const level of [2.47,3.77]) box(wood,0,level,0,1.55,.1,2.02);
    for (const [radius, color, front] of [[.56,wood,.96],[.5,brass,1],[.44,world.sky,1.04]]) {
      disk(color,0,3.16 - radius,front,radius * 2,radius * 2,.05);
    }
    for (let index = 0; index < 12; index++) {
      const angle = index * Math.PI / 6;
      light(wood,.37 * Math.sin(angle),3.12 + .37 * Math.cos(angle),1.08,.033,.08,.03,0,0,-angle);
    }
    light(wood,.11,3.13,1.09,.28,.05,.04,0,0,.33);
    light(wood,-.06,3.13,1.1,.047,.3,.04,0,0,.48);
    roof(tile,0,3.86,0,1.94,.74,2.33);
    flag(0,4.54,0);
  } else if (theme === 'manor') {
    box(masonry,0,.9,0,4.62,1.58,1.8);
    for (let index = -5; index <= 5; index++) box(masonry,index * .41,2.45,.76,.22,.28,.27);
    portal(0,.91,.94,.94,1.34,wood);
    for (const left of [-.28,0,.28]) box(brass,left,.91,.98,.04,1.06,.03);
    for (const [left, front, height, width] of [[-2.27,.32,2.75,1.12],[2.27,.32,2.36,1.1],[-1.44,-.64,3.27,.86],[1.44,-.64,3.52,.88],[0,-.38,3.81,1.6]]) {
      pillar(masonry,left,.89,front,width,height,width);
      for (const level of [1.14,height + .64,height + .88]) pillar(brass,left,level,front,width * 1.08,.08,width * 1.08);
      peak(tile,left,height + .94,front,width * 1.42,width * 1.18,width * 1.42);
      jewel(glow,left,height + .9 + width * 1.18,front,.14,.27,.14);
      for (const side of [-1,1]) portal(left + side * width * .15,height + .03,front + width * .49,.13,.51,glow);
    }
    flag(-2.27,4.96,.32);
  } else if (theme === 'cyber') {
    for (const [left,front,height,width] of [[-2.28,-.51,2.81,1.02],[2.19,-.48,3.18,1.14],[-1.36,.31,1.86,.78],[1.28,.23,1.52,.91],[0,-.51,3.97,1.46]]) {
      box(tile,left,.9,front,width,height,1.23);
      box(masonry,left,.92,front,width * .81,height + .18,1.29);
      for (let level = 1.15; level < height + .76; level += .38) {
        light(level > height ? glow : world.water[1],left,level,front + .65,width * .68,.065,.04);
      }
      light(accent,left - width * .44,.93,front + .64,.056,height,.06);
      pillar(brass,left,height + 1,front,.04,.73,.04);
      jewel(accent,left,height + 1.69,front,.13,.13,.13);
    }
    const ring = new Three.Mesh(new Three.TorusGeometry(1.06,.04,5,44,Math.PI * 1.69), new Three.MeshBasicMaterial({ color: glow }));
    ring.position.set(0,3.85,.41);
    scene.add(ring);
    light(glow,0,3.53,.47,.64,.64,.08,0,0,Math.PI / 4);
    return ring;
  } else {
    for (const [floor,width,length] of [[.91,5.62,2.12],[2.54,3.85,1.76],[3.95,2.34,1.43]]) {
      box(masonry,0,floor,0,width,.98,length);
      for (let index = -3; index <= 3; index++) {
        const left = index * width / 6.2;
        pillar(accent,left,floor,length / 2,.1,1.03,.1);
        if (index < 3) light(wood,left + width / 12.4,floor + .24,length / 2,width * .108,.5,.045);
      }
      box(accent,0,floor + .91,0,width + .39,.1,length + .36);
      roof(tile,0,floor + 1,0,width + .94,.54,length + .92);
      for (const side of [-1,1]) {
        box(tile,side * (width / 2 + .35),floor + .94,0,.69,.12,length + .88,0,0,side * .36);
        const edge = side * (width / 2 + .12);
        pillar(brass,edge,floor + .6,length * .57,.03,.4,.03);
        jewel(accent,edge,floor + .42,length * .57,.26,.38,.26);
        jewel(glow,edge,floor + .52,length * .57,.28,.16,.28);
      }
    }
    box(wood,0,.91,1.09,.65,.91,.1);
    peak(brass,0,5.45,0,.27,.65,.27);
  }
}
