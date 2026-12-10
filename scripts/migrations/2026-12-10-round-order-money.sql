-- Round order money already stored with floating-point noise (e.g. subtotal
-- 15129.999999999998) to the paisa. New saves are rounded by the API
-- (src/app/api/orders/_money.ts); this cleans up rows saved before that.
-- Idempotent: only touches values that are not already at 2 decimals.

BEGIN;
UPDATE orders
SET subtotal    = round(subtotal, 2),
    gst_amount  = round(gst_amount, 2),
    grand_total = round(grand_total, 2)
WHERE subtotal <> round(subtotal, 2)
   OR gst_amount <> round(gst_amount, 2)
   OR grand_total <> round(grand_total, 2);

UPDATE order_items
SET unit_cost = round(unit_cost, 2)
WHERE unit_cost <> round(unit_cost, 2);
COMMIT;
