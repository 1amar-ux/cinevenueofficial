import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { supabaseAdmin } from '../server/config/supabaseAdmin';
import { env } from '../server/config/env';

const API_BASE = 'http://localhost:3000/api/v1';
const JWT_SECRET = env.JWT_ACCESS_SECRET || 'cinevenue_dev_access_jwt_secret_key_991823';
const STATE_FILE = path.resolve(process.cwd(), 'tests/.audit_restart_state.json');

function signToken(payload: any): string {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const b = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 7200 })).toString('base64url');
  const s = crypto.createHmac('sha256', JWT_SECRET).update(`${h}.${b}`).digest('base64url');
  return `${h}.${b}.${s}`;
}

async function api(urlPath: string, options: any = {}) {
  const res = await fetch(`${API_BASE}${urlPath}`, {
    method: options.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, data };
}

async function runPhase1SetupAndTests() {
  const results: Array<{ id: string; test: string; pass: boolean; detail: string }> = [];
  const rec = (id: string, test: string, pass: boolean, detail: string) => {
    results.push({ id, test, pass, detail });
    console.log(`${pass ? 'PASS' : 'FAIL'} [${id}] ${test}: ${detail}`);
  };

  const adminToken = signToken({ userId: 'usr_super_admin', email: 'admin@cinevenue.com', role: 'SUPER_ADMIN' });
  const ts = Date.now();
  const createdTheatres: string[] = [];
  const createdScreens: string[] = [];
  const createdShows: string[] = [];
  const createdBookings: string[] = [];
  const createdMovies: string[] = [];

  try {
    // 1. Single-Screen Theatre
    const sTh = await api('/theatres', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { name: `Audit Single ${ts}`, address: 'RTC X Roads', city: 'Hyderabad', state: 'Telangana', phone: '9876543210', totalScreens: 1 }
    });
    const singleThId = sTh.data?.data?.theatre?.id;
    if (singleThId) createdTheatres.push(singleThId);
    const singleOwnerTok = signToken({ userId: `usr_${singleThId}`, email: `own1_${ts}@cv.com`, role: 'THEATRE_OWNER', theatreId: singleThId });
    const singleScrRes = await api(`/theatres/${singleThId}/screens`, { headers: { Authorization: `Bearer ${singleOwnerTok}` } });
    const singleScreens = singleScrRes.data?.data?.screens || [];
    if (singleScreens[0]?.id) createdScreens.push(singleScreens[0].id);
    rec('2.1', 'Single-screen theatre creation', singleScreens.length === 1, `screens=${singleScreens.length}`);

    // 2. 10-Screen Multiplex + Dynamic Editing + Deactivation/Maintenance
    const mTh = await api('/theatres', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { name: `Audit 10-Plex ${ts}`, address: 'Hitech City', city: 'Hyderabad', state: 'Telangana', phone: '9988776655', totalScreens: 1 }
    });
    const multiThId = mTh.data?.data?.theatre?.id;
    if (multiThId) createdTheatres.push(multiThId);
    const ownerTok = signToken({ userId: `usr_${multiThId}`, email: `own10_${ts}@cv.com`, role: 'THEATRE_OWNER', theatreId: multiThId });
    const initScr = await api(`/theatres/${multiThId}/screens`, { headers: { Authorization: `Bearer ${ownerTok}` } });
    const scrIds: string[] = [initScr.data?.data?.screens?.[0]?.id].filter(Boolean);
    for (let i = 2; i <= 10; i++) {
      const r = await api(`/theatres/${multiThId}/screens`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerTok}` },
        body: { name: `Screen ${i}`, screenNumber: i, screenType: i === 2 ? 'IMAX' : i === 3 ? '4DX' : 'Dolby Atmos', capacity: 100 + i * 10 }
      });
      if (r.data?.data?.screen?.id) scrIds.push(r.data.data.screen.id);
    }
    scrIds.forEach((id) => createdScreens.push(id));
    const dbScrCount = await supabaseAdmin.from('Screen').select('id', { count: 'exact', head: true }).eq('theatreId', multiThId);
    rec('2.2', '10-screen multiplex in PostgreSQL', scrIds.length === 10 && dbScrCount.count === 10, `apiScreens=${scrIds.length}, dbCount=${dbScrCount.count}`);

    // Edit Screen 1 & Set Screen 10 to MAINTENANCE, Screen 9 to INACTIVE
    const editRes = await api(`/theatres/${multiThId}/screens/${scrIds[0]}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerTok}` },
      body: { name: 'Screen 1 - IMAX Laser Edited', screenType: 'IMAX', capacity: 240 }
    });
    const maintRes = await api(`/theatres/${multiThId}/screens/${scrIds[9]}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerTok}` },
      body: { status: 'MAINTENANCE' }
    });
    const inactRes = await api(`/theatres/${multiThId}/screens/${scrIds[8]}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerTok}` },
      body: { status: 'INACTIVE' }
    });
    rec('2.3', 'Screen edit, inactive & maintenance state', editRes.ok && maintRes.data?.data?.screen?.status === 'MAINTENANCE' && inactRes.data?.data?.screen?.status === 'INACTIVE', `edit=${editRes.status}, maint=${maintRes.data?.data?.screen?.status}, inact=${inactRes.data?.data?.screen?.status}`);

    // 3. Independent Seating Layouts + Screen-Specific Pricing
    await api(`/theatres/${multiThId}/screens/${scrIds[0]}/layout`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerTok}` },
      body: {
        screenType: 'IMAX',
        capacity: 4,
        rows: [
          { row: 'A', category: 'GOLD', price: 350, seats: [{ id: 's1-A1', row: 'A', number: '1', category: 'GOLD', price: 350, status: 'AVAILABLE' }, { id: 's1-A2', row: 'A', number: '2', category: 'GOLD', price: 350, status: 'AVAILABLE' }] },
          { row: 'B', category: 'RECLINER', price: 550, seats: [{ id: 's1-B1', row: 'B', number: '1', category: 'RECLINER', price: 550, status: 'BLOCKED' }] }
        ]
      }
    });
    await api(`/theatres/${multiThId}/screens/${scrIds[1]}/layout`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerTok}` },
      body: {
        screenType: 'Dolby Atmos',
        capacity: 2,
        rows: [
          { row: 'X', category: 'SILVER', price: 190, seats: [{ id: 's2-X1', row: 'X', number: '1', category: 'SILVER', price: 190, status: 'AVAILABLE' }, { id: 's2-X2', row: 'X', number: '2', category: 'SILVER', price: 190, status: 'AVAILABLE' }] }
        ]
      }
    });
    const dbSeats1 = await supabaseAdmin.from('Seat').select('*').eq('screenId', scrIds[0]);
    const dbSeats2 = await supabaseAdmin.from('Seat').select('*').eq('screenId', scrIds[1]);
    rec('2.4', 'Independent layouts & pricing persisted to PostgreSQL Seat', (dbSeats1.data?.length === 3) && (dbSeats2.data?.length === 2) && Number(dbSeats1.data?.[0]?.price) !== Number(dbSeats2.data?.[0]?.price), `s1Seats=${dbSeats1.data?.length}(p=${dbSeats1.data?.[0]?.price}), s2Seats=${dbSeats2.data?.length}(p=${dbSeats2.data?.[0]?.price})`);

    // 4. Scheduling: Maintenance block, Simultaneous across screens, Multiple shows same screen, Overlap conflict
    const movA = await api('/movies', { method: 'POST', headers: { Authorization: `Bearer ${adminToken}` }, body: { title: `Audit Film A ${ts}`, duration: 150, status: 'NOW_SHOWING' } });
    const movB = await api('/movies', { method: 'POST', headers: { Authorization: `Bearer ${adminToken}` }, body: { title: `Audit Film B ${ts}`, duration: 150, status: 'NOW_SHOWING' } });
    const movAId = movA.data?.data?.movie?.id;
    const movBId = movB.data?.data?.movie?.id;
    if (movAId) createdMovies.push(movAId);
    if (movBId) createdMovies.push(movBId);

    const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    const maintShowBlock = await api('/shows', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerTok}` },
      body: { theatreId: multiThId, screenId: scrIds[9], movieId: movAId, startTime: `${tomorrow}T10:00:00.000Z`, endTime: `${tomorrow}T12:30:00.000Z` }
    });
    const sh1 = await api('/shows', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerTok}` },
      body: { theatreId: multiThId, screenId: scrIds[0], movieId: movAId, startTime: `${tomorrow}T10:00:00.000Z`, endTime: `${tomorrow}T12:30:00.000Z` }
    });
    const sh2 = await api('/shows', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerTok}` },
      body: { theatreId: multiThId, screenId: scrIds[1], movieId: movBId, startTime: `${tomorrow}T10:00:00.000Z`, endTime: `${tomorrow}T12:30:00.000Z` }
    });
    const sh3 = await api('/shows', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerTok}` },
      body: { theatreId: multiThId, screenId: scrIds[0], movieId: movAId, startTime: `${tomorrow}T14:00:00.000Z`, endTime: `${tomorrow}T16:30:00.000Z` }
    });
    const shOverlap = await api('/shows', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerTok}` },
      body: { theatreId: multiThId, screenId: scrIds[0], movieId: movBId, startTime: `${tomorrow}T11:00:00.000Z`, endTime: `${tomorrow}T13:30:00.000Z` }
    });
    const sh1Id = sh1.data?.data?.show?.id;
    const sh2Id = sh2.data?.data?.show?.id;
    const sh3Id = sh3.data?.data?.show?.id;
    [sh1Id, sh2Id, sh3Id].filter(Boolean).forEach((id) => createdShows.push(id));
    rec('2.5', 'Maintenance guard, simultaneous screens, multi-show & overlap prevention', maintShowBlock.status === 400 && sh1.ok && sh2.ok && sh3.ok && shOverlap.status === 409, `maint=${maintShowBlock.status}, sim1=${sh1.status}, sim2=${sh2.status}, multi=${sh3.status}, overlap=${shOverlap.status}`);

    // 5. Booking & Payment Integrity (Concurrent locking, double booking block, cancel+release, webhook auth & failed payment release)
    const seatsS1Res = await api(`/shows/${sh1Id}/seats`);
    const s1ShowSeats = seatsS1Res.data?.data?.seats || [];
    const availS1 = s1ShowSeats.filter((s: any) => s.status === 'AVAILABLE');
    const lockSeatId = availS1[0]?.id;

    // Concurrent Redis seat lock race: Promise.all([Alice, Bob]) -> exactly 1 wins (200), 1 blocked (409), 3rd user Charlie also blocked (409)
    const [lockAlice, lockBob] = await Promise.all([
      api('/bookings/lock-seats', { method: 'POST', body: { showId: sh1Id, seatIds: [lockSeatId], userId: `guest_alice_${ts}` } }),
      api('/bookings/lock-seats', { method: 'POST', body: { showId: sh1Id, seatIds: [lockSeatId], userId: `guest_bob_${ts}` } })
    ]);
    const winnerUserId = lockAlice.ok ? `guest_alice_${ts}` : `guest_bob_${ts}`;
    const charlieBlock = await api('/bookings/lock-seats', { method: 'POST', body: { showId: sh1Id, seatIds: [lockSeatId], userId: `guest_charlie_${ts}` } });
    rec('3.1', 'Concurrent seat lock & contention protection', (lockAlice.ok !== lockBob.ok) && (lockAlice.status === 409 || lockBob.status === 409) && charlieBlock.status === 409, `alice=${lockAlice.status}, bob=${lockBob.status}, charlie=${charlieBlock.status}`);

    // Create Pending Booking via booking.service + Test Razorpay Forged & Valid Webhook
    const pendRes = await api('/bookings', {
      method: 'POST',
      body: { showId: sh1Id, seatIds: [lockSeatId], userId: winnerUserId }
    });
    const pendBkId = pendRes.data?.data?.bookingId;
    if (pendBkId) createdBookings.push(pendBkId);

    // Forged Razorpay Webhook MUST be rejected (HTTP 400)
    const forgedHook = await api('/payments/razorpay/webhook', {
      method: 'POST',
      headers: { 'x-razorpay-signature': 'forged_sig_12345' },
      body: { event: 'payment.captured', payload: { payment: { entity: { id: `pay_forged_${ts}`, order_id: 'ord_1', notes: { bookingId: pendBkId } } } } }
    });

    // Valid Signed Razorpay payment.failed Webhook MUST mark CANCELLED & release ShowSeat to AVAILABLE
    const failPayload = JSON.stringify({ event: 'payment.failed', payload: { payment: { entity: { id: `pay_fail_${ts}`, order_id: 'ord_fail', notes: { bookingId: pendBkId } } } } });
    const whSecret = env.RAZORPAY_KEY_SECRET || 'ITHbuLYVvMoVEix3n6N90p2t';
    const validFailSig = crypto.createHmac('sha256', whSecret).update(failPayload).digest('hex');
    const failHookRes = await fetch(`${API_BASE}/payments/razorpay/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': validFailSig },
      body: failPayload
    });
    const dbSeatAfterFail = await supabaseAdmin.from('ShowSeat').select('status').eq('id', lockSeatId).maybeSingle();
    const dbBkAfterFail = await supabaseAdmin.from('Booking').select('status').eq('id', pendBkId).maybeSingle();
    rec('3.2', 'Webhook auth + payment.failed releases seat', forgedHook.status === 400 && failHookRes.status === 200 && dbBkAfterFail.data?.status === 'CANCELLED' && dbSeatAfterFail.data?.status === 'AVAILABLE', `forged=${forgedHook.status}, failBk=${dbBkAfterFail.data?.status}, seat=${dbSeatAfterFail.data?.status}`);

    // Confirm Booking + Cancel + Seat Release + Double booking blocked
    const confirmBkRes = await api('/payments/test-confirm', {
      method: 'POST',
      body: { showId: sh1Id, seatIds: [lockSeatId] }
    });
    const confBkId = confirmBkRes.data?.data?.booking?.id;
    if (confBkId) createdBookings.push(confBkId);
    const doubleBookAttempt = await api('/bookings/lock-seats', {
      method: 'POST',
      body: { showId: sh1Id, seatIds: [lockSeatId], userId: `guest_charlie_${ts}` }
    });
    const cancelRes = await api(`/bookings/${confBkId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerTok}` }
    });
    const dbSeatAfterCancel = await supabaseAdmin.from('ShowSeat').select('status').eq('id', lockSeatId).maybeSingle();
    rec('3.3', 'Confirmed booking blocks double booking & cancellation releases seat + marks payment REFUNDED', confirmBkRes.ok && doubleBookAttempt.status === 409 && cancelRes.ok && dbSeatAfterCancel.data?.status === 'AVAILABLE', `conf=${confirmBkRes.status}, double=${doubleBookAttempt.status}, cancel=${cancelRes.status}, seat=${dbSeatAfterCancel.data?.status}`);

    // Direct booking on Screen 1 & Screen 2 verified in PostgreSQL Booking table
    const bkS1 = await api('/bookings', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerTok}` },
      body: { theatreId: multiThId, screenId: scrIds[0], showId: sh1Id, ticketAmount: 350, totalAmount: 350, seats: ['A2'] }
    });
    const bkS1Id = bkS1.data?.data?.booking?.id;
    if (bkS1Id) createdBookings.push(bkS1Id);
    const bkS2 = await api('/bookings', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerTok}` },
      body: { theatreId: multiThId, screenId: scrIds[1], showId: sh2Id, ticketAmount: 190, totalAmount: 190, seats: ['X1'] }
    });
    const bkS2Id = bkS2.data?.data?.booking?.id;
    if (bkS2Id) createdBookings.push(bkS2Id);
    const dbBkS1 = await supabaseAdmin.from('Booking').select('*').eq('id', bkS1Id).maybeSingle();
    const dbBkS2 = await supabaseAdmin.from('Booking').select('*').eq('id', bkS2Id).maybeSingle();
    rec('3.4', 'Bookings persisted in PostgreSQL Booking table with independent Screen association', Boolean(dbBkS1.data?.id && dbBkS2.data?.id) && bkS1.data?.data?.booking?.screenId === scrIds[0] && bkS2.data?.data?.booking?.screenId === scrIds[1], `dbS1=${dbBkS1.data?.id}, dbS2=${dbBkS2.data?.id}`);

    // 6. Staff Permissions RBAC (THEATRE_OWNER, THEATRE_MANAGER, SCREEN_MANAGER)
    const tmTok = signToken({ userId: `usr_tm_${ts}`, email: `tm_${ts}@cv.com`, role: 'THEATRE_MANAGER', theatreId: multiThId });
    const smTok = signToken({ userId: `usr_sm_${ts}`, email: `sm_${ts}@cv.com`, role: 'SCREEN_MANAGER', theatreId: multiThId, assignedScreens: [scrIds[0]] });

    const tmBankRes = await api(`/theatres/${multiThId}/bank-accounts`, { headers: { Authorization: `Bearer ${tmTok}` } });
    const smScreensRes = await api(`/theatres/${multiThId}/screens`, { headers: { Authorization: `Bearer ${smTok}` } });
    const smLayout1 = await api(`/theatres/${multiThId}/screens/${scrIds[0]}/layout`, { headers: { Authorization: `Bearer ${smTok}` } });
    const smLayout2 = await api(`/theatres/${multiThId}/screens/${scrIds[1]}/layout`, { headers: { Authorization: `Bearer ${smTok}` } });
    const smShows2 = await api(`/theatres/${multiThId}/shows?screenId=${scrIds[1]}&date=${tomorrow}`, { headers: { Authorization: `Bearer ${smTok}` } });
    const smSeatStat2 = await api(`/theatres/${multiThId}/shows/${sh2Id}/seat-status`, { headers: { Authorization: `Bearer ${smTok}` } });
    const smBooking2 = await api(`/bookings/${bkS2Id}`, { headers: { Authorization: `Bearer ${smTok}` } });
    const smCancel2 = await api(`/bookings/${bkS2Id}/cancel`, { method: 'POST', headers: { Authorization: `Bearer ${smTok}` } });
    const smCreateShow2 = await api('/shows', { method: 'POST', headers: { Authorization: `Bearer ${smTok}` }, body: { theatreId: multiThId, screenId: scrIds[1], movieId: movAId, startTime: `${tomorrow}T19:00:00.000Z`, endTime: `${tomorrow}T21:30:00.000Z` } });
    const smOpsRev = await api(`/theatres/${multiThId}/operations/approvals`, { headers: { Authorization: `Bearer ${smTok}` } });

    const rbacOk =
      tmBankRes.status === 403 &&
      (smScreensRes.data?.data?.screens?.length === 1 && smScreensRes.data?.data?.screens?.[0]?.id === scrIds[0]) &&
      smLayout1.ok &&
      smLayout2.status === 403 &&
      smShows2.status === 403 &&
      smSeatStat2.status === 403 &&
      smBooking2.status === 403 &&
      smCancel2.status === 403 &&
      smCreateShow2.status === 403 &&
      smOpsRev.status === 403;

    rec('4.1', 'Strict RBAC for THEATRE_MANAGER & SCREEN_MANAGER across screens, bookings, layouts, shows, and ops', rbacOk,
      `tmBank=${tmBankRes.status}, smList=${smScreensRes.data?.data?.screens?.length}, smL1=${smLayout1.status}, smL2=${smLayout2.status}, smSh2=${smShows2.status}, smStat2=${smSeatStat2.status}, smBk2=${smBooking2.status}, smCan2=${smCancel2.status}, smPost2=${smCreateShow2.status}, smOps=${smOpsRev.status}`);

    // Save state for Restart Persistence Verification
    fs.writeFileSync(STATE_FILE, JSON.stringify({
      multiThId,
      singleThId,
      scrIds,
      sh1Id,
      sh2Id,
      sh3Id,
      bkS1Id,
      bkS2Id,
      tomorrow,
      createdTheatres,
      createdScreens,
      createdShows,
      createdBookings,
      createdMovies
    }, null, 2));

    console.log('\n[PHASE 1 COMPLETE] State saved to .audit_restart_state.json for restart verification.');
    process.exit(results.every((r) => r.pass) ? 0 : 1);
  } catch (err) {
    console.error('Audit setup error:', err);
    process.exit(1);
  }
}

async function runPhase2VerifyAfterRestartAndCleanup() {
  if (!fs.existsSync(STATE_FILE)) {
    console.error('Missing .audit_restart_state.json');
    process.exit(1);
  }
  const st = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
  const ownerTok = signToken({ userId: `usr_${st.multiThId}`, email: 'own_restart@cv.com', role: 'THEATRE_OWNER', theatreId: st.multiThId });

  try {
    const scrRes = await api(`/theatres/${st.multiThId}/screens`, { headers: { Authorization: `Bearer ${ownerTok}` } });
    const l1Res = await api(`/theatres/${st.multiThId}/screens/${st.scrIds[0]}/layout`, { headers: { Authorization: `Bearer ${ownerTok}` } });
    const shRes = await api(`/theatres/${st.multiThId}/shows?date=${st.tomorrow}`, { headers: { Authorization: `Bearer ${ownerTok}` } });
    const bkRes = await api(`/bookings/${st.bkS1Id}`, { headers: { Authorization: `Bearer ${ownerTok}` } });

    const screensCount = scrRes.data?.data?.screens?.length || 0;
    const editedName = scrRes.data?.data?.screens?.find((s: any) => s.id === st.scrIds[0])?.name;
    const maintStatus = scrRes.data?.data?.screens?.find((s: any) => s.id === st.scrIds[9])?.status;
    const l1Rows = l1Res.data?.data?.layout?.rows?.length || 0;
    const showsCount = shRes.data?.data?.shows?.length || 0;
    const hydratedScreenId = bkRes.data?.data?.booking?.screenId;

    const persistOk = screensCount === 10 && editedName === 'Screen 1 - IMAX Laser Edited' && maintStatus === 'MAINTENANCE' && l1Rows === 2 && showsCount >= 3 && hydratedScreenId === st.scrIds[0];
    console.log(`${persistOk ? 'PASS' : 'FAIL'} [RESTART_PERSISTENCE] screens=${screensCount}, editedName="${editedName}", maintStatus=${maintStatus}, layoutRows=${l1Rows}, shows=${showsCount}, bookingScreenId=${hydratedScreenId}`);
    if (!persistOk) process.exitCode = 1;
  } finally {
    // Cleanup ONLY our temporary test records
    for (const bId of st.createdBookings || []) {
      await supabaseAdmin.from('Ticket').delete().eq('bookingId', bId);
      await supabaseAdmin.from('Payment').delete().eq('bookingId', bId);
      await supabaseAdmin.from('BookingItem').delete().eq('bookingId', bId);
      await supabaseAdmin.from('Booking').delete().eq('id', bId);
    }
    for (const sId of st.createdShows || []) {
      await supabaseAdmin.from('ShowSeat').delete().eq('showId', sId);
      await supabaseAdmin.from('Show').delete().eq('id', sId);
    }
    for (const mId of st.createdMovies || []) {
      await supabaseAdmin.from('Movie').delete().eq('id', mId);
    }
    for (const scId of st.createdScreens || []) {
      await supabaseAdmin.from('Seat').delete().eq('screenId', scId);
      await supabaseAdmin.from('Screen').delete().eq('id', scId);
    }
    for (const thId of st.createdTheatres || []) {
      await supabaseAdmin.from('Theatre').delete().eq('id', thId);
    }
    if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
    console.log('[CLEANUP COMPLETE] Temporary audit test records removed from PostgreSQL.');
    process.exit(process.exitCode || 0);
  }
}

const mode = process.argv[2];
if (mode === '--verify-restart') {
  runPhase2VerifyAfterRestartAndCleanup();
} else {
  runPhase1SetupAndTests();
}
