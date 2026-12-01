-- ============================================================
-- Migration 101: Security hardening for OMOTE-AI core (100_omote_ai_core.sql)
--
-- STATUS: NOT YET APPLIED. Written 2026-12-01 during security audit.
-- NOTE (2026-12-01): live check showed the OMOTE-AI tables from migration 100 do
-- NOT exist in the Supabase project referenced by .env.local (REST returns 404),
-- and the production Vercel project has no Supabase env vars. Apply this file
-- right after 100_omote_ai_core.sql whenever the platform is actually set up.
-- Idempotent: safe to run more than once.
-- ============================================================

-- 1) Billing / ownership columns can only be changed by the service role
--    (Stripe webhook). Without this, an owner could PATCH/UPDATE
--    plan='premium' (or insert a facility with plan='premium') for free.
CREATE OR REPLACE FUNCTION public.protect_facility_billing_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF coalesce(auth.role(), '') = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.plan := 'free';
    NEW.plan_expires_at := NULL;
    NEW.stripe_customer_id := NULL;
    NEW.stripe_subscription_id := NULL;
    RETURN NEW;
  END IF;

  IF NEW.plan IS DISTINCT FROM OLD.plan
     OR NEW.plan_expires_at IS DISTINCT FROM OLD.plan_expires_at
     OR NEW.stripe_customer_id IS DISTINCT FROM OLD.stripe_customer_id
     OR NEW.stripe_subscription_id IS DISTINCT FROM OLD.stripe_subscription_id
     OR NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'billing/ownership columns are read-only' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_facility_billing ON public.facilities;
CREATE TRIGGER trg_protect_facility_billing
  BEFORE INSERT OR UPDATE ON public.facilities
  FOR EACH ROW EXECUTE FUNCTION public.protect_facility_billing_columns();

-- 2) Pin search_path on the SECURITY DEFINER helper.
CREATE OR REPLACE FUNCTION public.get_user_facility_ids()
RETURNS SETOF UUID
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT facility_id FROM public.facility_members
  WHERE user_id = auth.uid() AND is_active = true
  UNION
  SELECT id FROM public.facilities
  WHERE owner_id = auth.uid()
$$;

-- 3) Facilities a user administers (owner, or active owner/admin member).
--    Used to replace the self-referencing facility_members policy, which
--    errors with "infinite recursion detected in policy".
CREATE OR REPLACE FUNCTION public.get_user_admin_facility_ids()
RETURNS SETOF UUID
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT facility_id FROM public.facility_members
  WHERE user_id = auth.uid() AND role IN ('owner', 'admin') AND is_active = true
  UNION
  SELECT id FROM public.facilities
  WHERE owner_id = auth.uid()
$$;

REVOKE ALL ON FUNCTION public.get_user_admin_facility_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_admin_facility_ids() TO authenticated;

DROP POLICY IF EXISTS "members_write" ON public.facility_members;
CREATE POLICY "members_write" ON public.facility_members
  FOR ALL TO authenticated
  USING (facility_id IN (SELECT public.get_user_admin_facility_ids()))
  WITH CHECK (facility_id IN (SELECT public.get_user_admin_facility_ids()));

DROP POLICY IF EXISTS "facilities_update" ON public.facilities;
CREATE POLICY "facilities_update" ON public.facilities
  FOR UPDATE TO authenticated
  USING (id IN (SELECT public.get_user_admin_facility_ids()))
  WITH CHECK (id IN (SELECT public.get_user_admin_facility_ids()));

-- 4) Reference/master tables created without RLS: make them read-only for clients.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['industry_types', 'template_categories', 'review_platforms', 'industry_review_platforms'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_public_read', t);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (true)', t || '_public_read', t);
    END IF;
  END LOOP;
END $$;
