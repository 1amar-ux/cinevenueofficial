# CINEVENUE THEATRE OPERATIONS – SETTLEMENT & FINANCE CENTRE REPORT

**Document ID:** `CV-DOC-THEATRE-FINANCE-002`  
**Application:** CineVenue Theatre Partner (`D:\cinevenue-partner`)  
**Backend API:** CineVenue Core (`D:\cinevenuefinal`)  
**Status:** PRODUCTION READY  
**Classification:** Confidential – Financial Ledgers & Settlements  

---

## 1. EXECUTIVE SUMMARY

The **Settlement & Finance Centre** provides automated, real-time reconciliation, ledger breakdown, rolling payout tracking (T+2 settlement cycles), itemized transactions with payment gateway references, and verified bank account management for cinema partners. It guarantees transparency by delineating gross ticket collections, platform commissions, GST deductions, convenience fees, and refund adjustments.

---

## 2. REVENUE LEDGER & DEDUCTION ARCHITECTURE

The settlement engine executes automated calculations across authoritative database records:

$$\text{Gross Sales} = \sum \text{Paid Online Bookings} + \sum \text{Paid POS Box-Office Bookings}$$

$$\text{Platform Commission} = \text{round}(\text{Gross Sales} \times 0.12)$$

$$\text{Convenience Fees} = \text{round}(\text{Gross Sales} \times 0.05)$$

$$\text{GST Deduction} = \text{round}(\text{Gross Sales} \times 0.18)$$

$$\text{Net Payable Payout} = \max(0, \text{Gross Sales} - \text{Platform Commission} - \text{Refund Deductions})$$

---

## 3. KEY CAPABILITIES & FEATURES IMPLEMENTED

1. **Live Financial Metric Cards:**
   - Realtime displays of Gross Ticket Sales, Online Channel Sales, POS Counter Collections, CineVenue Commission (12%), GST Component (18%), Customer Refunds, Net Payout Disbursed, and Pending T+2 Rolling Settlements.

2. **Rolling Settlement Cycles (T+2 Daily):**
   - Displays rolling settlement cycles with cycle ID, date window, gross collections, deduction breakdown, net payout amount, bank disbursement status (`PAID` / `PENDING`), and Unique Transaction Reference (UTR).

3. **Itemized Transaction Ledger with Gateway References:**
   - Paginated transaction table displaying Booking Reference (`CV-BK-XXXXXXXX`), Payment Gateway Reference / UTR (`HDFCN2611XXXX`), Date/Time, Booking Channel (`Online Web / App` vs `POS Box Office`), Gross Amount, Deductions, and Final Payable Amount.

4. **Statement Download (CSV Export):**
   - High-fidelity CSV export feature providing audited financial ledgers formatted for venue accounting and tax filing.

5. **Security & Financial Isolation:**
   - Protected with `preventManagerFinancials()` middleware: Only verified `THEATRE_ADMIN` and `SUPER_ADMIN` accounts can view bank accounts and initiate payout modifications.
   - Floor managers and cashiers are strictly blocked from accessing settlement ledgers.

---

## 4. API ENDPOINTS & CONTRACTS

| Method | Endpoint | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/v1/theatres/:theatreId/settlements-summary` | `THEATRE_ADMIN`, `SUPER_ADMIN` | Authoritative revenue and deduction ledger |
| `GET` | `/api/v1/theatres/:theatreId/settlements-list` | `THEATRE_ADMIN`, `SUPER_ADMIN` | Rolling T+2 settlement disbursement cycles & bank details |
| `GET` | `/api/v1/theatres/:theatreId/settlements-transactions` | `THEATRE_ADMIN`, `SUPER_ADMIN` | Itemized transaction ledger with gateway UTRs |

---

## 5. VERIFICATION EVIDENCE

```
[Module 2] Settlement & Finance Centre         : [✓ PASS]
   - [PASS] Settlement Ledger Summary (GET /theatres/:theatreId/settlements-summary) (Gross: ₹7673.04, Net Payable: ₹6502.04, Deductions: ₹921)
   - [PASS] Rolling Settlement Cycles (GET /theatres/:theatreId/settlements-list) (Returned 3 settlement disbursement cycles)
   - [PASS] Itemized Transactions with Gateway UTRs (GET /theatres/:theatreId/settlements-transactions) (Loaded 41 audited transaction line items)
```

---

## 6. PRODUCTION READINESS SIGN-OFF

- **Frontend Component:** `src/components/dashboards/theatre/SettlementFinanceCentre.tsx`
- **Backend Route Handler:** `server/modules/theatres/theatreAdvancedOperations.routes.ts`
- **Database Tables Queried:** `Booking`, `Payment`, `Settlement`, `TheatreBankAccount`
- **Zero Mock / Zero LocalStorage:** All financial numbers are calculated dynamically from production PostgreSQL records.
