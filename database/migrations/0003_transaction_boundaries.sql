-- ============================================================================
-- Twiggy Genie — Migration 0003: Atomic Transaction Boundary Reference
-- Documents the canonical server-side locking & transactional workflow that
-- apps/api MUST execute for preview_order, place_order, and cancel_order.
-- ============================================================================

-- 1) preview_order transaction:
--    BEGIN;
--      SELECT * FROM carts WHERE user_id = $1 FOR UPDATE;
--      SELECT * FROM addresses WHERE id = $2 AND user_id = $1;
--      Re-read live menu_items, restaurant fees/min_order, and coupon validity.
--      Enforce single-restaurant, open, availability, diet and allergen checks.
--      Compute integer-paise subtotal, discount, tax, delivery_fee, total.
--      Set requires_high_value_confirmation = (total_paise > 200000).
--      Invalidate any prior PENDING confirmations for this cart.
--      INSERT INTO order_confirmations (..., status='PENDING', expires_at=NOW() + INTERVAL '5 minutes').
--    COMMIT;

-- 2) place_order transaction (atomic single-use confirmation enforcement):
--    BEGIN;
--      -- Check idempotency first (scoped to authenticated user)
--      SELECT * FROM orders WHERE user_id = $1 AND idempotency_key = $2;
--      -- If found, return the existing order (no duplicate charge/order).
--
--      -- Lock confirmation row & verify ownership
--      SELECT * FROM order_confirmations
--        WHERE id = $3 AND user_id = $1
--        FOR UPDATE;
--      -- Verify:
--      --   status = 'PENDING' AND consumed_at IS NULL
--      --   expires_at > NOW()
--      -- Lock cart row & verify cart_version binding
--      SELECT * FROM carts WHERE id = $conf_cart_id AND user_id = $1 FOR UPDATE;
--      -- Verify cart.cart_version = confirmation.cart_version
--      -- Verify the current profile_version and address ownership.
--      -- Recheck restaurant open status, availability, diet, allergens and budget.
--      -- Re-read live menu_items & recompute live_total_paise
--      -- Verify live_total_paise = confirmation.quoted_total_paise (price binding!)
--      -- Above 200000 paise, require a previously verified challenge for this user and quote.
--      -- Mark confirmation CONSUMED (single-use)
--      UPDATE order_confirmations
--        SET status = 'CONSUMED', consumed_at = NOW()
--        WHERE id = $3 AND user_id = $1 AND status = 'PENDING' AND expires_at > NOW()
--          AND (NOT requires_high_value_confirmation OR high_value_confirmed_at IS NOT NULL);
--      -- Roll back unless exactly one row was consumed.
--      -- Insert order (orders.confirmation_id UNIQUE enforces single-use even under races!)
--      INSERT INTO orders (...);
--      INSERT INTO order_items (...);   -- immutable snapshots of price + diet + allergen state
--      INSERT INTO order_status_events (order_id, from_status, to_status, note, actor_user_id)
--        VALUES ($order_id, NULL, 'PLACED', 'Order placed via confirmed preview', $1);
--      INSERT INTO audit_logs (...);
--      -- Clear cart & bump version
--      DELETE FROM cart_items WHERE cart_id = $conf_cart_id
--        AND EXISTS (SELECT 1 FROM carts WHERE id = $conf_cart_id AND user_id = $1);
--      UPDATE carts SET restaurant_id = NULL, applied_coupon_code = NULL, cart_version = cart_version + 1
--        WHERE id = $conf_cart_id AND user_id = $1;
--    COMMIT;

-- 3) cancel_order transaction:
--    BEGIN;
--      SELECT * FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE;
--      -- Verify status IN ('PLACED', 'ACCEPTED') and simulate refund if paid.
--      UPDATE orders SET status = 'CANCELLED', payment_status = $3 WHERE id = $1 AND user_id = $2;
--      INSERT INTO order_status_events (...);
--      INSERT INTO audit_logs (...);
--    COMMIT;

-- Helper view for active, unexpired, unconsumed confirmations (read-only)
CREATE OR REPLACE VIEW v_active_order_confirmations AS
SELECT
  id,
  user_id,
  cart_id,
  restaurant_id,
  address_id,
  cart_version,
  quoted_total_paise,
  requires_high_value_confirmation,
  expires_at,
  source,
  created_at
FROM order_confirmations
WHERE status = 'PENDING'
  AND consumed_at IS NULL
  AND expires_at > NOW();
