-- Group carts have their own identity. Personal carts remain unique per customer.
CREATE TABLE IF NOT EXISTS order_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id),
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ,
  order_id UUID UNIQUE REFERENCES orders(id),
  invite_hash TEXT UNIQUE,
  invite_expires TIMESTAMPTZ,
  CHECK ((invite_hash IS NULL) = (invite_expires IS NULL)),
  CHECK (order_id IS NULL OR closed_at IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id UUID NOT NULL REFERENCES order_groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(group_id,user_id)
);
CREATE TABLE IF NOT EXISTS group_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL,
  user_id UUID NOT NULL,
  menu_item_id TEXT NOT NULL REFERENCES menu_items(id),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  FOREIGN KEY(group_id,user_id) REFERENCES group_members(group_id,user_id) ON DELETE CASCADE,
  UNIQUE(group_id,user_id,menu_item_id)
);
ALTER TABLE order_confirmations ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES order_groups(id);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='order_confirmations'::regclass AND conname='chk_confirmation_basket') THEN
    ALTER TABLE order_confirmations ADD CONSTRAINT chk_confirmation_basket
      CHECK (num_nonnulls(cart_id,group_id) = 1);
    ALTER TABLE order_confirmations ALTER COLUMN cart_id DROP NOT NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_groups_member ON group_members(user_id,group_id);
CREATE INDEX IF NOT EXISTS idx_group_quotes ON order_confirmations(group_id,status);
CREATE INDEX IF NOT EXISTS idx_group_owner ON order_groups(owner_id);

CREATE OR REPLACE FUNCTION bump_group_version() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  gid uuid := coalesce(NEW.group_id,OLD.group_id);
BEGIN
  UPDATE order_groups SET version=version+1 WHERE id=gid;
  UPDATE order_confirmations SET status='INVALIDATED',invalidated_reason='CART_MODIFIED'
    WHERE group_id=gid AND status='PENDING';
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_group_items_changed ON group_items;
CREATE TRIGGER trg_group_items_changed AFTER INSERT OR UPDATE OR DELETE ON group_items
FOR EACH ROW EXECUTE FUNCTION bump_group_version();
DROP TRIGGER IF EXISTS trg_members_changed ON group_members;
CREATE TRIGGER trg_members_changed AFTER INSERT OR DELETE ON group_members
FOR EACH ROW EXECUTE FUNCTION bump_group_version();

ALTER TABLE order_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON order_groups,group_members,group_items FROM PUBLIC;
DO $$
DECLARE
  target text;
BEGIN
  FOR target IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON order_groups,group_members,group_items FROM %I',target);
  END LOOP;
END $$;
