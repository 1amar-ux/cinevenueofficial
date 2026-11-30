# CINEVENUE PARTNER – PHASE 3.3: SHOW MANAGEMENT & CONFLICT MONITOR REPORT

**Company:** CINEVENUE ENTERTAINMENTS PVT LTD  
**Brand:** CineVenue  
**System:** Show Scheduling & Screen Overlap Interception (`D:\cinevenuefinal` & `D:\cinevenue-partner`)  
**Date:** November 25, 2026  
**Status:** Completed & Authoritatively Verified  

---

## 1. Executive Summary

Phase 3.3 establishes the server-enforced **Show Management & Schedule Collision Interception** system. Previously, schedule validation was client-side or prone to race conditions, posing a critical risk of double-booking auditorium screens during peak festival programming.

Under the new architecture, both `POST /api/v1/shows` and `PUT /api/v1/shows/:id` execute strict SQL-level temporal interval checks, immediately rejecting any proposed show that overlaps with an existing active performance on the same physical screen with HTTP 409 Conflict code `SCREEN_SCHEDULE_CONFLICT`.

---

## 2. Technical Architecture & Conflict Detection

### 2.1 Server-Side Collision Logic (`show.routes.ts`)
When an administrator or manager attempts to create or modify a show, the backend validates:
$$\text{Existing Show Start} < \text{New Show End} \quad \text{AND} \quad \text{Existing Show End} > \text{New Show Start}$$
for the specified `screenId` where `status = 'ACTIVE'`.

```typescript
// Validate screen schedule overlap conflicts
const conflictingShow = await prisma.show.findFirst({
  where: {
    screenId: finalScreenId,
    status: "ACTIVE",
    startTime: { lt: endDt },
    endTime: { gt: startDt }
  },
  include: {
    movie: { select: { title: true } },
    screen: { select: { name: true } }
  }
});

if (conflictingShow) {
  const clashTitle = conflictingShow.movie?.title || "Another scheduled film";
  const startFmt = new Date(conflictingShow.startTime).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true });
  const endFmt = new Date(conflictingShow.endTime).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true });
  return res.status(409).json({
    success: false,
    code: "SCREEN_SCHEDULE_CONFLICT",
    message: `Screen schedule conflict: '${clashTitle}' is already scheduled on ${conflictingShow.screen?.name || "this screen"} from ${startFmt} to ${endFmt}.`,
    conflictingShow: {
      id: conflictingShow.id,
      title: clashTitle,
      screenName: conflictingShow.screen?.name,
      startTime: conflictingShow.startTime,
      endTime: conflictingShow.endTime
    }
  });
}
```

### 2.2 Frontend Conflict Alert UI (`AddShow.tsx`)
In `D:\cinevenue-partner\src\components\dashboards\theatre\theatre-admin\AddShow.tsx`:
- When an operator submits an overlapping showtime, the partner UI catches the HTTP 409 `SCREEN_SCHEDULE_CONFLICT` response.
- Instead of a generic error, it renders a high-visibility amber-red alert box displaying:
  - The conflicting film title.
  - The colliding screen name.
  - The exact conflicting time window (e.g. `06:00 PM to 08:40 PM`).
  - Suggested buffer gap recommendations (+15 minutes cleaning/trailer turnaround).

### 2.3 Date & Time Boundary Handling
- All show start and end timestamps are parsed with strict ISO-8601 UTC storage and formatted into Indian Standard Time (`Asia/Kolkata`, `UTC+05:30`) for presentation.
- Supports both 12-hour AM/PM formats (`"7:30 PM"`) and ISO timestamp inputs.

---

## 3. Verification Evidence

| Test Step | Action | Input Parameters | Server Response | Verification Result |
| :--- | :--- | :--- | :--- | :--- |
| **Initial Show Creation** | `POST /shows` | Screen 1, `23:30` - `02:10` | HTTP 201 Created | Created test show `sho_2r6ao1gc` |
| **Overlapping Collision Test** | `POST /shows` | Same Screen 1, `23:30` - `02:10` | **HTTP 409 Conflict** | Intercepted with `SCREEN_SCHEDULE_CONFLICT` |
| **Conflicting Details** | JSON payload inspection | Overlapping show body | Complete conflict metadata | Title, Screen, Start, and End times returned |
| **Tenant Isolation** | `POST /shows` | Venue `th_3` token on `th_2` | **HTTP 403 Forbidden** | Cross-theatre show creation denied |
