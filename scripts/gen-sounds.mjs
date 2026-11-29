// Генератор звуков игры: синтезирует все эффекты в один аудиоспрайт.
// Звуки — своя работа проекта (CC0), ничего не скачивается.
//
// Запуск: node scripts/gen-sounds.mjs (нужен ffmpeg с libopus и libmp3lame).
// Результат: public/sounds/sfx.webm, public/sounds/sfx.mp3, src/audio/sprite.ts.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const RATE = 44100
const GAP = 0.15 // тишина между звуками в спрайте, секунды

// Детерминированный шум, чтобы перегенерация давала те же файлы.
let seed = 20261129
function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 4294967296
}
const noise = () => rand() * 2 - 1

function buffer(seconds) {
  return new Float32Array(Math.ceil(seconds * RATE))
}

/** Однополюсный фильтр нижних частот. */
function lowpass(buf, cutoff) {
  const a = 1 - Math.exp((-2 * Math.PI * cutoff) / RATE)
  let y = 0
  for (let i = 0; i < buf.length; i++) {
    y += a * (buf[i] - y)
    buf[i] = y
  }
  return buf
}

/** Biquad band-pass с центральной частотой, меняющейся во времени. */
function bandpass(buf, freqAt, q) {
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  for (let i = 0; i < buf.length; i++) {
    const w = (2 * Math.PI * freqAt(i / RATE)) / RATE
    const alpha = Math.sin(w) / (2 * q)
    const a0 = 1 + alpha
    const b0 = alpha / a0
    const b2 = -alpha / a0
    const a1 = (-2 * Math.cos(w)) / a0
    const a2 = (1 - alpha) / a0
    const x = buf[i]
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    buf[i] = y
  }
  return buf
}

/** Синус с меняющейся частотой и экспоненциальным затуханием, добавляется в buf. */
function tone(
  buf,
  { start = 0, freq, freqEnd = freq, decay, amp, attack = 0.002, shape = 'sine' },
) {
  let phase = 0
  const from = Math.floor(start * RATE)
  for (let i = from; i < buf.length; i++) {
    const t = (i - from) / RATE
    const k = Math.min(1, t / Math.max(decay * 4, 1e-6))
    const f = freq * Math.pow(freqEnd / freq, k)
    phase += (2 * Math.PI * f) / RATE
    let s = Math.sin(phase)
    if (shape === 'triangle') s = (2 / Math.PI) * Math.asin(s)
    if (shape === 'square') s = Math.tanh(4 * s)
    const env = Math.min(1, t / attack) * Math.exp(-t / decay)
    if (env < 1e-4 && t > attack) break
    buf[i] += amp * env * s
  }
  return buf
}

function noiseBurst(buf, { start = 0, decay, amp, attack = 0.001, cutoff = 0 }) {
  const tmp = new Float32Array(buf.length)
  const from = Math.floor(start * RATE)
  for (let i = from; i < buf.length; i++) {
    const t = (i - from) / RATE
    tmp[i] = noise() * Math.min(1, t / attack) * Math.exp(-t / decay)
  }
  if (cutoff) lowpass(tmp, cutoff)
  for (let i = 0; i < buf.length; i++) buf[i] += amp * tmp[i]
  return buf
}

function normalize(buf, peak = 0.9) {
  let max = 0
  for (const v of buf) max = Math.max(max, Math.abs(v))
  const k = max > 0 ? peak / max : 1
  for (let i = 0; i < buf.length; i++) buf[i] *= k
  // Короткий fade-out, чтобы не было щелчка в конце.
  const fade = Math.min(buf.length, Math.floor(0.01 * RATE))
  for (let i = 0; i < fade; i++) buf[buf.length - 1 - i] *= i / fade
  return buf
}

// ---------- Звуки ----------

/** Удар клюшкой: короткий звонкий щелчок пластика по мячу. */
function shot() {
  const b = buffer(0.25)
  noiseBurst(b, { decay: 0.006, amp: 0.8 })
  tone(b, { freq: 2400, freqEnd: 1900, decay: 0.025, amp: 0.5 })
  tone(b, { freq: 1250, decay: 0.04, amp: 0.35 })
  tone(b, { freq: 160, freqEnd: 90, decay: 0.03, amp: 0.6 })
  return normalize(b)
}

/** Стук о деревянный бортик: глухой. */
function knockWall() {
  const b = buffer(0.22)
  noiseBurst(b, { decay: 0.01, amp: 0.6, cutoff: 2500 })
  tone(b, { freq: 230, freqEnd: 180, decay: 0.035, amp: 0.8 })
  tone(b, { freq: 610, decay: 0.02, amp: 0.35 })
  return normalize(b, 0.85)
}

/** Стук о препятствие: твёрже и выше. */
function knockObstacle() {
  const b = buffer(0.25)
  noiseBurst(b, { decay: 0.005, amp: 0.6 })
  tone(b, { freq: 880, decay: 0.05, amp: 0.5 })
  tone(b, { freq: 1370, decay: 0.035, amp: 0.3 })
  tone(b, { freq: 330, freqEnd: 260, decay: 0.03, amp: 0.5 })
  return normalize(b, 0.85)
}

/** Всплеск: шумовой удар плюс пузырьки. */
function splash() {
  const b = buffer(1.0)
  const body = buffer(1.0)
  noiseBurst(body, { attack: 0.008, decay: 0.18, amp: 1 })
  bandpass(body, (t) => 1800 - 1200 * Math.min(1, t / 0.5), 0.7)
  for (let i = 0; i < b.length; i++) b[i] += body[i]
  noiseBurst(b, { decay: 0.04, amp: 0.25, cutoff: 600 })
  for (let k = 0; k < 9; k++) {
    const f = 500 + rand() * 900
    tone(b, { start: 0.05 + rand() * 0.55, freq: f, freqEnd: f * 1.8, decay: 0.025, amp: 0.18 })
  }
  return normalize(b, 0.8)
}

/** Мяч падает в лунку: пара ударов о край и глухой «плоп». */
function cup() {
  const b = buffer(0.6)
  tone(b, { start: 0, freq: 1500, decay: 0.012, amp: 0.4 })
  noiseBurst(b, { start: 0, decay: 0.004, amp: 0.3 })
  tone(b, { start: 0.07, freq: 1650, decay: 0.01, amp: 0.3 })
  tone(b, { start: 0.12, freq: 1400, decay: 0.008, amp: 0.2 })
  tone(b, { start: 0.17, freq: 420, freqEnd: 140, decay: 0.07, amp: 1 })
  noiseBurst(b, { start: 0.17, decay: 0.03, amp: 0.4, cutoff: 900 })
  return normalize(b)
}

/** Фанфара за счёт меньше пара: восходящее арпеджио и аккорд. */
function fanfare() {
  const b = buffer(1.8)
  const notes = [523.25, 659.25, 783.99] // C5 E5 G5
  notes.forEach((f, i) => {
    tone(b, { start: i * 0.11, freq: f, decay: 0.12, amp: 0.35, shape: 'square' })
    tone(b, { start: i * 0.11, freq: f * 2, decay: 0.08, amp: 0.1 })
  })
  for (const f of [523.25, 659.25, 783.99, 1046.5]) {
    tone(b, { start: 0.36, freq: f, decay: 0.45, amp: 0.25, attack: 0.01, shape: 'triangle' })
    tone(b, { start: 0.36, freq: f * 1.003, decay: 0.4, amp: 0.12, attack: 0.01, shape: 'square' })
  }
  return normalize(b, 0.8)
}

/** Аут: нисходящее «уоп». */
function out() {
  const b = buffer(0.6)
  tone(b, { freq: 420, freqEnd: 140, decay: 0.12, amp: 0.7, attack: 0.01, shape: 'triangle' })
  tone(b, {
    start: 0.12,
    freq: 300,
    freqEnd: 100,
    decay: 0.12,
    amp: 0.5,
    attack: 0.01,
    shape: 'triangle',
  })
  return normalize(b, 0.7)
}

/** Бустер: «вжух», шум с поднимающейся полосой. */
function whoosh() {
  const b = buffer(0.6)
  const len = b.length
  for (let i = 0; i < len; i++) {
    const t = i / RATE
    const env = Math.sin(Math.PI * Math.min(1, t / 0.55)) ** 2
    b[i] = noise() * env
  }
  bandpass(b, (t) => 400 + 3200 * Math.min(1, t / 0.45), 1.4)
  tone(b, { freq: 200, freqEnd: 900, decay: 0.12, amp: 0.15, attack: 0.05 })
  return normalize(b, 0.75)
}

/** Телепорт: частотная модуляция с подъёмом и мерцанием. */
function teleport() {
  const b = buffer(0.9)
  let phase = 0
  for (let i = 0; i < b.length; i++) {
    const t = i / RATE
    const f = 300 + 900 * (t / 0.9) ** 0.7
    const mod = Math.sin(2 * Math.PI * 38 * t) * 0.35
    phase += (2 * Math.PI * f * (1 + mod)) / RATE
    const env = Math.min(1, t / 0.03) * Math.exp(-t / 0.35)
    b[i] = 0.5 * env * Math.sin(phase)
  }
  for (let k = 0; k < 10; k++) {
    tone(b, { start: 0.05 + k * 0.06, freq: 1800 + k * 160, decay: 0.03, amp: 0.15 })
  }
  return normalize(b, 0.7)
}

const SOUNDS = {
  shot,
  knockWall,
  knockObstacle,
  splash,
  cup,
  fanfare,
  out,
  whoosh,
  teleport,
}

// ---------- Сборка спрайта ----------

const parts = []
const sprite = {}
let cursor = 0
for (const [name, make] of Object.entries(SOUNDS)) {
  const buf = make()
  sprite[name] = [Math.round(cursor * 1000), Math.round((buf.length / RATE) * 1000)]
  parts.push(buf)
  cursor += buf.length / RATE + GAP
  parts.push(buffer(GAP))
}
const total = parts.reduce((n, p) => n + p.length, 0)
const pcm = Buffer.alloc(44 + total * 2)
pcm.write('RIFF', 0)
pcm.writeUInt32LE(36 + total * 2, 4)
pcm.write('WAVEfmt ', 8)
pcm.writeUInt32LE(16, 16)
pcm.writeUInt16LE(1, 20)
pcm.writeUInt16LE(1, 22)
pcm.writeUInt32LE(RATE, 24)
pcm.writeUInt32LE(RATE * 2, 28)
pcm.writeUInt16LE(2, 32)
pcm.writeUInt16LE(16, 34)
pcm.write('data', 36)
pcm.writeUInt32LE(total * 2, 40)
let off = 44
for (const p of parts) {
  for (const v of p) {
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), off)
    off += 2
  }
}

const root = new URL('..', import.meta.url).pathname
const tmp = mkdtempSync(join(tmpdir(), 'sfx-'))
const wav = join(tmp, 'sfx.wav')
writeFileSync(wav, pcm)
const ff = (...args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, ...args])
ff('-c:a', 'libopus', '-b:a', '64k', join(root, 'public/sounds/sfx.webm'))
ff('-c:a', 'libmp3lame', '-b:a', '96k', join(root, 'public/sounds/sfx.mp3'))
rmSync(tmp, { recursive: true })

const entries = Object.entries(sprite)
  .map(([k, [s, d]]) => `  ${k}: [${s}, ${d}],`)
  .join('\n')
writeFileSync(
  join(root, 'src/audio/sprite.ts'),
  `// Сгенерировано scripts/gen-sounds.mjs, не править руками.
/** Аудиоспрайт: имя → [начало, длительность] в миллисекундах. */
export const SPRITE = {
${entries}
} as const satisfies Record<string, readonly [number, number]>

export type SoundName = keyof typeof SPRITE
`,
)
console.log('sprite:', sprite)
