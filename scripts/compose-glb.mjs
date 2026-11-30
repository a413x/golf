// Собирает одну GLB-модель из нескольких моделей Kenney со сдвигами. Нужен для приподнятых
// тайлов: тайл поднят на опоры, а Level.tsx рисует одну модель на клетку.
// Все части должны ссылаться на одну и ту же текстуру (у Kenney — Textures/colormap.png):
// материал, текстура и картинка берутся из первой части, остальные части переназначаются на них.
//
//   node scripts/compose-glb.mjs <out.glb> <part.glb>@<x>,<y>,<z> [<part.glb>@<x>,<y>,<z> ...]
//
// Приподнятые тайлы уровня 4 (подъём 0,5 м, опоры supports-low высотой 0,5 м):
//   K=<распакованный kenney_minigolf-kit>/Models/GLB\ format
//   node scripts/compose-glb.mjs public/models/kenney/straight-raised.glb \
//     "$K/straight.glb@0,0,0" "$K/supports-low.glb@0,-0.5,0"
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'

const [output, ...specs] = process.argv.slice(2)
if (!output || specs.length === 0) {
  console.error('usage: node scripts/compose-glb.mjs <out.glb> <part.glb>@x,y,z ...')
  process.exit(1)
}

function readGlb(path) {
  const buf = readFileSync(path)
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${path}: не GLB`)
  const jsonLen = buf.readUInt32LE(12)
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'))
  const binLen = buf.readUInt32LE(20 + jsonLen)
  const bin = buf.subarray(28 + jsonLen, 28 + jsonLen + binLen)
  return { json, bin }
}

const pad4 = (n) => (n + 3) & ~3

const out = {
  asset: { version: '2.0', generator: 'scripts/compose-glb.mjs' },
  scene: 0,
  scenes: [{ nodes: [] }],
  nodes: [],
  meshes: [],
  accessors: [],
  bufferViews: [],
  buffers: [{ byteLength: 0 }],
  materials: [],
  textures: [],
  images: [],
  samplers: [],
}
const bins = []
let binOffset = 0
const extensionsUsed = new Set()

for (const spec of specs) {
  const at = spec.lastIndexOf('@')
  const path = at < 0 ? spec : spec.slice(0, at)
  const offset =
    at < 0
      ? [0, 0, 0]
      : spec
          .slice(at + 1)
          .split(',')
          .map(Number)
  const { json, bin } = readGlb(path)
  for (const e of json.extensionsUsed ?? []) extensionsUsed.add(e)

  if (out.materials.length === 0) {
    out.materials = json.materials ?? []
    out.textures = json.textures ?? []
    out.images = json.images ?? []
    out.samplers = json.samplers ?? []
  } else {
    const uri = (j) => (j.images ?? []).map((i) => i.uri).join('|')
    if (uri(json) !== uri(out)) throw new Error(`${path}: другая текстура (${uri(json)})`)
  }

  const viewBase = out.bufferViews.length
  const accBase = out.accessors.length
  const meshBase = out.meshes.length
  const nodeBase = out.nodes.length

  for (const v of json.bufferViews) {
    out.bufferViews.push({ ...v, buffer: 0, byteOffset: (v.byteOffset ?? 0) + binOffset })
  }
  for (const a of json.accessors) out.accessors.push({ ...a, bufferView: a.bufferView + viewBase })
  for (const m of json.meshes) {
    out.meshes.push({
      ...m,
      primitives: m.primitives.map((p) => ({
        ...p,
        attributes: Object.fromEntries(
          Object.entries(p.attributes).map(([k, i]) => [k, i + accBase]),
        ),
        ...(p.indices !== undefined ? { indices: p.indices + accBase } : {}),
        // Материал по имени из первой части (у Kenney он один — colormap).
        ...(p.material !== undefined
          ? {
              material: Math.max(
                0,
                out.materials.findIndex((mm) => mm.name === json.materials[p.material].name),
              ),
            }
          : {}),
      })),
    })
  }
  for (const n of json.nodes) {
    out.nodes.push({
      ...n,
      ...(n.mesh !== undefined ? { mesh: n.mesh + meshBase } : {}),
      ...(n.children ? { children: n.children.map((c) => c + nodeBase) } : {}),
    })
  }
  // Корень части — сдвинутый узел с исходными корнями внутри.
  const roots = json.scenes[json.scene ?? 0].nodes.map((r) => r + nodeBase)
  out.nodes.push({ name: basename(path, '.glb'), translation: offset, children: roots })
  out.scenes[0].nodes.push(out.nodes.length - 1)

  bins.push(bin, Buffer.alloc(pad4(bin.length) - bin.length))
  binOffset += pad4(bin.length)
}

out.buffers[0].byteLength = binOffset
if (extensionsUsed.size) out.extensionsUsed = [...extensionsUsed]
for (const k of ['textures', 'images', 'samplers', 'materials']) if (!out[k].length) delete out[k]

const jsonBuf = Buffer.from(JSON.stringify(out), 'utf8')
const jsonChunk = Buffer.concat([
  jsonBuf,
  Buffer.alloc(pad4(jsonBuf.length) - jsonBuf.length, 0x20),
])
const binChunk = Buffer.concat(bins)
const header = Buffer.alloc(12)
header.writeUInt32LE(0x46546c67, 0)
header.writeUInt32LE(2, 4)
header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8)
const chunk = (type, data) => {
  const h = Buffer.alloc(8)
  h.writeUInt32LE(data.length, 0)
  h.writeUInt32LE(type, 4)
  return Buffer.concat([h, data])
}
writeFileSync(
  output,
  Buffer.concat([header, chunk(0x4e4f534a, jsonChunk), chunk(0x004e4942, binChunk)]),
)
console.log(`${output}: ${specs.length} частей, ${binOffset} байт геометрии`)
