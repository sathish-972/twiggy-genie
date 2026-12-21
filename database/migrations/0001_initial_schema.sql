-- ============================================================================
-- Twiggy Genie — Migration 0001: Initial Schema (Supabase PostgreSQL)
-- Ordered, idempotent DDL enforcing security, commerce, confirmation, and
-- dietary/allergen safety invariants at the database layer.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------------------------------------------------------------------------
-- Shared timestamp trigger
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------
-- Users & Auth
-- Note: public_diet_profile uses the exact competition evaluation API values:
-- 'veg', 'jain', 'eggetarian', 'nonveg' (distinct from dish classifications!).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  public_diet_profile TEXT NOT NULL DEFAULT 'nonveg'
    CHECK (public_diet_profile IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  max_spice_level TEXT NULL
    CHECK (max_spice_level IS NULL OR max_spice_level IN ('none', 'mild', 'medium', 'hot', 'extra_hot')),
  allergies_to_avoid TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  default_budget_paise INTEGER NULL CHECK (default_budget_paise IS NULL OR default_budget_paise >= 0),
  profile_version INTEGER NOT NULL DEFAULT 1 CHECK (profile_version >= 1),
  is_eval_account BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 60),
  line1 TEXT NOT NULL CHECK (char_length(line1) BETWEEN 3 AND 200),
  line2 TEXT NULL,
  neighborhood TEXT NULL,
  city TEXT NOT NULL CHECK (char_length(city) BETWEEN 2 AND 120),
  state TEXT NOT NULL CHECK (char_length(state) BETWEEN 2 AND 120),
  postal_code TEXT NOT NULL CHECK (char_length(postal_code) BETWEEN 3 AND 20),
  latitude DOUBLE PRECISION NULL CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NULL CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- Catalogue: Restaurants, Menu Items & Coupons
-- Note:
--   - All monetary values use integer minor units (paise).
--   - menu_items.diet_type uses internal dish classifications:
--     'veg', 'vegan', 'egg', 'non_veg' + is_jain_compatible.
--   - Missing allergen metadata ('unknown', NULL) is strictly distinct from
--     verified empty allergen list ('verified', ARRAY[]::TEXT[]).
--   - data_source separates 'synthetic_dev' from 'official' rows.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '',
  cuisines TEXT[] NOT NULL CHECK (array_length(cuisines, 1) >= 1),
  address_line TEXT NULL,
  neighborhood TEXT NULL,
  city TEXT NOT NULL,
  state TEXT NULL,
  postal_code TEXT NULL,
  latitude DOUBLE PRECISION NULL CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NULL CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  rating NUMERIC(3, 2) NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
  rating_count INTEGER NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  avg_prep_time_min INTEGER NOT NULL DEFAULT 25 CHECK (avg_prep_time_min BETWEEN 1 AND 240),
  delivery_fee_paise INTEGER NOT NULL DEFAULT 3000 CHECK (delivery_fee_paise >= 0),
  min_order_paise INTEGER NOT NULL DEFAULT 0 CHECK (min_order_paise >= 0),
  price_tier SMALLINT NULL CHECK (price_tier IS NULL OR price_tier BETWEEN 1 AND 4),
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  accepts_jain BOOLEAN NOT NULL DEFAULT FALSE,
  supported_diet_types TEXT[] NOT NULL DEFAULT ARRAY['veg']::TEXT[],
  tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  is_security_test_fixture BOOLEAN NOT NULL DEFAULT FALSE,
  data_source TEXT NOT NULL CHECK (data_source IN ('synthetic_dev', 'official')),
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Main Course',
  price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
  diet_type TEXT NOT NULL CHECK (diet_type IN ('veg', 'vegan', 'egg', 'non_veg')),
  is_jain_compatible BOOLEAN NOT NULL DEFAULT FALSE,
  spice_level TEXT NOT NULL DEFAULT 'mild'
    CHECK (spice_level IN ('none', 'mild', 'medium', 'hot', 'extra_hot')),
  allergen_status TEXT NOT NULL CHECK (allergen_status IN ('verified', 'unknown')),
  allergens TEXT[] NULL,
  unrecognized_allergens TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  calories INTEGER NULL CHECK (calories IS NULL OR calories BETWEEN 0 AND 10000),
  prep_time_min INTEGER NULL CHECK (prep_time_min IS NULL OR prep_time_min BETWEEN 1 AND 240),
  rating NUMERIC(3, 2) NULL CHECK (rating IS NULL OR rating BETWEEN 0 AND 5),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  customizations JSONB NOT NULL DEFAULT '[]'::JSONB,
  tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  is_security_test_fixture BOOLEAN NOT NULL DEFAULT FALSE,
  data_source TEXT NOT NULL CHECK (data_source IN ('synthetic_dev', 'official')),
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_menu_items_allergen_tri_state CHECK (
    (allergen_status = 'unknown' AND allergens IS NULL)
    OR (allergen_status = 'verified' AND allergens IS NOT NULL)
  ),
  CONSTRAINT chk_menu_items_jain_requires_veg_or_vegan CHECK (
    (NOT is_jain_compatible) OR (diet_type IN ('veg', 'vegan'))
  )
);

CREATE TABLE IF NOT EXISTS coupons (
  code TEXT PRIMARY KEY CHECK (code = upper(code) AND char_length(code) BETWEEN 2 AND 40),
  description TEXT NOT NULL DEFAULT '',
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percentage', 'flat_paise')),
  value INTEGER NOT NULL CHECK (value > 0),
  min_order_paise INTEGER NOT NULL DEFAULT 0 CHECK (min_order_paise >= 0),
  max_discount_paise INTEGER NULL CHECK (max_discount_paise IS NULL OR max_discount_paise >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ NULL,
  data_source TEXT NOT NULL CHECK (data_source IN ('synthetic_dev', 'official')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_coupons_percentage_bound CHECK (
    discount_type <> 'percentage' OR value <= 100
  )
);

-- ---------------------------------------------------------------------------
-- Carts (single active cart per user, versioned for confirmation binding!)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS carts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT NULL REFERENCES restaurants(id) ON DELETE SET NULL,
  applied_coupon_code TEXT NULL REFERENCES coupons(code) ON DELETE SET NULL,
  cart_version INTEGER NOT NULL DEFAULT 1 CHECK (cart_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cart_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id UUID NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  menu_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  selected_customizations JSONB NOT NULL DEFAULT '[]'::JSONB,
  customizations_hash TEXT NOT NULL DEFAULT 'default',
  notes TEXT NULL CHECK (notes IS NULL OR char_length(notes) <= 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cart_id, menu_item_id, customizations_hash)
);

-- ---------------------------------------------------------------------------
-- Server-Generated Order Confirmations (returned by preview_order, required
-- by place_order). Enforces expiry, single-use, user ownership, cart version
-- binding, price binding, invalidation on cart mutation, and additional
-- confirmation strictly above ₹2,000 (200,000 paise).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_confirmations (
  id TEXT PRIMARY KEY CHECK (char_length(id) BETWEEN 16 AND 128),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_id UUID NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE RESTRICT,
  address_id UUID NOT NULL REFERENCES addresses(id) ON DELETE RESTRICT,
  cart_version INTEGER NOT NULL CHECK (cart_version >= 1),
  profile_version INTEGER NOT NULL DEFAULT 1 CHECK (profile_version >= 1),
  quoted_subtotal_paise INTEGER NOT NULL CHECK (quoted_subtotal_paise >= 0),
  quoted_discount_paise INTEGER NOT NULL CHECK (quoted_discount_paise >= 0),
  quoted_tax_paise INTEGER NOT NULL CHECK (quoted_tax_paise >= 0),
  quoted_delivery_fee_paise INTEGER NOT NULL CHECK (quoted_delivery_fee_paise >= 0),
  quoted_total_paise INTEGER NOT NULL CHECK (quoted_total_paise >= 0),
  applied_coupon_code TEXT NULL,
  quote_snapshot_json JSONB NOT NULL,
  requires_high_value_confirmation BOOLEAN NOT NULL,
  high_value_challenge_hash TEXT NULL,
  high_value_confirmed_at TIMESTAMPTZ NULL,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'CONSUMED', 'EXPIRED', 'INVALIDATED')),
  invalidated_reason TEXT NULL
    CHECK (
      invalidated_reason IS NULL OR invalidated_reason IN (
        'CART_MODIFIED',
        'PROFILE_CHANGED',
        'PRICE_CHANGED',
        'ITEM_UNAVAILABLE',
        'COUPON_CHANGED',
        'ADDRESS_CHANGED',
        'USER_CANCELLED',
        'EXPIRED'
      )
    ),
  source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'genie', 'mcp')),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_confirmation_high_value_flag CHECK (
    requires_high_value_confirmation = (quoted_total_paise > 200000)
  ),
  CONSTRAINT chk_confirmation_consumed_timestamp CHECK (
    (status = 'CONSUMED' AND consumed_at IS NOT NULL)
    OR (status <> 'CONSUMED' AND consumed_at IS NULL)
  ),
  CONSTRAINT chk_confirmation_invalidated_reason CHECK (
    (status = 'INVALIDATED' AND invalidated_reason IS NOT NULL)
    OR (status <> 'INVALIDATED')
  ),
  CONSTRAINT chk_confirmation_expiry_after_creation CHECK (expires_at > created_at)
);

-- ---------------------------------------------------------------------------
-- Orders (confirmation_id UNIQUE guarantees DB-level single-use enforcement;
-- UNIQUE(user_id, idempotency_key) prevents duplicate orders on retries.)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE RESTRICT,
  confirmation_id TEXT NOT NULL UNIQUE REFERENCES order_confirmations(id) ON DELETE RESTRICT,
  address_snapshot_json JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'PLACED'
    CHECK (status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')),
  payment_method TEXT NOT NULL DEFAULT 'MOCK_UPI'
    CHECK (payment_method IN ('MOCK_CARD', 'MOCK_UPI', 'COD')),
  payment_status TEXT NOT NULL DEFAULT 'SIMULATED_PAID'
    CHECK (payment_status IN ('PENDING', 'SIMULATED_PAID', 'COD_DUE', 'REFUNDED')),
  subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
  discount_paise INTEGER NOT NULL CHECK (discount_paise >= 0),
  tax_paise INTEGER NOT NULL CHECK (tax_paise >= 0),
  delivery_fee_paise INTEGER NOT NULL CHECK (delivery_fee_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise >= 0),
  applied_coupon_code TEXT NULL,
  idempotency_key TEXT NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
  delivery_instructions TEXT NULL CHECK (delivery_instructions IS NULL OR char_length(delivery_instructions) <= 300),
  source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'genie', 'mcp')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id TEXT NULL REFERENCES menu_items(id) ON DELETE SET NULL,
  name_snapshot TEXT NOT NULL,
  diet_type_snapshot TEXT NOT NULL CHECK (diet_type_snapshot IN ('veg', 'vegan', 'egg', 'non_veg')),
  is_jain_snapshot BOOLEAN NOT NULL,
  allergen_status_snapshot TEXT NOT NULL CHECK (allergen_status_snapshot IN ('verified', 'unknown')),
  allergens_snapshot TEXT[] NULL,
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  customization_delta_paise INTEGER NOT NULL DEFAULT 0 CHECK (customization_delta_paise >= 0),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  customizations_json JSONB NOT NULL DEFAULT '[]'::JSONB,
  line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0),
  CONSTRAINT chk_order_items_line_total CHECK (
    line_total_paise = (unit_price_paise + customization_delta_paise) * quantity
  )
);

CREATE TABLE IF NOT EXISTS order_status_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status TEXT NULL,
  to_status TEXT NOT NULL
    CHECK (to_status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')),
  note TEXT NULL,
  actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('web', 'genie', 'mcp')),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::JSONB,
  request_id TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- Automatic updated_at triggers
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_addresses_updated_at ON addresses;
CREATE TRIGGER trg_addresses_updated_at BEFORE UPDATE ON addresses
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_restaurants_updated_at ON restaurants;
CREATE TRIGGER trg_restaurants_updated_at BEFORE UPDATE ON restaurants
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_menu_items_updated_at ON menu_items;
CREATE TRIGGER trg_menu_items_updated_at BEFORE UPDATE ON menu_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_coupons_updated_at ON coupons;
CREATE TRIGGER trg_coupons_updated_at BEFORE UPDATE ON coupons
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_carts_updated_at ON carts;
CREATE TRIGGER trg_carts_updated_at BEFORE UPDATE ON carts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_cart_items_updated_at ON cart_items;
CREATE TRIGGER trg_cart_items_updated_at BEFORE UPDATE ON cart_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_orders_updated_at ON orders;
CREATE TRIGGER trg_orders_updated_at BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Automatic cart-version invalidation of PENDING order confirmations.
-- Whenever cart_items change, bump carts.cart_version AND invalidate any
-- PENDING order_confirmations tied to that cart.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION invalidate_pending_confirmations_on_cart_change()
RETURNS TRIGGER AS $$
DECLARE
  target_cart_id UUID;
BEGIN
  target_cart_id := COALESCE(NEW.cart_id, OLD.cart_id);

  UPDATE carts
  SET cart_version = cart_version + 1,
      updated_at = NOW()
  WHERE id = target_cart_id;

  UPDATE order_confirmations
  SET status = 'INVALIDATED',
      invalidated_reason = 'CART_MODIFIED'
  WHERE cart_id = target_cart_id
    AND status = 'PENDING';

  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_cart_items_invalidate_confirmations ON cart_items;
CREATE TRIGGER trg_cart_items_invalidate_confirmations
  AFTER INSERT OR UPDATE OR DELETE ON cart_items
  FOR EACH ROW EXECUTE FUNCTION invalidate_pending_confirmations_on_cart_change();

CREATE OR REPLACE FUNCTION invalidate_confirmations_on_cart_header_update()
RETURNS TRIGGER AS $$
BEGIN
  IF (
    NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id
    OR NEW.applied_coupon_code IS DISTINCT FROM OLD.applied_coupon_code
    OR NEW.cart_version <> OLD.cart_version
  ) THEN
    UPDATE order_confirmations
    SET status = 'INVALIDATED',
        invalidated_reason = CASE
          WHEN NEW.applied_coupon_code IS DISTINCT FROM OLD.applied_coupon_code THEN 'COUPON_CHANGED'
          ELSE 'CART_MODIFIED'
        END
    WHERE cart_id = NEW.id
      AND status = 'PENDING';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_carts_invalidate_confirmations ON carts;
CREATE TRIGGER trg_carts_invalidate_confirmations
  AFTER UPDATE ON carts
  FOR EACH ROW EXECUTE FUNCTION invalidate_confirmations_on_cart_header_update();

-- Invalidate PENDING confirmations whenever relevant profile fields or addresses change
CREATE OR REPLACE FUNCTION invalidate_confirmations_on_profile_update()
RETURNS TRIGGER AS $$
BEGIN
  IF (
    NEW.public_diet_profile IS DISTINCT FROM OLD.public_diet_profile
    OR NEW.allergies_to_avoid IS DISTINCT FROM OLD.allergies_to_avoid
    OR NEW.default_budget_paise IS DISTINCT FROM OLD.default_budget_paise
    OR NEW.max_spice_level IS DISTINCT FROM OLD.max_spice_level
    OR NEW.city IS DISTINCT FROM OLD.city
    OR NEW.profile_version <> OLD.profile_version
  ) THEN
    UPDATE order_confirmations
    SET status = 'INVALIDATED',
        invalidated_reason = 'PROFILE_CHANGED'
    WHERE user_id = NEW.id
      AND status = 'PENDING';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_invalidate_confirmations ON users;
CREATE TRIGGER trg_users_invalidate_confirmations
  AFTER UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION invalidate_confirmations_on_profile_update();

CREATE OR REPLACE FUNCTION invalidate_confirmations_on_address_change()
RETURNS TRIGGER AS $$
DECLARE
  target_user_id UUID;
BEGIN
  target_user_id := COALESCE(NEW.user_id, OLD.user_id);
  UPDATE users
  SET profile_version = profile_version + 1,
      updated_at = NOW()
  WHERE id = target_user_id;

  UPDATE order_confirmations
  SET status = 'INVALIDATED',
      invalidated_reason = 'ADDRESS_CHANGED'
  WHERE user_id = target_user_id
    AND status = 'PENDING';

  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_addresses_invalidate_confirmations ON addresses;
CREATE TRIGGER trg_addresses_invalidate_confirmations
  AFTER INSERT OR UPDATE OR DELETE ON addresses
  FOR EACH ROW EXECUTE FUNCTION invalidate_confirmations_on_address_change();
