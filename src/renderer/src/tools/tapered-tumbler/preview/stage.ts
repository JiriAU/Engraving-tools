/**
 * The 3D tumbler, apart from the window it is shown in: the scene with its lights, the
 * tumbler's shape, and the texture with the engraving. The live preview and the saved
 * proof pictures are both made from this, so a proof shows what the preview shows.
 */

import { useMemo } from 'react'
import * as THREE from 'three'
import { create } from 'zustand'
import type { Layout } from '../../../core/geometry/layout'
import type { Hoop } from '../../../core/proof/view'
import { type FitBox, replaceImages, transformGroup } from '../../../core/svg/document'
import { flatPattern } from '../../../core/svg/patternWarp'
import type { Matrix } from '../../../core/svg/transform'
import type { FlatGroup } from '../../../core/svg/types'
import { previewHref } from '../images'
import { type Pipeline, usePipeline } from '../pipeline'
import { useSettings } from '../store'
import { buildTextureSvg, buildTumblerBodyGeometry, buildTumblerGeometry, textureFrame, zoneOverlay } from './tumblerGeometry'

/** The camera's angle of view from top to bottom, in degrees. */
export const CAMERA_FOV = 32

/** Where the camera stands when the preview opens: a little above, so the opening and the wall show. */
export const FIRST_VIEW = { turn: 0, height: 18.26 }

export interface TumblerScene {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  /** the coated outside, which carries the engraving */
  outer: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  /** bare steel: lip, inside and underside */
  body: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  dispose(): void
}

export function createTumblerScene(): TumblerScene {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 1, 5000)
  camera.position.set(0, 165, 500)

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
  const body = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({ color: 0xc3c8cf, roughness: 0.38, metalness: 0.5, vertexColors: true })
  )
  scene.add(outer, body)

  return {
    scene,
    camera,
    outer,
    body,
    dispose() {
      outer.geometry.dispose()
      outer.material.map?.dispose()
      outer.material.dispose()
      body.geometry.dispose()
      body.material.dispose()
    }
  }
}

/** Give the tumbler its shape. Returns the radius of the ball it fits in. */
export function shapeTumbler(stage: TumblerScene, layout: Layout): number {
  const geometry = buildTumblerGeometry(layout)
  stage.outer.geometry.dispose()
  stage.outer.geometry = geometry
  stage.body.geometry.dispose()
  stage.body.geometry = buildTumblerBodyGeometry(layout.profile)
  return geometry.boundingSphere?.radius ?? 150
}

/** The circles that make the tumbler's outline: the rim, the base and every change of shape between. */
export function tumblerHoops(layout: Layout): Hoop[] {
  const { profile } = layout
  const yTop = profile.height / 2
  return profile.points.map((p) => ({ r: p.d / 2, y: yTop - p.z }))
}

export interface TumblerTexture {
  /** the unrolled machine canvas with the output drawn on it */
  svg: string
  /** its height over its width */
  aspect: number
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

/** What of the job and of the view settings the texture is made from. */
export interface TextureSource {
  job: Pick<Pipeline, 'layout' | 'placed' | 'warped' | 'shapeDocs'>
  /** the distorted file, or the flat artwork as it would engrave without this tool */
  corrected: boolean
  box: FitBox
  /** the engraved areas; drawn shapes take this colour, images keep their own */
  graphicColor: string
  /** mark the tumbler's keep-out zones; they are a help while designing and no part of a proof */
  zones: boolean
}

/** The texture of the tumbler: the machine canvas with the output drawn on it. Null while there is nothing to show. */
export function tumblerTexture(source: TextureSource): TumblerTexture | null {
  const { layout, placed, warped, shapeDocs } = source.job
  if (!layout || !placed || !warped) return null
  // A pattern has no single flat artwork: its copies are laid out flat, each at its place.
  // An image shape is drawn once per copy, so each copy gets a small stand-in for it.
  const flat = (): FlatGroup =>
    layout.pattern
      ? replaceImages(flatPattern(shapeDocs, layout, source.box), (image) => ({ ...image, href: previewHref(image.href) }))
      : uncorrected(placed, layout)
  const group = source.corrected ? warped : flat()
  const frame = textureFrame(layout)
  // corrected output that was cut at the seam has nothing beyond one turn to repeat
  const repeat = !(source.corrected && layout.clip)
  const overlay = source.zones ? zoneOverlay(layout, frame) : ''
  return { svg: buildTextureSvg(group, frame, source.graphicColor, repeat, overlay), aspect: (frame.vMax - frame.vMin) / frame.turn }
}

/** The texture for the current job, made again when the job or the view settings change. */
export function useTumblerTexture(): TumblerTexture | null {
  const { layout, placed, warped, shapeDocs } = usePipeline()
  const corrected = useSettings((s) => s.view.corrected)
  const box = useSettings((s) => s.artworkBox)
  const graphicColor = useSettings((s) => s.view.graphicColor)
  return useMemo(
    () => tumblerTexture({ job: { layout, placed, warped, shapeDocs }, corrected, box, graphicColor, zones: true }),
    [layout, placed, warped, corrected, shapeDocs, box, graphicColor]
  )
}

/** Draw the texture on the tumbler's colour, at a given width in pixels. */
export async function drawTexture(texture: TumblerTexture, bodyColor: string, width: number): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([texture.svg], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = Math.max(64, Math.min(width, Math.round(width * texture.aspect)))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not draw the tumbler.')
    ctx.fillStyle = bodyColor
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Put a drawn texture on the tumbler, in place of the one it had. */
export function wearTexture(stage: TumblerScene, canvas: HTMLCanvasElement, anisotropy: number): void {
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.anisotropy = anisotropy
  stage.outer.material.map?.dispose()
  stage.outer.material.map = texture
  stage.outer.material.needsUpdate = true
}

interface ViewState {
  /** how far the tumbler is turned from the front, in degrees */
  turn: number
  /** how far above level the camera stands, in degrees */
  height: number
  /** from the middle of the tumbler to the camera; null until the preview has been shown */
  distance: number | null
  set(view: { turn: number; height: number; distance: number }): void
}

/**
 * Where the preview is looked at from. Kept outside the preview, so that it comes back
 * as it was left after a look at the flat view, and so that a proof picture can be taken
 * from the same place.
 */
export const useView = create<ViewState>((set) => ({
  ...FIRST_VIEW,
  distance: null,
  set: (view) => set(view)
}))
