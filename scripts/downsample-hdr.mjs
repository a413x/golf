// Уменьшает equirect-HDR (Radiance .hdr) в целое число раз усреднением блоков и пишет RLE .hdr.
// Нужен, чтобы держать карту освещения маленькой (N-12): для диффузного света и мягких
// отражений 512×256 хватает.
//
//   node scripts/downsample-hdr.mjs <in.hdr> <out.hdr> [factor=2]
import { readFileSync, writeFileSync } from 'node:fs'

const [input, output, factorArg = '2'] = process.argv.slice(2)
if (!input || !output) {
  console.error('usage: node scripts/downsample-hdr.mjs <in.hdr> <out.hdr> [factor]')
  process.exit(1)
}
const factor = Number(factorArg)

function readHdr(buf) {
  let pos = 0
  const line = () => {
    const end = buf.indexOf(0x0a, pos)
    const s = buf.toString('latin1', pos, end)
    pos = end + 1
    return s
  }
  if (!line().startsWith('#?')) throw new Error('not a Radiance HDR')
  for (let l = line(); l !== ''; l = line()) {
    if (l.startsWith('FORMAT=') && l !== 'FORMAT=32-bit_rle_rgbe') throw new Error(l)
  }
  const m = /^-Y (\d+) \+X (\d+)$/.exec(line())
  if (!m) throw new Error('unsupported orientation')
  const height = Number(m[1])
  const width = Number(m[2])
  const out = new Float32Array(width * height * 3)
  const scan = new Uint8Array(width * 4)
  for (let y = 0; y < height; y++) {
    if (buf[pos] !== 2 || buf[pos + 1] !== 2 || (buf[pos + 2] << 8) + buf[pos + 3] !== width) {
      throw new Error('only new-style RLE scanlines are supported')
    }
    pos += 4
    for (let c = 0; c < 4; c++) {
      for (let x = 0; x < width;) {
        let n = buf[pos++]
        if (n > 128) {
          n -= 128
          const v = buf[pos++]
          for (let i = 0; i < n; i++) scan[x++ * 4 + c] = v
        } else {
          for (let i = 0; i < n; i++) scan[x++ * 4 + c] = buf[pos++]
        }
      }
    }
    for (let x = 0; x < width; x++) {
      const e = scan[x * 4 + 3]
      const f = e === 0 ? 0 : Math.pow(2, e - 136)
      for (let c = 0; c < 3; c++) out[(y * width + x) * 3 + c] = scan[x * 4 + c] * f
    }
  }
  return { width, height, data: out }
}

function downsample({ width, height, data }, k) {
  const w = width / k
  const h = height / k
  const out = new Float32Array(w * h * 3)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) {
        let sum = 0
        for (let dy = 0; dy < k; dy++)
          for (let dx = 0; dx < k; dx++) sum += data[((y * k + dy) * width + x * k + dx) * 3 + c]
        out[(y * w + x) * 3 + c] = sum / (k * k)
      }
  return { width: w, height: h, data: out }
}

function toRgbe(r, g, b) {
  const v = Math.max(r, g, b)
  if (v < 1e-32) return [0, 0, 0, 0]
  const e = Math.ceil(Math.log2(v) + 1e-9)
  const f = 256 / Math.pow(2, e)
  return [Math.min(255, r * f) | 0, Math.min(255, g * f) | 0, Math.min(255, b * f) | 0, e + 128]
}

function encodeChannel(values, out) {
  let i = 0
  while (i < values.length) {
    let run = 1
    while (i + run < values.length && run < 127 && values[i + run] === values[i]) run++
    if (run >= 3) {
      out.push(128 + run, values[i])
      i += run
      continue
    }
    const start = i
    while (i < values.length && i - start < 128) {
      if (i + 2 < values.length && values[i] === values[i + 1] && values[i] === values[i + 2]) break
      i++
    }
    out.push(i - start, ...values.slice(start, i))
  }
}

function writeHdr({ width, height, data }) {
  const header = `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`
  const bytes = [...Buffer.from(header, 'latin1')]
  const chans = [0, 1, 2, 3].map(() => new Array(width))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 3
      const rgbe = toRgbe(data[p], data[p + 1], data[p + 2])
      for (let c = 0; c < 4; c++) chans[c][x] = rgbe[c]
    }
    bytes.push(2, 2, width >> 8, width & 0xff)
    for (const ch of chans) encodeChannel(ch, bytes)
  }
  return Buffer.from(bytes)
}

const img = downsample(readHdr(readFileSync(input)), factor)
const buf = writeHdr(img)
writeFileSync(output, buf)
console.log(`${output}: ${img.width}×${img.height}, ${(buf.length / 1024).toFixed(0)} KiB`)
