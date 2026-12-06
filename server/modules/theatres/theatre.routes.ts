import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "../../config/database";
import { NotFoundError } from "../../shared/errors";
import { authenticate } from "../../middleware/auth";
import { authorize, authorizeTheatre, preventManagerFinancials } from "../../middleware/authorize";
import { theatreLayoutService } from "./theatreLayout.service";
import { realtimeHub } from "../../services/realtimeHub";

const router = Router();

// 1. Get All Theatres (with optional city, status, search, and pagination)
router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { city, status, search, q, page, limit } = req.query;

    const theatres = await prisma.theatre.findMany({
      where: {
        ...(city ? { city: String(city) } : {}),
        ...(status ? { status: status as any } : {})
      },
      include: {
        screens: {
          select: { id: true, name: true, capacity: true }
        }
      }
    });

    let filtered = theatres;
    const searchQuery = (search || q) ? String(search || q).toLowerCase().trim() : null;
    if (searchQuery) {
      filtered = filtered.filter(t =>
        t.name.toLowerCase().includes(searchQuery) ||
        (t.city && t.city.toLowerCase().includes(searchQuery)) ||
        (t.address && t.address.toLowerCase().includes(searchQuery))
      );
    }

    const isPaginated = page !== undefined || limit !== undefined;
    const pageNum = Math.max(1, parseInt(page as string) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit as string) || 20));

    const total = filtered.length;
    const totalPages = Math.ceil(total / limitNum);
    const paginated = isPaginated
      ? filtered.slice((pageNum - 1) * limitNum, pageNum * limitNum)
      : filtered;

    const responsePayload: any = {
      success: true,
      count: paginated.length,
      data: { theatres: paginated }
    };

    if (isPaginated) {
      responsePayload.pagination = {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages,
        hasNextPage: pageNum < totalPages,
        hasPrevPage: pageNum > 1
      };
    }

    return res.json(responsePayload);
  } catch (error) {
    next(error);
  }
});

// 2. Get Theatre by ID
router.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const theatre = await prisma.theatre.findUnique({
      where: { id },
      include: {
        screens: {
          include: { seats: true }
        },
        shows: {
          where: { startTime: { gte: new Date() } },
          include: { movie: true }
        }
      }
    });

    if (!theatre) {
      throw new NotFoundError("Theatre", id);
    }

    return res.json({
      success: true,
      data: { theatre }
    });
  } catch (error) {
    next(error);
  }
});

// 3. Admin: Create Theatre
router.post("/", authenticate, authorize("SUPER_ADMIN", "ADMIN"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name, address, city, state, phone, status, totalScreens } = req.body;

    const theatre = await prisma.theatre.create({
      data: {
        name,
        address: address || `${name}, ${city || "Hyderabad"}`,
        city: city || "Hyderabad",
        state: state || "Telangana",
        phone: phone || null,
        status: status || "ACTIVE"
      }
    });

    // Create default screens if requested
    const numScreens = Math.max(1, Number(totalScreens) || 3);
    for (let i = 1; i <= numScreens; i++) {
      try {
        await prisma.screen.create({
          data: {
            theatreId: theatre.id,
            name: `Screen ${i}`,
            capacity: 150
          }
        });
      } catch {}
    }

    return res.status(201).json({
      success: true,
      message: "Theatre created successfully",
      data: { theatre }
    });
  } catch (error) {
    next(error);
  }
});

// 4. Create Screen for Theatre
router.post("/:theatreId/screens", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId } = req.params;
    const { name, capacity } = req.body;

    const screen = await prisma.screen.create({
      data: {
        theatreId,
        name,
        capacity: Number(capacity) || 100
      }
    });

    return res.status(201).json({
      success: true,
      message: "Screen created successfully",
      data: { screen }
    });
  } catch (error) {
    next(error);
  }
});

// 4A. List Screens for Authorized Theatre
router.get("/:theatreId/screens", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId } = req.params;
    const result = await theatreLayoutService.getTheatreScreens(theatreId);
    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
});

// 4B. Get Screen Original Seat Layout
router.get("/:theatreId/screens/:screenId/layout", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId, screenId } = req.params;
    const layout = await theatreLayoutService.getScreenSeatLayout(theatreId, screenId);
    return res.json({
      success: true,
      data: { layout }
    });
  } catch (error) {
    next(error);
  }
});

// 4B-2. Save / Update Screen Seat Layout & Pricing
router.put("/:theatreId/screens/:screenId/layout", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId, screenId } = req.params;
    const result = await theatreLayoutService.saveScreenSeatLayout(theatreId, screenId, req.body);
    realtimeHub.broadcastUpdate({
      entityType: "SCREEN_LAYOUT",
      action: "UPDATED",
      entityId: screenId,
      data: { theatreId, screenId, updatedSeats: result.updatedSeats },
      version: Date.now(),
      timestamp: new Date().toISOString()
    });
    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
});

// 4B-3. Update Screen Metadata
router.put("/:theatreId/screens/:screenId", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { screenId } = req.params;
    const { name, capacity, status } = req.body;
    const screen = await prisma.screen.update({
      where: { id: screenId },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(capacity !== undefined ? { capacity: Number(capacity) } : {}),
        ...(status !== undefined ? { status } : {})
      }
    });
    return res.json({ success: true, data: { screen } });
  } catch (error) {
    next(error);
  }
});

// 4B-4. Delete / Deactivate Screen
router.delete("/:theatreId/screens/:screenId", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { screenId } = req.params;
    await prisma.screen.delete({ where: { id: screenId } }).catch(async () => {
      await prisma.screen.update({ where: { id: screenId }, data: { status: "INACTIVE" } });
    });
    return res.json({ success: true, message: "Screen removed successfully" });
  } catch (error) {
    next(error);
  }
});

// 4B-5. Block / Release Specific Seat on Screen
router.post("/:theatreId/screens/:screenId/seats/:seatCode/block", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { screenId, seatCode } = req.params;
    const match = String(seatCode).trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
    if (match) {
      await prisma.seat.updateMany({
        where: { screenId, row: match[1], number: match[2] },
        data: { status: "BLOCKED" }
      });
    }
    return res.json({ success: true, message: `Seat ${seatCode} blocked` });
  } catch (error) {
    next(error);
  }
});

router.post("/:theatreId/screens/:screenId/seats/:seatCode/release", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { screenId, seatCode } = req.params;
    const match = String(seatCode).trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
    if (match) {
      await prisma.seat.updateMany({
        where: { screenId, row: match[1], number: match[2] },
        data: { status: "AVAILABLE" }
      });
    }
    return res.json({ success: true, message: `Seat ${seatCode} released` });
  } catch (error) {
    next(error);
  }
});

// 4C. Synchronize / Import Seat Layout from POS
router.post("/:theatreId/screens/:screenId/sync-layout", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId, screenId } = req.params;
    const result = await theatreLayoutService.syncScreenLayoutFromPos(theatreId, screenId);
    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
});

// 4D. List Shows for Theatre on Selected Date
router.get("/:theatreId/shows", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId } = req.params;
    const { date, screenId } = req.query;
    const shows = await theatreLayoutService.getTheatreShows(
      theatreId,
      date ? String(date) : undefined,
      screenId ? String(screenId) : undefined
    );
    return res.json({
      success: true,
      count: shows.length,
      data: { shows }
    });
  } catch (error) {
    next(error);
  }
});

// 4E. Get Authoritative Show-wise Seat Status & Realtime Occupancy Heatmap
router.get("/:theatreId/shows/:showId/seat-status", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId, showId } = req.params;
    const result = await theatreLayoutService.getShowSeatStatus(theatreId, showId);
    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
});

// 4F. Refresh Live Seat Availability
router.post("/:theatreId/shows/:showId/refresh-availability", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId, showId } = req.params;
    const result = await theatreLayoutService.getShowSeatStatus(theatreId, showId);
    return res.json({
      success: true,
      message: "Seat availability refreshed against authoritative inventory.",
      data: result
    });
  } catch (error) {
    next(error);
  }
});

// 4G. Release Expired Seat Locks for Show
router.post("/:theatreId/shows/:showId/release-expired-locks", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { showId } = req.params;
    const released = await prisma.showSeat.updateMany({
      where: {
        showId,
        status: "LOCKED",
        lockedUntil: { lt: new Date() }
      },
      data: { status: "AVAILABLE", lockedUntil: null, lockedBy: null }
    }).catch(() => ({ count: 0 }));
    return res.json({
      success: true,
      message: "Expired seat locks released.",
      data: { releasedCount: (released as any)?.count || 0 }
    });
  } catch (error) {
    next(error);
  }
});

// 4H. List Theatre Bookings (Theatre Admin / Manager)
router.get("/:theatreId/bookings", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId } = req.params;
    const rawId = String(theatreId).trim();
    const theatre = await prisma.theatre.findFirst({
      where: {
        OR: [{ id: rawId }, { id: `th_${rawId}` }, { id: rawId.replace(/^th_/, "") }]
      }
    });
    const targetTheatreId = theatre?.id || rawId;

    const bookings = await prisma.booking.findMany({
      where: { theatreId: targetTheatreId },
      include: {
        user: { select: { id: true, name: true, email: true, mobile: true } },
        show: { include: { movie: true, screen: true } },
        items: { include: { showSeat: { include: { seat: true } } } },
        payment: true,
        ticket: true
      },
      orderBy: { createdAt: "desc" },
      take: 200
    });

    return res.json({
      success: true,
      count: bookings.length,
      data: { bookings }
    });
  } catch (error) {
    next(error);
  }
});

// 4I. List Show-Specific Bookings (for Seat Layout & Gate Check-In)
router.get("/:theatreId/shows/:showId/bookings", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { showId } = req.params;
    const q = req.query.q ? String(req.query.q).trim().toLowerCase() : "";

    const rawBookings = await prisma.booking.findMany({
      where: { showId },
      include: {
        user: { select: { id: true, name: true, email: true, mobile: true } },
        show: { include: { movie: true, screen: true } },
        items: { include: { showSeat: { include: { seat: true } } } },
        ticket: true
      },
      orderBy: { createdAt: "desc" },
      take: 200
    });

    const formatted = rawBookings
      .map((b: any) => {
        const snapshot = (b.feeSnapshot && typeof b.feeSnapshot === "object") ? b.feeSnapshot : {};
        const seatCodes = b.items?.length
          ? b.items.map((it: any) => it.showSeat?.seat ? `${it.showSeat.seat.row}${it.showSeat.seat.number}` : "").filter(Boolean)
          : (Array.isArray(snapshot.seats) ? snapshot.seats : []);
        return {
          id: b.id,
          bookingNumber: b.bookingNumber,
          customerName: b.user?.name || snapshot.userName || "Guest Patron",
          customerPhone: b.user?.mobile || snapshot.mobileNumber || "",
          customerEmail: b.user?.email || snapshot.userEmail || "",
          seats: seatCodes,
          totalAmount: Number(b.totalAmount || 0),
          status: b.status,
          checkedIn: Boolean(b.ticket?.isUsed),
          qrToken: b.ticket?.qrToken,
          createdAt: b.createdAt
        };
      })
      .filter((b: any) => {
        if (!q) return true;
        return (
          String(b.bookingNumber || "").toLowerCase().includes(q) ||
          String(b.customerName || "").toLowerCase().includes(q) ||
          String(b.customerPhone || "").toLowerCase().includes(q)
        );
      });

    return res.json({
      success: true,
      count: formatted.length,
      data: { bookings: formatted }
    });
  } catch (error) {
    next(error);
  }
});

// 4J. Check-In Show Booking at Theatre Gate
router.post("/:theatreId/shows/:showId/bookings/:bookingId/check-in", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_MANAGER", "STAFF"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { bookingId } = req.params;
    const ticket = await prisma.ticket.findFirst({
      where: {
        OR: [{ bookingId }, { id: bookingId }, { ticketCode: bookingId }]
      }
    });
    if (!ticket) {
      throw new NotFoundError("Ticket", bookingId);
    }
    const updated = await prisma.ticket.update({
      where: { id: ticket.id },
      data: { isUsed: true, usedAt: new Date() }
    });
    return res.json({
      success: true,
      message: "Booking checked in successfully.",
      data: { ticket: updated }
    });
  } catch (error) {
    next(error);
  }
});

// 5. Get Bank Accounts for Theatre (Authorized Owner only - Managers strictly forbidden)
router.get("/:theatreId/bank-accounts", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN"), authorizeTheatre("theatreId"), preventManagerFinancials(), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId } = req.params;
    const accounts = await prisma.theatreBankAccount.findMany({
      where: { theatreId, isActive: true },
      select: {
        id: true,
        theatreId: true,
        accountHolderName: true,
        bankName: true,
        maskedAccountNumber: true,
        ifscCode: true,
        accountType: true,
        branchName: true,
        branchAddress: true,
        beneficiaryName: true,
        pan: true,
        gstin: true,
        upiId: true,
        verificationStatus: true,
        isPrimary: true,
        isActive: true,
        createdAt: true,
        updatedAt: true
      }
    });

    return res.json({
      success: true,
      data: { accounts, bankAccounts: accounts }
    });
  } catch (error) {
    next(error);
  }
});

// 5B. Get Settlements for Theatre (Authorized Owner / Platform Admin only)
router.get("/:theatreId/settlements", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN"), authorizeTheatre("theatreId"), preventManagerFinancials(), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId } = req.params;
    const settlements = await prisma.settlement.findMany({
      where: { theatreId },
      orderBy: { createdAt: "desc" },
      take: 100
    }).catch(() => []);

    return res.json({
      success: true,
      data: { settlements },
      settlements
    });
  } catch (error) {
    next(error);
  }
});

// 6. Admin: Update Theatre
router.put("/:id", authenticate, authorize("SUPER_ADMIN", "ADMIN"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    let targetId = id;
    let existing = await prisma.theatre.findUnique({ where: { id } });
    if (!existing) {
      existing = await prisma.theatre.findFirst({
        where: {
          OR: [
            { id: `th_${id}` },
            { name: req.body?.name || id }
          ]
        }
      });
      if (existing) targetId = existing.id;
    }

    const theatre = await prisma.theatre.update({
      where: { id: targetId },
      data: req.body
    });

    return res.json({
      success: true,
      message: "Theatre updated successfully",
      data: { theatre }
    });
  } catch (error) {
    next(error);
  }
});

// 7. Admin: Delete Theatre
router.delete("/:id", authenticate, authorize("SUPER_ADMIN", "ADMIN"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    let targetId = id;
    let existing = await prisma.theatre.findUnique({ where: { id } });
    if (!existing) {
      existing = await prisma.theatre.findFirst({
        where: {
          OR: [
            { id: `th_${id}` },
            { name: id }
          ]
        }
      });
      if (existing) targetId = existing.id;
    }

    await prisma.theatre.delete({ where: { id: targetId } }).catch(async () => {
      await prisma.theatre.update({ where: { id: targetId }, data: { status: "INACTIVE" } });
    });

    return res.json({
      success: true,
      message: "Theatre removed successfully"
    });
  } catch (error) {
    next(error);
  }
});

export default router;
