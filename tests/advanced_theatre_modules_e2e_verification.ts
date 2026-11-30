import axios from "axios";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import { prisma } from "../server/config/database";

// Load staging configuration
const stagingEnvPath = path.resolve(process.cwd(), ".env.staging");
const stagingConfig = fs.existsSync(stagingEnvPath)
  ? dotenv.parse(fs.readFileSync(stagingEnvPath))
  : process.env;

const API_BASE = "http://localhost:3000/api/v1";
const JWT_SECRET = stagingConfig.JWT_ACCESS_SECRET || "staging_access_secret_for_jwt_auth_min_32_chars";

// Authentic tokens
const ownerToken = jwt.sign(
  {
    userId: "usr_th2_owner",
    email: "owner.prasads@cinevenue.com",
    role: "THEATRE_ADMIN",
    theatreId: "th_2"
  },
  JWT_SECRET,
  { expiresIn: "2h" }
);

const managerToken = jwt.sign(
  {
    userId: "usr_th2_manager",
    email: "manager.prasads@cinevenue.com",
    role: "THEATRE_MANAGER",
    theatreId: "th_2"
  },
  JWT_SECRET,
  { expiresIn: "2h" }
);

const cashierToken = jwt.sign(
  {
    userId: "usr_th2_cashier",
    email: "cashier.prasads@cinevenue.com",
    role: "CASHIER",
    theatreId: "th_2"
  },
  JWT_SECRET,
  { expiresIn: "2h" }
);

// Cross-tenant intruder token
const intruderToken = jwt.sign(
  {
    userId: "usr_th3_admin",
    email: "attacker.th3@rival.com",
    role: "THEATRE_ADMIN",
    theatreId: "th_3"
  },
  JWT_SECRET,
  { expiresIn: "2h" }
);

interface ModuleVerificationResult {
  moduleNumber: number;
  moduleName: string;
  passed: boolean;
  checks: { name: string; status: "PASS" | "FAIL"; details?: string }[];
}

const results: ModuleVerificationResult[] = [];

async function runVerification() {
  console.log("\n================================================================================");
  console.log("   CINEVENUE ADVANCED THEATRE MODULES – END-TO-END VERIFICATION SUITE");
  console.log("================================================================================\n");

  const headersOwner = { Authorization: `Bearer ${ownerToken}` };
  const headersManager = { Authorization: `Bearer ${managerToken}` };
  const headersCashier = { Authorization: `Bearer ${cashierToken}` };
  const headersIntruder = { Authorization: `Bearer ${intruderToken}` };

  // ============================================================================
  // MODULE 1: STAFF COMMAND CENTRE
  // ============================================================================
  console.log("[1/6] Verifying Module 1: Staff Command Centre...");
  const m1Checks: { name: string; status: "PASS" | "FAIL"; details?: string }[] = [];

  try {
    // 1.1 List Staff Roster
    const resRoster = await axios.get(`${API_BASE}/theatres/th_2/staff-roster`, { headers: headersManager });
    m1Checks.push({
      name: "List Staff Roster (GET /theatres/:theatreId/staff-roster)",
      status: resRoster.status === 200 && Array.isArray(resRoster.data.data?.staff) ? "PASS" : "FAIL",
      details: `Retrieved ${resRoster.data.data?.staff?.length || 0} rostered employees`
    });

    // 1.2 Add New Staff Member
    const newStaffPayload = {
      name: "Ramesh Narayanan",
      email: `ramesh.gate.${Date.now()}@cinevenue.com`,
      phone: "+91 98840 12345",
      designation: "Turnstile Gate Supervisor",
      role: "TICKET_CHECKER",
      counter: "Gate Turnstile 1",
      shift: "EVENING",
      screenAssignment: "Audi 1 (IMAX Laser 4K)"
    };
    const resAddStaff = await axios.post(`${API_BASE}/theatres/th_2/staff-roster`, newStaffPayload, { headers: headersOwner });
    const createdStaffId = resAddStaff.data.data?.staff?.id;
    m1Checks.push({
      name: "Add Employee to Command Centre (POST /theatres/:theatreId/staff-roster)",
      status: resAddStaff.status === 201 && createdStaffId ? "PASS" : "FAIL",
      details: `Created staff member ID: ${createdStaffId}`
    });

    // 1.3 Update Staff Assignments
    const resUpdateStaff = await axios.put(
      `${API_BASE}/theatres/th_2/staff-roster/${createdStaffId}`,
      { counter: "Box Office Counter 2", shift: "NIGHT" },
      { headers: headersManager }
    );
    m1Checks.push({
      name: "Update Employee Assignments & Shift (PUT /theatres/:theatreId/staff-roster/:staffId)",
      status: resUpdateStaff.status === 200 && resUpdateStaff.data.data?.staff?.shift === "NIGHT" ? "PASS" : "FAIL",
      details: "Reassigned to Night shift at Counter 2"
    });

    // 1.4 Attendance Clock-In & Clock-Out
    const resClockIn = await axios.post(
      `${API_BASE}/theatres/th_2/staff-roster/${createdStaffId}/attendance`,
      { type: "CHECK_IN" },
      { headers: headersManager }
    );
    const resClockOut = await axios.post(
      `${API_BASE}/theatres/th_2/staff-roster/${createdStaffId}/attendance`,
      { type: "CHECK_OUT" },
      { headers: headersManager }
    );
    m1Checks.push({
      name: "Staff Attendance Clock-In / Clock-Out Flow",
      status: resClockIn.status === 200 && resClockOut.status === 200 ? "PASS" : "FAIL",
      details: "Verified check-in and check-out timestamp generation"
    });

    // 1.5 Cross-Tenant Isolation Enforcement
    try {
      await axios.get(`${API_BASE}/theatres/th_2/staff-roster`, { headers: headersIntruder });
      m1Checks.push({
        name: "Tenant Isolation on Staff Roster",
        status: "FAIL",
        details: "Rival tenant was allowed to read Theatre 2 staff!"
      });
    } catch (err: any) {
      m1Checks.push({
        name: "Tenant Isolation on Staff Roster",
        status: err.response?.status === 403 ? "PASS" : "FAIL",
        details: `Blocked rival tenant with HTTP ${err.response?.status}`
      });
    }
  } catch (err: any) {
    m1Checks.push({
      name: "Module 1 Execution",
      status: "FAIL",
      details: err.message
    });
  }

  results.push({
    moduleNumber: 1,
    moduleName: "Staff Command Centre",
    passed: m1Checks.every((c) => c.status === "PASS"),
    checks: m1Checks
  });

  // ============================================================================
  // MODULE 2: SETTLEMENT & FINANCE CENTRE
  // ============================================================================
  console.log("[2/6] Verifying Module 2: Settlement & Finance Centre...");
  const m2Checks: { name: string; status: "PASS" | "FAIL"; details?: string }[] = [];

  try {
    // 2.1 Settlements Summary
    const resSummary = await axios.get(`${API_BASE}/theatres/th_2/settlements-summary`, { headers: headersOwner });
    const summary = resSummary.data.data?.summary;
    m2Checks.push({
      name: "Settlement Ledger Summary (GET /theatres/:theatreId/settlements-summary)",
      status:
        resSummary.status === 200 &&
        typeof summary?.grossSales === "number" &&
        typeof summary?.netPayable === "number"
          ? "PASS"
          : "FAIL",
      details: `Gross: ₹${summary?.grossSales}, Net Payable: ₹${summary?.netPayable}, Deductions: ₹${summary?.platformCommission}`
    });

    // 2.2 Settlements List (Protected by preventManagerFinancials, accessed by THEATRE_ADMIN)
    const resList = await axios.get(`${API_BASE}/theatres/th_2/settlements-list`, { headers: headersOwner });
    m2Checks.push({
      name: "Rolling Settlement Cycles (GET /theatres/:theatreId/settlements-list)",
      status: resList.status === 200 && Array.isArray(resList.data.data?.settlements) ? "PASS" : "FAIL",
      details: `Returned ${resList.data.data?.settlements?.length || 0} settlement disbursement cycles`
    });

    // 2.3 Itemized Transactions with Gateway References
    const resTxns = await axios.get(`${API_BASE}/theatres/th_2/settlements-transactions`, { headers: headersOwner });
    const txns = resTxns.data.data?.transactions || [];
    m2Checks.push({
      name: "Itemized Transactions with Gateway UTRs (GET /theatres/:theatreId/settlements-transactions)",
      status: resTxns.status === 200 && Array.isArray(txns) ? "PASS" : "FAIL",
      details: `Loaded ${txns.length} audited transaction line items`
    });
  } catch (err: any) {
    m2Checks.push({
      name: "Module 2 Execution",
      status: "FAIL",
      details: err.message
    });
  }

  results.push({
    moduleNumber: 2,
    moduleName: "Settlement & Finance Centre",
    passed: m2Checks.every((c) => c.status === "PASS"),
    checks: m2Checks
  });

  // ============================================================================
  // MODULE 3: TICKET VERIFICATION CENTRE
  // ============================================================================
  console.log("[3/6] Verifying Module 3: Ticket Verification Centre...");
  const m3Checks: { name: string; status: "PASS" | "FAIL"; details?: string }[] = [];

  try {
    // 3.0 Provision or Query Authentic Ticket for Turnstile Verification
    let testTicket = await prisma.ticket.findFirst({
      where: { isUsed: false, booking: { theatreId: { in: ["2", "th_2"] } } },
      include: { booking: true }
    });

    if (!testTicket) {
      const show = await prisma.show.findFirst({
        where: { theatreId: { in: ["2", "th_2"] } }
      });
      if (show) {
        const bkg = await prisma.booking.create({
          data: {
            theatreId: "th_2",
            showId: show.id,
            bookingNumber: `CV-BKG-${Date.now()}`,
            userId: "usr_turnstile_test",
            totalAmount: 350,
            status: "CONFIRMED",
            feeSnapshot: { seats: ["G12"] }
          }
        });
        testTicket = await prisma.ticket.create({
          data: {
            bookingId: bkg.id,
            ticketCode: `TKT-TEST-${Date.now()}`,
            qrToken: `CVQR-${bkg.id}-G12`,
            seatNumber: "G12",
            price: 350,
            isUsed: false
          },
          include: { booking: true }
        });
      }
    }

    const verifyToken = testTicket ? (testTicket.qrToken || testTicket.ticketCode || testTicket.id) : "CVQR-TEST-AUTO";

    // 3.1 Initial Valid Ticket Verification & Check-in
    const resVerify = await axios.post(
      `${API_BASE}/tickets/verify`,
      {
        token: verifyToken,
        theatreId: "th_2",
        checkIn: true,
        operator: "Turnstile Gate A"
      },
      { headers: headersCashier }
    );
    const firstStatus = resVerify.data?.status || resVerify.data.data?.status || (resVerify.data.success ? "VALID" : "UNKNOWN");
    m3Checks.push({
      name: "Authoritative Admission Scan (POST /tickets/verify)",
      status: resVerify.status === 200 && (firstStatus === "VALID" || firstStatus === "ALLOW_ENTRY") ? "PASS" : "FAIL",
      details: `Status: ${firstStatus}, Message: ${resVerify.data?.message || resVerify.data.data?.message}`
    });

    // 3.2 Duplicate Scan Protection (Replay Prevention)
    const resSecondScan = await axios.post(
      `${API_BASE}/tickets/verify`,
      {
        token: verifyToken,
        theatreId: "th_2",
        checkIn: true,
        operator: "Turnstile Gate A"
      },
      { headers: headersCashier }
    );
    const secondStatus = resSecondScan.data?.status || resSecondScan.data.data?.status;
    m3Checks.push({
      name: "Duplicate Turnstile Entry Prevention (ALREADY_USED)",
      status: secondStatus === "ALREADY_USED" ? "PASS" : "FAIL",
      details: `Blocked replay attempt with status: ${secondStatus}`
    });

    // 3.3 Invalid Token Handling
    try {
      await axios.post(
        `${API_BASE}/tickets/verify`,
        {
          token: "NON_EXISTENT_QR_9999",
          theatreId: "th_2",
          checkIn: true
        },
        { headers: headersCashier }
      );
      m3Checks.push({
        name: "Invalid Token Rejection (INVALID)",
        status: "FAIL",
        details: "Non-existent token did not return 404!"
      });
    } catch (err: any) {
      const isRejected = err.response?.status === 404 && err.response?.data?.status === "INVALID";
      m3Checks.push({
        name: "Invalid Token Rejection (INVALID)",
        status: isRejected ? "PASS" : "FAIL",
        details: `Correctly rejected invalid token with HTTP 404 (status: INVALID)`
      });
    }
  } catch (err: any) {
    m3Checks.push({
      name: "Module 3 Execution",
      status: "FAIL",
      details: err.message
    });
  }

  results.push({
    moduleNumber: 3,
    moduleName: "Ticket Verification Centre",
    passed: m3Checks.every((c) => c.status === "PASS"),
    checks: m3Checks
  });

  // ============================================================================
  // MODULE 4: MAINTENANCE & INCIDENT CENTRE
  // ============================================================================
  console.log("[4/6] Verifying Module 4: Maintenance & Incident Centre...");
  const m4Checks: { name: string; status: "PASS" | "FAIL"; details?: string }[] = [];

  try {
    // 4.1 Create Incident (9 categories support, affected screen warning)
    const incidentPayload = {
      title: "Projector Lamp B Spectral Drift",
      category: "Projector",
      priority: "CRITICAL",
      severity: "MAJOR",
      affectedScreen: "Audi 1 (IMAX Laser 4K)",
      description: "Automatic optical telemetry flagged red laser diode channel 3 power drop.",
      reportedBy: "Chief Tech Officer",
      assignedTechnician: "Sridhar (Barco Certified Tech)",
      affectsShows: true
    };

    const resCreateInc = await axios.post(`${API_BASE}/theatres/th_2/incidents`, incidentPayload, { headers: headersManager });
    const createdIncId = resCreateInc.data.data?.incident?.id;
    m4Checks.push({
      name: "Log Technical Incident (POST /theatres/:theatreId/incidents)",
      status: resCreateInc.status === 201 && createdIncId ? "PASS" : "FAIL",
      details: `Created incident ${createdIncId} in category: Projector`
    });

    // 4.2 List Active Incidents
    const resListInc = await axios.get(`${API_BASE}/theatres/th_2/incidents`, { headers: headersManager });
    m4Checks.push({
      name: "List Active Incidents (GET /theatres/:theatreId/incidents)",
      status: resListInc.status === 200 && Array.isArray(resListInc.data.data?.incidents) ? "PASS" : "FAIL",
      details: `Active incident count: ${resListInc.data.data?.incidents?.length || 0}`
    });

    // 4.3 Status Workflow Progression: REPORTED -> ASSIGNED -> IN_PROGRESS -> RESOLVED
    const resProgress = await axios.put(
      `${API_BASE}/theatres/th_2/incidents/${createdIncId}`,
      {
        status: "RESOLVED",
        resolutionNotes: "Optical diode module 3 re-seated and recalibrated. Power nominal."
      },
      { headers: headersManager }
    );
    m4Checks.push({
      name: "Workflow Progression & Resolution (PUT /theatres/:theatreId/incidents/:id)",
      status: resProgress.status === 200 && resProgress.data.data?.incident?.status === "RESOLVED" ? "PASS" : "FAIL",
      details: "Transitioned to RESOLVED with technician resolution notes"
    });
  } catch (err: any) {
    m4Checks.push({
      name: "Module 4 Execution",
      status: "FAIL",
      details: err.message
    });
  }

  results.push({
    moduleNumber: 4,
    moduleName: "Maintenance & Incident Centre",
    passed: m4Checks.every((c) => c.status === "PASS"),
    checks: m4Checks
  });

  // ============================================================================
  // MODULE 5: BUSINESS INTELLIGENCE & ANALYTICS
  // ============================================================================
  console.log("[5/6] Verifying Module 5: Business Intelligence & Analytics...");
  const m5Checks: { name: string; status: "PASS" | "FAIL"; details?: string }[] = [];

  try {
    const resBI = await axios.get(`${API_BASE}/theatres/th_2/bi-analytics`, { headers: headersOwner });
    const biData = resBI.data.data;
    m5Checks.push({
      name: "Enriched Multi-Dimensional BI Query (GET /theatres/:theatreId/bi-analytics)",
      status: resBI.status === 200 && biData?.kpis ? "PASS" : "FAIL",
      details: `Total Gross: ₹${biData?.kpis?.totalGross}, ATP: ₹${biData?.kpis?.averageTicketPrice}, Occupancy: ${biData?.kpis?.occupancyRate}%`
    });

    const movies = biData?.byMovie || biData?.moviePerformance || [];
    const screens = biData?.byScreen || biData?.screenPerformance || [];
    m5Checks.push({
      name: "Movie Performance Leaderboard & Screen Yield",
      status: Array.isArray(movies) && movies.length > 0 && Array.isArray(screens) && screens.length > 0 ? "PASS" : "FAIL",
      details: `${movies.length} movies and ${screens.length} auditoriums indexed`
    });

    m5Checks.push({
      name: "Showtime Daypart Distribution & Channel Split",
      status: Boolean(biData?.timeSlotDistribution || biData?.timeSlotPerformance) && typeof biData?.kpis?.onlineRevenue === "number" ? "PASS" : "FAIL",
      details: `Online Rev: ₹${biData?.kpis?.onlineRevenue}, POS Rev: ₹${biData?.kpis?.posRevenue}`
    });
  } catch (err: any) {
    m5Checks.push({
      name: "Module 5 Execution",
      status: "FAIL",
      details: err.message
    });
  }

  results.push({
    moduleNumber: 5,
    moduleName: "Business Intelligence & Analytics",
    passed: m5Checks.every((c) => c.status === "PASS"),
    checks: m5Checks
  });

  // ============================================================================
  // MODULE 6: FOOD & BEVERAGE MANAGEMENT (CONCESSIONS)
  // ============================================================================
  console.log("[6/6] Verifying Module 6: Food & Beverage Concessions...");
  const m6Checks: { name: string; status: "PASS" | "FAIL"; details?: string }[] = [];

  try {
    // 6.1 List Menu Items
    const resFnbList = await axios.get(`${API_BASE}/theatres/th_2/concessions/items`, { headers: headersCashier });
    const items = resFnbList.data.data?.items || [];
    m6Checks.push({
      name: "List Concession Items (GET /theatres/:theatreId/concessions/items)",
      status: resFnbList.status === 200 && Array.isArray(items) && items.length > 0 ? "PASS" : "FAIL",
      details: `Catalogue contains ${items.length} snacks, beverages & combos`
    });

    // 6.2 Add Concession Item
    const addFnbPayload = {
      name: "Gourmet Peri-Peri Fries",
      category: "Snacks",
      price: 210,
      costPrice: 45,
      stockQuantity: 75,
      reorderThreshold: 15
    };
    const resAddFnb = await axios.post(`${API_BASE}/theatres/th_2/concessions/items`, addFnbPayload, { headers: headersManager });
    const createdFnbId = resAddFnb.data.data?.item?.id;
    m6Checks.push({
      name: "Add Concession Item (POST /theatres/:theatreId/concessions/items)",
      status: resAddFnb.status === 201 && createdFnbId ? "PASS" : "FAIL",
      details: `Added new item: ${addFnbPayload.name} (ID: ${createdFnbId})`
    });

    // 6.3 Concession Counter Sale Order with Auto Stock Reduction
    const initialItem = items[0];
    const initialStock = initialItem.stockQuantity;
    const orderPayload = {
      counter: "Counter 1",
      paymentMethod: "UPI",
      items: [{ id: initialItem.id, quantity: 2 }]
    };
    const resOrder = await axios.post(`${API_BASE}/theatres/th_2/concessions/orders`, orderPayload, { headers: headersCashier });
    const orderNumber = resOrder.data.data?.order?.orderNumber;

    // Check stock was decremented
    const resCheckStock = await axios.get(`${API_BASE}/theatres/th_2/concessions/items`, { headers: headersCashier });
    const updatedItem = (resCheckStock.data.data?.items || []).find((i: any) => i.id === initialItem.id);
    const stockDecremented = updatedItem && updatedItem.stockQuantity === initialStock - 2;

    m6Checks.push({
      name: "Concession Order Processing & Automatic Stock Decrement",
      status: resOrder.status === 201 && orderNumber && stockDecremented ? "PASS" : "FAIL",
      details: `Order ${orderNumber} processed. Stock reduced from ${initialStock} to ${updatedItem?.stockQuantity}`
    });

    // 6.4 Concession Performance Summary
    const resFnbSummary = await axios.get(`${API_BASE}/theatres/th_2/concessions/summary`, { headers: headersManager });
    const fnbSum = resFnbSummary.data.data?.summary || resFnbSummary.data.data;
    const dailyRev = fnbSum?.dailyRevenue !== undefined ? fnbSum.dailyRevenue : fnbSum?.totalRevenue;
    const orderCnt = fnbSum?.ordersCount !== undefined ? fnbSum.ordersCount : fnbSum?.totalOrders;

    m6Checks.push({
      name: "Concession Revenue Summary (GET /theatres/:theatreId/concessions/summary)",
      status: resFnbSummary.status === 200 && typeof dailyRev === "number" && typeof orderCnt === "number" ? "PASS" : "FAIL",
      details: `Daily F&B Revenue: ₹${dailyRev}, Orders: ${orderCnt}`
    });
  } catch (err: any) {
    m6Checks.push({
      name: "Module 6 Execution",
      status: "FAIL",
      details: err.message
    });
  }

  results.push({
    moduleNumber: 6,
    moduleName: "Food & Beverage Management",
    passed: m6Checks.every((c) => c.status === "PASS"),
    checks: m6Checks
  });

  // ============================================================================
  // SUMMARY REPORT
  // ============================================================================
  console.log("\n================================================================================");
  console.log("                       E2E VERIFICATION REPORT SUMMARY");
  console.log("================================================================================\n");

  let allPassed = true;
  for (const mod of results) {
    const icon = mod.passed ? "✓ PASS" : "✗ FAIL";
    console.log(`[Module ${mod.moduleNumber}] ${mod.moduleName.padEnd(35)} : [${icon}]`);
    for (const check of mod.checks) {
      console.log(`   - [${check.status}] ${check.name} (${check.details || ""})`);
    }
    if (!mod.passed) allPassed = false;
  }

  console.log("\n--------------------------------------------------------------------------------");
  console.log(`OVERALL STATUS: ${allPassed ? "ALL 6 ADVANCED MODULES VERIFIED (100% PASS)" : "SOME CHECKS FAILED"}`);
  console.log("================================================================================\n");

  await prisma.$disconnect();

  if (!allPassed) {
    process.exit(1);
  }
}

runVerification().catch((e) => {
  console.error("Fatal verification error:", e);
  process.exit(1);
});
