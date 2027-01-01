import Three from '../../../vendor/three.js';

export function wind(color, clock, cloth = false) {
  const material = new Three.MeshStandardMaterial({ color, flatShading: true, side: cloth ? Three.DoubleSide : Three.FrontSide });
  material.customProgramCacheKey = () => cloth ? 'pennant' : 'canopy';
  material.onBeforeCompile = shader => {
    shader.uniforms.time = clock;
    shader.vertexShader = 'uniform float time;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      ${cloth ? `
      float wave = 8.0 * uv.x - 4.6 * time;
      transformed.z += uv.x * (.17 * sin(wave) + .06 * sin(1.9 * wave + uv.y));
      transformed.y += uv.x * (.075 * cos(wave) - .17);
      transformed.x -= .21 * (1.0 - abs(uv.y * 2.0 - 1.0)) * pow(uv.x, 6.0);` : `
      float height = clamp(position.y + .5, 0., 1.);
      float phase = dot(instanceMatrix[3].xz, vec2(.93, .72));
      float gust = .55 + .45 * sin(time * .84 - phase * .31);
      transformed.xz += height * height * gust * vec2(.19 * sin(time * 2.1 - phase), .08 * cos(time * 3.2 - phase));`}
    `);
  };
  return material;
}

export function pennant(parent, clock, color, left, height, depth) {
  const cloth = new Three.PlaneGeometry(1.18, .64, 12, 4).translate(.59, -.32, 0);
  const flag = new Three.Mesh(cloth, wind(color, clock, true));
  flag.position.set(left, height, depth);
  parent.add(flag);
}

export function fireflies(scene, clock, color, count, spread, digital) {
  const material = new Three.ShaderMaterial({
    uniforms: { time: clock, tint: { value: new Three.Color(color) }, spread: { value: spread } },
    transparent: true, depthWrite: false, blending: Three.AdditiveBlending,
    vertexShader: `uniform float time, spread; varying vec2 tex; varying float light;
      void main(){
        float seed = float(gl_InstanceID);
        vec3 center = vec3(sin(seed * 18.17) * spread, .35 + fract(seed * .279) * spread * .42, cos(seed * 7.34) * spread * .76);
        float phase = time * (.8 + .4 * fract(seed * .53)) + seed * 2.4;
        center.y += .36 * sin(phase);
        center.x += .62 * sin(.7 * phase + seed);
        light = .23 + .77 * pow(.5 + .5 * cos(phase * 1.9), 2.);
        vec4 eye = modelViewMatrix * vec4(center, 1.);
        eye.xy += position.xy * (.14 + .21 * light);
        gl_Position = projectionMatrix * eye;
        tex = uv * 2. - 1.;
      }`,
    fragmentShader: `uniform vec3 tint; varying vec2 tex; varying float light;
      void main(){
        float dist = ${digital ? 'max(abs(tex.x),abs(tex.y))' : 'length(tex)'};
        gl_FragColor = vec4(tint, light * ((1. - smoothstep(.06,.23,dist)) + .38 * pow(max(0.,1.-dist),2.)));
        #include <colorspace_fragment>
      }`,
  });
  const motes = new Three.InstancedMesh(new Three.PlaneGeometry(), material, count);
  motes.frustumCulled = false;
  scene.add(motes);
  return motes;
}

export function lake(scene, clock, world, low, depthAt, level, digital) {
  const resolution = low ? 48 : 88;
  const grid = new Three.PlaneGeometry(16, 16, resolution, resolution).rotateX(-Math.PI / 2);
  const vertices = grid.attributes.position;
  const depths = new Float32Array(vertices.count);
  const expand = value => Math.abs(value) > 7.99 ? value * 9 : value;
  for (let index = 0; index < vertices.count; index++) {
    const left = expand(vertices.getX(index));
    const front = expand(vertices.getZ(index));
    vertices.setXYZ(index, left, level, front);
    depths[index] = Math.min(3, depthAt(left, front));
  }
  grid.setAttribute('waterDepth', new Three.BufferAttribute(depths, 1));
  const material = new Three.ShaderMaterial({
    uniforms: {
      time: clock, deep: { value: new Three.Color(world.water[0]) }, shoal: { value: new Three.Color(world.water[1]) },
      haze: { value: new Three.Color(world.horizon) }, gleam: { value: new Three.Color(world.glow) },
    },
    vertexShader: `attribute float waterDepth; varying float depth; varying vec3 point; uniform float time;
      void main(){
        point = position;
        depth = waterDepth;
        point.y += .035 * sin(point.x * 2.7 + point.z * 3.6 - time * 1.7) + .02 * cos(point.z * 6. + time);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(point, 1.);
      }`,
    fragmentShader: `uniform float time; uniform vec3 deep, shoal, haze, gleam; varying float depth; varying vec3 point;
      void main(){
        vec2 pos = point.xz;
        float swell = sin(pos.y * 8. + 1.7 * sin(pos.x * 2. + time * .7) - time * 1.8);
        float ripple = sin(pos.y * 16. + pos.x * 3. + 1.8 * swell + time * 1.6);
        vec3 normal = normalize(vec3(.09 * swell,1., .12 * ripple + .09 * swell));
        vec3 eye = normalize(cameraPosition - point);
        float fresnel = pow(1. - max(dot(eye, normal),0.), 3.);
        vec3 water = mix(shoal, deep, smoothstep(.05, 2.1, depth + .1 * ripple));
        water = mix(water, haze, fresnel * .64 + .05);
        float coast = depth + .052 * swell + .048 * sin(time * 2.);
        float foam = 1. - smoothstep(.015, .085, abs(coast - .12));
        float glitter = smoothstep(1.77, 1.99, ripple + swell) * (.21 + .55 * exp(-.13 * abs(pos.x + 3.)));
        ${digital ? `vec2 cell = abs(fract(pos * 1.25) - .5); glitter += .14 * smoothstep(.47,.50,max(cell.x,cell.y));` : ''}
        water += gleam * (.57 * foam + glitter);
        gl_FragColor = vec4(mix(water,haze,smoothstep(13.,46.,length(pos))),1.);
        #include <colorspace_fragment>
      }`,
  });
  scene.add(new Three.Mesh(grid, material));
}
