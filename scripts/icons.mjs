import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { Resvg } from '@resvg/resvg-js'
const path = 'src/static/'
await mkdir(path, { recursive: true })
const colors = { '': '#176453', '-w': '#ffffff', '-m': '#6b7b77', '-g': '#f4d49a', '-r': '#a94136' }
const icons = {
  '': 'plant package address-book users-three note-pencil clipboard-text calendar-check gear-six house magnifying-glass plus caret-right caret-left caret-down check circle-notch bell sign-out user-circle phone chat-circle-dots arrow-right arrow-left arrow-line-down file-xls receipt truck user-plus calendar-blank dots-three pencil-simple minus x lock-key shield-check clock arrows-clockwise copy archive user-switch list-checks clipboard list-magnifying-glass eye eye-slash paper-plane-tilt download-simple upload-simple warning-circle map-pin leaf folders chart-bar-horizontal wrench envelope-open identification-card lightning',
  '-w': 'address-book clipboard-text sign-out gear-six plant user-plus plus check arrow-right receipt note-pencil truck file-xls magnifying-glass paper-plane-tilt arrow-line-down download-simple upload-simple package lock-key calendar-check users-three',
  '-m': 'address-book users-three calendar-check clipboard-text gear-six caret-right caret-down caret-left phone magnifying-glass clock x sign-out archive receipt package calendar-blank shield-check lock-key arrows-clockwise user-circle note-pencil',
  '-g': 'plant package truck receipt check calendar-check leaf',
  '-r': 'trash warning-circle x'
}
for (const [key, list] of Object.entries(icons)) {
  for (const name of list.split(' ')) {
    const svg = await readFile('node_modules/@phosphor-icons/core/assets/regular/' + name + '.svg', 'utf8')
    const pic = new Resvg(svg.replaceAll('currentColor', colors[key]), {
      font: { loadSystemFonts: false },
      fitTo: { mode: 'width', value: name === 'plant' ? 126 : 72 }
    })
    await writeFile(path + name + key + '.png', pic.render().asPng())
  }
}
