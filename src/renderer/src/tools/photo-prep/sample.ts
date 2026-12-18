/**
 * A picture to try the photo tool with. It has what shows how dots behave: a
 * ball that goes smoothly from light to dark, a sky that fades, a strip of
 * every grey, and a few sharp edges.
 */
export async function samplePhoto(): Promise<ImageBitmap> {
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 900
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The sample picture could not be drawn.')
  const sky = ctx.createLinearGradient(0, 0, 0, 640)
  sky.addColorStop(0, '#5f5f5f')
  sky.addColorStop(1, '#e6e6e6')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 1200, 640)
  // the ground, darker toward the front
  const ground = ctx.createLinearGradient(0, 640, 0, 900)
  ground.addColorStop(0, '#8a8a8a')
  ground.addColorStop(1, '#3a3a3a')
  ctx.fillStyle = ground
  ctx.fillRect(0, 640, 1200, 260)
  // the ball's shadow
  const shadow = ctx.createRadialGradient(560, 700, 10, 560, 700, 260)
  shadow.addColorStop(0, 'rgba(0,0,0,0.7)')
  shadow.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = shadow
  ctx.save()
  ctx.translate(0, 700)
  ctx.scale(1, 0.28)
  ctx.translate(0, -700)
  ctx.fillRect(250, 300, 700, 800)
  ctx.restore()
  // a ball lit from the upper left
  const ball = ctx.createRadialGradient(410, 300, 20, 500, 420, 300)
  ball.addColorStop(0, '#ffffff')
  ball.addColorStop(0.35, '#bdbdbd')
  ball.addColorStop(0.8, '#444444')
  ball.addColorStop(1, '#161616')
  ctx.fillStyle = ball
  ctx.beginPath()
  ctx.arc(500, 430, 270, 0, Math.PI * 2)
  ctx.fill()
  // sharp edges: a white and a black bar, and thin lines
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(900, 150, 60, 420)
  ctx.fillStyle = '#0a0a0a'
  ctx.fillRect(990, 150, 60, 420)
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 ? '#f5f5f5' : '#101010'
    ctx.fillRect(1080 + i * 14, 150, 2 + i, 420)
  }
  // every grey from black to white along the bottom
  const strip = ctx.createLinearGradient(60, 0, 1140, 0)
  strip.addColorStop(0, '#000000')
  strip.addColorStop(1, '#ffffff')
  ctx.fillStyle = strip
  ctx.fillRect(60, 790, 1080, 70)
  return createImageBitmap(canvas)
}
