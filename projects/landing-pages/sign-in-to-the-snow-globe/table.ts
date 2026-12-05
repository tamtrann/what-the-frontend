// What the globe stands on, so it never floats on the dark page: a thick round oak tabletop with a rounded
// lip (the diorama's plinth), and a cranberry felt mat with a scalloped edge under the walnut base. Both
// are procedural lathes in the house clay look; the tabletop takes the globe's real shadow.

import * as THREE from 'three'

/** Round profile points (r, y) from the axis out, with a rounded lip, for a lathe. */
function slab(radius: number, thickness: number, lip: number, top = 0) {
  const pts: THREE.Vector2[] = [new THREE.Vector2(0, top - thickness)]
  pts.push(new THREE.Vector2(radius - lip, top - thickness))
  for (let i = 0; i <= 8; i++) {
    const a = -Math.PI / 2 + (Math.PI / 2) * (i / 8)
    pts.push(new THREE.Vector2(radius - lip + lip * Math.cos(a), top - thickness + lip + lip * Math.sin(a)))
  }
  for (let i = 0; i <= 8; i++) {
    const a = (Math.PI / 2) * (i / 8)
    pts.push(new THREE.Vector2(radius - lip + lip * Math.cos(a), top - lip + lip * Math.sin(a)))
  }
  pts.push(new THREE.Vector2(0, top))
  return pts
}

export type Table = { group: THREE.Group; dispose(): void }

export function createTable(): Table {
  const group = new THREE.Group()
  const owned: { dispose(): void }[] = []

  // Tabletop: oak, wide enough for the floor gifts, its top at the page floor (y = 0).
  const topGeo = new THREE.LatheGeometry(slab(1.8, 0.18, 0.07), 128)
  const oak = new THREE.MeshStandardMaterial({ color: '#BE9572', roughness: 0.55, metalness: 0 })
  const top = new THREE.Mesh(topGeo, oak)
  top.receiveShadow = true
  top.castShadow = true
  group.add(top)

  // A darker band under the lip, so the slab reads thick from the camera's height.
  const bandGeo = new THREE.LatheGeometry(slab(1.72, 0.1, 0.05, -0.18), 128)
  const band = new THREE.Mesh(bandGeo, new THREE.MeshStandardMaterial({ color: '#93694A', roughness: 0.6, metalness: 0 }))
  owned.push(bandGeo, band.material as THREE.Material)
  group.add(band)

  // Felt mat: a scalloped cranberry disc just above the wood, under the walnut base.
  const scallops = 20
  const shape = new THREE.Shape()
  for (let i = 0; i <= 240; i++) {
    const a = (i / 240) * Math.PI * 2
    const r = 1.32 + 0.045 * Math.abs(Math.sin((a * scallops) / 2))
    const p = new THREE.Vector2(r * Math.cos(a), r * Math.sin(a))
    if (i === 0) shape.moveTo(p.x, p.y)
    else shape.lineTo(p.x, p.y)
  }
  const matGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.01, bevelSegments: 3, curveSegments: 4 })
  matGeo.rotateX(-Math.PI / 2)
  matGeo.translate(0, 0.004, 0)
  const felt = new THREE.MeshStandardMaterial({ color: '#B23440', roughness: 0.8, metalness: 0 })
  const mat = new THREE.Mesh(matGeo, felt)
  mat.receiveShadow = true
  group.add(mat)

  owned.push(topGeo, oak, matGeo, felt)
  return { group, dispose: () => owned.forEach(o => o.dispose()) }
}
