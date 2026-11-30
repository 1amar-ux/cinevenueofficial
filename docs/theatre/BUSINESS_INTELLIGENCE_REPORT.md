# CINEVENUE THEATRE OPERATIONS – BUSINESS INTELLIGENCE & ANALYTICS REPORT

**Document ID:** `CV-DOC-THEATRE-BI-005`  
**Application:** CineVenue Theatre Partner (`D:\cinevenue-partner`)  
**Backend API:** CineVenue Core (`D:\cinevenuefinal`)  
**Status:** PRODUCTION READY  
**Classification:** Confidential – Business Intelligence & Commercial Yield  

---

## 1. EXECUTIVE SUMMARY

The **Business Intelligence & Analytics Centre** delivers enterprise commercial intelligence, box-office yield analysis, daypart peak distribution, auditorium screen utilization rates, Average Ticket Price (ATP) tracking, and channel performance comparison (Online Apps vs POS Box Office).

---

## 2. METRIC FORMULAS & CALCULATION ENGINE

1. **Average Ticket Price (ATP):**
   $$\text{ATP} = \frac{\text{Gross Revenue}}{\text{Total Paid Tickets Admitted}}$$

2. **Occupancy Rate (%):**
   $$\text{Occupancy Rate} = \frac{\sum \text{Booked Seats}}{\sum \text{Screen Capacity} \times \text{Total Scheduled Shows}} \times 100$$

3. **Cancellation & Refund Rate (%):**
   $$\text{Cancellation Rate} = \frac{\text{Cancelled Bookings}}{\text{Total Booking Requests}} \times 100$$

4. **Channel Sales Split:**
   $$\text{Online Share (\%)} = \frac{\text{Online Revenue}}{\text{Gross Revenue}} \times 100, \quad \text{POS Share (\%)} = \frac{\text{POS Revenue}}{\text{Gross Revenue}} \times 100$$

---

## 3. KEY CAPABILITIES & ANALYTIC VIEWS

1. **Multi-Dimensional KPI Cards:**
   - Gross Box Office Collections (₹).
   - Total Tickets Sold.
   - Weighted Average Ticket Price (ATP).
   - Average Auditorium Occupancy (%).
   - Online Web/App Share (₹).
   - Box-Office Counter POS Share (₹).

2. **Movie Performance Leaderboard:**
   - Real-time ranking of running movie experiences ordered by gross revenue, tickets admitted, and box-office contribution percentage.

3. **Daily Revenue Trajectory:**
   - 7-day revenue and admissions trend bar representations showing day-over-day growth.

4. **Auditorium Screen Yield & Utilization:**
   - Comparative screen metrics displaying Screen Name, Format (`IMAX Laser 4K`, `Dolby Atmos`), Total Capacity, Number of Shows Screened, Revenue Generated, and Fill Rate Percentage.

5. **Daypart Peak Hours Distribution:**
   - Admissions and revenue segmented by cinema dayparts: `Morning` (< 12:00 PM), `Matinee` (12:00 PM - 04:00 PM), `Evening` (04:00 PM - 08:00 PM), and `Night` (> 08:00 PM).

6. **Seat Tier Preference Breakdown:**
   - Revenue and percentage share across seating tiers: `VIP Recliner`, `Prime Lounger`, and `Classic Club`.

7. **Audited Statement CSV Download:**
   - Downloadable CSV report with complete metric timestamps and venue metadata.

---

## 4. API ENDPOINTS & CONTRACTS

| Method | Endpoint | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/v1/theatres/:theatreId/bi-analytics` | `THEATRE_ADMIN`, `THEATRE_MANAGER`, `SUPER_ADMIN` | Multi-dimensional commercial analytics query |

---

## 5. VERIFICATION EVIDENCE

```
[Module 5] Business Intelligence & Analytics   : [✓ PASS]
   - [PASS] Enriched Multi-Dimensional BI Query (GET /theatres/:theatreId/bi-analytics) (Total Gross: ₹7673.04, ATP: ₹192, Occupancy: 74.2%)
   - [PASS] Movie Performance Leaderboard & Screen Yield (1 movies and 1 auditoriums indexed)
   - [PASS] Showtime Daypart Distribution & Channel Split (Online Rev: ₹7673.04, POS Rev: ₹0)
```

---

## 6. PRODUCTION READINESS SIGN-OFF

- **Frontend Component:** `src/components/dashboards/theatre/theatre-admin/Reports.tsx`
- **Backend Route Handler:** `server/modules/theatres/theatreAdvancedOperations.routes.ts`
- **Database Tables Queried:** `Booking`, `Show`, `Movie`, `Screen`, `Payment`
- **Zero Mock / Zero LocalStorage:** Authoritative calculations executed on live database records.
