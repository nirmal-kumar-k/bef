// Money on orders: rounded to the paisa when saved, sent to screens as numbers.
//
// The order form computes totals in floating point (50 x 302.6 =
// 15129.999999999998) and they were saved unrounded. Postgres numeric columns
// also come back as strings, so the screens' `.toLocaleString(..., 2 decimals)`
// formatting silently did nothing and showed the raw value.

const ORDER_MONEY = ['subtotal', 'gstAmount', 'grandTotal'] as const
const ORDER_NUMBERS = [...ORDER_MONEY, 'gstPercent'] as const
const LINE_NUMBERS = ['weight', 'ratePerKg', 'unitCost'] as const

export function round2(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : null
}

// Before saving: order totals and each line's unit cost to the paisa.
export function roundOrderMoney<T extends Record<string, unknown>>(order: T): T {
  const out: Record<string, unknown> = { ...order }
  for (const k of ORDER_MONEY) if (k in out && out[k] !== undefined) out[k] = round2(out[k])
  return out as T
}
export function roundLineMoney<T extends Record<string, unknown>>(line: T): T {
  return line.unitCost === undefined ? line : { ...line, unitCost: round2(line.unitCost) }
}

const num = (v: unknown) => (v === null || v === undefined || v === '' ? v : Number(v))

// Before sending: numeric columns as numbers, so screens can format them.
export function toClientOrder<T extends Record<string, unknown> | null | undefined>(order: T): T {
  if (!order) return order
  const out: Record<string, unknown> = { ...order }
  for (const k of ORDER_NUMBERS) if (k in out) out[k] = num(out[k])
  if (Array.isArray(out.cart)) {
    out.cart = (out.cart as Record<string, unknown>[]).map(line => {
      const l = { ...line }
      for (const k of LINE_NUMBERS) if (k in l) l[k] = num(l[k])
      return l
    })
  }
  return out as T
}
