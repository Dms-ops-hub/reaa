CREATE TABLE IF NOT EXISTS public.user_query_limits (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  query_count INT NOT NULL DEFAULT 0,
  last_query_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_query_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own query limits" ON public.user_query_limits;
CREATE POLICY "Users can view own query limits"
  ON public.user_query_limits
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.check_and_increment_user_quota(
  p_user_id UUID,
  p_max_queries INT DEFAULT 5,
  p_window_hours INT DEFAULT 24
)
RETURNS TABLE (
  allowed BOOLEAN,
  query_count INT,
  remaining INT,
  reset_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_count INTEGER;
  v_last_at TIMESTAMPTZ;
  v_window INTERVAL := make_interval(hours => p_window_hours);
BEGIN
  INSERT INTO public.user_query_limits (user_id, query_count, last_query_at, updated_at)
  VALUES (p_user_id, 0, v_now - v_window - INTERVAL '1 second', v_now)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT u.query_count, u.last_query_at
  INTO v_count, v_last_at
  FROM public.user_query_limits u
  WHERE u.user_id = p_user_id
  FOR UPDATE;

  IF v_now >= v_last_at + v_window THEN
    UPDATE public.user_query_limits u
    SET query_count = 1,
        last_query_at = v_now,
        updated_at = v_now
    WHERE u.user_id = p_user_id;

    RETURN QUERY SELECT TRUE, 1, GREATEST(p_max_queries - 1, 0), v_now + v_window;
    RETURN;
  END IF;

  IF v_count < p_max_queries THEN
    v_count := v_count + 1;
    UPDATE public.user_query_limits u
    SET query_count = v_count,
        last_query_at = v_now,
        updated_at = v_now
    WHERE u.user_id = p_user_id;

    RETURN QUERY SELECT TRUE, v_count, GREATEST(p_max_queries - v_count, 0), v_now + v_window;
    RETURN;
  END IF;

  RETURN QUERY SELECT FALSE, v_count, 0, v_last_at + v_window;
END;
$$;
