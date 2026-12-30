import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import sharp from 'sharp'
import catalog from './backend/walls.json' with { type: 'json' }

const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

async function wallImages(): Promise<Plugin> {
  const active = catalog.filter(wall => wall.active)
  if (active.length !== 1) throw new Error('Expected one active wall')
  const version = active[0].wallVersionId
  const manifest = new URL(`./src/data/walls/${version}/manifest.json`, import.meta.url)
  const { image, imageSha256 } = JSON.parse(await readFile(manifest, 'utf8'))
  const full = await readFile(new URL('./public/' + image, import.meta.url))
  if (hash(full) !== imageSha256) throw new Error('Active wall image does not match its manifest')
  const preview = await sharp(full).resize(1600).webp({ quality: 82 }).toBuffer()
  const previewPath = `wall-cache/${hash(preview)}/preview.webp`
  const fullPath = `wall-cache/${imageSha256}/${image}`
  const files = new Map([[previewPath, preview], [fullPath, full]])
  let base = '/'
  return {
    name: 'wall-images',
    config: () => ({
      define: {
        'import.meta.env.WALL_IMAGE_VERSION': JSON.stringify(version),
        'import.meta.env.WALL_PREVIEW': JSON.stringify(previewPath),
        'import.meta.env.WALL_FULL': JSON.stringify(fullPath),
      },
    }),
    configResolved(config) { base = config.base },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.slice(base.length) ?? ''
        const bytes = files.get(path)
        if (!bytes) return next()
        res.setHeader('Content-Type', path === previewPath ? 'image/webp' : 'image/jpeg')
        res.end(bytes)
      })
    },
    generateBundle() {
      for (const [fileName, source] of files) this.emitFile({type: 'asset', fileName, source})
    },
    transformIndexHtml() {
      return [{
        tag: 'script', injectTo: 'head-prepend',
        children: `{
          const query = new URLSearchParams(location.search)
          if (!query.has('wallVersion') && !query.has('review') && !query.has('annotate')) {
            const link = document.createElement('link')
            link.rel = 'preload'
            link.as = 'image'
            link.type = 'image/webp'
            link.fetchPriority = 'high'
            link.href = ${JSON.stringify(base + previewPath)}
            document.head.append(link)
          }
        }`,
      }]
    },
  }
}

export default defineConfig(async () => ({
  plugins: [react(), await wallImages()],
}))
