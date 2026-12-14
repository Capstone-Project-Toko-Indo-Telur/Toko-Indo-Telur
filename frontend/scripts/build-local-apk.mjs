import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { isIPv4 } from 'node:net'
import { networkInterfaces } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const frontend = fileURLToPath(new URL('../', import.meta.url))
const android = join(frontend, 'android')
const wifi = Object.entries(networkInterfaces()).find(([name]) => /wi-?fi|wlan/i.test(name))
const ip = wifi?.[1]?.find(address => address.family === 'IPv4')?.address
const input = process.argv[2] || (ip && 'http://' + ip + ':3000')
if (!input) throw new Error('Berikan alamat PC, misalnya npm run apk:local -- http://192.168.1.6:3000')
const url = new URL(input)
const local = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)
if (url.protocol !== 'http:' || !isIPv4(url.hostname) || !local || url.origin !== input.replace(/\/$/, '')) {
  throw new Error('Gunakan alamat HTTP IPv4 LAN PC beserta port backend.')
}

const env = { ...process.env, VITE_ANDROID_API_ORIGIN: url.origin }
if (process.platform === 'win32' && !env.ANDROID_HOME && !env.ANDROID_SDK_ROOT) {
  env.ANDROID_HOME = join(env.LOCALAPPDATA, 'Android', 'Sdk')
}
function run(command, args, cwd = frontend) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

console.log('Backend APK lokal: ' + url.origin)
run(process.execPath, ['node_modules/vite/bin/vite.js', 'build'])
run(process.execPath, ['node_modules/@capacitor/cli/bin/capacitor', 'sync', 'android'])
const config = join(android, 'app/src/debug/res/xml/local_server.xml')
mkdirSync(dirname(config), { recursive: true })
writeFileSync(config, '<network-security-config><base-config cleartextTrafficPermitted="false"/>' +
  '<domain-config cleartextTrafficPermitted="true"><domain>' + url.hostname +
  '</domain></domain-config></network-security-config>\n')
if (process.platform === 'win32') run('cmd.exe', ['/d', '/c', 'gradlew.bat assembleDebug --console=plain'], android)
else run('./gradlew', ['assembleDebug', '--console=plain'], android)
const apk = resolve(frontend, '../dist/Kasir-Indo-Telur-lokal.apk')
mkdirSync(dirname(apk), { recursive: true })
copyFileSync(join(android, 'app/build/outputs/apk/debug/app-debug.apk'), apk)
console.log('APK siap: ' + apk)
