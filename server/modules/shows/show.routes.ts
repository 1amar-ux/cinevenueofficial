import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "../../config/database";
import { NotFoundError } from "../../shared/errors";
import { authenticate } from "../../middleware/auth";
import { authorize } from "../../middleware/authorize";
import { theatreLayoutService } from "../theatres/theatreLayout.service";
import { ScreenMetadataStore } from "../theatres/screenMetadata.store";
import { securityCodeService } from "../theatres/securityCode.service";

const router = Router();

// Helper to resolve Asia/Kolkata date boundaries
function parseKolkataDateRange(dateStr?: string) {
  const targetDate = dateStr ? String(dateStr).trim() : "Today";
  const now = new Date();
  const kolkataFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const todayKolkata = kolkataFormatter.format(now);

  let formattedDate = todayKolkata;
  if (targetDate.toLowerCase() === "today") {
    formattedDate = todayKolkata;
  } else if (targetDate.toLowerCase() === "tomorrow") {
    const tomorrowMs = now.getTime() + 24 * 60 * 60 * 1000;
    formattedDate = kolkataFormatter.format(new Date(tomorrowMs));
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    formattedDate = targetDate;
  }

  const startOfDay = new Date(`${formattedDate}T00:00:00+05:30`);
  const endOfDay = new Date(`${formattedDate}T23:59:59.999+05:30`);
  return { formattedDate, startOfDay, endOfDay };
}

// 1. Get Shows (filter by movieId, movieTitle, city, theatreId, date)
router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { movieId, movieTitle, theatreId, theatreName, date, city, cityId } = req.query;

    const { formattedDate, startOfDay, endOfDay } = parseKolkataDateRange(date as string);

    // Resolve Movie
    let finalMovieId = movieId ? String(movieId) : undefined;
    if (finalMovieId) {
      const mv = await prisma.movie.findFirst({
        where: {
          OR: [
            { id: finalMovieId },
            { title: { equals: finalMovieId, mode: "insensitive" } }
          ]
        }
      });
      if (mv) finalMovieId = mv.id;
    } else if (movieTitle) {
      const mv = await prisma.movie.findFirst({
        where: { title: { equals: String(movieTitle), mode: "insensitive" } }
      });
      if (mv) finalMovieId = mv.id;
    }

    // Resolve Theatre
    let finalTheatreId = theatreId ? String(theatreId) : undefined;
    if (finalTheatreId) {
      const th = await prisma.theatre.findFirst({
        where: {
          OR: [
            { id: finalTheatreId },
            { name: { equals: finalTheatreId, mode: "insensitive" } }
          ]
        }
      });
      if (th) finalTheatreId = th.id;
    } else if (theatreName) {
      const th = await prisma.theatre.findFirst({
        where: { name: { equals: String(theatreName), mode: "insensitive" } }
      });
      if (th) finalTheatreId = th.id;
    }

    const targetCity = (city || cityId) ? String(city || cityId).trim() : undefined;
    const isAllCities = !targetCity || targetCity.toLowerCase() === "all cities" || targetCity.toLowerCase() === "all";

    const shows = await prisma.show.findMany({
      where: {
        ...(finalMovieId ? { movieId: finalMovieId } : {}),
        ...(finalTheatreId ? { theatreId: finalTheatreId } : {}),
        startTime: { gte: startOfDay, lte: endOfDay },
        status: "ACTIVE",
        theatre: {
          status: "ACTIVE",
          ...(!isAllCities ? { city: { equals: targetCity, mode: "insensitive" } } : {})
        },
        screen: {
          status: "ACTIVE"
        }
      },
      include: {
        movie: { select: { id: true, title: true, posterUrl: true, duration: true } },
        theatre: { select: { id: true, name: true, city: true, address: true } },
        screen: { select: { id: true, name: true, capacity: true } }
      },
      orderBy: { startTime: "asc" }
    });

    // Group eligible shows by theatre
    const theatreMap = new Map<string, any>();
    for (const s of shows) {
      if (!s.theatre) continue;
      const tId = s.theatre.id;
      if (!theatreMap.has(tId)) {
        theatreMap.set(tId, {
          theatreId: s.theatre.id,
          theatreName: s.theatre.name,
          cityId: s.theatre.city,
          city: s.theatre.city,
          address: s.theatre.address,
          shows: []
        });
      }

      const st = new Date(s.startTime);
      const timeSlot = st.toLocaleTimeString("en-US", {
        timeZone: "Asia/Kolkata",
        hour: "numeric",
        minute: "2-digit",
        hour12: true
      });

      theatreMap.get(tId).shows.push({
        showId: s.id,
        screenId: s.screenId,
        screenName: s.screen?.name,
        showStartAt: s.startTime.toISOString(),
        showEndAt: s.endTime.toISOString(),
        timeSlot,
        language: s.language,
        format: s.format,
        showStatus: s.status,
        bookingEligible: true,
        bookingBlockedReason: "NONE"
      });
    }

    const groupedTheatres = Array.from(theatreMap.values()).sort((a, b) =>
      a.theatreName.localeCompare(b.theatreName)
    );

    const isPaginated = req.query.page !== undefined || req.query.limit !== undefined;
    const pageNum = Math.max(1, parseInt(req.query.page as string) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));

    const total = shows.length;
    const totalPages = Math.ceil(total / limitNum);
    const paginatedShows = isPaginated
      ? shows.slice((pageNum - 1) * limitNum, pageNum * limitNum)
      : shows;

    const responsePayload: any = {
      success: true,
      count: paginatedShows.length,
      data: {
        shows: paginatedShows,
        theatres: groupedTheatres,
        movieId: finalMovieId,
        city: targetCity,
        date: formattedDate
      }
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

// Dedicated Contract Endpoint: GET /theatres-and-showtimes
router.get("/theatres-and-showtimes", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { movieId, movieTitle, city, cityId, date } = req.query;
    const { formattedDate, startOfDay, endOfDay } = parseKolkataDateRange(date as string);

    let finalMovieId = movieId ? String(movieId) : undefined;
    if (finalMovieId) {
      const mv = await prisma.movie.findFirst({
        where: {
          OR: [
            { id: finalMovieId },
            { title: { equals: finalMovieId, mode: "insensitive" } }
          ]
        }
      });
      if (mv) finalMovieId = mv.id;
    } else if (movieTitle) {
      const mv = await prisma.movie.findFirst({
        where: { title: { equals: String(movieTitle), mode: "insensitive" } }
      });
      if (mv) finalMovieId = mv.id;
    }

    const targetCity = (city || cityId) ? String(city || cityId).trim() : undefined;
    const isAllCities = !targetCity || targetCity.toLowerCase() === "all cities" || targetCity.toLowerCase() === "all";

    const shows = await prisma.show.findMany({
      where: {
        ...(finalMovieId ? { movieId: finalMovieId } : {}),
        startTime: { gte: startOfDay, lte: endOfDay },
        status: "ACTIVE",
        theatre: {
          status: "ACTIVE",
          ...(!isAllCities ? { city: { equals: targetCity, mode: "insensitive" } } : {})
        },
        screen: {
          status: "ACTIVE"
        }
      },
      include: {
        movie: { select: { id: true, title: true, posterUrl: true, duration: true } },
        theatre: { select: { id: true, name: true, city: true, address: true } },
        screen: { select: { id: true, name: true, capacity: true } }
      },
      orderBy: { startTime: "asc" }
    });

    const theatreMap = new Map<string, any>();
    for (const s of shows) {
      if (!s.theatre) continue;
      const tId = s.theatre.id;
      if (!theatreMap.has(tId)) {
        theatreMap.set(tId, {
          theatreId: s.theatre.id,
          theatreName: s.theatre.name,
          cityId: s.theatre.city,
          city: s.theatre.city,
          screens: [],
          shows: []
        });
      }

      const scrMeta = s.screenId ? ScreenMetadataStore.get(s.screenId) : null;
      const screenName = scrMeta?.name || s.screen?.name || "Screen 1";
      const screenType = scrMeta?.screenType || s.screen?.screenType || "Dolby Atmos";

      const thEntry = theatreMap.get(tId);
      if (s.screenId && !thEntry.screens.some((sc: any) => sc.screenId === s.screenId)) {
        thEntry.screens.push({
          screenId: s.screenId,
          screenName,
          screenType,
          soundSystem: scrMeta?.soundSystem || s.screen?.soundSystem || "Dolby Atmos 7.1",
          projection: scrMeta?.projection || s.screen?.projection || "4K Laser RGB",
          capacity: scrMeta?.capacity || s.screen?.capacity || 100
        });
      }

      const st = new Date(s.startTime);
      const timeSlot = st.toLocaleTimeString("en-US", {
        timeZone: "Asia/Kolkata",
        hour: "numeric",
        minute: "2-digit",
        hour12: true
      });

      thEntry.shows.push({
        showId: s.id,
        screenId: s.screenId,
        screenName,
        screenType,
        showStartAt: s.startTime.toISOString(),
        showEndAt: s.endTime.toISOString(),
        showStatus: s.status,
        timeSlot,
        bookingEligible: true,
        bookingBlockedReason: "NONE"
      });
    }

    const theatres = Array.from(theatreMap.values()).sort((a, b) =>
      a.theatreName.localeCompare(b.theatreName)
    );

    return res.json({
      success: true,
      data: {
        movieId: finalMovieId,
        cityId: targetCity,
        date: formattedDate,
        theatres
      }
    });
  } catch (error) {
    next(error);
  }
});

// 2. Get Realtime Seat Inventory for Show
router.get("/:id/seats", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;

    let show = await prisma.show.findUnique({
      where: { id }
    });

    if (!show) {
      throw new NotFoundError("Show", id);
    }

    const theatre = await prisma.theatre.findUnique({ where: { id: show.theatreId } }).catch(() => null);
    let screen = show.screenId ? await prisma.screen.findUnique({ where: { id: show.screenId } }).catch(() => null) : null;
    if (screen) screen = ScreenMetadataStore.merge(screen);
    const movie = await prisma.movie.findUnique({ where: { id: show.movieId } }).catch(() => null);

    let showSeats = await prisma.showSeat.findMany({
      where: { showId: show.id }
    });

    // Auto-populate showSeats if not yet generated for this show
    if (showSeats.length === 0 && show.screenId) {
      let physicalSeats = await prisma.seat.findMany({
        where: { screenId: show.screenId }
      });

      if (physicalSeats.length === 0) {
        // Calibrate layout & persist physical seats
        await theatreLayoutService.getScreenSeatLayout(show.theatreId, show.screenId).catch(() => null);
        physicalSeats = await prisma.seat.findMany({ where: { screenId: show.screenId } });
      }

      if (physicalSeats.length > 0) {
        const toCreate = physicalSeats
          .filter(st => st.status !== "BLOCKED")
          .map(st => ({
            showId: show!.id,
            seatId: st.id,
            price: Number(st.price) || 200,
            status: "AVAILABLE"
          }));
        try {
          if (toCreate.length > 0) {
            await prisma.showSeat.createMany({ data: toCreate });
          }
        } catch {
          for (const s of toCreate) {
            await prisma.showSeat.create({ data: s }).catch(() => null);
          }
        }
        showSeats = await prisma.showSeat.findMany({ where: { showId: show.id } });
      }
    }

    const physicalSeats = show.screenId ? await prisma.seat.findMany({ where: { screenId: show.screenId } }) : [];
    const seatMap = new Map<string, any>(physicalSeats.map(s => [s.id, s]));

    const now = new Date();
    // Format seats and auto-release expired locks
    const seats = showSeats.map((ss) => {
      let isAvailable = ss.status === "AVAILABLE";
      if (ss.status === "LOCKED" && ss.lockedUntil && new Date(ss.lockedUntil) < now) {
        isAvailable = true; // Lock expired
      }

      const st = seatMap.get(ss.seatId);
      return {
        id: ss.id,
        showSeatId: ss.id,
        seatId: ss.seatId,
        row: st?.row || "A",
        number: st?.number || "1",
        category: st?.category || "REGULAR",
        price: Number(ss.price || st?.price || 200),
        status: isAvailable ? "AVAILABLE" : ss.status,
        lockedUntil: ss.lockedUntil
      };
    });

    return res.json({
      success: true,
      data: {
        show: {
          id: show.id,
          movieTitle: movie?.title || "Movie",
          theatreId: show.theatreId,
          theatreName: theatre?.name || "Theatre",
          screenId: show.screenId,
          screenName: screen?.name || "Screen 1",
          screenType: screen?.screenType || "Dolby Atmos",
          soundSystem: screen?.soundSystem || "Dolby Atmos 7.1",
          projection: screen?.projection || "4K Laser RGB",
          startTime: show.startTime,
          language: show.language,
          format: show.format
        },
        screen: screen ? {
          id: screen.id,
          name: screen.name,
          screenNumber: screen.screenNumber,
          screenType: screen.screenType,
          capacity: screen.capacity,
          seatingConfig: screen.seatingConfig
        } : null,
        seats
      }
    });
  } catch (error) {
    next(error);
  }
});

// 3. Admin: Create Show
router.post("/", authenticate, authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "SCREEN_MANAGER"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId, screenId, movieId, startTime, endTime, language, format, movieTitle, theatreName, timeSlot, date } = req.body;

    let finalTheatreId = theatreId;
    let finalScreenId = screenId;
    let finalMovieId = movieId;

    // Enforce Theatre and Screen RBAC for non-Super/System admins
    if (req.user && req.user.role !== "SUPER_ADMIN" && req.user.role !== "ADMIN") {
      if (finalTheatreId && req.user.theatreId && String(finalTheatreId).replace(/^th_/, "") !== String(req.user.theatreId).replace(/^th_/, "")) {
        return res.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "Access denied. Cannot schedule shows for another theatre." }
        });
      }
      if (req.user.role === "SCREEN_MANAGER") {
        const assignedScreens = Array.isArray((req.user as any).assignedScreens)
          ? (req.user as any).assignedScreens
          : [(req.user as any).screenId].filter(Boolean);
        if (finalScreenId && !assignedScreens.includes(finalScreenId)) {
          return res.status(403).json({
            success: false,
            error: { code: "FORBIDDEN", message: `Access denied. Screen Manager cannot schedule shows on unassigned screen '${finalScreenId}'.` }
          });
        }
      }
    }

    if (!finalTheatreId && theatreName) {
      const th = await prisma.theatre.findFirst({
        where: { name: theatreName }
      });
      if (th) finalTheatreId = th.id;
    }

    if (!finalMovieId && movieTitle) {
      const mv = await prisma.movie.findFirst({
        where: { title: movieTitle }
      });
      if (mv) finalMovieId = mv.id;
    }

    if (!finalTheatreId) {
      const firstTheatre = await prisma.theatre.findFirst();
      if (firstTheatre) finalTheatreId = firstTheatre.id;
    }

    if (!finalScreenId && finalTheatreId) {
      const scr = await prisma.screen.findFirst({
        where: { theatreId: finalTheatreId }
      });
      if (scr) {
        finalScreenId = scr.id;
      } else {
        const newScr = await prisma.screen.create({
          data: {
            theatreId: finalTheatreId,
            name: "Screen 1",
            capacity: 150
          }
        });
        finalScreenId = newScr.id;
      }
    }

    // Validate Screen existence & operational status
    const targetScreen = await prisma.screen.findUnique({
      where: { id: finalScreenId }
    });

    if (!targetScreen) {
      return res.status(404).json({
        success: false,
        message: `Screen with ID '${finalScreenId}' not found`
      });
    }

    const screenMeta = ScreenMetadataStore.get(targetScreen.id);
    const screenStatus = screenMeta?.status || targetScreen.status;

    if (screenStatus === "MAINTENANCE") {
      return res.status(400).json({
        success: false,
        code: "SCREEN_MAINTENANCE",
        message: `Cannot schedule show: Screen '${targetScreen.name}' is currently under maintenance.`
      });
    }

    if (screenStatus === "INACTIVE") {
      return res.status(400).json({
        success: false,
        code: "SCREEN_INACTIVE",
        message: `Cannot schedule show: Screen '${targetScreen.name}' is inactive.`
      });
    }

    // Parse start and end times
    let startDt = new Date();
    const rawTime = String(startTime || timeSlot || "7:30 PM").trim();
    if (rawTime.includes(":") && (rawTime.toUpperCase().includes("AM") || rawTime.toUpperCase().includes("PM"))) {
      const parts = rawTime.split(/\s+/);
      const timeParts = parts[0].split(":");
      let hours = parseInt(timeParts[0], 10);
      const minutes = parseInt(timeParts[1] || "0", 10);
      const ampm = (parts[1] || "").toUpperCase();
      if (ampm === "PM" && hours < 12) hours += 12;
      if (ampm === "AM" && hours === 12) hours = 0;
      startDt.setHours(hours, minutes, 0, 0);
    } else if (!isNaN(Date.parse(rawTime))) {
      startDt = new Date(rawTime);
    }

    let endDt = endTime ? new Date(endTime) : null;
    if (!endDt && finalMovieId) {
      const mv = await prisma.movie.findUnique({ where: { id: finalMovieId } });
      const durationMins = mv?.duration || 150;
      endDt = new Date(startDt.getTime() + (durationMins + 30) * 60 * 1000);
    }
    if (!endDt) {
      endDt = new Date(startDt.getTime() + 2.5 * 60 * 60 * 1000);
    }

    // Overlap conflict check strictly on the SAME screen (normalize PostgreSQL timestamps as UTC when naive)
    const parseUtcTimestamp = (val: any): number => {
      if (val instanceof Date) return val.getTime();
      const s = String(val || "").trim();
      const normalized = (s.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(s)) ? s : `${s}Z`;
      return Date.parse(normalized);
    };

    const existingScreenShows = await prisma.show.findMany({
      where: {
        screenId: finalScreenId,
        status: "ACTIVE"
      }
    });

    const overlappingShow = existingScreenShows.find((s: any) => {
      const sStart = parseUtcTimestamp(s.startTime);
      const sEnd = parseUtcTimestamp(s.endTime);
      const nStart = startDt.getTime();
      const nEnd = endDt!.getTime();
      return sStart < nEnd && sEnd > nStart;
    });

    if (overlappingShow) {
      return res.status(409).json({
        success: false,
        code: "SCREEN_SCHEDULE_CONFLICT",
        message: `Schedule conflict: An active show is already scheduled on this screen from ${new Date(parseUtcTimestamp(overlappingShow.startTime)).toISOString()} to ${new Date(parseUtcTimestamp(overlappingShow.endTime)).toISOString()}.`
      });
    }

    const show = await prisma.show.create({
      data: {
        theatreId: finalTheatreId,
        screenId: finalScreenId,
        movieId: finalMovieId || null,
        startTime: startDt,
        endTime: endDt,
        language: language || "English",
        format: format || "2D",
        status: "ACTIVE"
      }
    });

    return res.status(201).json({
      success: true,
      message: "Show created successfully",
      data: { show }
    });
  } catch (error) {
    next(error);
  }
});

// 4. Admin: Update Show / Toggle Status
router.put(
  "/:id",
  authenticate,
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "ASSISTANT_MANAGER"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      let targetId = id;
      let existing = await prisma.show.findUnique({ where: { id } });
      if (!existing) {
        existing = await prisma.show.findFirst({
          where: {
            OR: [{ id }, { id: `shw_${id}` }]
          }
        });
        if (existing) targetId = existing.id;
      }

      const isPrivilegedOwnerOrAdmin = ["SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER"].includes(req.user?.role || "");
      if (!isPrivilegedOwnerOrAdmin && existing) {
        const assigned = Array.isArray(req.user?.assignedScreens) ? req.user!.assignedScreens : [];
        if (assigned.length > 0 && !assigned.includes("ALL") && !assigned.includes(existing.screenId)) {
          return res.status(403).json({ success: false, message: "Access denied for this screen's show." });
        }
        if (req.body.price || req.body.pricePerSeat || req.body.securityCode) {
          const secCheck = securityCodeService.verifyAndConsume({
            theatreId: existing.theatreId,
            code: String(req.body.securityCode || req.headers["x-security-code"] || ""),
            operation: "PRICE_CHANGE",
            actorUserId: req.user?.userId,
            actorEmail: req.user?.email,
            actorRole: req.user?.role,
            ip: req.ip
          });
          if (!secCheck.valid) {
            return res.status(secCheck.statusCode).json({ success: false, message: secCheck.message });
          }
        }
      }

      const updateData: any = {};
      if (req.body.status) updateData.status = req.body.status;
      if (req.body.language) updateData.language = req.body.language;
      if (req.body.format) updateData.format = req.body.format;

      // Resolve date and timeSlot to ISO startTime
      if (req.body.timeSlot || req.body.startTime || req.body.date) {
        const datePart = req.body.date && req.body.date !== "Today" ? req.body.date : new Date().toISOString().split("T")[0];
        const slotStr = String(req.body.timeSlot || req.body.startTime || "07:30 PM").toUpperCase();
        let hours = 19;
        let minutes = 30;
        const match = slotStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
        if (match) {
          hours = parseInt(match[1], 10);
          minutes = parseInt(match[2], 10);
          const ampm = match[3]?.toUpperCase();
          if (ampm === "PM" && hours < 12) hours += 12;
          if (ampm === "AM" && hours === 12) hours = 0;
        }
        const isoHours = String(hours).padStart(2, "0");
        const isoMinutes = String(minutes).padStart(2, "0");
        updateData.startTime = `${datePart}T${isoHours}:${isoMinutes}:00`;
        let endHours = hours + 2;
        let endMinutes = minutes + 30;
        if (endMinutes >= 60) {
          endHours += Math.floor(endMinutes / 60);
          endMinutes %= 60;
        }
        if (endHours >= 24) endHours %= 24;
        updateData.endTime = `${datePart}T${String(endHours).padStart(2, "0")}:${String(endMinutes).padStart(2, "0")}:00`;
      }

      if (req.body.movieId) {
        updateData.movieId = req.body.movieId;
      } else if (req.body.movieTitle) {
        const mov = await prisma.movie.findFirst({ where: { title: req.body.movieTitle } });
        if (mov) updateData.movieId = mov.id;
      }

      if (req.body.theatreId) {
        updateData.theatreId = req.body.theatreId;
      } else if (req.body.theatreName) {
        const th = await prisma.theatre.findFirst({ where: { name: req.body.theatreName } });
        if (th) updateData.theatreId = th.id;
      }

      if (req.body.price || req.body.pricePerSeat) {
        const newPrice = Number(req.body.price || req.body.pricePerSeat);
        if (!isNaN(newPrice) && newPrice > 0) {
          await prisma.showSeat.updateMany({
            where: { showId: targetId },
            data: { price: newPrice }
          }).catch(() => { });
        }
      }

      const show = await prisma.show.update({
        where: { id: targetId },
        data: updateData
      });

      return res.json({
        success: true,
        message: "Show updated successfully",
        data: { show }
      });
    } catch (error) {
      next(error);
    }
  });

// 5. Admin: Delete / Cancel Show
router.delete(
  "/:id",
  authenticate,
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "ASSISTANT_MANAGER"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      let targetId = id;
      let existing = await prisma.show.findUnique({ where: { id } });
      if (!existing) {
        existing = await prisma.show.findFirst({
          where: {
            OR: [{ id }, { id: `shw_${id}` }]
          }
        });
        if (existing) targetId = existing.id;
      }

      const isPrivilegedOwnerOrAdmin = ["SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER"].includes(req.user?.role || "");
      if (!isPrivilegedOwnerOrAdmin && existing) {
        const assigned = Array.isArray(req.user?.assignedScreens) ? req.user!.assignedScreens : [];
        if (assigned.length > 0 && !assigned.includes("ALL") && !assigned.includes(existing.screenId)) {
          return res.status(403).json({ success: false, message: "Access denied for this screen's show." });
        }
        const secCode = String(req.body?.securityCode || req.query?.securityCode || req.headers["x-security-code"] || "");
        const secCheck = securityCodeService.verifyAndConsume({
          theatreId: existing.theatreId,
          code: secCode,
          operation: "SHOW_DELETION",
          actorUserId: req.user?.userId,
          actorEmail: req.user?.email,
          actorRole: req.user?.role,
          ip: req.ip
        });
        if (!secCheck.valid) {
          return res.status(secCheck.statusCode).json({ success: false, message: secCheck.message });
        }
      }

      await prisma.show.update({
        where: { id: targetId },
        data: { status: "CANCELLED" }
      }).catch(async () => {
        await prisma.show.delete({ where: { id: targetId } });
      });

      return res.json({
        success: true,
        message: "Show cancelled successfully"
      });
    } catch (error) {
      next(error);
    }
  });

export default router;
