import { getSupabaseClient } from './supabase-service';

export const MAX_DAILY_QUERIES = 5;
export const QUOTA_RESET_HOURS = 24;

export interface QuotaStatus {
  allowed: boolean;
  used: number;
  remaining: number;
  limit: number;
  resetAt: string | null;
}

export async function consumeUserQueryQuota(userId: string): Promise<QuotaStatus> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      allowed: false,
      used: MAX_DAILY_QUERIES,
      remaining: 0,
      limit: MAX_DAILY_QUERIES,
      resetAt: null,
    };
  }

  const { data, error } = await supabase.rpc('check_and_increment_user_quota', {
    p_user_id: userId,
    p_max_queries: MAX_DAILY_QUERIES,
    p_window_hours: QUOTA_RESET_HOURS,
  });

  if (error || !data) {
    console.error('Failed to consume user query quota:', error);
    return {
      allowed: false,
      used: MAX_DAILY_QUERIES,
      remaining: 0,
      limit: MAX_DAILY_QUERIES,
      resetAt: null,
    };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return {
      allowed: false,
      used: MAX_DAILY_QUERIES,
      remaining: 0,
      limit: MAX_DAILY_QUERIES,
      resetAt: null,
    };
  }

  return {
    allowed: Boolean(row.allowed),
    used: Number(row.query_count),
    remaining: Number(row.remaining),
    limit: MAX_DAILY_QUERIES,
    resetAt: row.reset_at ? new Date(row.reset_at).toISOString() : null,
  };
}

export async function getUserQueryQuota(userId: string): Promise<QuotaStatus> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      allowed: false,
      used: MAX_DAILY_QUERIES,
      remaining: 0,
      limit: MAX_DAILY_QUERIES,
      resetAt: null,
    };
  }

  const { data: row, error } = await supabase
    .from('user_query_limits')
    .select('query_count, last_query_at')
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !row) {
    return {
      allowed: true,
      used: 0,
      remaining: MAX_DAILY_QUERIES,
      limit: MAX_DAILY_QUERIES,
      resetAt: null,
    };
  }

  const lastQueryTime = new Date(row.last_query_at).getTime();
  const resetTime = lastQueryTime + QUOTA_RESET_HOURS * 3600 * 1000;

  if (Date.now() >= resetTime) {
    return {
      allowed: true,
      used: 0,
      remaining: MAX_DAILY_QUERIES,
      limit: MAX_DAILY_QUERIES,
      resetAt: null,
    };
  }

  const remaining = Math.max(MAX_DAILY_QUERIES - row.query_count, 0);

  return {
    allowed: remaining > 0,
    used: Number(row.query_count),
    remaining,
    limit: MAX_DAILY_QUERIES,
    resetAt: new Date(resetTime).toISOString(),
  };
}
