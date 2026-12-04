const path = require('node:path')
const { Arch, Platform, build } = require('electron-builder')
const electron = require('electron')

build({
  targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
  publish: 'never',
  config: { electronDist: path.dirname(electron) }
}).catch(error => {
  console.error(error)
  process.exitCode = 1
})
