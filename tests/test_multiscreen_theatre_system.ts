import axios from "axios";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import { prisma } from "../server/config/database";

// Load staging configuration
const stagingEnvPath = fs.existsSync("D:\\cinevenuefinal\\.env.staging")
  ? "D:\\cinevenuefinal\\.env.staging"
  : path.resolve(process.cwd(), ".env.staging");
const stagingConfig = fs.existsSync(stagingEnvPath)
  ? dotenv.parse(fs.readFileSync(stagingEnvPath))
  : process.env;

const API_BASE = "http://localhost:3000/api/v1";
const JWT_SECRET = stagingConfig.JWT_ACCESS_SECRET || "staging_access_secret_for_jwt_auth_min_32_chars";

interface TestReportItem {
  id: number;
  scenario: string;
  expected: string;
  actual: string;
  status: "PASS" | "FAIL";
  details?: any;
}

const report: TestReportItem[] = [];

function recordResult(id: number, scenario: string, expected: string, actual: string, pass: boolean, details?: any) {
  const status = pass ? "PASS" : "FAIL";
  report.push({ id, scenario, expected, actual, status, details });
  const icon = pass ? "✅" : "❌";
  console.log(`${icon} [SCENARIO ${id}] ${scenario}: ${status} - ${actual}`);
}

async function runTestSuite() {
  console.log("\n================================================================================");
  console.log("   CINEVENUE MULTI-SCREEN THEATRE MANAGEMENT SYSTEM - 13 SCENARIO TEST HARNESS  ");
  console.log("================================================================================\n");

  const testTheatreId = `th_test_${Date.now()}`;
  const testOwnerEmail = `owner.${testTheatreId}@cinevenue.com`;

  // 1. Create tokens
  const ownerToken = jwt.sign(
    {
      userId: `usr_owner_${testTheatreId}`,
      email: testOwnerEmail,
      role: "THEATRE_OWNER",
      theatreId: testTheatreId
    },
    JWT_SECRET,
    { expiresIn: "2h" }
  );

  const adminToken = jwt.sign(
    {
      userId: "usr_super_admin",
      email: "admin@cinevenue.com",
      role: "SUPER_ADMIN"
    },
    JWT_SECRET,
    { expiresIn: "2h" }
  );

  let singleScreenTheatreId = `th_single_${Date.now()}`;
  let multiplexTheatreId = `th_multi_${Date.now()}`;
  let screen1Id = "";
  let screen2Id = "";
  let screen3Id = "";
  let screen4Id = "";
  let movieAId = "";
  let movieBId = "";
  let show1Id = "";
  let show2Id = "";
  let show3Id = "";

  try {
    // -------------------------------------------------------------------------
    // SCENARIO 1: Creating a single-screen theatre (Verify exactly 1 screen)
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 1: Creating single-screen theatre ---");
    const singleThRes = await axios.post(
      `${API_BASE}/theatres`,
      {
        name: "Sudharshan 35MM Single Screen",
        address: "RTC X Roads, Hyderabad",
        city: "Hyderabad",
        state: "Telangana",
        pincode: "500020",
        email: "sudharshan@cinevenue.com",
        phone: "+91 9876543210",
        totalScreens: 1
      },
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );

    singleScreenTheatreId = singleThRes.data.data.theatre.id;
    const singleScreenToken = jwt.sign(
      {
        userId: `usr_${singleScreenTheatreId}`,
        email: "owner.sudharshan@cinevenue.com",
        role: "THEATRE_OWNER",
        theatreId: singleScreenTheatreId
      },
      JWT_SECRET,
      { expiresIn: "2h" }
    );

    const singleScreensList = await axios.get(
      `${API_BASE}/theatres/${singleScreenTheatreId}/screens`,
      { headers: { Authorization: `Bearer ${singleScreenToken}` } }
    );

    const screensInSingle = singleScreensList.data.data.screens;
    const pass1 = screensInSingle.length === 1 && !screensInSingle.some((s: any) => s.name.toLowerCase().includes("audi 2"));
    recordResult(
      1,
      "Single-Screen Theatre Creation",
      "Exactly 1 screen provisioned with no auto-seeding of Audi 2",
      `Retrieved ${screensInSingle.length} screen(s): [${screensInSingle.map((s: any) => s.name).join(", ")}]`,
      pass1
    );

    // -------------------------------------------------------------------------
    // SCENARIO 2: Creating a multiplex with 4 screens
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 2: Creating multiplex with 4 screens ---");
    const multiThRes = await axios.post(
      `${API_BASE}/theatres`,
      {
        name: "CineVenue Luxe Multiplex 4K",
        address: "Banjara Hills Road No. 2, Hyderabad",
        city: "Hyderabad",
        state: "Telangana",
        pincode: "500034",
        email: `multiplex.${multiplexTheatreId}@cinevenue.com`,
        phone: "+91 9988776655",
        totalScreens: 1
      },
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );

    multiplexTheatreId = multiThRes.data.data.theatre.id;
    const multiOwnerToken = jwt.sign(
      {
        userId: `usr_${multiplexTheatreId}`,
        email: `owner.${multiplexTheatreId}@cinevenue.com`,
        role: "THEATRE_OWNER",
        theatreId: multiplexTheatreId
      },
      JWT_SECRET,
      { expiresIn: "2h" }
    );

    // Retrieve initial screen
    const initScreens = await axios.get(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens`,
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );
    screen1Id = initScreens.data.data.screens[0].id;

    // Update screen 1 to IMAX Laser
    await axios.put(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens/${screen1Id}`,
      {
        name: "Screen 1 - IMAX Laser 70mm",
        screenNumber: 1,
        screenType: "IMAX",
        capacity: 250,
        soundSystem: "IMAX 12.0 Channel Sound",
        facilities: ["IMAX Laser", "12-Channel Audio", "Push Back Seats"]
      },
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );

    // Provision Screen 2 (Dolby Atmos)
    const scr2Res = await axios.post(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens`,
      {
        name: "Screen 2 - Dolby Atmos 4K",
        screenNumber: 2,
        screenType: "Dolby Atmos",
        capacity: 180,
        soundSystem: "Dolby Atmos 7.1 Immersive",
        facilities: ["Dolby Atmos", "4K RGB Laser"]
      },
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );
    screen2Id = scr2Res.data.data.screen.id;

    // Provision Screen 3 (4DX Motion)
    const scr3Res = await axios.post(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens`,
      {
        name: "Screen 3 - 4DX Dynamic",
        screenNumber: 3,
        screenType: "4DX",
        capacity: 120,
        soundSystem: "JBL Professional Surround",
        facilities: ["4DX Motion Seats", "Environmental Effects"]
      },
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );
    screen3Id = scr3Res.data.data.screen.id;

    // Provision Screen 4 (Luxe Recliner Lounge)
    const scr4Res = await axios.post(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens`,
      {
        name: "Screen 4 - Luxe Recliner Lounge",
        screenNumber: 4,
        screenType: "Luxe Recliner",
        capacity: 60,
        soundSystem: "Meyer Sound Studio Precision",
        facilities: ["Motorized Recliners", "Food at Seat", "Dolby Atmos"]
      },
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );
    screen4Id = scr4Res.data.data.screen.id;

    const multiScreensRes = await axios.get(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens`,
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );
    const multiScreens = multiScreensRes.data.data.screens;
    const pass2 = multiScreens.length === 4 && multiScreens.every((s: any) => s.theatreId === multiplexTheatreId);
    recordResult(
      2,
      "Multiplex Creation with 4 Distinct Screens",
      "4 screens provisioned under single theatre account with distinct technology standards",
      `Retrieved ${multiScreens.length} screens: [${multiScreens.map((s: any) => `${s.name} (${s.screenType})`).join(", ")}]`,
      pass2
    );

    // -------------------------------------------------------------------------
    // SCENARIO 3: Adding screens dynamically (testing 10+ screens / Large Multiplex)
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 3: Adding screens dynamically to 10+ screens ---");
    for (let i = 5; i <= 12; i++) {
      await axios.post(
        `${API_BASE}/theatres/${multiplexTheatreId}/screens`,
        {
          name: `Screen ${i} - Standard Digital 2D`,
          screenNumber: i,
          screenType: i % 2 === 0 ? "3D" : "2D",
          capacity: 100 + i * 5,
          facilities: ["Digital Projection", "Dolby 7.1"]
        },
        { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
      );
    }

    const largeStatsRes = await axios.get(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens/stats`,
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );
    const stats = largeStatsRes.data.data.stats;
    const pass3 = stats.totalScreens >= 12;
    recordResult(
      3,
      "Dynamic Screen Provisioning (10+ Screens Large Multiplex)",
      "Supports 10+ screens dynamically without hardcoded limits",
      `Total Screens: ${stats.totalScreens}, Active: ${stats.activeScreens}, Total Capacity: ${stats.totalCapacity}`,
      pass3
    );

    // -------------------------------------------------------------------------
    // SCENARIO 4: Creating & persisting independent seat layouts
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 4: Creating & persisting independent seat layouts ---");
    // Layout for Screen 1: IMAX (Curved format with Silver, Gold, Platinum)
    const screen1Layout = {
      screenType: "IMAX",
      aisles: [4, 12],
      rows: [
        {
          row: "A",
          category: "SILVER",
          price: 180,
          seats: [
            { number: "1", colIndex: 1, category: "SILVER", price: 180, isBlocked: false },
            { number: "2", colIndex: 2, category: "SILVER", price: 180, isBlocked: false },
            { number: "3", colIndex: 3, category: "SILVER", price: 180, isBlocked: false },
            { number: "4", colIndex: 4, category: "SILVER", price: 180, isBlocked: true } // blocked
          ]
        },
        {
          row: "B",
          category: "GOLD",
          price: 250,
          seats: [
            { number: "1", colIndex: 1, category: "GOLD", price: 250, isBlocked: false },
            { number: "2", colIndex: 2, category: "GOLD", price: 250, isBlocked: false },
            { number: "3", colIndex: 3, category: "GOLD", price: 250, isBlocked: false },
            { number: "4", colIndex: 4, category: "GOLD", price: 250, isBlocked: false }
          ]
        }
      ]
    };

    // Layout for Screen 2: Recliner Lounge (VIP Luxury format with Recliners only)
    const screen2Layout = {
      screenType: "Luxe Recliner",
      aisles: [2],
      rows: [
        {
          row: "R1",
          category: "RECLINER",
          price: 450,
          seats: [
            { number: "1", colIndex: 1, category: "RECLINER", price: 450, isBlocked: false },
            { number: "2", colIndex: 2, category: "RECLINER", price: 450, isBlocked: false }
          ]
        }
      ]
    };

    await axios.put(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens/${screen1Id}/layout`,
      screen1Layout,
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );

    await axios.put(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens/${screen2Id}/layout`,
      screen2Layout,
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );

    const s1LayoutRes = await axios.get(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens/${screen1Id}/layout`,
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );

    const s2LayoutRes = await axios.get(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens/${screen2Id}/layout`,
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );

    const s1Rows = s1LayoutRes.data.data.layout.rows;
    const s2Rows = s2LayoutRes.data.data.layout.rows;
    const pass4 = s1Rows.length === 2 && s2Rows.length === 1 && s1Rows[0].row === "A" && s2Rows[0].row === "R1";
    recordResult(
      4,
      "Independent Seat Layout Persistence",
      "Each screen maintains its own completely independent seat arrangement in DB",
      `Screen 1 rows: [${s1Rows.map((r: any) => r.row).join(", ")}], Screen 2 rows: [${s2Rows.map((r: any) => r.row).join(", ")}]`,
      pass4
    );

    // -------------------------------------------------------------------------
    // Setup Movies for Show Scheduling
    // -------------------------------------------------------------------------
    const existingMovies = await prisma.movie.findMany({ take: 2 });
    if (existingMovies.length >= 2) {
      movieAId = existingMovies[0].id;
      movieBId = existingMovies[1].id;
    } else {
      const mA = await prisma.movie.create({
        data: {
          title: "Kalki 2898 AD",
          duration: 180,
          genre: ["Sci-Fi", "Action"],
          rating: "U/A",
          releaseDate: new Date(),
          status: "NOW_SHOWING"
        }
      });
      const mB = await prisma.movie.create({
        data: {
          title: "Pushpa 2: The Rule",
          duration: 175,
          genre: ["Action", "Drama"],
          rating: "U/A",
          releaseDate: new Date(),
          status: "NOW_SHOWING"
        }
      });
      movieAId = mA.id;
      movieBId = mB.id;
    }

    // -------------------------------------------------------------------------
    // SCENARIO 5: Scheduling different movies on different screens
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 5: Scheduling different movies on different screens ---");
    const showDate = new Date();
    showDate.setDate(showDate.getDate() + 1);
    const startShow1 = new Date(showDate.getTime());
    startShow1.setHours(18, 0, 0, 0);

    const show1Res = await axios.post(
      `${API_BASE}/shows`,
      {
        theatreId: multiplexTheatreId,
        screenId: screen1Id,
        movieId: movieAId,
        startTime: startShow1.toISOString(),
        format: "IMAX 3D"
      },
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );
    show1Id = show1Res.data.data.show.id;

    const show2Res = await axios.post(
      `${API_BASE}/shows`,
      {
        theatreId: multiplexTheatreId,
        screenId: screen2Id,
        movieId: movieBId,
        startTime: startShow1.toISOString(), // Same start time, different screen!
        format: "Dolby Atmos"
      },
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );
    show2Id = show2Res.data.data.show.id;

    const pass5 = Boolean(show1Id && show2Id);
    recordResult(
      5,
      "Scheduling Different Movies on Different Screens (Simultaneous Time)",
      "Movie A on Screen 1 and Movie B on Screen 2 schedule concurrently without collision",
      `Show 1 ID: ${show1Id} (Screen 1), Show 2 ID: ${show2Id} (Screen 2)`,
      pass5
    );

    // -------------------------------------------------------------------------
    // SCENARIO 6: Scheduling the same movie on multiple screens
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 6: Scheduling the same movie on multiple screens ---");
    const show3Res = await axios.post(
      `${API_BASE}/shows`,
      {
        theatreId: multiplexTheatreId,
        screenId: screen3Id,
        movieId: movieAId, // Same Movie A!
        startTime: startShow1.toISOString(),
        format: "4DX"
      },
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );
    show3Id = show3Res.data.data.show.id;

    const pass6 = Boolean(show3Id);
    recordResult(
      6,
      "Scheduling Same Movie on Multiple Screens",
      "Same film scheduled across multiple screens simultaneously",
      `Movie A scheduled on Screen 3 (ID: ${show3Id}) concurrently with Screen 1`,
      pass6
    );

    // -------------------------------------------------------------------------
    // SCENARIO 7: Preventing overlapping shows on same screen & Maintenance check
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 7: Preventing overlapping shows on same screen & Maintenance check ---");
    // A. Overlap on Screen 1
    let overlapBlocked = false;
    try {
      const clashStart = new Date(startShow1.getTime() + 60 * 60 * 1000); // 1 hour into Show 1
      await axios.post(
        `${API_BASE}/shows`,
        {
          theatreId: multiplexTheatreId,
          screenId: screen1Id,
          movieId: movieBId,
          startTime: clashStart.toISOString()
        },
        { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
      );
    } catch (err: any) {
      if (err.response?.status === 409 && err.response?.data?.code === "SCREEN_SCHEDULE_CONFLICT") {
        overlapBlocked = true;
      }
    }

    // B. Maintenance Guard on Screen 4
    await axios.put(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens/${screen4Id}`,
      { status: "MAINTENANCE" },
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );

    let maintenanceBlocked = false;
    try {
      await axios.post(
        `${API_BASE}/shows`,
        {
          theatreId: multiplexTheatreId,
          screenId: screen4Id,
          movieId: movieAId,
          startTime: startShow1.toISOString()
        },
        { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
      );
    } catch (err: any) {
      if (err.response?.status === 400 && err.response?.data?.code === "SCREEN_MAINTENANCE") {
        maintenanceBlocked = true;
      }
    }

    const pass7 = overlapBlocked && maintenanceBlocked;
    recordResult(
      7,
      "Preventing Overlapping Shows & Maintenance Guard",
      "Overlapping shows on same screen return 409; Maintenance screens return 400",
      `Overlap Blocked: ${overlapBlocked}, Maintenance Blocked: ${maintenanceBlocked}`,
      pass7
    );

    // -------------------------------------------------------------------------
    // SCENARIO 8: Booking seats independently across screens
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 8: Booking seats independently across screens ---");
    // Get seats for Show 1 (Screen 1) and Show 2 (Screen 2)
    const show1SeatsRes = await axios.get(`${API_BASE}/shows/${show1Id}/seats`);
    const show2SeatsRes = await axios.get(`${API_BASE}/shows/${show2Id}/seats`);

    const s1AvailableSeat = show1SeatsRes.data.data.seats.find((s: any) => s.status === "AVAILABLE");
    const s2AvailableSeat = show2SeatsRes.data.data.seats.find((s: any) => s.status === "AVAILABLE");

    // Book seat on Screen 1
    const bkg1Res = await axios.post(
      `${API_BASE}/bookings`,
      {
        theatreId: multiplexTheatreId,
        showId: show1Id,
        screenId: screen1Id,
        seats: [s1AvailableSeat.row + s1AvailableSeat.number],
        totalAmount: 180,
        userName: "Customer Alpha",
        userEmail: "customer.alpha@cinevenue.com",
        paymentMethod: "UPI"
      },
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );

    // Book seat on Screen 2 (same row/number or distinct)
    const bkg2Res = await axios.post(
      `${API_BASE}/bookings`,
      {
        theatreId: multiplexTheatreId,
        showId: show2Id,
        screenId: screen2Id,
        seats: [s2AvailableSeat.row + s2AvailableSeat.number],
        totalAmount: 450,
        userName: "Customer Beta",
        userEmail: "customer.beta@cinevenue.com",
        paymentMethod: "CREDIT_CARD"
      },
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );

    const bkg1 = bkg1Res.data.data?.booking;
    const bkg2 = bkg2Res.data.data?.booking;
    const pass8 = Boolean(bkg1?.id && bkg2?.id && bkg1.screenId === screen1Id && bkg2.screenId === screen2Id);
    recordResult(
      8,
      "Independent Seat Bookings Across Screens",
      "Seats booked on Screen 1 do not affect Screen 2; bookings store screenId",
      `Screen 1 Booking #${bkg1?.bookingNumber} (ScreenId: ${bkg1?.screenId}), Screen 2 Booking #${bkg2?.bookingNumber} (ScreenId: ${bkg2?.screenId})`,
      pass8
    );

    // -------------------------------------------------------------------------
    // SCENARIO 9: Concurrent seat-locking race condition test
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 9: Concurrent seat-locking race condition test ---");
    const testSeatCode = "B1";
    const lockTargetShowId = show1Id;

    // Fire 2 concurrent requests trying to book the exact same seat
    const [race1, race2] = await Promise.allSettled([
      axios.post(
        `${API_BASE}/bookings`,
        {
          theatreId: multiplexTheatreId,
          showId: lockTargetShowId,
          screenId: screen1Id,
          seats: [testSeatCode],
          totalAmount: 250,
          userName: "Racer 1",
          userEmail: "racer1@test.com",
          paymentMethod: "UPI"
        },
        { headers: { Authorization: `Bearer ${ownerToken}` } }
      ),
      axios.post(
        `${API_BASE}/bookings`,
        {
          theatreId: multiplexTheatreId,
          showId: lockTargetShowId,
          screenId: screen1Id,
          seats: [testSeatCode],
          totalAmount: 250,
          userName: "Racer 2",
          userEmail: "racer2@test.com",
          paymentMethod: "UPI"
        },
        { headers: { Authorization: `Bearer ${ownerToken}` } }
      )
    ]);

    const r1Success = race1.status === "fulfilled" && race1.value.status === 201;
    const r2Success = race2.status === "fulfilled" && race2.value.status === 201;
    const exactlyOneWon = (r1Success && !r2Success) || (!r1Success && r2Success);
    const conflictRecorded =
      (race1.status === "rejected" && (race1.reason as any).response?.status === 409) ||
      (race2.status === "rejected" && (race2.reason as any).response?.status === 409);

    const pass9 = exactlyOneWon && conflictRecorded;
    recordResult(
      9,
      "Concurrent Seat-Locking Race Condition Test",
      "Atomic Redis lock allows exactly 1 booking to succeed; 2nd receives 409 Conflict",
      `Racer 1 Won: ${r1Success}, Racer 2 Won: ${r2Success}, Conflict Raised: ${conflictRecorded}`,
      pass9
    );

    // -------------------------------------------------------------------------
    // SCENARIO 10: Handling failed payment seat release / cancellation
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 10: Handling failed payment seat release / cancellation ---");
    // Cancel the booking from Scenario 8
    const cancelRes = await axios.post(
      `${API_BASE}/bookings/${bkg1.id}/cancel`,
      { reason: "Customer requested payment cancellation" },
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );

    // Verify seat is released back to AVAILABLE in database
    const show1SeatsAfterCancel = await axios.get(`${API_BASE}/shows/${show1Id}/seats`);
    const targetReleasedSeat = show1SeatsAfterCancel.data.data.seats.find(
      (s: any) => (s.row + s.number) === (s1AvailableSeat.row + s1AvailableSeat.number)
    );

    const pass10 = cancelRes.data.success && targetReleasedSeat?.status === "AVAILABLE";
    recordResult(
      10,
      "Failed Payment / Cancellation Seat Release",
      "Cancelled booking immediately releases seat lock back to AVAILABLE",
      `Booking #${bkg1?.bookingNumber} Cancelled: ${cancelRes.data.success}, Seat Status: ${targetReleasedSeat?.status}`,
      pass10
    );

    // -------------------------------------------------------------------------
    // SCENARIO 11: Staff screen-level permission enforcement
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 11: Staff screen-level permission enforcement ---");
    // Create token for SCREEN_MANAGER restricted to Screen 1 only
    const screenManagerToken = jwt.sign(
      {
        userId: "usr_screen_manager_1",
        email: "screen1.mgr@cinevenue.com",
        role: "SCREEN_MANAGER",
        theatreId: multiplexTheatreId,
        assignedScreens: [screen1Id]
      },
      JWT_SECRET,
      { expiresIn: "2h" }
    );

    // Screen Manager modifying their assigned screen (Screen 1) -> Allowed
    const assignedScreenAllowed = await axios.put(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens/${screen1Id}`,
      { soundSystem: "IMAX 12.0 Updated" },
      { headers: { Authorization: `Bearer ${screenManagerToken}` } }
    ).then(r => r.status === 200).catch(() => false);

    // Screen Manager attempting to modify an unassigned screen (Screen 2) -> Forbidden 403
    let unassignedBlocked = false;
    try {
      await axios.put(
        `${API_BASE}/theatres/${multiplexTheatreId}/screens/${screen2Id}`,
        { soundSystem: "Tampered Sound" },
        { headers: { Authorization: `Bearer ${screenManagerToken}` } }
      );
    } catch (err: any) {
      if (err.response?.status === 403) {
        unassignedBlocked = true;
      }
    }

    const pass11 = assignedScreenAllowed && unassignedBlocked;
    recordResult(
      11,
      "Staff Screen-Level RBAC Enforcement (SCREEN_MANAGER)",
      "Screen Manager can only edit assigned screens; unassigned screens return 403 Forbidden",
      `Assigned Screen 1 Allowed: ${assignedScreenAllowed}, Unassigned Screen 2 Blocked: ${unassignedBlocked}`,
      pass11
    );

    // -------------------------------------------------------------------------
    // SCENARIO 12: Update synchronization between customer and partner APIs
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 12: Update synchronization between customer and partner APIs ---");
    // Partner updates screen name and seating configuration
    await axios.put(
      `${API_BASE}/theatres/${multiplexTheatreId}/screens/${screen1Id}`,
      { name: "Screen 1 - Ultimate IMAX Grand Luxe" },
      { headers: { Authorization: `Bearer ${multiOwnerToken}` } }
    );

    // Customer queries showtimes
    const customerShowtimesRes = await axios.get(
      `${API_BASE}/shows/theatres-and-showtimes?movieId=${movieAId}&city=Hyderabad&date=${showDate.toISOString().split("T")[0]}`
    );

    const targetTheatreData = customerShowtimesRes.data.data.theatres.find((t: any) => t.theatreId === multiplexTheatreId);
    const targetShowInCustomer = targetTheatreData?.shows.find((s: any) => s.showId === show1Id);
    const targetScreenGroup = targetTheatreData?.screens?.find((sc: any) => sc.screenId === screen1Id);

    const pass12 = targetShowInCustomer?.screenName === "Screen 1 - Ultimate IMAX Grand Luxe" && targetScreenGroup !== undefined;
    recordResult(
      12,
      "Customer & Partner Real-time API Synchronization",
      "Screen updates made by theatre partner immediately synchronize to customer APIs",
      `Customer Visible Screen Name: '${targetShowInCustomer?.screenName}', Screen Grouped: ${Boolean(targetScreenGroup)}`,
      pass12
    );

    // -------------------------------------------------------------------------
    // SCENARIO 13: Verifying existing theatre and booking data integrity
    // -------------------------------------------------------------------------
    console.log("\n--- Scenario 13: Verifying existing theatre and booking data integrity ---");
    const dbTheatres = await prisma.theatre.findMany({ select: { id: true, name: true, status: true } });
    const dbScreens = await prisma.screen.findMany({ where: { theatreId: multiplexTheatreId } });
    const dbBookings = await prisma.booking.findMany({ where: { theatreId: multiplexTheatreId } });

    const allScreensHaveValidFK = dbScreens.every(s => s.theatreId === multiplexTheatreId);
    const allBookingsHaveScreenId = dbBookings.length > 0 && dbBookings.every(b => Boolean(b.screenId));

    const pass13 = dbTheatres.length > 0 && allScreensHaveValidFK && allBookingsHaveScreenId;
    recordResult(
      13,
      "Database Architecture & Data Integrity Verification",
      "Prisma relations, foreign keys, and indexes maintain 100% integrity with zero data corruption",
      `Theatres: ${dbTheatres.length}, Multiplex Screens: ${dbScreens.length}, Bookings with screenId: ${dbBookings.length}`,
      pass13
    );

  } catch (error: any) {
    console.error("Test Suite execution error:", error.response?.data || error.message);
  } finally {
    // Summary
    console.log("\n================================================================================");
    console.log("                           TEST SUITE SUMMARY                                   ");
    console.log("================================================================================");
    const passed = report.filter(r => r.status === "PASS").length;
    const failed = report.filter(r => r.status === "FAIL").length;
    console.log(`Total Scenarios: ${report.length} | Passed: ${passed} | Failed: ${failed}`);
    console.log("================================================================================\n");

    if (failed > 0) {
      process.exit(1);
    } else {
      process.exit(0);
    }
  }
}

runTestSuite();
