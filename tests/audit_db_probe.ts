import { supabaseAdmin } from '../server/config/supabaseAdmin';
import { prisma } from '../server/config/database';
import { env } from '../server/config/env';

async function main() {
  console.log('=== 1. ENVIRONMENT & DB CONNECTIVITY ===');
  console.log('NODE_ENV:', env.NODE_ENV);
  console.log('SUPABASE_URL:', env.SUPABASE_URL || process.env.SUPABASE_URL || 'NOT_SET');
  console.log('DATABASE_URL:', (env.DATABASE_URL || '').replace(/:[^:@]+@/, ':***@'));

  const tables = ['Theatre', 'Screen', 'Seat', 'Movie', 'Show', 'ShowSeat', 'Booking', 'BookingItem', 'Payment', 'Ticket', 'User'];
  for (const t of tables) {
    try {
      const r = await supabaseAdmin.from(t).select('*', { count: 'exact', head: true });
      console.log(`Supabase[${t}] -> HTTP ${r.status} | count=${r.count} | err=${r.error?.message || 'NONE'}`);
    } catch (e: any) {
      console.log(`Supabase[${t}] -> EXCEPTION: ${e.message} | cause=${e.cause?.message || ''}`);
    }
  }

  console.log('\n=== 2. DIRECT SUPABASE WRITE VERIFICATION (Non-Destructive Probe) ===');
  const testId = `th_audit_${Date.now()}`;
  const nowIso = new Date().toISOString();
  try {
    const insTh = await supabaseAdmin.from('Theatre').insert({
      id: testId,
      name: `Audit Probe Theatre ${testId}`,
      address: 'Audit Street',
      city: 'Hyderabad',
      state: 'Telangana',
      phone: '9999999999',
      status: 'ACTIVE',
      updatedAt: nowIso
    }).select().single();
    console.log('Direct Supabase Theatre INSERT -> status:', insTh.status, 'err:', insTh.error?.message || 'NONE', 'id:', insTh.data?.id || null);

    if (insTh.data?.id) {
      const scrId = `scr_audit_${Date.now()}`;
      const insScr = await supabaseAdmin.from('Screen').insert({
        id: scrId,
        theatreId: testId,
        name: 'Audit Screen 1',
        capacity: 100,
        status: 'ACTIVE',
        updatedAt: nowIso
      }).select().single();
      console.log('Direct Supabase Screen INSERT -> status:', insScr.status, 'err:', insScr.error?.message || 'NONE', 'id:', insScr.data?.id || null);

      const seatId = `seat_audit_${Date.now()}`;
      const insSeat = await supabaseAdmin.from('Seat').insert({
        id: seatId,
        screenId: scrId,
        row: 'A',
        number: '1',
        category: 'REGULAR',
        price: 200,
        status: 'AVAILABLE',
        updatedAt: nowIso
      }).select().single();
      console.log('Direct Supabase Seat INSERT -> status:', insSeat.status, 'err:', insSeat.error?.message || 'NONE', 'id:', insSeat.data?.id || null);

      // Clean up probe rows immediately so production data stays clean
      await supabaseAdmin.from('Seat').delete().eq('id', seatId);
      await supabaseAdmin.from('Screen').delete().eq('id', scrId);
      await supabaseAdmin.from('Theatre').delete().eq('id', testId);
      console.log('Probe rows cleaned up successfully.');
    }
  } catch (e: any) {
    console.error('Direct write exception:', e);
  }

  process.exit(0);
}

main();
