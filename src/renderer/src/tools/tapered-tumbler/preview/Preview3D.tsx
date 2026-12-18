import { type ReactNode, useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { viewAngles, viewDirection } from '../../../core/proof/view'
import { usePipeline } from '../pipeline'
import { useSettings } from '../store'
import { type TumblerScene, createTumblerScene, drawTexture, shapeTumbler, useTumblerTexture, useView, wearTexture } from './stage'

const TEXTURE_WIDTH = 4096

interface Stage extends TumblerScene {
  renderer: THREE.WebGLRenderer
  controls: OrbitControls
  render(): void
}

export function Preview3D(): ReactNode {
  const hostRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Stage | null>(null)
  const framedRadius = useRef(0)
  const { layout, error } = usePipeline()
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

    const tumbler = createTumblerScene()
    const { scene, camera } = tumbler
    // look from where the preview was left
    const left = useView.getState()
    camera.position.fromArray(viewDirection(left.turn, left.height)).multiplyScalar(camera.position.length())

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
    controls.addEventListener('change', () => {
      const { x, y, z } = camera.position
      useView.getState().set({ ...viewAngles(x, y, z), distance: camera.position.length() })
      render()
    })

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

    stageRef.current = { ...tumbler, renderer, controls, render }

    return () => {
      observer.disconnect()
      controls.dispose()
      tumbler.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      stageRef.current = null
    }
  }, [])

  // Rebuild the tumbler when its shape or the machine model changes.
  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !layout) return
    const radius = shapeTumbler(stage, layout)
    // Bring the whole tumbler into view when its size changes, but leave the user's zoom alone otherwise.
    if (Math.abs(radius - framedRadius.current) > radius * 0.02) {
      framedRadius.current = radius
      const distance = (radius / Math.sin((stage.camera.fov * Math.PI) / 360)) * 1.15
      const dir = stage.camera.position.clone().normalize()
      stage.camera.position.copy(dir.multiplyScalar(distance))
      stage.controls.minDistance = radius * 0.9
      stage.controls.maxDistance = distance * 3
      stage.controls.update()
      const { x, y, z } = stage.camera.position
      useView.getState().set({ ...viewAngles(x, y, z), distance })
    }
    stage.render()
  }, [layout])

  // The texture: the machine canvas with the output drawn on it.
  const texture = useTumblerTexture()

  useEffect(() => {
    if (!stageRef.current || !texture) return
    let cancelled = false
    drawTexture(texture, bodyColor, TEXTURE_WIDTH)
      .then((canvas) => {
        const stage = stageRef.current
        if (cancelled || !stage) return
        wearTexture(stage, canvas, stage.renderer.capabilities.getMaxAnisotropy())
        stage.render()
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [texture, bodyColor])

  return (
    <div
      className="relative h-full w-full"
      style={{ background: 'radial-gradient(ellipse at 50% 45%, #2e343e 0%, #181b20 55%, #0f1114 100%)' }}
    >
      <div ref={hostRef} className="h-full w-full" role="img" aria-label="3D preview of the engraved tumbler" />
      {!layout && (
        <div className="absolute inset-0 flex items-center justify-center bg-bg px-8 text-center text-muted">
          {error ?? 'Enter the tumbler dimensions to see a preview.'}
        </div>
      )}
      <div className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-faint">
        Drag to turn · scroll to zoom · shows what the rotary will engrave from the {corrected ? 'distorted' : 'undistorted'}{' '}
        file
      </div>
    </div>
  )
}
