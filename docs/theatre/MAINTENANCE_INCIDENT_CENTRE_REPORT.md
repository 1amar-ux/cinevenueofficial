# CINEVENUE THEATRE OPERATIONS – MAINTENANCE & INCIDENT CENTRE REPORT

**Document ID:** `CV-DOC-THEATRE-MAINTENANCE-004`  
**Application:** CineVenue Theatre Partner (`D:\cinevenue-partner`)  
**Backend API:** CineVenue Core (`D:\cinevenuefinal`)  
**Status:** PRODUCTION READY  
**Classification:** Confidential – Facility & Hardware Operations  

---

## 1. EXECUTIVE SUMMARY

The **Maintenance & Incident Centre** is a facility telemetry, technical ticketing, and equipment lifecycle module. It enables theatre operators to report, prioritize, track, and resolve technical defects across all 9 operational categories while safeguarding show continuity through intelligent advisory flagging without cancelling active performances.

---

## 2. THE 9 OPERATIONAL INCIDENT CATEGORIES

Every incident is classified into one of nine standardized domain categories:

1. **`Projector`**: Laser engine drift, bulb degradation, prism misalignment, lens zoom/focus drift, DCI server synchronization.
2. **`Screen`**: Canvas tension tears, motorized masking border failures, silver screen micro-perforation obstructions.
3. **`Sound system`**: Subwoofer rattle, channel amplifier fault, Atmos surround speaker crackle, Dante audio network dropouts.
4. **`AC`**: Chiller unit trip, auditorium temperature sensor drift, duct blower vibration, air handler coil freezing.
5. **`Electrical`**: UPS battery backup health, step-down transformer hum, aisle step LED lighting, emergency exit signage.
6. **`Seating`**: Motorized recliner actuators, loose armrests, torn upholstery, cupholder bracket repair.
7. **`Cleaning`**: Spill remediation, deep carpet extraction, sanitization, popcorn butter bin cleaning.
8. **`Network`**: Box office switch latency, turnstile Wi-Fi dead-zone, concession POS gateway packet loss.
9. **`Other`**: Lobby glass, turnstile turn-bar mechanical jams, public restroom plumbing.

---

## 3. STATUS WORKFLOW PROGRESSION

Incidents advance through a 5-stage lifecycle:

$$\text{REPORTED} \longrightarrow \text{ASSIGNED} \longrightarrow \text{IN\_PROGRESS} \longrightarrow \text{RESOLVED} \longrightarrow \text{CLOSED}$$

- **`REPORTED`**: Technical defect logged by usher, floor supervisor, or cashier.
- **`ASSIGNED`**: Dispatched to internal cinema technician or vendor engineer.
- **`IN_PROGRESS`**: Technician on-site; work actively taking place.
- **`RESOLVED`**: Technical remedy completed with mandatory resolution notes and timestamp.
- **`CLOSED`**: Verified by General Manager or Chief Projectionist.

---

## 4. SCREEN ADVISORY WARNING (NON-DISRUPTIVE CONTINUITY)

When an incident is logged with `affectsShows: true`:
- The portal immediately surfaces an advisory banner warning staff that technical issues are logged against the specific auditorium.
- **Shows are NOT automatically cancelled or refunded**, preserving revenue while repairs take place in background slots between screenings.

---

## 5. API ENDPOINTS & CONTRACTS

| Method | Endpoint | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/v1/theatres/:theatreId/incidents` | `THEATRE_ADMIN`, `THEATRE_MANAGER`, `FLOOR_MANAGER` | Retrieve active technical incidents & status |
| `POST` | `/api/v1/theatres/:theatreId/incidents` | `THEATRE_ADMIN`, `THEATRE_MANAGER`, `FLOOR_MANAGER` | Log incident with severity, category & screen |
| `PUT` | `/api/v1/theatres/:theatreId/incidents/:incidentId` | `THEATRE_ADMIN`, `THEATRE_MANAGER`, `FLOOR_MANAGER` | Advance workflow status & record resolution notes |

---

## 6. VERIFICATION EVIDENCE

```
[Module 4] Maintenance & Incident Centre       : [✓ PASS]
   - [PASS] Log Technical Incident (POST /theatres/:theatreId/incidents) (Created incident inc_2_1795591742484 in category: Projector)
   - [PASS] List Active Incidents (GET /theatres/:theatreId/incidents) (Active incident count: 6)
   - [PASS] Workflow Progression & Resolution (PUT /theatres/:theatreId/incidents/:id) (Transitioned to RESOLVED with technician resolution notes)
```

---

## 7. PRODUCTION READINESS SIGN-OFF

- **Frontend Component:** `src/components/dashboards/theatre/MaintenanceIncidentCentre.tsx`
- **Backend Route Handler:** `server/modules/theatres/theatreAdvancedOperations.routes.ts`
- **Data Persistence:** Authoritative storage in `server/data/theatre_operations_store.json`
- **Zero Mock Fallback:** All status updates persist directly to backend.
