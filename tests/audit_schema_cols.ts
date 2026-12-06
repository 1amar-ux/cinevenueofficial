import { supabaseAdmin } from '../server/config/supabaseAdmin';

async function main() {
  for (const t of ['Theatre', 'Screen', 'Seat', 'Show', 'ShowSeat', 'Booking', 'BookingItem', 'Payment', 'Ticket']) {
    const r = await supabaseAdmin.from(t).select('*').limit(1);
    console.log(`\n=== ${t} === status=${r.status} err=${r.error?.message || 'NONE'}`);
    if (r.data && r.data[0]) {
      console.log('Columns:', Object.keys(r.data[0]));
    }
  }
  process.exit(0);
}
main();
