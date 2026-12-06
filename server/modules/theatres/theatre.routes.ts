import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "../../config/database";
import { NotFoundError } from "../../shared/errors";
import { authenticate } from "../../middleware/auth";
import { authorize, authorizeTheatre, authorizeScreen, preventManagerFinancials } from "../../middleware/authorize";
import { theatreLayoutService } from "./theatreLayout.service";
import { ScreenMetadataStore } from "./screenMetadata.store";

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
    const numScreens = Math.max(1, Number(totalScreens) || 1);
    for (let i = 1; i <= numScreens; i++) {
      try {
        const scr = await prisma.screen.create({
          data: {
            theatreId: theatre.id,
            name: `Screen ${i}`,
            capacity: 150,
            status: "ACTIVE"
          }
        });
        ScreenMetadataStore.set(scr.id, {
          theatreId: theatre.id,
          name: scr.name,
          screenNumber: i,
          screenType: "2D",
          capacity: 150,
          status: "ACTIVE"
        });
      } catch (err) {
        console.error(`[theatre.routes] Error creating default Screen ${i}:`, err);
      }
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

// 4. Create Screen for Theatre (Dynamic Screen Creation)
router.post("/:theatreId/screens", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId } = req.params;
    const {
      name,
      screenNumber,
      screenType,
      soundSystem,
      projection,
      capacity,
      facilities,
      seatingConfig,
      status,
      managerId
    } = req.body;

    if (!name) {
      return res.status(400).json({ success: false, message: "Screen name is required" });
    }

    let sNum = screenNumber ? Number(screenNumber) : undefined;
    if (!sNum) {
      const existingScreens = await prisma.screen.findMany({ where: { theatreId } }).catch(() => []);
      sNum = (existingScreens?.length || 0) + 1;
    }

    const validStatus = status === "INACTIVE" || status === "MAINTENANCE" ? status : "ACTIVE";
    const dbStatus = validStatus === "MAINTENANCE" ? "INACTIVE" : validStatus;

    const screen = await prisma.screen.create({
      data: {
        theatreId,
        name: String(name).trim(),
        capacity: Number(capacity) || 100,
        status: dbStatus
      }
    });

    ScreenMetadataStore.set(screen.id, {
      theatreId,
      name: screen.name,
      screenNumber: sNum,
      screenType: screenType || "Dolby Atmos",
      soundSystem: soundSystem || "Dolby Atmos 7.1",
      projection: projection || "4K Laser RGB",
      capacity: Number(capacity) || 100,
      facilities: facilities ? (Array.isArray(facilities) ? facilities : [facilities]) : ["Dolby Atmos", "4K Projection"],
      seatingConfig: seatingConfig || null,
      status: validStatus,
      managerId: managerId || null
    });

    if (seatingConfig && typeof seatingConfig === "object") {
      await theatreLayoutService.saveScreenSeatLayout(theatreId, screen.id, seatingConfig).catch(() => null);
    }

    const mergedScreen = ScreenMetadataStore.merge(screen);

    return res.status(201).json({
      success: true,
      message: "Screen created successfully",
      data: { screen: mergedScreen }
    });
  } catch (error) {
    next(error);
  }
});

// 4.0 Get Screen Statistics for Theatre
router.get("/:theatreId/screens/stats", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "SCREEN_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId } = req.params;
    const stats = await theatreLayoutService.getScreenStats(theatreId);
    return res.json({
      success: true,
      data: { stats }
    });
  } catch (error) {
    next(error);
  }
});

// 4.1 Update Screen for Theatre
router.put("/:theatreId/screens/:screenId", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "SCREEN_MANAGER"), authorizeTheatre("theatreId"), authorizeScreen("screenId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId, screenId } = req.params;
    const {
      name,
      screenNumber,
      screenType,
      soundSystem,
      projection,
      capacity,
      facilities,
      seatingConfig,
      status,
      managerId
    } = req.body;

    const existingScreen = await prisma.screen.findUnique({ where: { id: screenId } });
    if (!existingScreen || existingScreen.theatreId !== theatreId) {
      throw new NotFoundError("Screen", screenId);
    }

    const validStatus = status !== undefined ? (status === "INACTIVE" || status === "MAINTENANCE" ? status : "ACTIVE") : undefined;
    const dbUpdateData: any = {};
    if (name !== undefined) dbUpdateData.name = String(name).trim();
    if (capacity !== undefined) dbUpdateData.capacity = Number(capacity);
    if (validStatus !== undefined) dbUpdateData.status = validStatus === "MAINTENANCE" ? "INACTIVE" : validStatus;

    let updatedScreen = existingScreen;
    if (Object.keys(dbUpdateData).length > 0) {
      updatedScreen = await prisma.screen.update({
        where: { id: screenId },
        data: dbUpdateData
      }).catch(() => existingScreen);
    }

    const metaUpdate: any = {};
    if (name !== undefined) metaUpdate.name = String(name).trim();
    if (screenNumber !== undefined) metaUpdate.screenNumber = Number(screenNumber);
    if (screenType !== undefined) metaUpdate.screenType = screenType;
    if (soundSystem !== undefined) metaUpdate.soundSystem = soundSystem;
    if (projection !== undefined) metaUpdate.projection = projection;
    if (capacity !== undefined) metaUpdate.capacity = Number(capacity);
    if (facilities !== undefined) metaUpdate.facilities = Array.isArray(facilities) ? facilities : [facilities];
    if (seatingConfig !== undefined) metaUpdate.seatingConfig = seatingConfig;
    if (validStatus !== undefined) metaUpdate.status = validStatus;
    if (managerId !== undefined) metaUpdate.managerId = managerId;

    ScreenMetadataStore.set(screenId, metaUpdate);

    if (seatingConfig && typeof seatingConfig === "object") {
      await theatreLayoutService.saveScreenSeatLayout(theatreId, screenId, seatingConfig).catch(() => null);
    }

    const mergedScreen = ScreenMetadataStore.merge(updatedScreen);

    return res.json({
      success: true,
      message: "Screen updated successfully",
      data: { screen: mergedScreen }
    });
  } catch (error) {
    next(error);
  }
});

// 4.2 Delete / Retire Screen for Theatre
router.delete("/:theatreId/screens/:screenId", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER"), authorizeTheatre("theatreId"), authorizeScreen("screenId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId, screenId } = req.params;

    const existingScreen = await prisma.screen.findUnique({ where: { id: screenId } });
    if (!existingScreen || existingScreen.theatreId !== theatreId) {
      throw new NotFoundError("Screen", screenId);
    }

    const activeShowsCount = await prisma.show.count({
      where: { screenId, startTime: { gte: new Date() } }
    });

    if (activeShowsCount > 0) {
      await prisma.screen.update({
        where: { id: screenId },
        data: { status: "INACTIVE" }
      });
      return res.json({
        success: true,
        message: "Screen deactivated to preserve scheduled shows",
        deactivated: true
      });
    }

    await prisma.seat.deleteMany({ where: { screenId } });
    await prisma.screen.delete({ where: { id: screenId } });
    ScreenMetadataStore.delete(screenId);

    return res.json({
      success: true,
      message: "Screen retired and removed successfully"
    });
  } catch (error) {
    next(error);
  }
});

// 4A. List Screens for Authorized Theatre (with Screen Manager role filtering)
router.get("/:theatreId/screens", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "SCREEN_MANAGER", "STAFF"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId } = req.params;
    const isScreenMgr = req.user?.role === "SCREEN_MANAGER";
    const allowedScreens = isScreenMgr
      ? (Array.isArray((req.user as any).assignedScreens) ? (req.user as any).assignedScreens : [(req.user as any).screenId].filter(Boolean))
      : undefined;

    const result = await theatreLayoutService.getTheatreScreens(theatreId, allowedScreens);
    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
});

// 4B. Get Screen Original Seat Layout
router.get("/:theatreId/screens/:screenId/layout", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "SCREEN_MANAGER"), authorizeTheatre("theatreId"), authorizeScreen("screenId"), async (req: Request, res: Response, next: NextFunction) => {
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

// 4B.1 Save Screen Custom Seat Layout (Permanent DB Persistence)
router.put("/:theatreId/screens/:screenId/layout", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "SCREEN_MANAGER"), authorizeTheatre("theatreId"), authorizeScreen("screenId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId, screenId } = req.params;
    const result = await theatreLayoutService.saveScreenSeatLayout(theatreId, screenId, req.body);
    return res.json(result);
  } catch (error) {
    next(error);
  }
});

// 4C. Synchronize / Import Seat Layout from POS
router.post("/:theatreId/screens/:screenId/sync-layout", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER"), authorizeTheatre("theatreId"), authorizeScreen("screenId"), async (req: Request, res: Response, next: NextFunction) => {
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
router.get("/:theatreId/shows", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "SCREEN_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId } = req.params;
    const { date, screenId } = req.query;
    const isScreenMgr = req.user?.role === "SCREEN_MANAGER";
    const assignedScreens = isScreenMgr
      ? (Array.isArray((req.user as any).assignedScreens) ? (req.user as any).assignedScreens : [(req.user as any).screenId].filter(Boolean))
      : null;

    if (isScreenMgr && screenId && assignedScreens && !assignedScreens.includes(String(screenId))) {
      return res.status(403).json({
        success: false,
        error: { code: "FORBIDDEN", message: `Access denied. Screen '${screenId}' is not assigned to this Screen Manager.` }
      });
    }

    let shows = await theatreLayoutService.getTheatreShows(
      theatreId,
      date ? String(date) : undefined,
      screenId ? String(screenId) : undefined
    );

    if (isScreenMgr && assignedScreens) {
      shows = shows.filter((s: any) => assignedScreens.includes(s.screenId));
    }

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
router.get("/:theatreId/shows/:showId/seat-status", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "SCREEN_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId, showId } = req.params;
    if (req.user?.role === "SCREEN_MANAGER") {
      const showRec = await prisma.show.findUnique({ where: { id: showId } });
      const assigned = Array.isArray((req.user as any).assignedScreens)
        ? (req.user as any).assignedScreens
        : [(req.user as any).screenId].filter(Boolean);
      if (showRec && !assigned.includes(showRec.screenId)) {
        return res.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "Access denied. Cannot view seat status for an unassigned screen." }
        });
      }
    }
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
router.post("/:theatreId/shows/:showId/refresh-availability", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "SCREEN_MANAGER"), authorizeTheatre("theatreId"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId, showId } = req.params;
    if (req.user?.role === "SCREEN_MANAGER") {
      const showRec = await prisma.show.findUnique({ where: { id: showId } });
      const assigned = Array.isArray((req.user as any).assignedScreens)
        ? (req.user as any).assignedScreens
        : [(req.user as any).screenId].filter(Boolean);
      if (showRec && !assigned.includes(showRec.screenId)) {
        return res.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "Access denied. Cannot refresh availability for an unassigned screen." }
        });
      }
    }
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

// 5. Get Bank Accounts for Theatre (Authorized Owner only - Managers strictly forbidden)
router.get("/:theatreId/bank-accounts", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER"), authorizeTheatre("theatreId"), preventManagerFinancials(), async (req: Request, res: Response, next: NextFunction) => {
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
      data: { accounts }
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
