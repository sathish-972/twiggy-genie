-- Supabase grants browser roles privileges on new public objects by default.
-- The Express backend is the sole database client, including for catalog reads.
ALTER TABLE public.restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER VIEW public.v_active_order_confirmations SET (security_invoker = true);

DO $$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['PUBLIC','anon','authenticated'] LOOP
    IF target = 'PUBLIC' OR EXISTS (SELECT FROM pg_roles WHERE rolname = target) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE
        public.users, public.refresh_tokens, public.addresses, public.restaurants,
        public.menu_items, public.coupons, public.carts, public.cart_items,
        public.order_confirmations, public.orders, public.order_items,
        public.order_status_events, public.audit_logs, public.schema_migrations,
        public.v_active_order_confirmations FROM %s',
        CASE WHEN target = 'PUBLIC' THEN 'PUBLIC' ELSE quote_ident(target) END);
    END IF;
  END LOOP;
END $$;
