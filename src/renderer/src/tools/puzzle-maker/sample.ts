/** A picture to try the puzzle maker with: hills, a sun and a few trees, in greys as a photo engraves. */
export async function samplePicture(): Promise<ImageBitmap> {
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 900
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The sample picture could not be drawn.')
  const sky = ctx.createLinearGradient(0, 0, 0, 900)
  sky.addColorStop(0, '#9a9a9a')
  sky.addColorStop(0.6, '#f4f4f4')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 1200, 900)
  // the sun
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(880, 250, 95, 0, Math.PI * 2)
  ctx.fill()
  // three rows of hills, darker toward the front
  const hills: [number, number, number, string][] = [
    [520, 90, 0.0052, '#b9b9b9'],
    [610, 70, 0.0075, '#858585'],
    [720, 55, 0.0101, '#4c4c4c']
  ]
  for (const [base, high, wave, shade] of hills) {
    ctx.fillStyle = shade
    ctx.beginPath()
    ctx.moveTo(0, 900)
    for (let x = 0; x <= 1200; x += 10) ctx.lineTo(x, base - high * Math.sin(x * wave + base) - 0.4 * high * Math.sin(x * wave * 2.7))
    ctx.lineTo(1200, 900)
    ctx.closePath()
    ctx.fill()
  }
  // trees on the front hill
  ctx.fillStyle = '#1c1c1c'
  for (const [x, y, s] of [
    [170, 735, 1.2],
    [270, 760, 0.8],
    [520, 700, 1],
    [1010, 745, 1.35]
  ]) {
    ctx.beginPath()
    ctx.moveTo(x, y - 150 * s)
    ctx.lineTo(x + 48 * s, y)
    ctx.lineTo(x - 48 * s, y)
    ctx.closePath()
    ctx.fill()
    ctx.fillRect(x - 6 * s, y, 12 * s, 34 * s)
  }
  return createImageBitmap(canvas)
}
