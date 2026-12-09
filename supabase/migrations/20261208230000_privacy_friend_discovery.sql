-- Privacy-first friend discovery:
-- 1. Match device phone numbers against profiles.phone_number (normalized last 10 digits)
-- 2. Exact username lookup (prevents browsing/enumerating the entire user database)

CREATE OR REPLACE FUNCTION public.match_contacts_by_phone(phone_numbers TEXT[])
RETURNS TABLE (
  user_id UUID,
  display_name TEXT,
  username TEXT,
  avatar_url TEXT,
  user_type TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH normalized_input AS (
    SELECT DISTINCT right(regexp_replace(COALESCE(p, ''), '[^0-9]+', '', 'g'), 10) AS tail10
    FROM unnest(phone_numbers) AS p
    WHERE length(regexp_replace(COALESCE(p, ''), '[^0-9]+', '', 'g')) >= 7
  )
  SELECT
    pr.user_id,
    pr.display_name,
    pr.username,
    pr.avatar_url,
    pr.user_type
  FROM public.profiles pr
  INNER JOIN normalized_input ni
    ON right(regexp_replace(COALESCE(pr.phone_number, ''), '[^0-9]+', '', 'g'), 10) = ni.tail10
  WHERE auth.uid() IS NOT NULL
    AND pr.user_id <> auth.uid()
    AND length(regexp_replace(COALESCE(pr.phone_number, ''), '[^0-9]+', '', 'g')) >= 7
  ORDER BY pr.display_name
  LIMIT 50;
$$;

CREATE OR REPLACE FUNCTION public.find_user_by_exact_username(exact_username TEXT)
RETURNS TABLE (
  user_id UUID,
  display_name TEXT,
  username TEXT,
  avatar_url TEXT,
  user_type TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    pr.user_id,
    pr.display_name,
    pr.username,
    pr.avatar_url,
    pr.user_type
  FROM public.profiles pr
  WHERE auth.uid() IS NOT NULL
    AND pr.user_id <> auth.uid()
    AND NULLIF(ltrim(trim(exact_username), '@'), '') IS NOT NULL
    AND lower(COALESCE(pr.username, '')) = lower(ltrim(trim(exact_username), '@'))
  LIMIT 5;
$$;

GRANT EXECUTE ON FUNCTION public.match_contacts_by_phone(TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.find_user_by_exact_username(TEXT) TO authenticated;
