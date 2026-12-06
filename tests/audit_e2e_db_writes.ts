import crypto from 'crypto';
import { supabaseAdmin } from '../server/config/supabaseAdmin';

const API_BASE = 'http://localhost:3000/api/v1';
const JWT_SECRET = 'cinevenue_dev_access_jwt_secret_key_991823';

function signToken(payload: any): string {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const b = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const s = crypto.createHmac('sha256', JWT_SECRET).update(`${h}.${b}`).digest('base64url');
  return `${h}.${b}.${s}`;
}

async function api(path: string, options: any = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, data };
}

async function main() {
  const adminToken = signToken({ userId: 'usr_super_admin', email: 'admin@cinevenue.com', role: 'SUPER_ADMIN' });
  const ts = Date.now();
  let thId = '';
  const scrIds: string[] = [];
  let showId = '';
  let bookingId = '';
  let movId = '';

  try {
    // 1. Create Theatre via API
    const thRes = await api('/theatres', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: `Audit DB Verify ${ts}`,
        address: '100 Main Road',
        city: 'Hyderabad',
        state: 'Telangana',
        phone: '9876543210',
        totalScreens: 1
      }
    });
    thId = thRes.data?.data?.theatre?.id;
    console.log('[API Theatre POST]', thRes.status, 'id:', thId);

    const dbTh = await supabaseAdmin.from('Theatre').select('*').eq('id', thId).maybeSingle();
    console.log('[DB Check Theatre]', dbTh.data ? `FOUND in PostgreSQL (${dbTh.data.name})` : `MISSING in PostgreSQL! err=${dbTh.error?.message}`);

    const ownerToken = signToken({ userId: `usr_${thId}`, email: `own_${ts}@cinevenue.com`, role: 'THEATRE_OWNER', theatreId: thId });

    // 2. Check Screens via API + DB
    const listRes = await api(`/theatres/${thId}/screens`, { headers: { Authorization: `Bearer ${ownerToken}` } });
    const s1 = listRes.data?.data?.screens?.[0]?.id;
    if (s1) scrIds.push(s1);

    // 3. Create Screen 2 via API
    const s2Res = await api(`/theatres/${thId}/screens`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: { name: 'Audit Screen 2', screenNumber: 2, screenType: 'IMAX', capacity: 120 }
    });
    const s2 = s2Res.data?.data?.screen?.id;
    if (s2) scrIds.push(s2);
    console.log('[API Screen2 POST]', s2Res.status, 'id:', s2);

    const dbScreens = await supabaseAdmin.from('Screen').select('*').eq('theatreId', thId);
    console.log('[DB Check Screens]', `count=${dbScreens.data?.length || 0} (expected 2)`);

    // 4. Save Seat Layout via API
    const layoutRes = await api(`/theatres/${thId}/screens/${s2}/layout`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: {
        screenType: 'IMAX',
        capacity: 4,
        rows: [
          {
            row: 'A',
            category: 'RECLINER',
            price: 500,
            seats: [
              { id: 's2-A-1', row: 'A', number: '1', category: 'RECLINER', price: 500, status: 'AVAILABLE' },
              { id: 's2-A-2', row: 'A', number: '2', category: 'RECLINER', price: 500, status: 'BLOCKED' }
            ]
          }
        ]
      }
    });
    console.log('[API Layout PUT]', layoutRes.status, layoutRes.data?.message);
    const dbSeats = await supabaseAdmin.from('Seat').select('*').eq('screenId', s2);
    console.log('[DB Check Seats]', `count=${dbSeats.data?.length || 0} (expected 2)`);

    // 5. Movie + Show via API
    const movRes = await api('/movies', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { title: `Audit Movie ${ts}`, duration: 150, languages: ['Telugu'], formats: ['IMAX'], status: 'NOW_SHOWING' }
    });
    movId = movRes.data?.data?.movie?.id;
    const dbMov = await supabaseAdmin.from('Movie').select('*').eq('id', movId).maybeSingle();
    console.log('[DB Check Movie]', dbMov.data ? `FOUND (${dbMov.data.id})` : `MISSING! err=${dbMov.error?.message}`);

    const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    const showRes = await api('/shows', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: {
        theatreId: thId,
        screenId: s2,
        movieId: movId,
        startTime: `${tomorrow}T11:00:00.000Z`,
        endTime: `${tomorrow}T13:30:00.000Z`,
        language: 'Telugu',
        format: 'IMAX'
      }
    });
    showId = showRes.data?.data?.show?.id;
    console.log('[API Show POST]', showRes.status, 'id:', showId);
    const dbShow = await supabaseAdmin.from('Show').select('*').eq('id', showId).maybeSingle();
    console.log('[DB Check Show]', dbShow.data ? `FOUND (${dbShow.data.id}, screenId=${dbShow.data.screenId})` : `MISSING! err=${dbShow.error?.message}`);

    // 6. Booking via API
    const bkRes = await api('/bookings', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        theatreId: thId,
        screenId: s2,
        showId,
        ticketAmount: 500,
        totalAmount: 500,
        seats: ['A1']
      }
    });
    bookingId = bkRes.data?.data?.booking?.id;
    console.log('[API Booking POST]', bkRes.status, 'id:', bookingId, 'returned screenId:', bkRes.data?.data?.booking?.screenId);
    const dbBk = await supabaseAdmin.from('Booking').select('*').eq('id', bookingId).maybeSingle();
    console.log('[DB Check Booking]', dbBk.data ? `FOUND (${dbBk.data.id}, showId=${dbBk.data.showId}, fee_snapshot=${JSON.stringify(dbBk.data.fee_snapshot)})` : `MISSING! err=${dbBk.error?.message}`);
  } finally {
    // Clean up probe records from Supabase
    if (bookingId) {
      await supabaseAdmin.from('Ticket').delete().eq('bookingId', bookingId);
      await supabaseAdmin.from('Payment').delete().eq('bookingId', bookingId);
      await supabaseAdmin.from('BookingItem').delete().eq('bookingId', bookingId);
      await supabaseAdmin.from('Booking').delete().eq('id', bookingId);
    }
    if (showId) {
      await supabaseAdmin.from('ShowSeat').delete().eq('showId', showId);
      await supabaseAdmin.from('Show').delete().eq('id', showId);
    }
    if (movId) await supabaseAdmin.from('Movie').delete().eq('id', movId);
    for (const sid of scrIds) {
      await supabaseAdmin.from('Seat').delete().eq('screenId', sid);
      await supabaseAdmin.from('Screen').delete().eq('id', sid);
    }
    if (thId) await supabaseAdmin.from('Theatre').delete().eq('id', thId);
    console.log('Audit probe rows cleaned up.');
    process.exit(0);
  }
}

main();
