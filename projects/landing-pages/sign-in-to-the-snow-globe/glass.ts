// The dome: a thin glass shell drawn as reflections and a rim, never refraction, so the snowman's face stays
// clear and the camera can come right up to it. Two passes of one geometry:
// - back faces: a faint cool tint, the "water" the flakes read against;
// - front faces: clear in the middle, a slate tint toward the silhouette, one softbox highlight.
// Reflections are on the outside (front faces) only, as in the Cycles reference.

import * as THREE from 'three'

const vertex = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPosW = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const fragment = /* glsl */ `
uniform vec3 uSlate;
uniform vec3 uTint;
uniform vec3 uSoftbox;
uniform float uBack;
uniform float uOpacity;
uniform float uNearFade;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vec3 V = normalize(cameraPosition - vPosW);
  vec3 N = normalize(vNormalW);
  if (uBack > 0.5) N = -N;
  float facing = clamp(abs(dot(N, V)), 0.0, 1.0);
  float edge = pow(1.0 - facing, 3.0);
  // Fade the shell as the camera reaches it, so nothing pops at the near plane.
  float near = smoothstep(0.0, uNearFade, distance(cameraPosition, vPosW));
  vec3 color;
  float alpha;
  if (uBack > 0.5) {
    color = uTint;
    alpha = 0.10 + 0.12 * edge;
  } else {
    vec3 R = reflect(-V, N);
    float box = smoothstep(0.982, 0.994, dot(R, normalize(uSoftbox)));
    float fres = pow(1.0 - facing, 5.0);
    color = mix(vec3(1.0), uSlate, edge * 0.9);
    alpha = 0.025 + 0.36 * edge;
    color = mix(color, vec3(1.0), clamp(box * 0.9 + fres * 0.35, 0.0, 1.0));
    alpha = max(alpha, box * 0.62 + fres * 0.2);
  }
  gl_FragColor = vec4(color, alpha * uOpacity * near);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export type Glass = { group: THREE.Group; uniforms: { uOpacity: { value: number }; uSoftbox: { value: THREE.Vector3 } }; dispose(): void }

/** centre and radius of the sphere, cutY the world height of its cut onto the base. */
export function createGlass(centre: THREE.Vector3, radius: number, cutY: number): Glass {
  const theta = Math.acos(Math.max(-1, Math.min(1, (cutY - centre.y) / radius)))
  const geometry = new THREE.SphereGeometry(radius, 128, 72, 0, Math.PI * 2, 0, theta)
  const shared = {
    uSlate: { value: new THREE.Color('#7F97AA') },
    uTint: { value: new THREE.Color('#BCD0DE') },
    // The softbox sits up and to the right of the camera, clear of the tree and the snowman.
    uSoftbox: { value: new THREE.Vector3(3.0, 5.6, 3.2).normalize() },
    uOpacity: { value: 1 },
    uNearFade: { value: 0.12 },
  }
  const make = (back: boolean) => new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: { ...shared, uBack: { value: back ? 1 : 0 } },
    transparent: true,
    depthWrite: false,
    side: back ? THREE.BackSide : THREE.FrontSide,
  })
  const backMat = make(true)
  const frontMat = make(false)
  const group = new THREE.Group()
  const back = new THREE.Mesh(geometry, backMat)
  const front = new THREE.Mesh(geometry, frontMat)
  back.renderOrder = 1
  front.renderOrder = 3
  for (const m of [back, front]) {
    m.position.copy(centre)
    group.add(m)
  }
  return {
    group,
    uniforms: shared,
    dispose() {
      geometry.dispose()
      backMat.dispose()
      frontMat.dispose()
    },
  }
}
