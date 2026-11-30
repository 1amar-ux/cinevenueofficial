# CINEVENUE PARTNER – PHASE 3.4: POS & BOX OFFICE COUNTER MANAGEMENT REPORT

**Company:** CINEVENUE ENTERTAINMENTS PVT LTD  
**Brand:** CineVenue  
**System:** POS & Physical Box Office Operations (`D:\cinevenue-partner` & `D:\cinevenuefinal`)  
**Date:** November 25, 2026  
**Status:** Completed & Authoritatively Verified  

---

## 1. Executive Summary

Phase 3.4 delivers an enterprise **POS & Counter Management** system designed for high-throughput box-office operations across physical theatre ticket windows.

The module eliminates arbitrary mock seating grids in POS sales, substituting the authoritative canonical screen layout from the Core backend. It enables multi-counter operation (Counter 1, Counter 2, Counter 3), multi-mode payment collection (Cash, UPI, Card), thermal printable receipt generation with QR tokens, and automated end-of-day counter reconciliation.

---

## 2. Architecture & Deliverables

### 2.1 Multi-Counter Operations (`POSManagementTab.tsx`)
Implemented in `D:\cinevenue-partner\src\components\dashboards\theatre\POSManagementTab.tsx`:
- **Counter Switcher:** Seamless switching between `Counter 1 (Main Box Office)`, `Counter 2 (Advance Booking Desk)`, and `Counter 3 (VIP & Member Desk)`.
- **Cashier Attribution:** Each sale is stamped with cashier identity, counter identifier, and timestamp.
- **Authoritative Seat Canvas Integration:** Replaced the static 8x10 mock grid with the canonical auditorium seat map loaded from `GET /api/v1/theatres/:theatreId/screens/:screenId/layout`. Cashiers select physical seats directly on the accurate theatre floor plan.
- **Tender & Payment Modalities:**
  - `CASH`: Automated change calculation (Amount Tendered - Due Amount = Change Due).
  - `UPI`: Generates dynamic QR code for instant UPI payment collection.
  - `CARD`: Terminal transaction reference entry and authorization code recording.

### 2.2 Thermal Printable Receipt & QR Token Preview
- High-contrast, 80mm thermal receipt modal formatted for thermal receipt printers (EPSON ESC/POS standard).
- **Receipt Fields:**
  - Venue Name, Address & GST Registration Number.
  - Booking & Tax Invoice Reference.
  - Show Details: Movie title, Screen/Audi number, Date, and Showtime.
  - Seat List with Individual Category and Price Breakdown.
  - Subtotal, CGST (9%), SGST (9%), and Total Amount Paid.
  - Cashier & Counter Identification.
  - High-density QR code encoding the cryptographic turnstile token for gate scanning.
  - One-click `Print Receipt` action using browser print CSS (`@media print`) optimized for thermal roll printers.

### 2.3 Daily Counter Reconciliation (`GET /theatres/:theatreId/pos/reconciliation`)
- Evaluates box-office transactions by date and physical counter.
- **Audit Metrics:**
  - Gross Collection per counter and venue-wide aggregate.
  - Payment method breakdown: Cash collection, UPI receipts, and Card slips.
  - Transaction count and ticket volume.
  - Automated variance calculation (`Expected vs Declared Cash`).
  - Cashier handover balancing indicator (`BALANCED` / `DISCREPANCY`).

---

## 3. Security & Transaction Integrity

1. **Anti-Double-Booking Protection:** POS checkout calls Core `/bookings` with atomic seat reservation locking. Simultaneous attempts by online users and POS cashiers to select the same seat are resolved with strict FIFO locking—preventing duplicate ticket issuance.
2. **Offline Resilience:** If connection drops during checkout, the universal POS adapter architecture maintains an in-memory journal to prevent ticket loss.
3. **Audit Trail:** Every POS transaction records the cashier user ID, counter station, IP address, and payment method for end-of-shift audits.

---

## 4. Verification Evidence

| Acceptance Criterion | Verification Action | Live Result | Status |
| :--- | :--- | :--- | :--- |
| **Criterion 5: POS Bookings Display** | `GET /theatres/th_2/shows/:id/bookings` | POS bookings verified with counter ID and cashier metadata. | `PASSED` |
| **Criterion 12A: Counter Reconciliation** | `GET /theatres/th_2/pos/reconciliation` | Verified 3 physical counters, collection totals, and balancing status. | `PASSED` |
| **Criterion 12B: Staff Seat Block** | `POST /seats/J12/block` | Seat J12 blocked for auditorium maintenance. | `PASSED` |
| **Criterion 12C: Staff Seat Release** | `POST /seats/J12/release` | Seat J12 released and returned to AVAILABLE status. | `PASSED` |
| **Active Booking Block Rejection** | `POST /seats/:code/block` | Rejects blocking if seat has confirmed upcoming booking. | `PASSED` |
