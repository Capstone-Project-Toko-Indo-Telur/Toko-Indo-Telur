import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, writeFileSync, readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { isIPv4 } from 'node:net'
import { networkInterfaces } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const frontend = fileURLToPath(new URL('../', import.meta.url))
const android = join(frontend, 'android')
const mode = process.argv[2]
if (!['local', 'online'].includes(mode)) throw new Error('Pilih apk:local atau apk:online.')
const online = mode === 'online'
const variant = online ? 'online' : 'debug'
const task = online ? 'assembleOnline' : 'assembleDebug'

function localServer() {
  const wifi = Object.entries(networkInterfaces()).find(([name]) => /wi-?fi|wlan/i.test(name))
  const ip = wifi?.[1]?.find(address => address.family === 'IPv4')?.address
  const input = process.argv[3] || (ip && 'http://' + ip + ':3000')
  if (!input) throw new Error('Berikan alamat PC, misalnya npm run apk:local -- http://192.168.1.6:3000')
  const url = new URL(input)
  const local = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)
  if (url.protocol !== 'http:' || !isIPv4(url.hostname) || !local || url.origin !== input.replace(/\/$/, '')) {
    throw new Error('Gunakan alamat HTTP IPv4 LAN PC beserta port backend.')
  }
  return url
}

const url = online ? new URL('https://toko-indo-telur-production-4d7958a0.up.railway.app') : localServer()
const env = { ...process.env, VITE_ANDROID_API_ORIGIN: url.origin }
if (process.platform === 'win32' && !env.ANDROID_HOME && !env.ANDROID_SDK_ROOT) {
  env.ANDROID_HOME = join(env.LOCALAPPDATA, 'Android', 'Sdk')
}
function run(command, args, cwd = frontend) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

console.log('Backend APK ' + mode + ': ' + url.origin)
run(process.execPath, ['node_modules/vite/bin/vite.js', 'build'])
run(process.execPath, ['node_modules/@capacitor/cli/bin/capacitor', 'sync', 'android'])
if (!online) {
  const config = join(android, 'app/src/debug/res/xml/local_server.xml')
  mkdirSync(dirname(config), { recursive: true })
  writeFileSync(config, '<network-security-config><base-config cleartextTrafficPermitted="false"/>' +
    '<domain-config cleartextTrafficPermitted="true"><domain>' + url.hostname +
    '</domain></domain-config></network-security-config>\n')
}
if (process.platform === 'win32') run('cmd.exe', ['/d', '/c', 'gradlew.bat ' + task + ' --console=plain'], android)
else run('./gradlew', [task, '--console=plain'], android)
const apk = resolve(frontend, '../dist/Kasir-Indo-Telur-' + (online ? 'online' : 'lokal') + '.apk')
mkdirSync(dirname(apk), { recursive: true })
copyFileSync(join(android, 'app/build/outputs/apk', variant, 'app-' + variant + '.apk'), apk)
console.log('APK siap: ' + apk)
const gradle = readFileSync(join(android, 'app/build.gradle'), 'utf8')
const versionCode = Number(gradle.match(/versionCode\s+(\d+)/)?.[1])
const versionName = gradle.match(/versionName\s+"([\d.]+)"/)?.[1]
if (!versionCode || !versionName) throw new Error('Versi APK tidak ditemukan di build.gradle.')
const channel = online ? 'online' : 'lokal'
const tag = 'apk-v' + versionName
const manifest = {
  versionCode, versionName,
  packageId: 'id.indotelur.kasir.' + channel,
  url: 'https://github.com/Capstone-Project-Toko-Indo-Telur/Toko-Indo-Telur/releases/download/' + tag + '/Kasir-Indo-Telur-' + channel + '.apk',
  size: statSync(apk).size,
  sha256: createHash('sha256').update(readFileSync(apk)).digest('hex'),
}
const metadata = join(dirname(apk), 'update-' + channel + '.json')
writeFileSync(metadata, JSON.stringify(manifest, null, 2) + '\n')
console.log('Metadata pembaruan: ' + metadata + ' (GitHub Release tag: ' + tag + ')')
