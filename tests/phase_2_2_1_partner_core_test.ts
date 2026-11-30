import axios from "axios";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";

const stagingEnvPath = path.resolve(process.cwd(), ".env.staging");
const stagingConfig = dotenv.parse(fs.readFileSync(stagingEnvPath));

const API_BASE = "http://localhost:3000/api";
const STAGING_JWT_SECRET = stagingConfig.JWT_ACCESS_SECRET;

// Partner Token for Theatre 2 (IMAX Prasads)
const partnerToken = jwt.sign(
  {
    userId: "usr_partner_staging_01",
    email: "theatre.partner@prasads.com",
    role: "THEATRE_ADMIN",
    theatreId: "th_2"
  },
  STAGING_JWT_SECRET,
  { expiresIn: "1h" }
);

interface TestResult {
  step: string;
  status: "PASSED" | "FAILED" | "BLOCKED";
  httpStatus?: number;
  details: string;
}

const results: TestResult[] = [];

function record(step: string, status: "PASSED" | "FAILED" | "BLOCKED", details: string, httpStatus?: number) {
  results.push({ step, status, httpStatus, details });
  console.log(`[${status}] ${step} (HTTP ${httpStatus || "N/A"}): ${details}`);
}

async function runPartnerCoreIntegration() {
  console.log("======================================================================");
  console.log("CINEVENUE PHASE 2.2.1 – PARTNER-TO-CORE INTEGRATION TEST SUITE");
  console.log("======================================================================\n");

  // 1. Partner reaches Core API to retrieve authorized theatre info
  let initialScreensCount = 0;
  try {
    const res = await axios.get(`${API_BASE}/theatres/th_2/screens`, {
      headers: { Authorization: `Bearer ${partnerToken}` },
      validateStatus: () => true
    });

    if (res.status === 200 && res.data?.success) {
      const screens = res.data?.data?.screens || [];
      initialScreensCount = screens.length;
      record(
        "1. Partner Authorized Theatre Read",
        "PASSED",
        `Successfully retrieved ${initialScreensCount} screens for authorized venue 'th_2' (IMAX Prasads).`,
        res.status
      );
    } else {
      record("1. Partner Authorized Theatre Read", "FAILED", `Failed to read authorized venue: ${JSON.stringify(res.data)}`, res.status);
    }
  } catch (err: any) {
    record("1. Partner Authorized Theatre Read", "FAILED", err.message);
  }

  // 2. Partner attempts to read UNAUTHORIZED theatre (th_3 - Cinepolis GVK)
  try {
    const res = await axios.get(`${API_BASE}/theatres/th_3/screens`, {
      headers: { Authorization: `Bearer ${partnerToken}` },
      validateStatus: () => true
    });

    if (res.status === 403) {
      record(
        "2. Partner Unauthorized Theatre Boundary",
        "PASSED",
        `Cross-theatre access blocked with HTTP 403: "${res.data?.error || res.data?.message}"`,
        res.status
      );
    } else {
      record("2. Partner Unauthorized Theatre Boundary", "FAILED", `Expected 403 Forbidden, got ${res.status}`, res.status);
    }
  } catch (err: any) {
    record("2. Partner Unauthorized Theatre Boundary", "FAILED", err.message);
  }

  // 3. Partner Authorized Write Operation: Create isolated test screen
  const testScreenName = `STAGING_TEST_SCREEN_${Date.now()}`;
  let createdScreenId: string | null = null;

  try {
    const createRes = await axios.post(
      `${API_BASE}/theatres/th_2/screens`,
      { name: testScreenName, capacity: 120 },
      {
        headers: { Authorization: `Bearer ${partnerToken}` },
        validateStatus: () => true
      }
    );

    if (createRes.status === 201 && createRes.data?.success) {
      createdScreenId = createRes.data?.data?.screen?.id;
      record(
        "3. Partner Authorized Write (Create Screen)",
        "PASSED",
        `Created isolated test screen '${testScreenName}' (ID: ${createdScreenId}) under venue 'th_2'.`,
        createRes.status
      );
    } else {
      record("3. Partner Authorized Write (Create Screen)", "FAILED", `Failed: ${JSON.stringify(createRes.data)}`, createRes.status);
    }
  } catch (err: any) {
    record("3. Partner Authorized Write (Create Screen)", "FAILED", err.message);
  }

  // 4. Confirm new record appears in Core view & no duplicate is created
  if (createdScreenId) {
    try {
      const verifyRes = await axios.get(`${API_BASE}/theatres/th_2/screens`, {
        headers: { Authorization: `Bearer ${partnerToken}` },
        validateStatus: () => true
      });

      const updatedScreens = verifyRes.data?.data?.screens || [];
      const foundMatch = updatedScreens.filter((s: any) => s.name === testScreenName);

      if (foundMatch.length === 1) {
        record(
          "4. Core Reflection & No Duplicates",
          "PASSED",
          `Test screen '${testScreenName}' appears exactly ONCE in Core listing (Total screens: ${updatedScreens.length}).`,
          verifyRes.status
        );
      } else {
        record(
          "4. Core Reflection & No Duplicates",
          "FAILED",
          `Expected exactly 1 match for '${testScreenName}', found ${foundMatch.length}.`,
          verifyRes.status
        );
      }
    } catch (err: any) {
      record("4. Core Reflection & No Duplicates", "FAILED", err.message);
    }

    // 5. Clean up isolated test record to leave database clean
    try {
      const deleteRes = await axios.delete(`${API_BASE}/theatres/th_2/screens/${createdScreenId}`, {
        headers: { Authorization: `Bearer ${partnerToken}` },
        validateStatus: () => true
      });

      if (deleteRes.status === 200 && deleteRes.data?.success) {
        record(
          "5. Test Record Clean-up",
          "PASSED",
          `Isolated test screen '${createdScreenId}' deleted successfully to preserve clean DB state.`,
          deleteRes.status
        );
      } else {
        record("5. Test Record Clean-up", "FAILED", `Delete returned status ${deleteRes.status}`, deleteRes.status);
      }
    } catch (err: any) {
      record("5. Test Record Clean-up", "FAILED", err.message);
    }
  }

  console.log("\n======================================================================");
  const passed = results.filter(r => r.status === "PASSED").length;
  console.log(`PARTNER-TO-CORE INTEGRATION: ${passed} / ${results.length} CHECKS PASSED`);
  console.log("======================================================================\n");
}

runPartnerCoreIntegration().catch(console.error);
