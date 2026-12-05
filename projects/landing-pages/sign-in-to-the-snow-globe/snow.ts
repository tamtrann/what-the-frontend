// Flakes inside the dome: lit clay pellets (not white sprites) so they keep a shaded side on the pale page.
// Seeded and driven by time, so every take is identical. settle (0..1) lands them on the snow.

import * as THREE from 'three'

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** time in seconds; settle 0..1 lands the flakes; phase the swirl's accumulated angle; swirl its energy 0..1. */
export type Snow = { mesh: THREE.InstancedMesh; update(time: number, settle: number, phase: number, swirl: number): void; dispose(): void }

export function createSnow(centre: THREE.Vector3, radius: number, floor: number, count: number, color: string): Snow {
  const rnd = mulberry32(1225)
  const geometry = new THREE.IcosahedronGeometry(1, 1)
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0 })
  const mesh = new THREE.InstancedMesh(geometry, material, count)
  mesh.frustumCulled = false
  const flakes: { x: number; z: number; y0: number; size: number; speed: number; phase: number; spin: THREE.Euler; ground: number }[] = []
  const top = centre.y + radius * 0.9
  while (flakes.length < count) {
    const x = (rnd() * 2 - 1) * radius * 0.9
    const z = (rnd() * 2 - 1) * radius * 0.9
    const y = floor + 0.04 + rnd() * (top - floor - 0.04)
    if (new THREE.Vector3(x, y, z).distanceTo(centre) > radius - 0.07) continue
    // Where this flake lands: on the snow mound, a little above the floor near the middle.
    const r = Math.hypot(x, z)
    flakes.push({ x, z, y0: y, size: 0.005 + rnd() * 0.006, speed: 0.035 + rnd() * 0.04, phase: rnd() * Math.PI * 2,
      spin: new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3), ground: floor + 0.02 * (1 - Math.min(1, r / 0.8)) + 0.004 })
  }
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const s = new THREE.Vector3()
  const p = new THREE.Vector3()
  const span = top - floor
  return {
    mesh,
    update(time, settle, phase, swirl) {
      flakes.forEach((f, i) => {
        // Drift down, wrap to the top, sway sideways.
        let y = f.y0 - f.speed * time
        y = floor + ((((y - floor) % span) + span) % span)
        const sway = Math.sin(time * 0.6 + f.phase) * 0.03
        p.set(f.x + sway, y, f.z + Math.cos(time * 0.5 + f.phase) * 0.02)
        // Swirl: a vortex about the dome's axis, faster near the middle, lifting the flakes as it spins.
        if (phase !== 0 || swirl > 0) {
          const r = Math.hypot(p.x - centre.x, p.z - centre.z)
          const a = phase * (1.4 - 0.6 * Math.min(1, r / radius))
          const c = Math.cos(a), sn = Math.sin(a)
          const dx = p.x - centre.x, dz = p.z - centre.z
          p.x = centre.x + dx * c - dz * sn
          p.z = centre.z + dx * sn + dz * c
          p.y += swirl * 0.22 * (0.5 + 0.5 * Math.sin(f.phase * 3 + phase))
        }
        if (p.distanceTo(centre) > radius - 0.06) p.sub(centre).setLength(radius - 0.06).add(centre)
        p.y = THREE.MathUtils.lerp(p.y, f.ground, settle)
        q.setFromEuler(f.spin)
        // Landed flakes melt into the snow, so the settled ground stays smooth.
        const k = f.size * (1 - 0.9 * settle)
        s.set(k, k * 0.55, k)
        m.compose(p, q, s)
        mesh.setMatrixAt(i, m)
      })
      mesh.instanceMatrix.needsUpdate = true
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
