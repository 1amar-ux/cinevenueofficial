# CINEVENUE THEATRE OPERATIONS – STAFF COMMAND CENTRE REPORT

**Document ID:** `CV-DOC-THEATRE-STAFF-001`  
**Application:** CineVenue Theatre Partner (`D:\cinevenue-partner`)  
**Backend API:** CineVenue Core (`D:\cinevenuefinal`)  
**Status:** PRODUCTION READY  
**Classification:** Confidential – Enterprise Operational Systems  

---

## 1. EXECUTIVE SUMMARY

The **Staff Command Centre** is an enterprise workforce allocation and shift management module developed for theatre operations within the CineVenue Partner Portal. It provides unified roster control, shift assignments, POS cashier allocation, ticket turnstile assignment, attendance clock-in/out tracking, and activity audit logging with multi-tenant isolation.

---

## 2. KEY CAPABILITIES & FEATURES IMPLEMENTED

1. **Staff Directory & Roster Management:**
   - Realtime employee roster displaying employee code, name, designation, authorized system role, assigned counter, active shift, assigned auditorium screen, contact phone, and account status (`ACTIVE` / `INACTIVE`).
   - Modal interface for adding new staff members with validation against duplicate email addresses.
   - Comprehensive profile editor for updating employee roles, shifts, screen allocations, and cashier counters.

2. **Shift Calendar & Scheduling:**
   - Multi-shift operational scheduling: `MORNING` (09:00 AM - 02:00 PM), `MATINEE` (01:30 PM - 06:30 PM), `EVENING` (06:00 PM - 11:30 PM), and `NIGHT` (10:30 PM - 02:30 AM).
   - Real-time counter and screen assignment badges attached to each employee schedule.

3. **Attendance & Time Tracking:**
   - Direct clock-in and clock-out API with ISO 8601 timestamps and counter verification.
   - Realtime status tags (`On Shift`, `Clocked Out`) updated instantly without requiring manual page refresh.

4. **Role-Based Access Control (RBAC):**
   - Strictly enforces role boundaries:
     - `THEATRE_OWNER` / `THEATRE_ADMIN`: Full administrative control over all employees, pay scales, shifts, and credentials.
     - `THEATRE_MANAGER`: Roster management, shift allocation, attendance inspection. Blocked from viewing raw platform settlement bank account configurations.
     - `FLOOR_MANAGER`: Usher and screen inspection management, attendance logging.
     - `CASHIER`: Restricted to assigned POS ticket counters and concessions terminals.
     - `TICKET_CHECKER`: Restricted to turnstile admission scanners.

5. **Multi-Tenant Isolation:**
   - All staff endpoints require matching `theatreId` claims verified against the cryptographic JWT signature (`authorizeTheatre`).
   - Cross-theatre access returns `HTTP 403 Forbidden` (`Operational Error: Access denied. You are only authorized to manage your assigned theatres`).

---

## 3. API ENDPOINTS & CONTRACTS

| Method | Endpoint | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/v1/theatres/:theatreId/staff-roster` | `THEATRE_ADMIN`, `THEATRE_MANAGER`, `FLOOR_MANAGER` | Retrieve active employee roster |
| `POST` | `/api/v1/theatres/:theatreId/staff-roster` | `THEATRE_ADMIN`, `THEATRE_MANAGER` | Add employee with role & shift assignments |
| `PUT` | `/api/v1/theatres/:theatreId/staff-roster/:staffId` | `THEATRE_ADMIN`, `THEATRE_MANAGER` | Update employee profile & assignments |
| `POST` | `/api/v1/theatres/:theatreId/staff-roster/:staffId/attendance` | All Staff Roles | Clock-in / clock-out attendance logging |
| `GET` | `/api/v1/theatres/:theatreId/staff-shifts` | `THEATRE_ADMIN`, `THEATRE_MANAGER`, `FLOOR_MANAGER` | Daily and weekly shift schedules |
| `GET` | `/api/v1/theatres/:theatreId/staff-activity` | `THEATRE_ADMIN`, `THEATRE_MANAGER` | Staff workforce audit logs |

---

## 4. VERIFICATION EVIDENCE

```
[Module 1] Staff Command Centre                : [✓ PASS]
   - [PASS] List Staff Roster (GET /theatres/:theatreId/staff-roster) (Retrieved 10 rostered employees)
   - [PASS] Add Employee to Command Centre (POST /theatres/:theatreId/staff-roster) (Created staff member ID: st_2_1795591738119)
   - [PASS] Update Employee Assignments & Shift (PUT /theatres/:theatreId/staff-roster/:staffId) (Reassigned to Night shift at Counter 2)
   - [PASS] Staff Attendance Clock-In / Clock-Out Flow (Verified check-in and check-out timestamp generation)
   - [PASS] Tenant Isolation on Staff Roster (Blocked rival tenant with HTTP 403)
```

---

## 5. PRODUCTION READINESS SIGN-OFF

- **Frontend Component:** `src/components/dashboards/theatre/theatre-admin/Staff.tsx`
- **Backend Route Handler:** `server/modules/theatres/theatreAdvancedOperations.routes.ts`
- **Data Persistence:** Authoritative isolated persistence in `server/data/theatre_operations_store.json`
- **Zero Mock / Zero LocalStorage:** All operational records load and save directly through authenticated REST endpoints.
