import { Router, Request, Response, NextFunction } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { prisma } from "../../config/database";
import { redis } from "../../config/redis";
import { authenticate } from "../../middleware/auth";
import { authorize, authorizeTheatre, authorizeScreen } from "../../middleware/authorize";
import { bookingService } from "../bookings/booking.service";
import { SeatBlockStore, SeatBlockCategory } from "./seatBlockStore";
import { securityCodeService } from "./securityCode.service";
import { TheatreManagersStore } from "./theatreManagers.store";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../shared/errors";

const router = Router();

const DATA_DIR = path.resolve(process.cwd(), "server/data");
const STAFF_ROSTER_FILE = path.join(DATA_DIR, "theatre_staff_roster.json");
const STAFF_ACTIVITY_FILE = path.join(DATA_DIR, "theatre_staff_activity.json");
const STAFF_ATTENDANCE_FILE = path.join(DATA_DIR, "theatre_staff_attendance.json");

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function normTheatre(v: string | number): string {
  return String(v || "").trim().toLowerCase().replace(/^th_/, "");
}

function readJsonArray(filePath: string): any[] {
  try {
    ensureDir();
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function writeJsonArray(filePath: string, data: any[]) {
  ensureDir();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}

function logStaffActivity(entry: {
  theatreId: string;
  staffId?: string;
  actor: string;
  actorRole?: string;
  action: string;
  details: string;
}) {
  const list = readJsonArray(STAFF_ACTIVITY_FILE);
  list.unshift({
    id: `SACT-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
    timestamp: new Date().toISOString(),
    ...entry
  });
  writeJsonArray(STAFF_ACTIVITY_FILE, list.slice(0, 1500));
}

function parseTicketMeta(ticket: any): any {
  if (!ticket?.scannedBy) return {};
  if (typeof ticket.scannedBy === "string" && ticket.scannedBy.trim().startsWith("{")) {
    try {
      return JSON.parse(ticket.scannedBy);
    } catch {
      return {};
    }
  }
  return {};
}

function sanitizeSeatCode(code: string): string {
  return String(code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function parsePgUtcDate(val: any): Date {
  if (val instanceof Date) return val;
  const s = String(val || "").trim();
  if (!s) return new Date(NaN);
  // PostgreSQL `timestamp without time zone` returns UTC strings without trailing `Z`
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    return new Date(`${s.replace(" ", "T")}Z`);
  }
  return new Date(s);
}

function isPrivilegeExemptFromCode(role?: string): boolean {
  return ["SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER"].includes(String(role || "").toUpperCase());
}

/**
 * Hydrates Booking relations manually because Supabase HTTP proxy returns flat table rows without nested `include`.
 */
async function hydrateTheatreBookings(theatreId: string, rawBookings: any[]): Promise<any[]> {
  if (!Array.isArray(rawBookings) || rawBookings.length === 0) return [];

  const bookingIds = Array.from(new Set(rawBookings.map((b) => b.id).filter(Boolean)));
  const userIds = Array.from(new Set(rawBookings.map((b) => b.userId).filter(Boolean)));

  const [tickets, payments, bookingItems, shows, screens, theatre, users] = await Promise.all([
    bookingIds.length > 0 ? prisma.ticket.findMany({ where: { bookingId: { in: bookingIds } } }).catch(() => []) : [],
    bookingIds.length > 0 ? prisma.payment.findMany({ where: { bookingId: { in: bookingIds } } }).catch(() => []) : [],
    bookingIds.length > 0 ? prisma.bookingItem.findMany({ where: { bookingId: { in: bookingIds } } }).catch(() => []) : [],
    prisma.show.findMany({ where: { theatreId } }).catch(() => []),
    prisma.screen.findMany({ where: { theatreId } }).catch(() => []),
    prisma.theatre.findUnique({ where: { id: theatreId } }).catch(() => null),
    userIds.length > 0 ? prisma.user.findMany({ where: { id: { in: userIds } } }).catch(() => []) : []
  ]);

  const movieIds = Array.from(new Set(shows.map((s: any) => s.movieId).filter(Boolean)));
  const screenIds = Array.from(new Set(screens.map((sc: any) => sc.id).filter(Boolean)));
  const showSeatIds = Array.from(new Set(bookingItems.map((it: any) => it.showSeatId).filter(Boolean)));

  const [movies, showSeats, seats] = await Promise.all([
    movieIds.length > 0 ? prisma.movie.findMany({ where: { id: { in: movieIds } } }).catch(() => []) : [],
    showSeatIds.length > 0 ? prisma.showSeat.findMany({ where: { id: { in: showSeatIds } } }).catch(() => []) : [],
    screenIds.length > 0 ? prisma.seat.findMany({ where: { screenId: { in: screenIds } } }).catch(() => []) : []
  ]);

  const ticketByBooking = new Map<string, any>(tickets.map((t: any) => [t.bookingId, t]));
  const paymentByBooking = new Map<string, any>(payments.map((p: any) => [p.bookingId, p]));
  const movieById = new Map<string, any>(movies.map((m: any) => [m.id, m]));
  const screenById = new Map<string, any>(screens.map((sc: any) => [sc.id, sc]));
  const userById = new Map<string, any>(users.map((u: any) => [u.id, u]));
  const seatById = new Map<string, any>(seats.map((s: any) => [s.id, s]));
  const showSeatById = new Map<string, any>(
    showSeats.map((ss: any) => [ss.id, { ...ss, seat: ss.seat || seatById.get(ss.seatId) || null }])
  );

  const showById = new Map<string, any>(
    shows.map((sh: any) => [
      sh.id,
      {
        ...sh,
        movie: sh.movie || movieById.get(sh.movieId) || null,
        screen: sh.screen || screenById.get(sh.screenId) || null,
        theatre: sh.theatre || theatre || null
      }
    ])
  );

  const itemsByBooking = new Map<string, any[]>();
  for (const it of bookingItems) {
    const hydratedItem = {
      ...it,
      showSeat: it.showSeat || showSeatById.get(it.showSeatId) || null
    };
    const arr = itemsByBooking.get(it.bookingId) || [];
    arr.push(hydratedItem);
    itemsByBooking.set(it.bookingId, arr);
  }

  return rawBookings.map((b) => ({
    ...b,
    ticket: b.ticket || ticketByBooking.get(b.id) || null,
    payment: b.payment || paymentByBooking.get(b.id) || null,
    show: b.show || showById.get(b.showId) || null,
    user: b.user || userById.get(b.userId) || null,
    items: Array.isArray(b.items) && b.items.length > 0 ? b.items : (itemsByBooking.get(b.id) || [])
  }));
}

/**
 * Helper: resolves all shows and their seats/bookings for a theatre, honoring period bounds
 */
function resolvePeriodBounds(period: string, startDate?: string, endDate?: string) {
  const now = new Date();
  let start: Date;
  let end: Date = new Date(now);
  end.setHours(23, 59, 59, 999);

  if (period === "custom" && startDate && endDate) {
    start = new Date(startDate);
    start.setHours(0, 0, 0, 0);
    end = new Date(endDate);
    end.setHours(23, 59, 59, 999);
  } else if (period === "weekly" || period === "7d") {
    start = new Date(now);
    start.setDate(now.getDate() - 6);
    start.setHours(0, 0, 0, 0);
  } else if (period === "monthly" || period === "30d") {
    start = new Date(now);
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
  } else if (period === "yearly" || period === "365d") {
    start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
  } else if (period === "yesterday") {
    start = new Date(now);
    start.setDate(now.getDate() - 1);
    start.setHours(0, 0, 0, 0);
    end = new Date(start);
    end.setHours(23, 59, 59, 999);
  } else {
    // daily / today
    start = new Date(now);
    start.setHours(0, 0, 0, 0);
  }

  const durationMs = Math.max(86400000, end.getTime() - start.getTime() + 1);
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - durationMs + 1);

  return { start, end, prevStart, prevEnd };
}

// =========================================================================
// 1. POS BOOKING CHECKOUT, TRANSACTIONS & RECONCILIATION
// =========================================================================

// POST /api/v1/theatres/:theatreId/pos/checkout
router.post(
  "/:theatreId/pos/checkout",
  authenticate,
  authorizeTheatre("theatreId"),
  authorize(
    "SUPER_ADMIN",
    "ADMIN",
    "THEATRE_ADMIN",
    "THEATRE_OWNER",
    "THEATRE_MANAGER",
    "ASSISTANT_MANAGER",
    "FLOOR_SUPERVISOR",
    "BOOKING_EXECUTIVE",
    "CASHIER"
  ),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { theatreId } = req.params;
      const {
        showId,
        seats: requestedSeatCodes,
        paymentMethod = "POS_CASH",
        customerName,
        customerMobile,
        customerEmail,
        counterId,
        cashierName
      } = req.body || {};

      if (!showId || !Array.isArray(requestedSeatCodes) || requestedSeatCodes.length === 0) {
        throw new ValidationError("showId and a non-empty seats array are required for POS checkout.");
      }

      const rawShow = await prisma.show.findUnique({ where: { id: String(showId) } });
      if (!rawShow) {
        throw new NotFoundError("Show", String(showId));
      }

      const [showMovie, showScreen, showTheatre] = await Promise.all([
        prisma.movie.findUnique({ where: { id: rawShow.movieId } }).catch(() => null),
        prisma.screen.findUnique({ where: { id: rawShow.screenId } }).catch(() => null),
        prisma.theatre.findUnique({ where: { id: rawShow.theatreId } }).catch(() => null)
      ]);
      const show = {
        ...rawShow,
        movie: rawShow.movie || showMovie,
        screen: rawShow.screen || showScreen,
        theatre: rawShow.theatre || showTheatre
      };

      if (normTheatre(show.theatreId) !== normTheatre(theatreId)) {
        throw new ForbiddenError("Selected show does not belong to your assigned theatre.");
      }

      // Screen access enforcement for role-scoped managers / executives
      const assignedScreens: string[] = Array.isArray(req.user?.assignedScreens) ? req.user!.assignedScreens : [];
      if (
        assignedScreens.length > 0 &&
        !assignedScreens.includes("ALL") &&
        !isPrivilegeExemptFromCode(req.user?.role) &&
        !assignedScreens.includes(show.screenId)
      ) {
        throw new ForbiddenError(`You are not assigned to book tickets on screen '${show.screen?.name || show.screenId}'.`);
      }

      const normalizedRequested = requestedSeatCodes.map(sanitizeSeatCode).filter(Boolean);
      const uniqueCodes = Array.from(new Set(normalizedRequested));

      // Fetch real Screen Seats & ShowSeats from PostgreSQL
      const [screenSeats, existingShowSeats, existingBookings] = await Promise.all([
        prisma.seat.findMany({ where: { screenId: show.screenId } }),
        prisma.showSeat.findMany({ where: { showId: show.id }, include: { seat: true } }),
        prisma.booking.findMany({
          where: { showId: show.id, status: { in: ["CONFIRMED", "PENDING"] } },
          include: { ticket: true, items: { include: { showSeat: { include: { seat: true } } } } }
        })
      ]);

      const seatByCode = new Map<string, any>();
      const seatById = new Map<string, any>();
      for (const s of screenSeats) {
        seatById.set(s.id, s);
        seatByCode.set(`${s.row}${s.number}`.toUpperCase(), s);
      }

      const showSeatByCode = new Map<string, any>();
      for (const ss of existingShowSeats) {
        const sObj = ss.seat || seatById.get(ss.seatId);
        if (sObj) {
          showSeatByCode.set(`${sObj.row}${sObj.number}`.toUpperCase(), ss);
        }
      }

      // Collect seats already claimed by Bookings (even without ShowSeat join rows)
      const bookedViaTickets = new Set<string>();
      for (const b of existingBookings) {
        for (const item of b.items || []) {
          if (item.showSeat?.seat) {
            bookedViaTickets.add(`${item.showSeat.seat.row}${item.showSeat.seat.number}`.toUpperCase());
          }
        }
        const meta = parseTicketMeta((b as any).ticket);
        if (Array.isArray(meta.seats)) {
          for (const sc of meta.seats) bookedViaTickets.add(sanitizeSeatCode(sc));
        }
      }

      const activeBlockMap = SeatBlockStore.getActiveMap(show.theatreId, show.screenId);
      const matchedSeatRows: Array<{ code: string; seat: any; showSeat: any; price: number }> = [];

      for (const code of uniqueCodes) {
        const dbSeat = seatByCode.get(code);
        if (!dbSeat) {
          throw new ValidationError(`Seat '${code}' does not exist on screen '${show.screen?.name || show.screenId}'.`);
        }
        const dbShowSeat = showSeatByCode.get(code);

        if (dbSeat.status === "BLOCKED" || dbShowSeat?.status === "BLOCKED" || activeBlockMap[code]) {
          const reason = activeBlockMap[code]?.reason || "Seat blocked by management";
          throw new ConflictError(`Seat ${code} is blocked (${reason}) and cannot be sold at POS.`);
        }

        if (
          bookedViaTickets.has(code) ||
          dbShowSeat?.status === "BOOKED" ||
          dbShowSeat?.status === "SOLD"
        ) {
          throw new ConflictError(`Seat ${code} has already been booked (online or at counter). Refresh layout.`);
        }

        if (
          dbShowSeat?.status === "LOCKED" &&
          dbShowSeat.lockedUntil &&
          new Date(dbShowSeat.lockedUntil).getTime() > Date.now() &&
          dbShowSeat.lockedBy !== req.user?.userId
        ) {
          throw new ConflictError(`Seat ${code} is currently held in an active customer checkout.`);
        }

        const seatPrice = Number(dbShowSeat?.price || dbSeat.price || show.price || 250);
        matchedSeatRows.push({
          code,
          seat: dbSeat,
          showSeat: dbShowSeat,
          price: seatPrice
        });
      }

      // Check Redis locks across both patterns
      for (const row of matchedSeatRows) {
        const lockKeys = [
          `seat_lock:${show.id}:${row.code}`,
          ...(row.showSeat?.id ? [`lock:show:${show.id}:seat:${row.showSeat.id}`] : [])
        ];
        for (const lk of lockKeys) {
          const holder = await redis.get(lk).catch(() => null);
          if (holder && holder !== req.user?.userId) {
            throw new ConflictError(`Seat ${row.code} is temporarily locked by another customer.`);
          }
        }
      }

      // Ensure ShowSeat rows exist for every chosen seat & calculate authoritative fees
      for (const row of matchedSeatRows) {
        if (!row.showSeat) {
          const fallbackExisting = await prisma.showSeat.findFirst({
            where: { showId: show.id, seatId: row.seat.id }
          }).catch(() => null);
          if (fallbackExisting) {
            if (fallbackExisting.status === "BOOKED" || fallbackExisting.status === "SOLD") {
              throw new ConflictError(`Seat ${row.code} has already been booked.`);
            }
            if (fallbackExisting.status === "BLOCKED") {
              throw new ConflictError(`Seat ${row.code} is blocked by management.`);
            }
            row.showSeat = fallbackExisting;
          } else {
            row.showSeat = await prisma.showSeat.create({
              data: {
                showId: show.id,
                seatId: row.seat.id,
                price: row.price,
                status: "AVAILABLE"
              }
            });
          }
        }
      }

      const priceBreakdown = await bookingService.calculateBookingPrice({
        showId: show.id,
        tickets: matchedSeatRows.map((r) => ({
          price: r.price,
          category: r.seat.category || "REGULAR"
        }))
      });

      const bookingNumber = `POS-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
      const qrToken = `QR_POS_${bookingNumber}`;
      const resolvedCustomerName = String(customerName || "Counter Walk-in Patron").trim();
      const resolvedCustomerMobile = String(customerMobile || "N/A").trim();
      const resolvedCounter = counterId || req.user?.assignedCounter || "POS Counter 1";
      const resolvedCashier = cashierName || req.user?.name || req.user?.email || "Box Office Cashier";

      // Acquire atomic distributed lock per seat before writing to PostgreSQL
      const posLockHolder = req.user?.userId || `pos_${resolvedCounter}`;
      const acquiredLockKeys: string[] = [];
      try {
        for (const row of matchedSeatRows) {
          const rKey = `pos_checkout_lock:${show.id}:${row.code}`;
          const gotLock = await redis.setnx(rKey, posLockHolder, 30);
          if (!gotLock) {
            throw new ConflictError(`Seat ${row.code} is currently being processed by another counter or web checkout.`);
          }
          acquiredLockKeys.push(rKey);
        }

        // Re-verify ShowSeats atomically immediately prior to write
        const targetSsIds = matchedSeatRows.map((r) => r.showSeat.id);
        const latestSs = await prisma.showSeat.findMany({
          where: { id: { in: targetSsIds }, showId: show.id }
        });
        if (latestSs.some((ss: any) => ss.status === "BOOKED" || ss.status === "BLOCKED" || ss.status === "SOLD")) {
          throw new ConflictError("One or more selected seats were just claimed in parallel.");
        }

        const created = await prisma.booking.create({
          data: {
            bookingNumber,
            theatreId: show.theatreId,
            showId: show.id,
            userId: null, // POS walk-in patron
            ticketAmount: priceBreakdown.ticketAmount,
            platformFee: priceBreakdown.platformFee,
            convenienceFee: priceBreakdown.convenienceFee,
            taxAmount: priceBreakdown.taxAmount,
            discountAmount: 0,
            gatewayFee: 0,
            totalAmount: priceBreakdown.totalAmount,
            status: "CONFIRMED"
          } as any
        });

        try {
          for (const r of matchedSeatRows) {
            await prisma.bookingItem.create({
              data: {
                bookingId: bookingIdOrCreated(created),
                showSeatId: r.showSeat.id,
                price: r.price
              }
            });
          }

          await prisma.showSeat.updateMany({
            where: { id: { in: targetSsIds }, showId: show.id },
            data: {
              status: "BOOKED",
              lockedBy: null,
              lockedUntil: null
            }
          });

          await prisma.payment.create({
            data: {
              bookingId: created.id,
              provider: String(paymentMethod).toUpperCase(),
              providerId: `POSREF-${bookingNumber}`,
              amount: priceBreakdown.totalAmount,
              currency: "INR",
              status: "SUCCESS"
            } as any
          });

          const ticketMetadata = JSON.stringify({
            source: "POS",
            counterId: resolvedCounter,
            cashierId: req.user?.userId || "cashier",
            cashierName: resolvedCashier,
            employeeId: req.user?.employeeId || null,
            customerName: resolvedCustomerName,
            customerMobile: resolvedCustomerMobile,
            customerEmail: customerEmail || null,
            paymentMethod: String(paymentMethod).toUpperCase(),
            screenId: show.screenId,
            screenName: show.screen?.name || "Screen",
            seats: uniqueCodes,
            seatDetails: matchedSeatRows.map((r) => ({
              seatCode: r.code,
              category: r.seat.category,
              price: r.price
            })),
            priceBreakdown
          });

          await prisma.ticket.create({
            data: {
              bookingId: created.id,
              ticketCode: bookingNumber,
              qrToken,
              isUsed: false,
              scannedBy: ticketMetadata
            } as any
          });
        } catch (writeErr) {
          await prisma.booking.delete({ where: { id: created.id } }).catch(() => {});
          throw writeErr;
        }

        function bookingIdOrCreated(b: any) {
          return b.id;
        }

        // Clear any lingering Redis locks
        for (const row of matchedSeatRows) {
          await redis.del(`seat_lock:${show.id}:${row.code}`).catch(() => {});
          if (row.showSeat?.id) {
            await redis.del(`lock:show:${show.id}:seat:${row.showSeat.id}`).catch(() => {});
          }
        }

        logStaffActivity({
          theatreId: show.theatreId,
          staffId: req.user?.employeeId || req.user?.userId,
          actor: resolvedCashier,
          actorRole: req.user?.role,
          action: "POS_TICKET_SOLD",
          details: `Issued POS ticket ${bookingNumber} for ${show.movie?.title || "Movie"} (${show.screen?.name}) seats [${uniqueCodes.join(", ")}] via ${paymentMethod} — ₹${priceBreakdown.totalAmount}`
        });

        return res.status(201).json({
          success: true,
          message: "POS booking confirmed and seat inventory updated.",
          data: {
            booking: {
              id: created.id,
              bookingNumber,
              qrToken,
              theatreId: show.theatreId,
              theatreName: show.theatre?.name,
              screenId: show.screenId,
              screenName: show.screen?.name,
              showId: show.id,
              movieTitle: show.movie?.title,
              showTime: show.startTime,
              seats: uniqueCodes,
              customerName: resolvedCustomerName,
              customerMobile: resolvedCustomerMobile,
              paymentMethod: String(paymentMethod).toUpperCase(),
              counterId: resolvedCounter,
              cashierName: resolvedCashier,
              source: "POS",
              status: "CONFIRMED",
              ticketAmount: priceBreakdown.ticketAmount,
              convenienceFee: priceBreakdown.convenienceFee,
              taxAmount: priceBreakdown.taxAmount,
              totalAmount: priceBreakdown.totalAmount,
              createdAt: created.createdAt
            }
          }
        });
      } finally {
        for (const lk of acquiredLockKeys) {
          await redis.del(lk).catch(() => {});
        }
      }
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/v1/theatres/:theatreId/pos/transactions
router.get(
  "/:theatreId/pos/transactions",
  authenticate,
  authorizeTheatre("theatreId"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { theatreId } = req.params;
      const dbTheatre = await prisma.theatre.findFirst({ where: { id: theatreId } }).catch(() => null);
      const targetId = dbTheatre?.id || theatreId;

      const rawBookings = await prisma.booking.findMany({
        where: { theatreId: targetId },
        orderBy: { createdAt: "desc" },
        take: 150
      });
      const bookings = await hydrateTheatreBookings(targetId, rawBookings);

      const posTransactions = bookings
        .filter((b: any) => {
          const meta = parseTicketMeta(b.ticket);
          return (
            meta.source === "POS" ||
            String(b.bookingNumber || "").startsWith("POS-") ||
            String(b.payment?.provider || "").startsWith("POS_")
          );
        })
        .map((b: any) => {
          const meta = parseTicketMeta(b.ticket);
          const itemSeats = (b.items || []).map((it: any) =>
            it.showSeat?.seat ? `${it.showSeat.seat.row}${it.showSeat.seat.number}` : null
          ).filter(Boolean);
          const seats = itemSeats.length > 0 ? itemSeats : (meta.seats || []);

          return {
            id: b.id,
            bookingNumber: b.bookingNumber,
            showId: b.showId,
            movieTitle: b.show?.movie?.title || meta.movieTitle || "Movie",
            screenId: b.show?.screenId || meta.screenId,
            screenName: b.show?.screen?.name || meta.screenName || "Screen",
            showTime: b.show?.startTime,
            seats,
            seatCount: seats.length || 1,
            customerName: meta.customerName || "Walk-in Patron",
            customerMobile: meta.customerMobile || "N/A",
            paymentMethod: meta.paymentMethod || b.payment?.provider || "POS_CASH",
            counterId: meta.counterId || "POS Counter 1",
            cashierName: meta.cashierName || "Cashier",
            ticketAmount: Number(b.ticketAmount || 0),
            convenienceFee: Number(b.convenienceFee || 0),
            taxAmount: Number(b.taxAmount || 0),
            totalAmount: Number(b.totalAmount || 0),
            status: b.status,
            createdAt: b.createdAt
          };
        });

      return res.json({
        success: true,
        data: { transactions: posTransactions }
      });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/v1/theatres/:theatreId/pos/reconciliation
router.get(
  "/:theatreId/pos/reconciliation",
  authenticate,
  authorizeTheatre("theatreId"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { theatreId } = req.params;
      const dateStr = req.query.date ? String(req.query.date) : new Date().toISOString().split("T")[0];
      const dayStart = new Date(`${dateStr}T00:00:00.000Z`);
      const dayEnd = new Date(`${dateStr}T23:59:59.999Z`);

      const rawBookings = await prisma.booking.findMany({
        where: {
          theatreId,
          createdAt: { gte: dayStart, lte: dayEnd }
        }
      });
      const bookings = await hydrateTheatreBookings(theatreId, rawBookings);

      let cashRevenue = 0;
      let upiRevenue = 0;
      let cardRevenue = 0;
      let ticketsSold = 0;
      let posTransactionsCount = 0;
      let cancelledAmount = 0;

      for (const b of bookings as any[]) {
        const meta = parseTicketMeta(b.ticket);
        const isPos =
          meta.source === "POS" ||
          String(b.bookingNumber || "").startsWith("POS-") ||
          String(b.payment?.provider || "").startsWith("POS_");
        if (!isPos) continue;

        if (b.status === "CANCELLED" || b.status === "REFUNDED") {
          cancelledAmount += Number(b.totalAmount || 0);
          continue;
        }

        posTransactionsCount++;
        const seatCount = (b.items?.length || 0) || (Array.isArray(meta.seats) ? meta.seats.length : 1);
        ticketsSold += seatCount;

        const method = String(meta.paymentMethod || b.payment?.provider || "POS_CASH").toUpperCase();
        const amt = Number(b.totalAmount || 0);
        if (method.includes("UPI")) upiRevenue += amt;
        else if (method.includes("CARD")) cardRevenue += amt;
        else cashRevenue += amt;
      }

      return res.json({
        success: true,
        data: {
          date: dateStr,
          summary: {
            cashRevenue,
            upiRevenue,
            cardRevenue,
            totalPosRevenue: cashRevenue + upiRevenue + cardRevenue,
            ticketsSold,
            transactionsCount: posTransactionsCount,
            cancelledAmount
          }
        }
      });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/v1/theatres/:theatreId/shows/:showId/release-expired-locks
router.post(
  "/:theatreId/shows/:showId/release-expired-locks",
  authenticate,
  authorizeTheatre("theatreId"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { showId } = req.params;
      const now = new Date();
      const expired = await prisma.showSeat.updateMany({
        where: {
          showId,
          status: "LOCKED",
          lockedUntil: { lt: now }
        },
        data: {
          status: "AVAILABLE",
          lockedBy: null,
          lockedUntil: null
        }
      });

      return res.json({
        success: true,
        message: `Released ${expired.count || 0} expired seat locks.`,
        data: { releasedCount: expired.count || 0 }
      });
    } catch (err) {
      next(err);
    }
  }
);

// =========================================================================
// 2. SEAT BLOCKING & UNBLOCKING MANAGEMENT (MULTI-SEAT + AUDIT HISTORY)
// =========================================================================

async function handleBlockSeats(req: Request, res: Response, next: NextFunction) {
  try {
    const { theatreId, screenId, seatCode } = req.params;
    const {
      seatCodes: bodySeatCodes,
      reason,
      category = "MANAGEMENT",
      securityCode
    } = req.body || {};

    const requestedList: string[] = Array.isArray(bodySeatCodes) && bodySeatCodes.length > 0
      ? bodySeatCodes.map(sanitizeSeatCode)
      : seatCode
        ? [sanitizeSeatCode(seatCode)]
        : [];

    if (requestedList.length === 0) {
      throw new ValidationError("At least one seatCode is required to block.");
    }
    if (!reason || !String(reason).trim()) {
      throw new ValidationError("A blocking reason is mandatory for audit compliance.");
    }

    // If a manager supplies a security code for sensitive override, verify & log it
    if (securityCode) {
      const secCheck = securityCodeService.verifyAndConsume({
        theatreId,
        code: String(securityCode),
        operation: "SEAT_BLOCK_OVERRIDE",
        actorUserId: req.user?.userId,
        actorEmail: req.user?.email,
        actorRole: req.user?.role,
        ip: req.ip
      });
      if (!secCheck.valid) {
        return res.status(secCheck.statusCode).json({ success: false, message: secCheck.message });
      }
    }

    const screenSeats = await prisma.seat.findMany({ where: { screenId } });
    const seatIdsToBlock: string[] = [];
    const verifiedCodes: string[] = [];

    for (const code of requestedList) {
      const match = screenSeats.find((s: any) => `${s.row}${s.number}`.toUpperCase() === code);
      if (match) {
        seatIdsToBlock.push(match.id);
        verifiedCodes.push(code);
      }
    }

    if (seatIdsToBlock.length === 0) {
      throw new NotFoundError("Seats", requestedList.join(", "));
    }

    // Persist BLOCKED status in PostgreSQL Seat table
    await prisma.seat.updateMany({
      where: { id: { in: seatIdsToBlock }, screenId },
      data: { status: "BLOCKED" }
    });

    // Also update non-booked ShowSeats for upcoming shows on this screen so POS + online block immediately
    const screenShows = await prisma.show.findMany({
      where: { screenId, status: "ACTIVE" }
    });
    for (const sh of screenShows) {
      await prisma.showSeat.updateMany({
        where: {
          showId: sh.id,
          seatId: { in: seatIdsToBlock },
          status: { notIn: ["BOOKED", "SOLD"] }
        },
        data: { status: "BLOCKED", lockedBy: null, lockedUntil: null }
      });
    }

    const actor = req.user?.name || req.user?.email || "Authorized Operator";
    const auditEntry = SeatBlockStore.setBlockedSeats({
      theatreId,
      screenId,
      seatCodes: verifiedCodes,
      category: String(category).toUpperCase() as SeatBlockCategory,
      reason: String(reason).trim(),
      actor,
      actorRole: req.user?.role || "THEATRE_MANAGER"
    });

    logStaffActivity({
      theatreId,
      staffId: req.user?.employeeId || req.user?.userId,
      actor,
      actorRole: req.user?.role,
      action: "SEATS_BLOCKED",
      details: `Blocked seats [${verifiedCodes.join(", ")}] on screen ${screenId} (${category}): ${reason}`
    });

    return res.json({
      success: true,
      message: `Blocked ${verifiedCodes.length} seat(s): ${verifiedCodes.join(", ")}`,
      data: { blockedSeats: verifiedCodes, auditEntry }
    });
  } catch (err) {
    next(err);
  }
}

async function handleUnblockSeats(req: Request, res: Response, next: NextFunction) {
  try {
    const { theatreId, screenId, seatCode } = req.params;
    const { seatCodes: bodySeatCodes, reason = "Released by theatre management" } = req.body || {};

    const requestedList: string[] = Array.isArray(bodySeatCodes) && bodySeatCodes.length > 0
      ? bodySeatCodes.map(sanitizeSeatCode)
      : seatCode
        ? [sanitizeSeatCode(seatCode)]
        : [];

    if (requestedList.length === 0) {
      throw new ValidationError("At least one seatCode is required to unblock.");
    }

    const screenSeats = await prisma.seat.findMany({ where: { screenId } });
    const seatIdsToRelease: string[] = [];
    const verifiedCodes: string[] = [];

    for (const code of requestedList) {
      const match = screenSeats.find((s: any) => `${s.row}${s.number}`.toUpperCase() === code);
      if (match) {
        seatIdsToRelease.push(match.id);
        verifiedCodes.push(code);
      }
    }

    if (seatIdsToRelease.length === 0) {
      throw new NotFoundError("Seats", requestedList.join(", "));
    }

    await prisma.seat.updateMany({
      where: { id: { in: seatIdsToRelease }, screenId },
      data: { status: "AVAILABLE" }
    });

    const screenShows = await prisma.show.findMany({
      where: { screenId, status: "ACTIVE" }
    });
    for (const sh of screenShows) {
      await prisma.showSeat.updateMany({
        where: {
          showId: sh.id,
          seatId: { in: seatIdsToRelease },
          status: "BLOCKED"
        },
        data: { status: "AVAILABLE" }
      });
    }

    const actor = req.user?.name || req.user?.email || "Authorized Operator";
    const auditEntry = SeatBlockStore.clearBlockedSeats({
      theatreId,
      screenId,
      seatCodes: verifiedCodes,
      reason: String(reason).trim(),
      actor,
      actorRole: req.user?.role || "THEATRE_MANAGER"
    });

    logStaffActivity({
      theatreId,
      staffId: req.user?.employeeId || req.user?.userId,
      actor,
      actorRole: req.user?.role,
      action: "SEATS_UNBLOCKED",
      details: `Unblocked seats [${verifiedCodes.join(", ")}] on screen ${screenId}: ${reason}`
    });

    return res.json({
      success: true,
      message: `Unblocked ${verifiedCodes.length} seat(s): ${verifiedCodes.join(", ")}`,
      data: { unblockedSeats: verifiedCodes, auditEntry }
    });
  } catch (err) {
    next(err);
  }
}

router.post(
  "/:theatreId/screens/:screenId/seats/block",
  authenticate,
  authorizeTheatre("theatreId"),
  authorizeScreen("screenId"),
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "ASSISTANT_MANAGER", "FLOOR_SUPERVISOR"),
  handleBlockSeats
);

router.post(
  "/:theatreId/screens/:screenId/seats/:seatCode/block",
  authenticate,
  authorizeTheatre("theatreId"),
  authorizeScreen("screenId"),
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "ASSISTANT_MANAGER", "FLOOR_SUPERVISOR"),
  handleBlockSeats
);

router.post(
  "/:theatreId/screens/:screenId/seats/unblock",
  authenticate,
  authorizeTheatre("theatreId"),
  authorizeScreen("screenId"),
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "ASSISTANT_MANAGER", "FLOOR_SUPERVISOR"),
  handleUnblockSeats
);

router.post(
  "/:theatreId/screens/:screenId/seats/:seatCode/release",
  authenticate,
  authorizeTheatre("theatreId"),
  authorizeScreen("screenId"),
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "ASSISTANT_MANAGER", "FLOOR_SUPERVISOR"),
  handleUnblockSeats
);

router.get(
  "/:theatreId/screens/:screenId/blocking-history",
  authenticate,
  authorizeTheatre("theatreId"),
  authorizeScreen("screenId"),
  async (req: Request, res: Response) => {
    const { theatreId, screenId } = req.params;
    const history = SeatBlockStore.getHistory(theatreId, screenId === "ALL" ? undefined : screenId, 200);
    const activeBlocks = screenId !== "ALL" ? SeatBlockStore.getActiveMap(theatreId, screenId) : {};
    return res.json({
      success: true,
      data: { history, activeBlocks }
    });
  }
);

// =========================================================================
// 3. EMPLOYEE ALLOCATION DASHBOARD & ATTENDANCE
// =========================================================================

router.get(
  "/:theatreId/staff-roster",
  authenticate,
  authorizeTheatre("theatreId"),
  async (req: Request, res: Response) => {
    const { theatreId } = req.params;
    const normT = normTheatre(theatreId);

    // Combine explicit theatre staff roster + admin-provisioned managers for this theatre
    const staffList = readJsonArray(STAFF_ROSTER_FILE).filter((s) => normTheatre(s.theatreId) === normT);
    const adminManagers = TheatreManagersStore.loadAll()
      .filter((m) => normTheatre(m.theatreId) === normT)
      .map((m) => ({
        id: m.id,
        theatreId: m.theatreId,
        employeeId: m.employeeId,
        name: m.fullName,
        email: m.email,
        mobile: m.mobile,
        role: m.assignedRole,
        designation: m.assignedRole.replace(/_/g, " "),
        department: "MANAGEMENT",
        assignedScreens: m.assignedScreens,
        assignedScreen: (m.assignedScreens || []).join(", "),
        assignedCounter: m.assignedCounter || null,
        shift: "GENERAL",
        workingHours: "09:00 - 18:00",
        permissions: ["MANAGE_SHOWS", "BLOCK_SEATS", "VIEW_BOOKINGS", "POS_CHECKOUT"],
        status: m.status,
        attendanceStatus: "OFF_DUTY",
        source: "ADMIN_PROVISIONED",
        lastLoginAt: m.lastLoginAt,
        createdAt: m.invitedAt
      }));

    // Deduplicate by email
    const mergedMap = new Map<string, any>();
    for (const m of adminManagers) mergedMap.set(m.email.toLowerCase(), m);
    for (const s of staffList) mergedMap.set((s.email || s.id).toLowerCase(), s);

    let combined = Array.from(mergedMap.values());

    // Role-based filtering: non-owners/non-managers only see staff in their assigned screen/counter or self
    const requesterRole = String(req.user?.role || "").toUpperCase();
    if (!["SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER"].includes(requesterRole)) {
      const myScreens: string[] = Array.isArray(req.user?.assignedScreens) ? req.user!.assignedScreens : [];
      combined = combined.filter(
        (emp) =>
          emp.email?.toLowerCase() === req.user?.email?.toLowerCase() ||
          myScreens.includes("ALL") ||
          (Array.isArray(emp.assignedScreens) && emp.assignedScreens.some((sc: string) => myScreens.includes(sc)))
      );
    }

    return res.json({
      success: true,
      data: { staff: combined }
    });
  }
);

router.post(
  "/:theatreId/staff-roster",
  authenticate,
  authorizeTheatre("theatreId"),
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "ASSISTANT_MANAGER"),
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const { theatreId } = req.params;
      const body = req.body || {};
      if (!body.name || !body.email) {
        throw new ValidationError("Employee name and email are required.");
      }

      const list = readJsonArray(STAFF_ROSTER_FILE);
      const employeeId = String(body.employeeId || `EMP-${Date.now().toString().slice(-4)}`).toUpperCase();
      const assignedScreens = Array.isArray(body.assignedScreens)
        ? body.assignedScreens
        : body.assignedScreen
          ? [body.assignedScreen]
          : ["ALL"];

      const newStaff = {
        id: `STF-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
        theatreId,
        employeeId,
        name: String(body.name).trim(),
        email: String(body.email).trim().toLowerCase(),
        mobile: String(body.mobile || "").trim(),
        role: String(body.role || "BOOKING_EXECUTIVE").toUpperCase(),
        designation: body.designation || body.role || "Booking Counter Executive",
        department: body.department || "OPERATIONS",
        shift: body.shift || "MORNING",
        workingHours: body.workingHours || "09:30 - 18:30",
        assignedScreens,
        assignedScreen: assignedScreens.join(", "),
        assignedCounter: body.assignedCounter || null,
        permissions: Array.isArray(body.permissions) ? body.permissions : ["POS_CHECKOUT", "TICKET_SCAN"],
        status: body.status || "ACTIVE",
        attendanceStatus: "OFF_DUTY",
        createdBy: req.user?.email || "Theatre Owner",
        createdAt: new Date().toISOString()
      };

      list.unshift(newStaff);
      writeJsonArray(STAFF_ROSTER_FILE, list);

      logStaffActivity({
        theatreId,
        staffId: newStaff.id,
        actor: req.user?.email || "Theatre Owner",
        actorRole: req.user?.role,
        action: "EMPLOYEE_CREATED",
        details: `Allocated ${newStaff.name} (${newStaff.employeeId}) as ${newStaff.role} on screens [${assignedScreens.join(", ")}] & counter ${newStaff.assignedCounter || "None"}`
      });

      return res.status(201).json({ success: true, data: { staff: newStaff } });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  "/:theatreId/staff-roster/:staffId",
  authenticate,
  authorizeTheatre("theatreId"),
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "ASSISTANT_MANAGER"),
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const { theatreId, staffId } = req.params;
      const body = req.body || {};
      const list = readJsonArray(STAFF_ROSTER_FILE);
      const idx = list.findIndex((s) => (s.id === staffId || s.employeeId === staffId) && normTheatre(s.theatreId) === normTheatre(theatreId));

      if (idx < 0) {
        return res.status(404).json({ success: false, message: "Staff member not found in roster." });
      }

      const assignedScreens = Array.isArray(body.assignedScreens)
        ? body.assignedScreens
        : body.assignedScreen !== undefined
          ? (body.assignedScreen ? [body.assignedScreen] : [])
          : list[idx].assignedScreens;

      list[idx] = {
        ...list[idx],
        ...body,
        assignedScreens,
        assignedScreen: Array.isArray(assignedScreens) ? assignedScreens.join(", ") : list[idx].assignedScreen,
        updatedAt: new Date().toISOString()
      };
      writeJsonArray(STAFF_ROSTER_FILE, list);

      logStaffActivity({
        theatreId,
        staffId,
        actor: req.user?.email || "Theatre Owner",
        actorRole: req.user?.role,
        action: "EMPLOYEE_UPDATED",
        details: `Updated assignment for ${list[idx].name} (status=${list[idx].status}, counter=${list[idx].assignedCounter || "None"}, screens=[${(list[idx].assignedScreens || []).join(", ")}])`
      });

      return res.json({ success: true, data: { staff: list[idx] } });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:theatreId/staff-roster/:staffId/attendance",
  authenticate,
  authorizeTheatre("theatreId"),
  (req: Request, res: Response) => {
    const { theatreId, staffId } = req.params;
    const { type = "CHECK_IN", counter, notes } = req.body || {};
    const list = readJsonArray(STAFF_ROSTER_FILE);
    const idx = list.findIndex((s) => s.id === staffId && normTheatre(s.theatreId) === normTheatre(theatreId));

    const attStatus = type === "CHECK_IN" ? "ON_DUTY" : "OFF_DUTY";
    if (idx >= 0) {
      list[idx].attendanceStatus = attStatus;
      list[idx].lastAttendanceAt = new Date().toISOString();
      writeJsonArray(STAFF_ROSTER_FILE, list);
    }

    const attLogs = readJsonArray(STAFF_ATTENDANCE_FILE);
    const record = {
      id: `ATT-${Date.now()}`,
      theatreId,
      staffId,
      staffName: idx >= 0 ? list[idx].name : staffId,
      type,
      counter: counter || (idx >= 0 ? list[idx].assignedCounter : null),
      notes: notes || "",
      recordedBy: req.user?.email || "Operator",
      timestamp: new Date().toISOString()
    };
    attLogs.unshift(record);
    writeJsonArray(STAFF_ATTENDANCE_FILE, attLogs.slice(0, 1500));

    logStaffActivity({
      theatreId,
      staffId,
      actor: req.user?.email || "Operator",
      action: `STAFF_${type}`,
      details: `${record.staffName} marked ${type}${record.counter ? ` at ${record.counter}` : ""}`
    });

    return res.json({ success: true, data: { record } });
  }
);

router.get("/:theatreId/staff-shifts", authenticate, authorizeTheatre("theatreId"), (req: Request, res: Response) => {
  const { theatreId } = req.params;
  const normT = normTheatre(theatreId);
  const roster = readJsonArray(STAFF_ROSTER_FILE).filter((s) => normTheatre(s.theatreId) === normT);
  const shifts = roster.map((s) => ({
    staffId: s.id,
    employeeId: s.employeeId,
    name: s.name,
    role: s.role,
    shift: s.shift || "MORNING",
    workingHours: s.workingHours || "09:30 - 18:30",
    assignedCounter: s.assignedCounter,
    assignedScreens: s.assignedScreens,
    attendanceStatus: s.attendanceStatus || "OFF_DUTY"
  }));
  return res.json({ success: true, data: { shifts } });
});

router.get("/:theatreId/staff-activity", authenticate, authorizeTheatre("theatreId"), (req: Request, res: Response) => {
  const { theatreId } = req.params;
  const normT = normTheatre(theatreId);
  const staffAct = readJsonArray(STAFF_ACTIVITY_FILE).filter((a) => normTheatre(a.theatreId) === normT);
  const mgrAct = TheatreManagersStore.loadActivity({ theatreId, limit: 100 });
  const combined = [...staffAct, ...mgrAct].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
  return res.json({ success: true, data: { activity: combined.slice(0, 150) } });
});

// =========================================================================
// 4. BOOKING HISTORY, CUSTOMER DETAILS, CANCELLATION & REFUND
// =========================================================================

router.get(
  "/:theatreId/bookings",
  authenticate,
  authorizeTheatre("theatreId"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { theatreId } = req.params;
      const { search, date, showId, screenId, showTime, source, status, format } = req.query;

      const rawBookings = await prisma.booking.findMany({
        where: { theatreId },
        orderBy: { createdAt: "desc" },
        take: 400
      });
      const bookings = await hydrateTheatreBookings(theatreId, rawBookings);

      const requesterRole = String(req.user?.role || "").toUpperCase();
      const canViewFullPii = [
        "SUPER_ADMIN",
        "ADMIN",
        "THEATRE_ADMIN",
        "THEATRE_OWNER",
        "THEATRE_MANAGER",
        "ASSISTANT_MANAGER",
        "BOOKING_EXECUTIVE"
      ].includes(requesterRole);

      const assignedScreens: string[] = Array.isArray(req.user?.assignedScreens) ? req.user!.assignedScreens : [];
      const enforceScreenFilter =
        assignedScreens.length > 0 && !assignedScreens.includes("ALL") && !isPrivilegeExemptFromCode(requesterRole);

      const maskPhone = (p?: string | null) => {
        if (!p || p === "N/A") return "N/A";
        if (canViewFullPii) return p;
        return p.length >= 4 ? `******${p.slice(-4)}` : "****";
      };

      let rows = (bookings as any[])
        .map((b) => {
          const meta = parseTicketMeta(b.ticket);
          const itemSeats = (b.items || [])
            .map((it: any) => (it.showSeat?.seat ? `${it.showSeat.seat.row}${it.showSeat.seat.number}` : null))
            .filter(Boolean);
          const seats = itemSeats.length > 0 ? itemSeats : Array.isArray(meta.seats) ? meta.seats : [];

          const isPos =
            meta.source === "POS" ||
            String(b.bookingNumber || "").startsWith("POS-") ||
            String(b.payment?.provider || "").startsWith("POS_");

          const resolvedScreenId = b.show?.screenId || meta.screenId || "";
          const resolvedScreenName = b.show?.screen?.name || meta.screenName || "Screen 1";
          const showStartIso = b.show?.startTime ? parsePgUtcDate(b.show.startTime).toISOString() : "";
          const rawCustomerName = meta.customerName || b.user?.name || "CineVenue Patron";
          const rawCustomerMobile = meta.customerMobile || b.user?.mobile || "N/A";
          const rawCustomerEmail = meta.customerEmail || b.user?.email || "N/A";

          return {
            id: b.id,
            bookingNumber: b.bookingNumber,
            customerName: rawCustomerName,
            customerMobile: maskPhone(rawCustomerMobile),
            customerEmail: canViewFullPii ? rawCustomerEmail : "Restricted",
            movieTitle: b.show?.movie?.title || meta.movieTitle || "Movie",
            theatreId: b.theatreId,
            theatreName: b.show?.theatre?.name || meta.theatreName || "CineVenue Theatre",
            screenId: resolvedScreenId,
            screenName: resolvedScreenName,
            bookingDate: b.createdAt ? parsePgUtcDate(b.createdAt).toISOString() : "",
            showId: b.showId,
            showDate: showStartIso ? showStartIso.split("T")[0] : "",
            showTime: showStartIso
              ? new Date(showStartIso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
              : meta.showTime || "",
            ticketCount: seats.length || 1,
            seats,
            ticketAmount: Number(b.ticketAmount || 0),
            convenienceFee: Number(b.convenienceFee || 0),
            taxAmount: Number(b.taxAmount || 0),
            totalAmount: Number(b.totalAmount || 0),
            paymentMethod: meta.paymentMethod || b.payment?.provider || "ONLINE",
            paymentStatus: b.payment?.status || (b.status === "CONFIRMED" ? "SUCCESS" : b.status),
            refundAmount: b.status === "REFUNDED" || b.payment?.status === "REFUNDED" ? Number(b.totalAmount || 0) : 0,
            status: b.status,
            source: isPos ? "POS" : "ONLINE",
            counterId: meta.counterId || null,
            cashierName: meta.cashierName || null
          };
        })
        .filter((row) => {
          if (enforceScreenFilter && row.screenId && !assignedScreens.includes(row.screenId)) return false;
          if (screenId && screenId !== "ALL" && row.screenId !== String(screenId)) return false;
          if (showId && row.showId !== String(showId)) return false;
          if (source && source !== "ALL" && row.source !== String(source).toUpperCase()) return false;
          if (status && status !== "ALL" && row.status !== String(status).toUpperCase()) return false;
          if (date && row.showDate !== String(date) && !row.bookingDate.startsWith(String(date))) return false;
          if (showTime && !row.showTime.toLowerCase().includes(String(showTime).toLowerCase())) return false;
          if (search) {
            const q = String(search).trim().toLowerCase();
            const match =
              row.bookingNumber.toLowerCase().includes(q) ||
              row.customerName.toLowerCase().includes(q) ||
              row.customerMobile.toLowerCase().includes(q) ||
              row.movieTitle.toLowerCase().includes(q);
            if (!match) return false;
          }
          return true;
        });

      if (format === "csv") {
        if (!canViewFullPii) {
          throw new ForbiddenError("You are not authorized to export customer booking records.");
        }
        const headers = [
          "Booking ID",
          "Customer Name",
          "Mobile",
          "Movie",
          "Theatre",
          "Screen",
          "Booking Date",
          "Show Date",
          "Show Time",
          "Tickets",
          "Seats",
          "Total Amount",
          "Payment Method",
          "Status",
          "Source"
        ];
        const csvLines = [
          headers.join(","),
          ...rows.map((r) =>
            [
              r.bookingNumber,
              `"${r.customerName.replace(/"/g, '""')}"`,
              r.customerMobile,
              `"${r.movieTitle.replace(/"/g, '""')}"`,
              `"${r.theatreName.replace(/"/g, '""')}"`,
              `"${r.screenName.replace(/"/g, '""')}"`,
              r.bookingDate,
              r.showDate,
              `"${r.showTime}"`,
              r.ticketCount,
              `"${r.seats.join(" ")}"`,
              r.totalAmount,
              r.paymentMethod,
              r.status,
              r.source
            ].join(",")
          )
        ];

        logStaffActivity({
          theatreId,
          actor: req.user?.email || "Authorized User",
          actorRole: req.user?.role,
          action: "BOOKINGS_EXPORTED_CSV",
          details: `Exported ${rows.length} bookings CSV report`
        });

        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="bookings_${theatreId}_${Date.now()}.csv"`);
        return res.send(csvLines.join("\n"));
      }

      return res.json({
        success: true,
        count: rows.length,
        data: { bookings: rows }
      });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/v1/theatres/:theatreId/bookings/:bookingId/cancel-refund
router.post(
  "/:theatreId/bookings/:bookingId/cancel-refund",
  authenticate,
  authorizeTheatre("theatreId"),
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "ASSISTANT_MANAGER"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { theatreId, bookingId } = req.params;
      const { refund = true, reason = "Cancelled by theatre management", securityCode } = req.body || {};

      // Enforce Security Code verification if a Manager (non-owner) performs a refund/cancellation OR when code is provided
      const isManager = !isPrivilegeExemptFromCode(req.user?.role);
      if (isManager || securityCode) {
        const secCheck = securityCodeService.verifyAndConsume({
          theatreId,
          code: String(securityCode || ""),
          operation: "REFUND_CANCELLATION",
          actorUserId: req.user?.userId,
          actorEmail: req.user?.email,
          actorRole: req.user?.role,
          ip: req.ip
        });
        if (!secCheck.valid) {
          return res.status(secCheck.statusCode).json({ success: false, message: secCheck.message });
        }
      }

      const booking = await prisma.booking.findFirst({
        where: {
          theatreId,
          OR: [{ id: bookingId }, { bookingNumber: bookingId }]
        },
        include: { items: true }
      });

      if (!booking) {
        throw new NotFoundError("Booking", bookingId);
      }

      const nextStatus = refund ? "REFUNDED" : "CANCELLED";
      const updated = await prisma.booking.update({
        where: { id: booking.id },
        data: { status: nextStatus }
      });

      // Release ShowSeats so seats return to AVAILABLE inventory
      const bookingItemsList = (Array.isArray((booking as any).items) && (booking as any).items.length > 0)
        ? (booking as any).items
        : await prisma.bookingItem.findMany({ where: { bookingId: booking.id } }).catch(() => []);
      const ssIds = bookingItemsList.map((it: any) => it.showSeatId).filter(Boolean);
      if (ssIds.length > 0) {
        await prisma.showSeat.updateMany({
          where: { id: { in: ssIds }, showId: booking.showId },
          data: { status: "AVAILABLE", lockedBy: null, lockedUntil: null }
        });
      }

      await prisma.payment.updateMany({
        where: { bookingId: booking.id },
        data: { status: refund ? "REFUNDED" : "FAILED" }
      }).catch(() => {});

      logStaffActivity({
        theatreId,
        actor: req.user?.email || "Operator",
        actorRole: req.user?.role,
        action: refund ? "BOOKING_REFUNDED" : "BOOKING_CANCELLED",
        details: `Marked booking ${booking.bookingNumber} as ${nextStatus}. Reason: ${reason}`
      });

      return res.json({
        success: true,
        message: `Booking ${booking.bookingNumber} ${nextStatus.toLowerCase()} and seats released.`,
        data: { booking: updated }
      });
    } catch (err) {
      next(err);
    }
  }
);

// =========================================================================
// 5. DAILY, WEEKLY, MONTHLY & YEARLY BI ANALYTICS + DASHBOARD METRICS
// =========================================================================

async function computeAnalyticsForTheatre(
  theatreId: string,
  period: string,
  startDate?: string,
  endDate?: string,
  screenIdFilter?: string,
  assignedScreens?: string[],
  isPrivileged = true
) {
  const { start, end, prevStart, prevEnd } = resolvePeriodBounds(period, startDate, endDate);

  const [rawScreens, rawShows, rawMovies, rawBookings] = await Promise.all([
    prisma.screen.findMany({ where: { theatreId } }),
    prisma.show.findMany({ where: { theatreId } }),
    prisma.movie.findMany({}).catch(() => []),
    prisma.booking.findMany({
      where: {
        theatreId,
        createdAt: { gte: prevStart, lte: end }
      },
      orderBy: { createdAt: "desc" }
    })
  ]);

  const screenIdsList = rawScreens.map((s: any) => s.id).filter(Boolean);
  const rawSeats = screenIdsList.length > 0
    ? await prisma.seat.findMany({ where: { screenId: { in: screenIdsList } } }).catch(() => [])
    : [];

  const seatsByScreen = new Map<string, any[]>();
  for (const st of rawSeats) {
    const arr = seatsByScreen.get(st.screenId) || [];
    arr.push(st);
    seatsByScreen.set(st.screenId, arr);
  }
  const screens = rawScreens.map((sc: any) => ({
    ...sc,
    seats: sc.seats || seatsByScreen.get(sc.id) || []
  }));
  const movieById = new Map<string, any>(rawMovies.map((m: any) => [m.id, m]));
  const screenById = new Map<string, any>(screens.map((sc: any) => [sc.id, sc]));
  const shows = rawShows.map((sh: any) => ({
    ...sh,
    movie: sh.movie || movieById.get(sh.movieId) || null,
    screen: sh.screen || screenById.get(sh.screenId) || null
  }));
  const allBookings = await hydrateTheatreBookings(theatreId, rawBookings);

  const enforceScreenScope = !isPrivileged && Array.isArray(assignedScreens) && assignedScreens.length > 0 && !assignedScreens.includes("ALL");
  const permittedScreenIds = new Set(
    screens
      .filter((s: any) => !enforceScreenScope || assignedScreens!.includes(s.id))
      .filter((s: any) => !screenIdFilter || screenIdFilter === "ALL" || s.id === screenIdFilter)
      .map((s: any) => s.id)
  );

  const filterBookingsByWindow = (wStart: Date, wEnd: Date) =>
    (allBookings as any[]).filter((b) => {
      const t = parsePgUtcDate(b.createdAt).getTime();
      if (isNaN(t) || t < wStart.getTime() || t > wEnd.getTime()) return false;
      const scId = b.show?.screenId || parseTicketMeta(b.ticket).screenId;
      if (scId && permittedScreenIds.size > 0 && !permittedScreenIds.has(scId)) return false;
      return true;
    });

  const currentBookings = filterBookingsByWindow(start, end);
  const previousBookings = filterBookingsByWindow(prevStart, prevEnd);

  const summarize = (list: any[]) => {
    let totalBookings = 0;
    let totalTicketsSold = 0;
    let totalRevenue = 0;
    let onlineBookings = 0;
    let onlineRevenue = 0;
    let posBookings = 0;
    let posRevenue = 0;
    let cancelledBookings = 0;
    let refundAmounts = 0;
    let convenienceFees = 0;
    let taxes = 0;

    for (const b of list) {
      const meta = parseTicketMeta(b.ticket);
      const isPos =
        meta.source === "POS" ||
        String(b.bookingNumber || "").startsWith("POS-") ||
        String(b.payment?.provider || "").startsWith("POS_");

      if (b.status === "CANCELLED" || b.status === "REFUNDED") {
        cancelledBookings++;
        if (b.status === "REFUNDED" || b.payment?.status === "REFUNDED") {
          refundAmounts += Number(b.totalAmount || 0);
        }
        continue;
      }

      if (b.status !== "CONFIRMED") continue;

      totalBookings++;
      const tixCount = (b.items?.length || 0) || (Array.isArray(meta.seats) ? meta.seats.length : 1);
      totalTicketsSold += tixCount;
      const amt = Number(b.totalAmount || 0);
      totalRevenue += amt;
      convenienceFees += Number(b.convenienceFee || 0);
      taxes += Number(b.taxAmount || 0);

      if (isPos) {
        posBookings++;
        posRevenue += amt;
      } else {
        onlineBookings++;
        onlineRevenue += amt;
      }
    }

    return {
      totalBookings,
      totalTicketsSold,
      totalRevenue,
      onlineBookings,
      onlineRevenue,
      posBookings,
      posRevenue,
      cancelledBookings,
      refundAmounts,
      convenienceFees,
      taxes,
      netTicketRevenue: Math.max(0, totalRevenue - convenienceFees - taxes)
    };
  };

  const currSummary = summarize(currentBookings);
  const prevSummary = summarize(previousBookings);

  const pctDelta = (curr: number, prev: number) => {
    if (prev === 0) return curr > 0 ? 100 : 0;
    return Number((((curr - prev) / prev) * 100).toFixed(1));
  };

  // Screen-wise performance
  const screenPerformance = screens
    .filter((s: any) => permittedScreenIds.has(s.id))
    .map((scr: any) => {
      const scrShows = shows.filter((sh: any) => sh.screenId === scr.id);
      const scrBookings = currentBookings.filter(
        (b: any) => b.status === "CONFIRMED" && (b.show?.screenId === scr.id || parseTicketMeta(b.ticket).screenId === scr.id)
      );
      const ticketsSold = scrBookings.reduce(
        (acc: number, b: any) => acc + ((b.items?.length || 0) || (parseTicketMeta(b.ticket).seats?.length || 1)),
        0
      );
      const revenue = scrBookings.reduce((acc: number, b: any) => acc + Number(b.totalAmount || 0), 0);
      const capacityPerShow = scr.seats?.length || scr.capacity || 100;
      const totalShowCapacity = Math.max(capacityPerShow, scrShows.length * capacityPerShow);
      const occupancyPercentage = totalShowCapacity > 0 ? Number(Math.min(100, (ticketsSold / totalShowCapacity) * 100).toFixed(1)) : 0;

      return {
        screenId: scr.id,
        screenName: scr.name,
        capacity: capacityPerShow,
        showsCount: scrShows.length,
        bookingsCount: scrBookings.length,
        ticketsSold,
        revenue,
        occupancyPercentage
      };
    });

  // Show-wise performance
  const showMap = new Map<string, any>();
  for (const b of currentBookings.filter((bk: any) => bk.status === "CONFIRMED")) {
    const shId = b.showId;
    const meta = parseTicketMeta(b.ticket);
    const existing = showMap.get(shId) || {
      showId: shId,
      movieTitle: b.show?.movie?.title || meta.movieTitle || "Movie",
      screenName: b.show?.screen?.name || meta.screenName || "Screen",
      startTime: b.show?.startTime,
      bookingsCount: 0,
      ticketsSold: 0,
      revenue: 0
    };
    existing.bookingsCount += 1;
    existing.ticketsSold += (b.items?.length || 0) || (meta.seats?.length || 1);
    existing.revenue += Number(b.totalAmount || 0);
    showMap.set(shId, existing);
  }
  const showWisePerformance = Array.from(showMap.values()).sort((a, b) => b.revenue - a.revenue);

  // Payment method breakdown
  const paymentBreakdownMap = new Map<string, { method: string; count: number; amount: number }>();
  // Employee-wise POS performance
  const empPosMap = new Map<string, { employee: string; counter: string; bookingsCount: number; ticketsSold: number; revenue: number }>();

  for (const b of currentBookings.filter((bk: any) => bk.status === "CONFIRMED")) {
    const meta = parseTicketMeta(b.ticket);
    const method = String(meta.paymentMethod || b.payment?.provider || "ONLINE").toUpperCase();
    const pEntry = paymentBreakdownMap.get(method) || { method, count: 0, amount: 0 };
    pEntry.count += 1;
    pEntry.amount += Number(b.totalAmount || 0);
    paymentBreakdownMap.set(method, pEntry);

    const isPos = meta.source === "POS" || String(b.bookingNumber || "").startsWith("POS-");
    if (isPos) {
      const cashier = meta.cashierName || "POS Operator";
      const eEntry = empPosMap.get(cashier) || {
        employee: cashier,
        counter: meta.counterId || "POS Counter 1",
        bookingsCount: 0,
        ticketsSold: 0,
        revenue: 0
      };
      eEntry.bookingsCount += 1;
      eEntry.ticketsSold += (b.items?.length || 0) || (meta.seats?.length || 1);
      eEntry.revenue += Number(b.totalAmount || 0);
      empPosMap.set(cashier, eEntry);
    }
  }

  const totalSeatCapacityAllScreens = screenPerformance.reduce((sum, s) => sum + s.capacity * Math.max(1, s.showsCount), 0);
  const overallOccupancy = totalSeatCapacityAllScreens > 0
    ? Number(Math.min(100, (currSummary.totalTicketsSold / totalSeatCapacityAllScreens) * 100).toFixed(1))
    : 0;

  return {
    period,
    dateRange: { start: start.toISOString(), end: end.toISOString() },
    summary: {
      ...currSummary,
      occupancyPercentage: overallOccupancy,
      activeShowsCount: shows.filter((sh: any) => permittedScreenIds.has(sh.screenId) && sh.status === "ACTIVE").length,
      deltas: {
        revenuePct: pctDelta(currSummary.totalRevenue, prevSummary.totalRevenue),
        bookingsPct: pctDelta(currSummary.totalBookings, prevSummary.totalBookings),
        ticketsPct: pctDelta(currSummary.totalTicketsSold, prevSummary.totalTicketsSold)
      }
    },
    screenWisePerformance: screenPerformance,
    showWisePerformance,
    paymentMethodBreakdown: Array.from(paymentBreakdownMap.values()),
    employeeWisePosPerformance: Array.from(empPosMap.values()),
    recentBookings: currentBookings.slice(0, 20).map((b: any) => {
      const meta = parseTicketMeta(b.ticket);
      return {
        id: b.id,
        bookingNumber: b.bookingNumber,
        movieTitle: b.show?.movie?.title || meta.movieTitle || "Movie",
        screenName: b.show?.screen?.name || meta.screenName || "Screen",
        customerName: meta.customerName || "Patron",
        source: meta.source || (String(b.bookingNumber || "").startsWith("POS-") ? "POS" : "ONLINE"),
        paymentMethod: meta.paymentMethod || b.payment?.provider || "ONLINE",
        totalAmount: Number(b.totalAmount || 0),
        status: b.status,
        createdAt: b.createdAt
      };
    })
  };
}

router.get(
  "/:theatreId/bi-analytics",
  authenticate,
  authorizeTheatre("theatreId"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { theatreId } = req.params;
      const period = String(req.query.period || "daily").toLowerCase();
      const startDate = req.query.startDate ? String(req.query.startDate) : undefined;
      const endDate = req.query.endDate ? String(req.query.endDate) : undefined;
      const screenId = req.query.screenId ? String(req.query.screenId) : undefined;
      const format = req.query.format ? String(req.query.format) : undefined;

      const report = await computeAnalyticsForTheatre(
        theatreId,
        period,
        startDate,
        endDate,
        screenId,
        req.user?.assignedScreens,
        isPrivilegeExemptFromCode(req.user?.role)
      );

      if (format === "csv") {
        const lines: string[] = [
          `CineVenue Analytics Report (${period.toUpperCase()})`,
          `Theatre ID,${theatreId}`,
          `Range,"${report.dateRange.start} to ${report.dateRange.end}"`,
          "",
          "KPI Summary",
          `Total Bookings,${report.summary.totalBookings}`,
          `Total Tickets Sold,${report.summary.totalTicketsSold}`,
          `Total Revenue,${report.summary.totalRevenue}`,
          `Online Bookings,${report.summary.onlineBookings}`,
          `Online Revenue,${report.summary.onlineRevenue}`,
          `POS Bookings,${report.summary.posBookings}`,
          `POS Revenue,${report.summary.posRevenue}`,
          `Cancelled Bookings,${report.summary.cancelledBookings}`,
          `Refund Amounts,${report.summary.refundAmounts}`,
          `Occupancy Percentage,${report.summary.occupancyPercentage}%`,
          "",
          "Screen-Wise Breakdown",
          "Screen Name,Capacity,Shows,Bookings,Tickets Sold,Revenue,Occupancy %",
          ...report.screenWisePerformance.map(
            (s) => `"${s.screenName}",${s.capacity},${s.showsCount},${s.bookingsCount},${s.ticketsSold},${s.revenue},${s.occupancyPercentage}%`
          ),
          "",
          "Payment Method Breakdown",
          "Method,Transactions,Amount",
          ...report.paymentMethodBreakdown.map((p) => `${p.method},${p.count},${p.amount}`)
        ];
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="analytics_${theatreId}_${period}_${Date.now()}.csv"`);
        return res.send(lines.join("\n"));
      }

      return res.json({ success: true, data: report });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/:theatreId/dashboard-metrics",
  authenticate,
  authorizeTheatre("theatreId"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { theatreId } = req.params;
      const filter = String(req.query.filter || "today");
      const startDate = req.query.startDate ? String(req.query.startDate) : undefined;
      const endDate = req.query.endDate ? String(req.query.endDate) : undefined;

      const periodMap: Record<string, string> = {
        today: "daily",
        yesterday: "yesterday",
        "7d": "weekly",
        "30d": "monthly",
        custom: "custom"
      };

      const analytics = await computeAnalyticsForTheatre(
        theatreId,
        periodMap[filter] || "daily",
        startDate,
        endDate,
        undefined,
        req.user?.assignedScreens,
        isPrivilegeExemptFromCode(req.user?.role)
      );

      const s = analytics.summary;
      const meanTicketPrice = s.totalTicketsSold > 0 ? Number((s.totalRevenue / s.totalTicketsSold).toFixed(1)) : 0;

      return res.json({
        success: true,
        data: {
          grossRevenue: s.totalRevenue,
          ticketsAdmitted: s.totalTicketsSold,
          meanTicketPrice,
          occupancyRatio: s.occupancyPercentage,
          confirmedBookingsCount: s.totalBookings,
          activeShowsCount: s.activeShowsCount,
          onlineBookingsCount: s.onlineBookings,
          posBookingsCount: s.posBookings,
          cancelledBookingsCount: s.cancelledBookings,
          refundsAmount: s.refundAmounts,
          financials: {
            grossRevenue: s.totalRevenue,
            netTicketRevenue: s.netTicketRevenue,
            convenienceFees: s.convenienceFees,
            taxes: s.taxes,
            refundsAmount: s.refundAmounts,
            onlineRevenue: s.onlineRevenue,
            posRevenue: s.posRevenue
          },
          screenWisePerformance: analytics.screenWisePerformance
        }
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
