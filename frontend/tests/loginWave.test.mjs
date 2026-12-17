import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { panelShapes, rowOffsets, sweepFrames } from '../src/loginWave.js'

const left = panelShapes['--wave-left']
const right = panelShapes['--wave-right']

test('the stylesheet uses every panel shape loginWave.js defines', () => {
  const css = readFileSync(new URL('../src/AuthGate.css', import.meta.url), 'utf8')
  for (const name of Object.keys(panelShapes)) assert.ok(css.includes(`var(${name})`), name)
})

test('row offsets are normalised to 0..1 and a single row sits in the middle', () => {
  for (let run = 0; run < 50; run++) {
    const offsets = rowOffsets(10)
    assert.equal(offsets.length, 10)
    assert.equal(Math.min(...offsets), 0)
    assert.equal(Math.max(...offsets), 1)
  }
  assert.deepEqual(rowOffsets(1), [0.5])
})

test('every random sweep starts and ends exactly on the resting panel shapes', () => {
  for (let run = 0; run < 20; run++) {
    const toRight = sweepFrames('right')
    const toLeft = sweepFrames('left')
    assert.equal(toRight[0].clipPath, left)
    assert.equal(toRight.at(-1).clipPath, right)
    assert.equal(toLeft[0].clipPath, right)
    assert.equal(toLeft.at(-1).clipPath, left)
  }
})

test('each switch draws a new wave front', () => {
  const middle = frames => frames[Math.floor(frames.length / 2)].clipPath
  assert.notEqual(middle(sweepFrames('right')), middle(sweepFrames('right')))
})

test('every frame has the same number of points, so the browser can interpolate', () => {
  const count = frame => frame.clipPath.split(',').length
  for (const frame of [...sweepFrames('right'), ...sweepFrames('left')]) assert.equal(count(frame), count({ clipPath: left }))
})
