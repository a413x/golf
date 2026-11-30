/**
 * Превью уровней для меню выбора уровня: `npm run previews` (сначала собирает игру).
 *
 * Поднимает production-сборку (vite preview), открывает игру в режиме съёмки (`?shot`: без
 * интерфейса), для каждого уровня загружает его превью-лунку (`preview` в course.json, по умолчанию
 * последняя), включает обзор трассы сверху (пробел) и сохраняет снимок в public/previews/<id>.webp.
 * Нужен Playwright с Chromium (`npx playwright install chromium`, если браузера нет).
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'

const root = resolve(import.meta.dirname, '..')
const levelsDir = join(root, 'levels')
const outDir = join(root, 'public', 'previews')
const WIDTH = 640
const HEIGHT = 400
const QUALITY = 0.72

/** Уровни по порядку папок: id и номер превью-лунки внутри уровня. */
const sets = readdirSync(levelsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort()
  .map((folder) => {
    const meta = JSON.parse(readFileSync(join(levelsDir, folder, 'course.json'), 'utf8'))
    const holes = readdirSync(join(levelsDir, folder))
      .filter((f) => /^\d.*\.json$/.test(f))
      .sort()
      .map((f) => JSON.parse(readFileSync(join(levelsDir, folder, f), 'utf8')).id)
    const index = meta.preview ? holes.indexOf(meta.preview) : holes.length - 1
    if (index < 0) throw new Error(`${folder}: лунки ${meta.preview} для превью нет`)
    return { id: meta.id, index }
  })

const server = await preview({ root, preview: { port: 4174, strictPort: false }, logLevel: 'warn' })
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage({ viewport: { width: WIDTH * 1.5, height: HEIGHT * 1.5 } })
mkdirSync(outDir, { recursive: true })

try {
  await page.goto(`${url}?shot`)
  await page.waitForFunction(() => window.__golf && window.__golfBall, null, { timeout: 60000 })
  for (const [setIndex, set] of sets.entries()) {
    await page.evaluate(
      ([setIndex, levelIndex]) =>
        window.__golf.game.setState({ setIndex, levelIndex, phase: 'loading', paused: false }),
      [setIndex, set.index],
    )
    await page.waitForTimeout(3500)
    await page.keyboard.down('Space')
    await page.waitForTimeout(4000)
    const png = await page.screenshot({ type: 'png' })
    await page.keyboard.up('Space')
    // Сжатие в WebP средствами браузера: без зависимостей вроде sharp.
    const webp = await page.evaluate(
      async ([b64, w, h, q]) => {
        const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob()
        const bitmap = await createImageBitmap(blob)
        const canvas = new OffscreenCanvas(w, h)
        canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h)
        const out = await canvas.convertToBlob({ type: 'image/webp', quality: q })
        const bytes = new Uint8Array(await out.arrayBuffer())
        let s = ''
        for (const x of bytes) s += String.fromCharCode(x)
        return btoa(s)
      },
      [png.toString('base64'), WIDTH, HEIGHT, QUALITY],
    )
    const file = join(outDir, `${set.id}.webp`)
    writeFileSync(file, Buffer.from(webp, 'base64'))
    console.log(
      `${set.id}: лунка ${set.index + 1} → ${file} (${Math.round(Buffer.from(webp, 'base64').length / 1024)} КБ)`,
    )
  }
} finally {
  await browser.close()
  await new Promise((r) => server.httpServer.close(r))
}
