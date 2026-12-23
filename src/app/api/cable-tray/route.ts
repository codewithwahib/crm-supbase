import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';

// Login check is done by src/middleware.ts
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (error: string, status = 500) => NextResponse.json({ success: false, error }, { status });

const saveRates = (sheetRate: unknown, paintRate: unknown) =>
  supabaseAdmin.from('cable_tray_rates').upsert({
    id: 1,
    sheet_rate: String(sheetRate ?? ''),
    paint_rate: String(paintRate ?? ''),
    updated_at: new Date().toISOString(),
  });

// Saved rates + list of saved records
export async function GET() {
  const [rates, records] = await Promise.all([
    supabaseAdmin.from('cable_tray_rates').select('sheet_rate, paint_rate').eq('id', 1).maybeSingle(),
    supabaseAdmin.from('cable_tray_records').select('*').order('created_at', { ascending: false }).limit(500),
  ]);
  const error = rates.error || records.error;
  if (error) return fail(error.message);
  return NextResponse.json({ success: true, rates: rates.data, records: records.data });
}

// Save a calculation (also remembers the rates)
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body?.data?.values || !body.data.tray || !body.data.cover) return fail('Invalid data', 400);

  const { data: record, error } = await supabaseAdmin
    .from('cable_tray_records')
    .insert({
      job_name: String(body.jobName ?? '').trim().slice(0, 120),
      data: body.data,
      created_by: req.headers.get('x-username'),
    })
    .select()
    .single();
  if (error) return fail(error.message);

  const { error: rateError } = await saveRates(body.data.values.sheetRate, body.data.values.paintRate);
  return NextResponse.json({ success: true, record, ratesSaved: !rateError });
}

// Save only the rates
export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body) return fail('Invalid data', 400);
  const { error } = await saveRates(body.sheetRate, body.paintRate);
  if (error) return fail(error.message);
  return NextResponse.json({ success: true });
}
