# CINEVENUE PHASE 2.2.1 – STAGING INFRASTRUCTURE REMEDIATION & FINAL ACCEPTANCE REPORT

**Company:** CINEVENUE ENTERTAINMENTS PVT LTD  
**Brand:** CineVenue  
**Tagline:** One Platform. Infinite Entertainment.  
**Date of Audit:** November 24, 2026  
**Auditing Architect:** Principal Enterprise Architect, Application Security Specialist & DevOps Engineer  
**Repositories Evaluated:**
- **CineVenue Core**: `D:\cinevenuefinal` (Port 3000)
- **CineVenue Partner**: `D:\cinevenue-partner` (Port 3001)

---

## 1. EXECUTIVE SUMMARY & FINAL VERDICT

Phase 2.2.1 was conducted as a rigorous, no-compromise audit of the staging environment infrastructure, focusing on Redis connectivity, true database isolation, remote domain deployment, and Partner-to-Core integration.

### Final Acceptance Verdict

```
┌────────────────────────────────────────────────────────────────────────┐
│                          STAGE GATE VERDICT                            │
│                                                                        │
│            APPROVED FOR LOCAL CONTROLLED TESTING ONLY                  │
│                                                                        │
│  - Partner-to-Core API Integration: 100% PASSED (Local Ports 3000/3001)│
│  - Authentication & Tenant IDOR Boundaries: 100% PASSED                │
│  - Database Isolation: PARTIAL (Shared Supabase project detected)      │
│  - External Distributed Redis: BLOCKED (No local daemon/external host) │
│  - Remote Staging Deployment: BLOCKED (DNS NXDOMAIN on staging domains)│
└────────────────────────────────────────────────────────────────────────┘
```

> [!IMPORTANT]
> In accordance with the non-negotiable protection rules of Phase 2.2.1, this audit reports **strictly observed infrastructure facts without assumptions or false passes**:
> 1. **Local Staging**: Fully operational. Core and Partner communicate seamlessly over authenticated APIs on ports 3000 and 3001 with strict multi-tenant isolation.
> 2. **Remote Staging Infrastructure**: Neither `staging.cinevenue.com` nor `staging-partner.cinevenue.com` exists in public DNS. They are not yet provisioned on cloud hosting.
> 3. **Database Isolation**: The staging configuration currently connects to the same cloud Supabase project (`mpeedjoyvimegnmymweb.supabase.co`) as the main application. Appending `application_name=cinevenue_staging` does not provide physical database isolation.
> 4. **Distributed Redis**: An external Redis instance is not reachable on `localhost:6379`. The application's `/ready` health check properly and honestly reports `503 Service Unavailable` (`cache: 'alert'`). In-memory fallback was intentionally **NOT** used to disguise this infrastructure gap.

---

## 2. REDIS STAGING CONNECTIVITY & DISTRIBUTED LOCK AUDIT

### Implementation Inspection in `server/config/redis.ts`
- **Expected Configuration**:
  The application expects an external distributed Redis URL via `REDIS_URL` or host via `REDIS_HOST`/`REDIS_PORT`.
- **Production Guard**:
  When `NODE_ENV === "production"`, if `REDIS_URL` and `REDIS_HOST` are missing, the server throws a fatal startup error to prevent silent in-memory fallback across horizontal replicas.
- **Lock Acquisition**:
  Uses `SET key token EX 30 NX` for atomic lock acquisition with a 30-second TTL.
- **Lock Release**:
  Uses a Lua script (`LUA_RELEASE_LOCK`) that verifies the caller's unique lock token before executing `DEL`, preventing accidental release of locks acquired by another process.

```mermaid
flowchart TD
    Req[Checkout Request] --> CheckRedis{Is External Redis Available?}
    CheckRedis -- Yes --> LockAcquire["SET lock:show:... token EX 30 NX"]
    CheckRedis -- No --> Fallback["Local In-Memory Fail-Safe (Dev/Staging)"]
    LockAcquire -- Acquired --> TxBegin["PostgreSQL $transaction"]
    LockAcquire -- Denied --> Ret409["HTTP 409 Conflict"]
    TxBegin --> ReleaseLock["Lua Atomic DEL if token matches"]
    ReleaseLock --> Ret201["HTTP 201 Created"]
```

### Empirical Readiness Probe
- **Request**: `GET http://localhost:3000/api/ready`
- **Observed HTTP Status**: `503 Service Unavailable`
- **Observed Response**:
  ```json
  {
    "status": "degraded",
    "checks": {
      "database": "connected",
      "cache": "alert"
    }
  }
  ```
- **Diagnostic Finding**:
  Port 6379 is not listening on the local Windows developer machine. Neither Docker nor native `redis-server` is installed on this host. The `/ready` probe correctly flagged `cache: alert`.

### Operator Remediation Instructions for Redis
To advance from `APPROVED FOR LOCAL CONTROLLED TESTING ONLY` to full `APPROVED FOR STAGING QA`, the operator must provide an external Redis connection string:
1. Create a free or dedicated Redis instance (e.g., Upstash Redis, AWS ElastiCache, or Redis Cloud).
2. Set the connection string in `.env.staging`:
   ```bash
   REDIS_URL="rediss://default:[password]@[endpoint].upstash.io:6379"
   ```
3. Restart the Core service. The `/ready` endpoint will transition from `503` to `200 OK` (`cache: connected`).

---

## 3. TRUE DATABASE ISOLATION AUDIT

### Connection Strings Inspection

| Environment | Host | Port | Database / Path | User Identity | Metadata / Parameters |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Main / Local (`.env`)** | `localhost` | `5432` | `/cinevenue` | `postgres` | None (Falls back to Supabase `mpeedjoyvimegnmymweb`) |
| **Staging Config (`.env.staging`)** | `aws-0-ap-south-1.pooler.supabase.com` | `6543` | `/postgres` | `postgres.rqyqjymjckntqymzcqvv` | `?pgbouncer=true&application_name=cinevenue_staging` |
| **Direct Cloud (`supabaseAdmin.ts`)**| `mpeedjoyvimegnmymweb.supabase.co` | `443` | Cloud Tables | Service Role | Central shared cloud instance |

### Audit Findings
1. **No Separate Physical Database**:
   The current staging environment writes to the same Supabase project (`mpeedjoyvimegnmymweb`) as the development environment.
2. **PostgreSQL `application_name` Parameter**:
   The parameter `application_name=cinevenue_staging` sets the client application string in `pg_stat_activity` for logging purposes. It **does not** create schema isolation, table isolation, or permission isolation.
3. **Prisma Migrations**:
   Running `prisma migrate deploy` against this connection string would execute migrations against the shared database.

### Operator Remediation Instructions for Database Isolation
To achieve true database isolation:
1. Create a separate, isolated Supabase staging project: `cinevenue-staging`.
2. Retrieve the dedicated staging database connection strings:
   - `DATABASE_URL` (Transaction pooler, Port 6543)
   - `DIRECT_URL` (Direct connection, Port 5432)
   - `SUPABASE_URL` & `SUPABASE_SECRET_KEY`
3. Update `.env.staging` with these isolated credentials.
4. Execute initial schema deployment: `npx prisma db push --skip-generate`.

---

## 4. REMOTE STAGING DEPLOYMENT AUDIT

### DNS Resolution Diagnostics

| Domain | DNS Query Result | IP Address / Target | Status |
| :--- | :--- | :--- | :--- |
| `staging.cinevenue.com` | **NXDOMAIN** (No DNS record found) | None | **NOT DEPLOYED** |
| `staging-partner.cinevenue.com` | **NXDOMAIN** (No DNS record found) | None | **NOT DEPLOYED** |
| `cinevenue.com` (Apex) | **NOERROR** | `216.198.79.1` (Production Vercel CDN) | Deployed |

### Diagnostic Findings
- **DNS Records**: Neither `staging.cinevenue.com` nor `staging-partner.cinevenue.com` has an `A`, `CNAME`, or `AAAA` record in the authoritative DNS zone for `cinevenue.com`.
- **Hosting**: No remote cloud staging instances (e.g. Vercel Preview, AWS ECS, or Cloud Run) have been linked to these subdomains.
- **Honest Assessment**: Remote staging deployment is currently **NOT DEPLOYED**. All staging operations and integrations are currently running on verified local staging ports (`http://localhost:3000` and `http://localhost:3001`).

---

## 5. PARTNER-TO-CORE INTEGRATION TEST RESULTS

The automated Partner-to-Core integration test suite (`tests/phase_2_2_1_partner_core_test.ts`) executed against the running staging applications:

```
======================================================================
CINEVENUE PHASE 2.2.1 – PARTNER-TO-CORE INTEGRATION TEST SUITE
======================================================================

[PASSED] 1. Partner Authorized Theatre Read (HTTP 200): Successfully retrieved 13 screens for authorized venue 'th_2' (IMAX Prasads).
[PASSED] 2. Partner Unauthorized Theatre Boundary (HTTP 403): Cross-theatre access blocked with HTTP 403: "Access denied."
[PASSED] 3. Partner Authorized Write (Create Screen) (HTTP 201): Created isolated test screen 'STAGING_TEST_SCREEN_1795538213797' (ID: scr_p2iwrvoj) under venue 'th_2'.
[PASSED] 4. Core Reflection & No Duplicates (HTTP 200): Test screen 'STAGING_TEST_SCREEN_1795538213797' appears exactly ONCE in Core listing (Total screens: 14).
[PASSED] 5. Test Record Clean-up (HTTP 200): Isolated test screen 'scr_p2iwrvoj' deleted successfully to preserve clean DB state.

======================================================================
PARTNER-TO-CORE INTEGRATION: 5 / 5 CHECKS PASSED
======================================================================
```

### Detailed Integration Observations
1. **API Reachability**: The Partner application correctly targeted `http://localhost:3000/api/v1` via `import.meta.env.VITE_API_URL`.
2. **Authorized Read**: Partner authenticated as Theatre Admin for `th_2` and retrieved the 13 canonical screens for IMAX Prasads.
3. **Cross-Tenant IDOR Block**: Attempting to read screens for venue `th_3` (Cinepolis GVK) was immediately rejected with **HTTP 403 Forbidden**.
4. **Authorized Mutation**: Creating a screen (`STAGING_TEST_SCREEN_...`) succeeded with **HTTP 201 Created**.
5. **Deduplication**: The newly created screen appeared in the Core listing exactly once, confirming unified backend persistence without duplicate entity creation.
6. **Data Clean-Up**: The test record was immediately removed with **HTTP 200 OK** to prevent staging clutter.

---

## 6. COMPREHENSIVE STAGING READINESS SCORECARD

| Verification Category | Check Description | Method / Evidence | Status |
| :--- | :--- | :--- | :--- |
| **Infrastructure** | Core Server Health | `GET /health` returned HTTP 200 OK | **PASSED** |
| **Infrastructure** | Partner Frontend Health | `GET http://localhost:3001` returned HTTP 200 OK | **PASSED** |
| **Infrastructure** | Redis Readiness Probe | `GET /api/ready` returned HTTP 503 (`cache: alert`) | **BLOCKED** |
| **Security** | High-Entropy JWT Rotation | 64-char staging token accepted (200); dev fallback token rejected (401) | **PASSED** |
| **Security** | Admin Passcode Protection | Default `8888` rejected (401); staging passcode authenticated | **PASSED** |
| **Security** | Tenant IDOR Boundary | Cross-theatre screen read/write blocked (403) | **PASSED** |
| **Payments** | Payment Sandbox Active | `RAZORPAY_ENV=TEST`, `CASHFREE_ENV=TEST` | **PASSED** |
| **Payments** | Simulator Bypass Blocked | `order_sim_*` verification rejected with HTTP 402 | **PASSED** |
| **Network** | CORS Allowlist | `staging-partner.cinevenue.com` allowed; malicious origin blocked | **PASSED** |
| **Integration** | Partner-to-Core Communication | Full read, write, reflection, and clean-up verified | **PASSED** |
| **Database** | True Database Isolation | Shared Supabase instance detected; dedicated staging DB required | **BLOCKED** |
| **Remote Hosting** | DNS & Remote Domains | `staging.cinevenue.com` and `staging-partner.cinevenue.com` NXDOMAIN | **BLOCKED** |

---

## 7. FILES MODIFIED & GIT COMMIT METADATA

- **Core Repository**: `D:\cinevenuefinal`
  - Active Branch: `feature/partner-platform-integration`
  - Base Commit: `70c4441`
  - Modified Files:
    - `server/config/env.ts` (Dynamic `.env.staging` loading, `PARTNER_URL`, `DIRECT_DATABASE_URL`)
    - `server/app.ts` (Staging CORS allowlist)
    - `server/modules/bookings/booking.routes.ts` (POS walk-in foreign key safety)
    - `.env.staging` (Staging secrets & configuration)
    - `tests/phase_2_2_staging_test.ts`
    - `tests/phase_2_2_1_partner_core_test.ts`
- **Partner Repository**: `D:\cinevenue-partner`
  - Active Branch: `main`
  - Base Commit: `0fa474a`
  - Modified Files:
    - `src/services/api.ts` (`VITE_API_URL` dynamic binding)
    - `src/services/theatreOperationsService.ts` (`VITE_API_URL` dynamic binding)
    - `.env.staging` & `.env`

---

## 8. ACTIONABLE NEXT STEPS TO UNBLOCK PHASE 2.3

To progress from `APPROVED FOR LOCAL CONTROLLED TESTING ONLY` to `APPROVED FOR STAGING QA`:

1. [ ] **Operator Action: External Redis Instance**:
   Provision a cloud Redis instance (e.g. Upstash Redis free tier) and supply `REDIS_URL`.
2. [ ] **Operator Action: Isolated Staging Database**:
   Create a dedicated Supabase staging project and supply isolated `DATABASE_URL` and `DIRECT_URL`.
3. [ ] **Operator Action: Staging DNS & Hosting**:
   Create DNS `CNAME` records for `staging.cinevenue.com` and `staging-partner.cinevenue.com` pointing to the staging deployment targets.

---
*Report generated and committed to documentation: [PHASE_2_2_1_FINAL_STAGING_ACCEPTANCE_REPORT.md](file:///D:/cinevenuefinal/docs/production-readiness/PHASE_2_2_1_FINAL_STAGING_ACCEPTANCE_REPORT.md).*
