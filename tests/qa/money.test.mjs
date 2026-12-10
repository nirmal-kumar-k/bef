// Order money (rounded on save, numbers to screens) and the light pattern list.
import { sql, session, call, check, done, newId } from './_lib.mjs'

const A = await session('admin')

// ---- the cleanup migration ran on this scratch copy
const [{ n: noisy }] = await sql`select count(*)::int n from orders where subtotal <> round(subtotal,2) or gst_amount <> round(gst_amount,2) or grand_total <> round(grand_total,2)`
const [{ n: noisyLines }] = await sql`select count(*)::int n from order_items where unit_cost <> round(unit_cost,2)`
check('after the cleanup migration no stored order money has more than 2 decimals', noisy === 0 && noisyLines === 0, `${noisy} orders, ${noisyLines} lines`)

// ---- a save with floating-point noise is stored rounded
const id = await newId()
const line = { product: 'P', productName: 'P', quantity: 50, deliveryQuantity: 0, weight: 3.4, ratePerKg: 89, unitCost: 302.59999999999997 }
const create = await call(A, 'POST', '/api/orders', { id, customerOrderNo: 'MONEY-TEST', customer: 'Money', gstPercent: 18, subtotal: 15129.999999999998, gstAmount: 2723.3999999999996, grandTotal: 17853.399999999998, cart: [line] })
const [row] = await sql`select subtotal::text s, gst_amount::text g, grand_total::text t from orders where id = ${id}`
const [ln] = await sql`select unit_cost::text u from order_items where order_id = ${id}`
check('order totals are stored rounded to the paisa', create.status === 201 && Number(row.s) === 15130 && Number(row.g) === 2723.4 && Number(row.t) === 17853.4, `${row.s} / ${row.g} / ${row.t}`)
check('line unit cost is stored rounded', Number(ln.u) === 302.6, ln.u)

// ---- screens receive numbers, not numeric-column strings
const got = (await call(A, 'GET', `/api/orders/${id}`)).body
check('GET order: money fields are numbers', typeof got.subtotal === 'number' && typeof got.gstAmount === 'number' && typeof got.grandTotal === 'number' && typeof got.gstPercent === 'number', `${typeof got.subtotal}`)
check('...and cart weight / rate / unit cost are numbers', typeof got.cart[0].unitCost === 'number' && typeof got.cart[0].weight === 'number' && typeof got.cart[0].ratePerKg === 'number')
const list = (await call(A, 'GET', '/api/orders')).body
check('order list: money fields are numbers for every order', list.every(o => typeof o.subtotal === 'number' || o.subtotal === null))

// ---- edits are rounded too
const upd = await call(A, 'PUT', `/api/orders/${id}`, { subtotal: 100.005, gstAmount: 18.0009, grandTotal: 118.0059, cart: [{ ...line, unitCost: 2.0049999 }], version: got.version })
const [row2] = await sql`select subtotal::text s, grand_total::text t from orders where id = ${id}`
const [ln2] = await sql`select unit_cost::text u from order_items where order_id = ${id}`
check('an edit is rounded on save as well', upd.status === 200 && Number(row2.s) === 100.01 && Number(row2.t) === 118.01 && Number(ln2.u) === 2, `${row2.s} / ${row2.t} / ${ln2.u}`)
await call(A, 'DELETE', `/api/orders/${id}?force=true`)

// ---- light pattern list
const fullRes = await fetch(`${process.env.QA_BASE_URL || 'http://localhost:3001'}/api/patterns`, { headers: A.headers })
const fullText = await fullRes.text()
const liteRes = await fetch(`${process.env.QA_BASE_URL || 'http://localhost:3001'}/api/patterns?lite=1`, { headers: A.headers })
const liteText = await liteRes.text()
const full = JSON.parse(fullText), lite = JSON.parse(liteText)
check('?lite=1 returns the same patterns', lite.length === full.length && lite.every((p, i) => p.id === full[i].id && p.code === full[i].code))
check('?lite=1 has no photo fields (pattern or core box)', lite.every(p => !('topImages' in p) && !('bottomImages' in p) && !('patternImages' in p) && (p.sharedCoreBoxes || []).every(c => !('images' in c))))
check('...but keeps what Planning needs (mapped products, core boxes, weights)', lite.every(p => Array.isArray(p.mappedProducts) && Array.isArray(p.sharedCoreBoxes)) && lite.every((p, i) => p.totalWeight === full[i].totalWeight))
check('the full list (Patterns page) still carries the photos', full.every(p => 'topImages' in p && 'bottomImages' in p))
console.log(`      sizes: full ${(fullText.length / 1024).toFixed(1)} KB, lite ${(liteText.length / 1024).toFixed(1)} KB`)

await done()
