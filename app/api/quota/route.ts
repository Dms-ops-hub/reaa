import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { getUserQueryQuota } from '@/lib/quota-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Please sign in to check your query quota.', code: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }

    const quota = await getUserQueryQuota(user.id);
    return NextResponse.json(quota);
  } catch (error) {
    console.error('Failed to retrieve user query quota:', error);
    return NextResponse.json(
      { error: 'Internal server error retrieving query quota.', code: 'INTERNAL_ERROR' },
      { status: 500 }
    );
  }
}
