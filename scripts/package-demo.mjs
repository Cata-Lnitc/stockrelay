import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'

const from = file => readFile(new URL('../' + file, import.meta.url), 'utf8')
const [html, css, flow, render, license] = await Promise.all(
  ['demo/index.html', 'demo/screen.css', 'demo/flow.js', 'demo/screen.js', 'LICENSE'].map(from)
)
const rule = text => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'"
const single = html
  .replace("script-src 'self'; style-src 'self'", 'script-src ' + rule(flow) + ' ' + rule(render) + '; style-src ' + rule(css))
  .replace('<link rel="stylesheet" href="screen.css">', () => '<style>' + css + '</style>')
  .replace('  <script defer src="flow.js"></script>\n', '')
  .replace('  <script defer src="screen.js"></script>\n', '')
  .replace('</body>', () => '<script>' + flow + '</script>\n<script>' + render + '</script>\n</body>')
  .replace('</html>', () => '<!--\n' + license + '-->\n</html>')
if (single.includes('script defer src=') || single.includes("script-src 'self'")) {
  throw Error('Check the source structure before distributing the offline page')
}
const destination = resolve(process.argv[2] || 'dist/offline')
await mkdir(destination, { recursive:true })
await writeFile(resolve(destination, 'StockRelay-Demo.html'), single)
