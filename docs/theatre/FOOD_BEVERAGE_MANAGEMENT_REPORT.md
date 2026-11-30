# CINEVENUE THEATRE OPERATIONS – FOOD & BEVERAGE MANAGEMENT REPORT

**Document ID:** `CV-DOC-THEATRE-CONCESSIONS-006`  
**Application:** CineVenue Theatre Partner (`D:\cinevenue-partner`)  
**Backend API:** CineVenue Core (`D:\cinevenuefinal`)  
**Status:** PRODUCTION READY  
**Classification:** Confidential – Concessions & Ancillary Revenue  

---

## 1. EXECUTIVE SUMMARY

The **Food & Beverage (Concessions) Management Centre** provides an independent commercial and inventory control workflow for cinema candy counters, snack bars, beverage fountains, and VIP lounge catering. It operates with its own ledger isolated from movie ticket settlements, features live stock decrement upon sale, alerts managers to low-stock thresholds, and tracks counter-wise POS sales (`Counter 1`, `Counter 2`, `Counter 3`).

---

## 2. KEY CAPABILITIES & FEATURES IMPLEMENTED

1. **Structured Product Catalogue:**
   - Standardized categories: `Popcorn`, `Beverages`, `Snacks`, `Combos`.
   - Comprehensive pricing structure: Retail Price (₹), Wholesale Cost Price (₹), and Margin Percentage.
   - Dynamic availability toggle (`Active` / `Disabled`) to instantly remove 86'd items from customer-facing menus.

2. **Real-time Inventory Control & Low-Stock Alerts:**
   - Every product tracks `stockQuantity` and `reorderThreshold`.
   - Automatic low-stock banner appears whenever stock falls below threshold (e.g. Gourmet Caramel Popcorn: 8 units).
   - Quick stock adjustment controls (+10 / -5 units) with instant backend persistence.

3. **Walk-Up Counter POS Sales Terminal:**
   - High-throughput counter checkout UI supporting `Counter 1`, `Counter 2`, and `Counter 3` allocations.
   - Real-time cart builder with multi-item quantities and instant subtotal calculation.
   - Payment method support: `UPI`, `CASH`, and `CARD`.
   - **Automatic Inventory Decrement:** Completing a sale automatically reduces inventory units on the server, ensuring accurate commissary counts.

4. **Independent Concession Revenue Ledger:**
   - Fully separated from movie ticket revenues, ensuring concession sales do not contaminate box-office distributor percentages or GST entertainment tax brackets.
   - Daily F&B revenue tracking with counter breakdown.

---

## 3. ZERO LOCALSTORAGE ARCHITECTURE

All previous localStorage persistence in `Food.tsx` has been eradicated. All reads, menu additions, stock adjustments, and order recordings interact directly with authenticated Core backend endpoints:

$$\text{User Action} \longrightarrow \text{theatreOperationsService} \longrightarrow \text{REST API} \longrightarrow \text{Authoritative Store}$$

---

## 4. API ENDPOINTS & CONTRACTS

| Method | Endpoint | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/v1/theatres/:theatreId/concessions/items` | `CASHIER`, `FLOOR_MANAGER`, `THEATRE_MANAGER`, `THEATRE_ADMIN` | Retrieve concession menu & inventory stock |
| `POST` | `/api/v1/theatres/:theatreId/concessions/items` | `THEATRE_MANAGER`, `THEATRE_ADMIN` | Add new concession product to catalogue |
| `PUT` | `/api/v1/theatres/:theatreId/concessions/items/:itemId` | `THEATRE_MANAGER`, `THEATRE_ADMIN` | Update item price, status or adjust stock |
| `POST` | `/api/v1/theatres/:theatreId/concessions/orders` | `CASHIER`, `THEATRE_MANAGER`, `THEATRE_ADMIN` | Process walk-up counter sale & decrement stock |
| `GET` | `/api/v1/theatres/:theatreId/concessions/summary` | `THEATRE_MANAGER`, `THEATRE_ADMIN` | Daily F&B revenue & counter performance summary |

---

## 5. VERIFICATION EVIDENCE

```
[Module 6] Food & Beverage Management          : [✓ PASS]
   - [PASS] List Concession Items (GET /theatres/:theatreId/concessions/items) (Catalogue contains 10 snacks, beverages & combos)
   - [PASS] Add Concession Item (POST /theatres/:theatreId/concessions/items) (Added new item: Gourmet Peri-Peri Fries (ID: fd_2_1795591742920))
   - [PASS] Concession Order Processing & Automatic Stock Decrement (Order ORD-FNB-5896 processed. Stock reduced from 110 to 108)
   - [PASS] Concession Revenue Summary (GET /theatres/:theatreId/concessions/summary) (Daily F&B Revenue: ₹3360, Orders: 6)
```

---

## 6. PRODUCTION READINESS SIGN-OFF

- **Frontend Component:** `src/components/dashboards/theatre/theatre-admin/Food.tsx`
- **Backend Route Handler:** `server/modules/theatres/theatreAdvancedOperations.routes.ts`
- **Data Persistence:** Authoritative storage in `server/data/theatre_operations_store.json`
- **Stock Audit Integrity:** Automated decrement verified.
