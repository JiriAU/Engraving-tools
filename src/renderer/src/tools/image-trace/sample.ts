/** A small logo to try the tool with: a ring, a red heart and a blue word, as a customer might send. */
export async function sampleLogo(): Promise<ImageBitmap> {
  const canvas = document.createElement('canvas')
  canvas.width = 600
  canvas.height = 400
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The sample could not be drawn.')
  ctx.fillStyle = '#fbfbf8'
  ctx.fillRect(0, 0, 600, 400)
  ctx.strokeStyle = '#1b1b1b'
  ctx.lineWidth = 18
  ctx.beginPath()
  ctx.arc(300, 165, 130, 0, Math.PI * 2)
  ctx.stroke()
  // a heart from two circles and a point
  ctx.fillStyle = '#d7263d'
  ctx.beginPath()
  ctx.arc(268, 140, 34, Math.PI * 0.75, Math.PI * 2)
  ctx.arc(332, 140, 34, Math.PI, Math.PI * 0.25)
  ctx.lineTo(300, 225)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#1f4e9c'
  ctx.font = 'bold 64px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('LASER', 300, 370)
  // a little noise, as in a JPEG
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = i % 2 ? '#9a9a9a' : '#c8c8c8'
    ctx.fillRect((i * 97) % 600, (i * 53) % 400, 2, 2)
  }
  return createImageBitmap(canvas)
}
