# CINEVENUE PARTNER – PHASE 3.1: LIVE THEATRE OVERVIEW REPORT

**Company:** CINEVENUE ENTERTAINMENTS PVT LTD  
**Brand:** CineVenue  
**System:** CineVenue Partner Operations Dashboard (`D:\cinevenue-partner`) & Core API (`D:\cinevenuefinal`)  
**Date:** November 25, 2026  
**Status:** Completed & Authoritatively Verified  

---

## 1. Executive Summary

Phase 3.1 delivers the authoritative **Live Theatre Overview** module for the CineVenue Partner application. This dashboard replaces placeholder figures and client-side mocks with live, ledger-backed financial and operational data calculated by the Core backend.

All financial metrics strictly adhere to enterprise theatre accounting standards: Gross Box Office, Net Theatre Share, Platform Convenience Fees, GST & Municipal Taxes, and Refunds are segregated and dynamically recalculated based on authorized server-side database records.

---

## 2. Key Architecture & Deliverables

### 2.1 Backend Contract: `GET /api/v1/theatres/:theatreId/dashboard-metrics`
Implemented in `D:\cinevenuefinal\server\modules\theatres\theatre.routes.ts`:
- **Date Boundary Filtering:** Enforces Asia/Kolkata timezone (`UTC+05:30`) boundary parsing for `today`, `yesterday`, `7d`, `30d`, and `custom` date ranges (`from` to `to`).
- **Revenue Segregation:**
  - **Gross Revenue:** Total ticket collection before deductions.
  - **Net Revenue:** Authoritative venue collection after taxes and platform fees.
  - **Platform Convenience Fees:** Total convenience fees collected.
  - **Taxes (GST):** 18% GST on ticket prices.
  - **Refunds:** Amount processed for cancelled or refunded bookings.
- **Channel Segregation:**
  - **Online Bookings:** Online ticket count, gross collection, and convenience fee breakdown.
  - **POS Counter Bookings:** Physical box-office transaction count, cashier attribution, and payment breakdown.
- **Screen-wise Performance:** Total shows, admitted tickets, gross revenue, and occupancy percentages per auditorium screen.
- **Revenue Trends:** Chronological hourly/daily time-series buckets for charting.
- **Live Booking Feed:** The latest 10 transactions with customer privacy controls.

### 2.2 Frontend Implementation: `Dashboard.tsx` & `OverviewTab.tsx`
Implemented in `D:\cinevenue-partner\src\components\dashboards\theatre/`:
- **Interactive Date Filter Pills:** One-click toggles for `Today`, `Yesterday`, `Last 7 Days`, `Last 30 Days`, and `Custom Range` with active gold highlights.
- **KPI Summary Grid:**
  - Today's Gross Revenue (₹) with Net Revenue and Tax tooltips.
  - Admitted Tickets & Active Screen Count.
  - Live Occupancy Gauge with visual target benchmarks.
  - Channel Breakdown Widget (Online vs POS Bar & Revenue Split).
- **Screen-Wise Performance Breakdown:** Progress bars visualizing individual screen capacity utilization and revenue generation.
- **Recent Booking Feed:** Real-time stream displaying patron references, seat codes, booking channel badge (`ONLINE` / `POS`), and status tags.
- **Zero Mock / Hardcoded Offsets:** Completely eliminated arbitrary numerical offsets (`+42800`, `+142`), binding all widgets directly to `theatreOperationsService.getDashboardMetrics()`.

---

## 3. Security & Multi-Tenant Isolation

1. **RBAC Authorization:** Only authenticated users holding `THEATRE_ADMIN`, `THEATRE_MANAGER`, `ADMIN`, or `SUPER_ADMIN` credentials can query dashboard metrics.
2. **Tenant Scoping:** The `authorizeTheatre("theatreId")` middleware enforces that theatre operators cannot query metrics of non-assigned venues. Unauthorized cross-theatre requests return HTTP 403 Forbidden.
3. **Financial Protection:** Floor managers and cashiers are restricted from viewing macro-financial statements, preserving sensitive corporate ledger confidentiality.

---

## 4. Verification Evidence

| Test Step | Target Endpoint | Input Parameters | Expected Result | Live Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Staging Read | `GET /theatres/th_2/dashboard-metrics` | `range=today` (Owner Token) | HTTP 200, Live Ledger Totals | HTTP 200, Gross: ₹0, Occupancy: 0%, Screens: 13 | `PASSED` |
| Range Filter | `GET /theatres/th_2/dashboard-metrics` | `range=7d` (Manager Token) | HTTP 200, 7-Day Window | HTTP 200, Chronological Time Series Loaded | `PASSED` |
| Multi-Tenant Block | `GET /theatres/th_2/dashboard-metrics` | Owner Token (`th_3`) | HTTP 403 Forbidden | HTTP 403 Forbidden (`Access denied to th_2`) | `PASSED` |
