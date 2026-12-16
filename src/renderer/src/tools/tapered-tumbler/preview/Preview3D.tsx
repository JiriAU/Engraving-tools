import { type ReactNode, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Layout } from '../../../core/geometry/layout'
import { transformGroup } from '../../../core/svg/document'
import type { Matrix } from '../../../core/svg/transform'
import type { FlatGroup } from '../../../core/svg/types'
import { usePipeline } from '../pipeline'
import { useSettings } from '../store'
import { buildTextureSvg, buildTumblerGeometry, textureFrame } from './tumblerGeometry'

/** Colour of the engraved areas: bare steel showing through the coating. */
const ENGRAVED = '#dfe3e8'
const TEXTURE_WIDTH = 4096

interface Stage {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
  outer: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  inner: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  cap: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  render(): void
}

/**
 * What the laser would engrave without any correction: the flat artwork sent
 * straight to the machine. A logo keeps its drawn size; a wrap is scaled to
 * one turn and the band height.
 */
function uncorrected(placed: FlatGroup, layout: Layout): FlatGroup {
  let m: Matrix
  if (layout.clip) {
    const sx = (layout.clip.uMax - layout.clip.uMin) / layout.designW
    const sy = (layout.clip.vMax - layout.clip.vMin) / layout.designH
    m = [sx, 0, 0, sy, layout.clip.uMin, layout.clip.vMin]
  } else {
    m = [1, 0, 0, 1, -layout.designW / 2, 0]
  }
  return transformGroup(placed, m)
}

export function Preview3D(): ReactNode {
  const hostRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Stage | null>(null)
  const framedRadius = useRef(0)
  const { layout, placed, warped } = usePipeline()
  const corrected = useSettings((s) => s.view.corrected)
  const bodyColor = useSettings((s) => s.view.bodyColor)

  // Set up the scene once.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    host.appendChild(renderer.domElement)
    renderer.domElement.style.display = 'block'

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(32, 1, 1, 5000)
    camera.position.set(0, 60, 520)

    // The lights ride on the camera, so the side facing the viewer is always lit.
    scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4048, 1.3))
    const key = new THREE.DirectionalLight(0xffffff, 2.2)
    key.position.set(180, 260, 120)
    const fill = new THREE.DirectionalLight(0xffffff, 0.9)
    fill.position.set(-260, 20, 80)
    camera.add(key, key.target, fill, fill.target)
    key.target.position.set(0, 0, -400)
    fill.target.position.set(0, 0, -400)
    scene.add(camera)

    const outer = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.15 })
    )
    const inner = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ color: 0x8d949c, roughness: 0.4, metalness: 0.6, side: THREE.BackSide })
    )
    inner.scale.set(0.965, 1, 0.965)
    const cap = new THREE.Mesh(
      new THREE.CircleGeometry(1, 64),
      new THREE.MeshStandardMaterial({ color: 0x8d949c, roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide })
    )
    cap.rotation.x = Math.PI / 2
    scene.add(outer, inner, cap)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enablePan = false
    controls.minDistance = 120
    controls.maxDistance = 1600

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

    stageRef.current = { renderer, scene, camera, controls, outer, inner, cap, render }

    return () => {
      observer.disconnect()
      controls.dispose()
      outer.geometry.dispose()
      outer.material.map?.dispose()
      outer.material.dispose()
      inner.material.dispose()
      cap.geometry.dispose()
      cap.material.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      stageRef.current = null
    }
  }, [])

  // Rebuild the tumbler when its shape or the machine model changes.
  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !layout) return
    const geometry = buildTumblerGeometry(layout)
    stage.outer.geometry.dispose()
    stage.outer.geometry = geometry
    stage.inner.geometry = geometry
    const profile = layout.profile
    const baseR = profile.points[profile.points.length - 1].d / 2
    stage.cap.scale.set(baseR, baseR, 1)
    stage.cap.position.y = -profile.height / 2 + 0.5
    // Bring the whole tumbler into view when its size changes, but leave the user's zoom alone otherwise.
    const radius = geometry.boundingSphere?.radius ?? 150
    if (Math.abs(radius - framedRadius.current) > radius * 0.02) {
      framedRadius.current = radius
      const distance = (radius / Math.sin((stage.camera.fov * Math.PI) / 360)) * 1.15
      const dir = stage.camera.position.clone().normalize()
      stage.camera.position.copy(dir.multiplyScalar(distance))
      stage.controls.minDistance = radius * 0.9
      stage.controls.maxDistance = distance * 3
      stage.controls.update()
    }
    stage.render()
  }, [layout])

  // The texture: the machine canvas with the output drawn on it.
  const textureSvg = useMemo(() => {
    if (!layout || !placed || !warped) return null
    const group = corrected ? warped : uncorrected(placed, layout)
    const frame = textureFrame(layout)
    return { svg: buildTextureSvg(group, frame, ENGRAVED), aspect: (frame.vMax - frame.vMin) / frame.turn }
  }, [layout, placed, warped, corrected])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !textureSvg) return
    let cancelled = false
    const url = URL.createObjectURL(new Blob([textureSvg.svg], { type: 'image/svg+xml' }))
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      if (cancelled || !stageRef.current) return
      const canvas = document.createElement('canvas')
      canvas.width = TEXTURE_WIDTH
      canvas.height = Math.max(64, Math.min(4096, Math.round(TEXTURE_WIDTH * textureSvg.aspect)))
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.fillStyle = bodyColor
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.wrapS = THREE.RepeatWrapping
      texture.anisotropy = stage.renderer.capabilities.getMaxAnisotropy()
      stage.outer.material.map?.dispose()
      stage.outer.material.map = texture
      stage.outer.material.needsUpdate = true
      stage.render()
    }
    img.onerror = () => URL.revokeObjectURL(url)
    img.src = url
    return () => {
      cancelled = true
    }
  }, [textureSvg, bodyColor])

  return (
    <div
      className="relative h-full w-full"
      style={{ background: 'radial-gradient(ellipse at 50% 45%, #2e343e 0%, #181b20 55%, #0f1114 100%)' }}
    >
      <div ref={hostRef} className="h-full w-full" role="img" aria-label="3D preview of the engraved tumbler" />
      {!layout && (
        <div className="absolute inset-0 flex items-center justify-center text-muted">
          Enter the tumbler dimensions to see a preview.
        </div>
      )}
      <div className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-faint">
        Drag to turn · scroll to zoom · shows what the rotary will engrave from the {corrected ? 'distorted' : 'undistorted'}{' '}
        file
      </div>
    </div>
  )
}
