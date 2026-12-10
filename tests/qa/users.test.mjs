// Account safeguards: nobody can lock the system out by switching off their own
// or the last admin account; a disabled account says so at login.
import fs from 'node:fs'
import { sql, session, call, check, done, BASE } from './_lib.mjs'

const admin = await session('admin')
const me = admin.user.id
const row = async id => (await sql`select role, is_active from users where id = ${id}`)[0]

// ---- your own account
const selfOff = await call(admin, 'PUT', `/api/users/${me}`, { isActive: false })
check("deactivating your own account is refused, with a reason", selfOff.status === 409 && /your own account/.test(selfOff.body.error || ''), `${selfOff.status} ${selfOff.body.error}`)
check('...and the account stays active', (await row(me)).is_active === true)
const selfDemote = await call(admin, 'PUT', `/api/users/${me}`, { role: 'operator' })
check('removing your own admin rights is refused', selfDemote.status === 409 && (await row(me)).role === 'admin')
const selfDelete = await call(admin, 'DELETE', `/api/users/${me}`)
check('deleting your own account is refused', selfDelete.status === 400 && !!(await row(me)))
const selfName = await call(admin, 'PUT', `/api/users/${me}`, { name: admin.user.name })
check('...but editing your own name still works', selfName.status === 200)

// ---- another admin can still be managed (the requester remains an active admin)
const stamp = Date.now()
const other = await call(admin, 'POST', '/api/users', { name: 'QA Admin Two', username: `qa-admin2-${stamp}`, password: 'secondadmin1', role: 'admin' })
const otherId = other.body.id
const off = await call(admin, 'PUT', `/api/users/${otherId}`, { isActive: false })
check('deactivating ANOTHER admin is allowed while you remain an active admin', off.status === 200 && (await row(otherId)).is_active === false)

// ---- disabled account at login: clear message, not counted as a failure
const manifest = JSON.parse(fs.readFileSync('.next/server/app/login/page/server-reference-manifest.json', 'utf8'))
const ACTION = Object.keys(manifest.node || {}).find(id => id.startsWith('40'))
async function login(username, password, ip) {
  const fd = new FormData()
  fd.append('_1_username', username); fd.append('_1_password', password); fd.append('0', '["$K1"]')
  const res = await fetch(`${BASE}/login`, { method: 'POST', headers: { 'Next-Action': ACTION, 'X-Real-IP': ip, Accept: 'text/x-component' }, body: fd })
  const text = await res.text()
  return { ok: /"success":true/.test(text), error: text.match(/"error":"([^"]*)"/)?.[1] ?? null }
}
const ip = `10.98.${Math.floor(Math.random() * 250)}.7`
const u = `qa-admin2-${stamp}`
const disabled = await login(u, 'secondadmin1', ip)
check('right password on a disabled account -> "This account is disabled"', !disabled.ok && /account is disabled/.test(disabled.error || ''), disabled.error)
const wrong = await login(u, 'not-the-password', ip)
check('wrong password on it still says only "Invalid credentials"', wrong.error === 'Invalid credentials', wrong.error)
for (let i = 0; i < 6; i++) await login(u, 'secondadmin1', ip)
const after = await login(u, 'secondadmin1', ip)
check('retrying a disabled account with the right password does not trigger the lockout', /account is disabled/.test(after.error || ''), after.error)

const on = await call(admin, 'PUT', `/api/users/${otherId}`, { isActive: true })
const back = await login(u, 'secondadmin1', `10.97.${Math.floor(Math.random() * 250)}.8`)
check('reactivated -> can log in again', on.status === 200 && back.ok, JSON.stringify(back))

await call(admin, 'DELETE', `/api/users/${otherId}`)
await done()
