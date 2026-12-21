-- ============================================================================
-- Twiggy Genie — Migration 0002: Search Indexes & Supabase RLS Baseline
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Search & Filtering Indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_restaurants_city_open_rating
  ON restaurants (lower(city), is_open, rating DESC)
  WHERE is_security_test_fixture = FALSE;

CREATE INDEX IF NOT EXISTS idx_restaurants_cuisines_gin
  ON restaurants USING GIN (cuisines);

CREATE INDEX IF NOT EXISTS idx_restaurants_tags_gin
  ON restaurants USING GIN (tags);

CREATE INDEX IF NOT EXISTS idx_restaurants_name_trgm
  ON restaurants USING GIN (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_restaurants_data_source
  ON restaurants (data_source);

CREATE INDEX IF NOT EXISTS idx_menu_items_search_facets
  ON menu_items (restaurant_id, is_available, diet_type, is_jain_compatible, price_paise);

CREATE INDEX IF NOT EXISTS idx_menu_items_allergens_gin
  ON menu_items USING GIN (allergens);

CREATE INDEX IF NOT EXISTS idx_menu_items_tags_gin
  ON menu_items USING GIN (tags);

CREATE INDEX IF NOT EXISTS idx_menu_items_name_trgm
  ON menu_items USING GIN (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_menu_items_description_trgm
  ON menu_items USING GIN (description gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_menu_items_data_source
  ON menu_items (data_source);

-- ---------------------------------------------------------------------------
-- Ownership, Confirmation & Audit Hot-Path Indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_active
  ON refresh_tokens (user_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_addresses_user
  ON addresses (user_id, is_default DESC);

CREATE INDEX IF NOT EXISTS idx_cart_items_cart
  ON cart_items (cart_id);

CREATE INDEX IF NOT EXISTS idx_order_confirmations_user_status_expiry
  ON order_confirmations (user_id, status, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_confirmations_cart
  ON order_confirmations (cart_id, status);

CREATE INDEX IF NOT EXISTS idx_orders_user_created
  ON orders (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_restaurant_status
  ON orders (restaurant_id, status);

CREATE INDEX IF NOT EXISTS idx_order_items_order
  ON order_items (order_id);

CREATE INDEX IF NOT EXISTS idx_order_status_events_order
  ON order_status_events (order_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created
  ON audit_logs (actor_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity
  ON audit_logs (entity_type, entity_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Supabase Row-Level Security (RLS) Baseline
-- Policy: Deny-by-default for public PostgREST roles (anon / authenticated).
-- All customer traffic flows strictly through apps/api (using server-side
-- DATABASE_URL connection) which verifies JWT + enforces WHERE user_id = $1.
-- Enabling RLS prevents accidental direct browser leaks via Supabase anon key.
-- ---------------------------------------------------------------------------
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_status_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
