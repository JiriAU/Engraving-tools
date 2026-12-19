import { type ReactNode, useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { PlacedPanel, Vec3 } from '../../core/crate/crate'
import { type Region, piecesOf } from '../../core/shape/region'

/** The camera's angle of view from top to bottom, in degrees. */
const FOV = 32
/** Where the crates are first seen from: turned a little and from above, so the inside and the joints show. */
const FIRST_TURN = -32
const FIRST_HEIGHT = 30
/** Plywood: a pale face, and the darker edge a laser leaves. */
const FACE = '#d9b47e'
const EDGE = '#6e4a2a'

interface Stage {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
  /** the panels, rebuilt when the crate changes */
  crate: THREE.Group
  ground: THREE.Mesh
  sun: THREE.DirectionalLight
  face: THREE.MeshStandardMaterial
  edge: THREE.MeshStandardMaterial
  render(): void
}

/** A panel's face as flat shapes: x along it, y up it. */
function shapesOf(region: Region): THREE.Shape[] {
  return piecesOf(region).map(([outer, ...holes]) => {
    const shape = new THREE.Shape(outer.map((p) => new THREE.Vector2(p.x, p.y)))
    shape.holes = holes.map((ring) => new THREE.Path(ring.map((p) => new THREE.Vector2(p.x, p.y))))
    return shape
  })
}

function clear(group: THREE.Group): void {
  for (const child of [...group.children]) {
    group.remove(child)
    if (child instanceof THREE.Mesh) child.geometry.dispose()
  }
}

/** The crate's millimetres, z up, to the scene's: y up, the crate standing on the ground with its middle over the origin. */
function toScene(v: Vec3): THREE.Vector3 {
  return new THREE.Vector3(v[0], v[2], -v[1])
}

/** The crates in 3D, standing on a floor that takes their shadow. Drag to turn them, scroll to come nearer. */
export function Crate3D(props: { panels: Pick<PlacedPanel, 'face' | 'origin' | 'u' | 'v' | 'w'>[]; thickness: number; label: string }): ReactNode {
  const hostRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Stage | null>(null)
  const framed = useRef(0)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    host.appendChild(renderer.domElement)
    renderer.domElement.style.display = 'block'

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 20000)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x404650, 1.3))
    const sun = new THREE.DirectionalLight(0xffffff, 2.2)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.02
    scene.add(sun, sun.target)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.28 }))
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    scene.add(ground)
    const crate = new THREE.Group()
    scene.add(crate)
    const face = new THREE.MeshStandardMaterial({ color: FACE, roughness: 0.85, metalness: 0 })
    const edge = new THREE.MeshStandardMaterial({ color: EDGE, roughness: 0.9, metalness: 0 })

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enablePan = false
    let queued = false
    const render = (): void => {
      if (queued) return
      queued = true
      requestAnimationFrame(() => {
        queued = false
        renderer.render(scene, camera)
      })
    }
    controls.addEventListener('change', render)

    const resize = (): void => {
      const w = host.clientWidth
      const h = host.clientHeight
      if (w === 0 || h === 0) return
      renderer.setSize(w, h, false)
      renderer.domElement.style.width = `${w}px`
      renderer.domElement.style.height = `${h}px`
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      render()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    resize()
    stageRef.current = { renderer, scene, camera, controls, crate, ground, sun, face, edge, render }

    return () => {
      observer.disconnect()
      controls.dispose()
      clear(crate)
      ground.geometry.dispose()
      ;(ground.material as THREE.Material).dispose()
      face.dispose()
      edge.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      stageRef.current = null
    }
  }, [])

  const { panels, thickness } = props
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    clear(stage.crate)
    const box = new THREE.Box3()
    const t = Math.max(0.2, thickness)
    for (const panel of panels) {
      const geometry = new THREE.ExtrudeGeometry(shapesOf(panel.face), { depth: t, bevelEnabled: false, curveSegments: 1 })
      const mesh = new THREE.Mesh(geometry, [stage.face, stage.edge])
      // The panel's own x, y and thickness, laid along the crate. Where that mirrors it, three.js turns the faces round itself.
      const u = toScene(panel.u)
      const v = toScene(panel.v)
      const w = toScene(panel.w)
      const o = toScene(panel.origin)
      mesh.matrixAutoUpdate = false
      mesh.matrix.set(u.x, v.x, w.x, o.x, u.y, v.y, w.y, o.y, u.z, v.z, w.z, o.z, 0, 0, 0, 1)
      mesh.castShadow = true
      mesh.receiveShadow = true
      stage.crate.add(mesh)
      geometry.computeBoundingBox()
      box.union(geometry.boundingBox!.clone().applyMatrix4(mesh.matrix))
    }
    hostRef.current?.setAttribute('data-panels', String(panels.length))
    if (box.isEmpty()) {
      stage.render()
      return
    }
    // stand the whole on the ground, its middle over the origin
    const middle = box.getCenter(new THREE.Vector3())
    stage.crate.position.set(-middle.x, -box.min.y, -middle.z)
    const size = box.getSize(new THREE.Vector3())
    const reach = Math.hypot(size.x, size.y, size.z)
    stage.ground.scale.set(reach * 4, reach * 4, 1)
    stage.controls.target.set(0, size.y / 2, 0)

    // the light stands at the top left, in front, far enough to take in everything
    stage.sun.position.set(-0.5, 1, 0.7).normalize().multiplyScalar(reach * 1.5)
    stage.sun.target.position.set(0, size.y / 2, 0)
    const cam = stage.sun.shadow.camera
    cam.left = -reach
    cam.right = reach
    cam.top = reach
    cam.bottom = -reach
    cam.near = reach * 0.1
    cam.far = reach * 4
    cam.updateProjectionMatrix()

    // Bring everything into view when its size changes, but leave the user's view alone otherwise.
    if (Math.abs(reach - framed.current) > reach * 0.02) {
      const first = framed.current === 0
      framed.current = reach
      const distance = (reach / 2 / Math.sin((FOV * Math.PI) / 360)) * 1.2
      const dir = first
        ? new THREE.Vector3(
            Math.sin((FIRST_TURN * Math.PI) / 180) * Math.cos((FIRST_HEIGHT * Math.PI) / 180),
            Math.sin((FIRST_HEIGHT * Math.PI) / 180),
            Math.cos((FIRST_TURN * Math.PI) / 180) * Math.cos((FIRST_HEIGHT * Math.PI) / 180)
          )
        : stage.camera.position.clone().sub(stage.controls.target).normalize()
      stage.camera.position.copy(dir.multiplyScalar(distance).add(stage.controls.target))
      stage.camera.near = distance / 50
      stage.camera.far = distance * 10
      stage.camera.updateProjectionMatrix()
      stage.controls.minDistance = reach * 0.3
      stage.controls.maxDistance = distance * 4
      stage.controls.maxPolarAngle = Math.PI / 2 - 0.02
    }
    stage.controls.update()
    stage.render()
  }, [panels, thickness])

  return (
    <div className="relative h-full w-full" style={{ background: 'radial-gradient(ellipse at 50% 45%, #2e343e 0%, #181b20 55%, #0f1114 100%)' }}>
      <div ref={hostRef} className="h-full w-full" role="img" aria-label={props.label} />
      <div className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-faint">Drag to turn · scroll to zoom</div>
    </div>
  )
}
