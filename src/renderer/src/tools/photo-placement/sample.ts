/** Artwork to try photo placement with: a small wreath of leaves around a star. */
export const SAMPLE_ARTWORK = (() => {
  const leaves: string[] = []
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * 360
    leaves.push(`<path transform="rotate(${a.toFixed(2)} 30 30) translate(30 6.5) rotate(62)" d="M0 -5.2C2.6 -2.6 2.6 2.6 0 5.2C-2.6 2.6 -2.6 -2.6 0 -5.2Z"/>`)
  }
  const star: string[] = []
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 4.6 : 11
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2
    star.push(`${(30 + r * Math.cos(a)).toFixed(3)} ${(30 + r * Math.sin(a)).toFixed(3)}`)
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="60mm" height="60mm" viewBox="0 0 60 60">
  <g fill="#000000">
    ${leaves.join('\n    ')}
    <path d="M${star.join('L')}Z"/>
  </g>
</svg>`
})()
