// Shapes of the teal login panel, and keyframes for it moving between sides like a liquid.
// Every switch draws a new random wave front (rowOffsets), with a little drop shape mixed in: rows
// that flow more run ahead at the front and drag at the back, then the trailing edge settles with a
// small slosh. AuthGate.css reads the resting shapes as custom properties, so they are defined once.

// Edge of the panel when it sits on the left, in % of the page: a gentle S around a 45/55 split.
const rest = [[47, 0], [44.5, 14, 41.5, 26, 42, 40], [42.5, 54, 49.5, 62, 49, 76], [48.5, 90, 46, 97, 45, 100]]
// The slow idle wave breathes between the resting edge and this one.
const idle = [[46, 0], [43.5, 15, 41, 28, 41.5, 42], [42, 56, 48.5, 64, 48, 78], [47.5, 92, 45.5, 98, 44.5, 100]]
// Edge of the panel on the right (recovery): one soft bulge instead of an S, so the two pages are not
// mirror images. Same y values as rest, so the sweep only has to move each point sideways.
const restRight = [[57.5, 0], [55.5, 14, 51.5, 26, 50.8, 40], [50.1, 54, 52, 62, 54.5, 76], [57, 90, 57.5, 97, 57.5, 100]]
const idleRight = [[58, 0], [56, 15, 52, 28, 51.3, 42], [50.6, 56, 52.5, 64, 55, 78], [57.5, 92, 58, 98, 58, 100]]
const STEPS = 24
const FRAMES = 36
const ROWS = 8 // rows of the random wave front; more rows make the edge spiky

// Smooth random offsets (0..1) per row: two sine waves with random phases, normalised.
export function rowOffsets(rowCount) {
  const a = Math.random() * Math.PI * 2
  const b = Math.random() * Math.PI * 2
  const raw = Array.from({ length: rowCount }, (_, i) => 0.65 * Math.sin(a + i * 0.62) + 0.35 * Math.sin(b + i * 1.45))
  const lo = Math.min(...raw)
  const hi = Math.max(...raw)
  return raw.map(v => (hi === lo ? 0.5 : (v - lo) / (hi - lo)))
}

// Offset at height y (0..100): a Catmull-Rom curve through the rows, so the edge has no flat steps;
// clamped because the curve can overshoot slightly, and the delays below rely on 0..1.
function offsetAt(offsets, y) {
  const r = y / 100 * (offsets.length - 1)
  const i = Math.min(Math.floor(r), offsets.length - 2)
  const f = r - i
  const p0 = offsets[Math.max(i - 1, 0)], p1 = offsets[i], p2 = offsets[i + 1], p3 = offsets[Math.min(i + 2, offsets.length - 1)]
  return Math.min(1, Math.max(0, 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f ** 3)))
}

// Points along a chain of cubic bezier segments, the same number for every curve.
function sample([start, ...segments]) {
  const points = [start]
  let [x0, y0] = start
  for (const [x1, y1, x2, y2, x3, y3] of segments) {
    for (let i = 1; i <= STEPS; i++) {
      const t = i / STEPS, u = 1 - t
      points.push([
        u ** 3 * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x3,
        u ** 3 * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y3,
      ])
    }
    x0 = x3; y0 = y3
  }
  return points
}

const clamp = value => Math.min(1, Math.max(0, value))
const easeInOut = u => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2)
const slosh = u => 1 + 2.1 * (u - 1) ** 3 + 1.1 * (u - 1) ** 2 // ease-out that passes the target by ~4% and comes back
const pct = n => `${+n.toFixed(2)}%`

// Polygon: the right edge top to bottom, then the left edge bottom to top.
function polygon(right, left) {
  return `polygon(${[...right, ...[...left].reverse()].map(([x, y]) => `${pct(x)} ${pct(y)}`).join(', ')})`
}

const wave = sample(rest)
const waveRight = sample(restRight)
const onLeft = edge => polygon(edge, edge.map(([, y]) => [0, y]))
const onRight = edge => polygon(edge.map(([, y]) => [100, y]), edge)

// Resting shapes, set as custom properties on the login card (see AuthGate.css).
export const panelShapes = {
  '--wave-left': onLeft(wave),
  '--wave-left-idle': onLeft(sample(idle)),
  '--wave-right': onRight(waveRight),
  '--wave-right-idle': onRight(sample(idleRight)),
}

export function sweepFrames(to) {
  const offsets = rowOffsets(ROWS)
  // Mostly the random wave, so every switch looks clearly different; a quarter drop shape keeps it liquid.
  const flows = wave.map(([, y]) => 0.25 * Math.sin(Math.PI * y / 100) + 0.75 * offsetAt(offsets, y))
  const frames = []
  for (let f = 0; f <= FRAMES; f++) {
    const t = f / FRAMES * 1.04
    const right = [], left = []
    for (const [k, [edge, y]] of wave.entries()) {
      const edgeRight = waveRight[k][0]
      // Rows start up to 0.18 apart; the trailing edge still ends exactly at t = 1.04 (0.22 + 0.18 + 0.64).
      const lead = easeInOut(clamp((t - 0.18 * (1 - flows[k])) / 0.55))
      const trail = slosh(clamp((t - 0.22 - 0.18 * flows[k]) / 0.64) ** 1.4)
      if (to === 'right') {
        right.push([edge + (100 - edge) * lead, y]) // leading edge: from the left S curve to the right side
        left.push([edgeRight * trail, y]) // trailing edge: from the left side to the right panel's own S curve
      } else {
        left.push([edgeRight * (1 - lead), y])
        right.push([100 - (100 - edge) * trail, y])
      }
    }
    frames.push({ clipPath: polygon(right, left) })
  }
  return frames
}
