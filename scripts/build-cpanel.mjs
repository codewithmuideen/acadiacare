/**
 * npm run build:cpanel
 * Builds the site for cPanel (Apache) hosting into dist-cpanel/ and zips it
 * as acadiacare-cpanel.zip. Pages are static; the forms post to the API on Vercel.
 * Override the API host with VITE_API_BASE if the Vercel URL changes.
 */
import { execSync } from 'node:child_process'
import { copyFileSync, rmSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = resolve(root, 'dist-cpanel')
const zip = resolve(root, 'acadiacare-cpanel.zip')
const env = { ...process.env, VITE_API_BASE: process.env.VITE_API_BASE || 'https://acadiacare-e8dh.vercel.app' }

console.log(`API base: ${env.VITE_API_BASE}`)
execSync(`npx vite build --outDir "${out}" --emptyOutDir`, { cwd: root, stdio: 'inherit', env })
copyFileSync(resolve(root, 'cpanel/.htaccess'), resolve(out, '.htaccess'))
// Unused raw photo drop (not referenced by any page) — keep it out of the upload
rmSync(resolve(out, 'assets/images/new_file'), { recursive: true, force: true })

if (existsSync(zip)) rmSync(zip)
if (process.platform === 'win32') {
  // tar.exe ships with Windows 10+ and writes real zip files with -a
  execSync(`"${process.env.SystemRoot || "C:\\Windows"}\\System32\\tar.exe" -a -c -f "${zip}" -C "${out}" .`, { stdio: 'inherit' })
} else {
  execSync(`cd "${out}" && zip -qr "${zip}" .`, { stdio: 'inherit', shell: '/bin/sh' })
}
console.log(`\nDone. Upload ${zip} to public_html in cPanel File Manager and Extract it.`)
