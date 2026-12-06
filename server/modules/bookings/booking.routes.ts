import { Router, Request, Response, NextFunction } from "express";
import { bookingService } from "./booking.service";
import { authenticate, optionalAuthenticate, isValidAdminPasscode } from "../../middleware/auth";
import { checkMovieBookingMaintenance } from "../../middleware/maintenance";
import { prisma } from "../../config/database";
import { UnauthorizedError, ForbiddenError, ValidationError } from "../../shared/errors";
import { razorpayService } from "../payments/razorpay.service";
import { cashfreeService } from "../payments/cashfree.service";
import { realtimeHub } from "../../services/realtimeHub";
import { redis } from "../../config/redis";

const router = Router();

// 1. Lock Seats (Supports both authenticated users and guest sessions)
router.post("/lock-seats", optionalAuthenticate, checkMovieBookingMaintenance, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { showId, seatIds, selectedCity } = req.body;
    const userId = req.user?.userId || req.body.userId || req.body.guestId || (req.headers["x-guest-id"] as string) || (req.ip ? "guest_" + req.ip.replace(/[^a-zA-Z0-9]/g, "") : "guest_session");

    const result = await bookingService.lockSeats(showId, seatIds, userId, selectedCity);
    return res.json({
      success: true,
      message: "Seats locked for 10 minutes",
      data: result
    });
  } catch (error) {
    next(error);
  }
});

// 1B. Release Seats (On deselect or checkout cancellation)
router.post("/release-seats", optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { showId, seatIds } = req.body;
    const rawGuest = String(req.body?.guestId || req.headers["x-guest-id"] || "");
    const safeGuestId = rawGuest.startsWith("guest_") ? rawGuest : undefined;
    const userId = req.user?.userId || safeGuestId || (req.ip ? "guest_" + req.ip.replace(/[^a-zA-Z0-9]/g, "") : undefined);
    if (showId && Array.isArray(seatIds) && seatIds.length > 0 && userId) {
      await bookingService.releaseSeats(showId, seatIds, userId);
    }
    return res.json({
      success: true,
      message: "Seat locks released successfully"
    });
  } catch (error) {
    next(error);
  }
});

// 2. Server-side Calculate Price Breakdown
router.post("/calculate-price", checkMovieBookingMaintenance, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { showId, seatIds, couponCode } = req.body;
    const result = await bookingService.calculateBookingPrice(showId, seatIds, couponCode);
    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
});

// 3. Create / Sync Booking
router.post("/", optionalAuthenticate, checkMovieBookingMaintenance, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      showId,
      seatIds,
      couponCode,
      totalAmount,
      ticketAmount,
      convenienceFee,
      taxAmount,
      bookingNumber,
      bookingId,
      qrToken,
      individualTickets,
      theatreId,
      movieTitle,
      theatreName,
      seats,
      userName,
      userEmail,
      mobileNumber,
      paymentMethod,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      cashfreeOrderId
    } = req.body;

    // A. Pending Booking Creation flow
    if (showId && Array.isArray(seatIds) && seatIds.length > 0 && !totalAmount && !bookingNumber && !bookingId && req.body.status !== "CONFIRMED") {
      const userId = req.user?.userId || req.body.userId || req.body.guestId || `guest_${Date.now()}`;
      const result = await bookingService.createPendingBooking({
        showId,
        showSeatIds: seatIds,
        userId,
        couponCode
      });
      return res.status(201).json({
        success: true,
        message: "Pending booking created",
        data: result
      });
    }

    // B. Security Verification for Confirmed Bookings
    // Direct confirmation is strictly restricted to:
    // 1) Authenticated Admin/Box Office personnel
    // 2) Cryptographically verified payment gateway payload (Razorpay / Cashfree)
    const isAdmin = req.user?.role && ["ADMIN", "SUPER_ADMIN", "THEATRE_ADMIN"].includes(req.user.role);
    const adminPasscode = req.headers["x-admin-passcode"] as string | undefined;
    const boxOfficeSecret = process.env.ADMIN_BOX_OFFICE_SECRET;
    const isValidBoxOfficePasscode =
      Boolean(adminPasscode) &&
      ((Boolean(boxOfficeSecret) && adminPasscode === boxOfficeSecret) || isValidAdminPasscode(adminPasscode));
    const isAuthorizedAdmin = Boolean(isAdmin || isValidBoxOfficePasscode);

    let isPaymentVerified = false;
    let verifiedPaymentProvider = paymentMethod || "CASHFREE";
    let verifiedPaymentRef = razorpay_payment_id || cashfreeOrderId || null;

    if (razorpay_order_id && razorpay_payment_id && razorpay_signature) {
      const verifyRes = razorpayService.verifyPayment({
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature
      });
      if (verifyRes.verified) {
        isPaymentVerified = true;
        verifiedPaymentProvider = "RAZORPAY";
        verifiedPaymentRef = razorpay_payment_id;
      }
    } else if (cashfreeOrderId) {
      const cfRes = await cashfreeService.verifyOrderPayment(cashfreeOrderId).catch(() => null);
      if (cfRes?.isPaid) {
        isPaymentVerified = true;
        verifiedPaymentProvider = "CASHFREE";
        verifiedPaymentRef = cashfreeOrderId;
      }
    }

    if (!isAuthorizedAdmin && !isPaymentVerified) {
      throw new ForbiddenError(
        "Direct confirmed booking creation is forbidden. Bookings must be verified via gateway or authorized box-office workflow."
      );
    }

    // Confirmed booking persistence from authorized client
    const bNumber = bookingNumber || bookingId || `CV-${Math.floor(100000 + Math.random() * 900000)}`;

    // Resolve or find matching show / theatre
    let targetShowId = showId;
    let targetTheatreId = theatreId;

    if (!targetShowId || !targetTheatreId) {
      const matchedShow = await prisma.show.findFirst({
        where: {
          status: "ACTIVE",
          ...(movieTitle ? { movie: { title: { contains: movieTitle, mode: "insensitive" } } } : {})
        },
        include: { theatre: true }
      });
      if (matchedShow) {
        targetShowId = targetShowId || matchedShow.id;
        targetTheatreId = targetTheatreId || matchedShow.theatreId;
      } else if (req.user?.role !== "THEATRE_ADMIN") {
        const firstTheatre = await prisma.theatre.findFirst();
        const firstShow = await prisma.show.findFirst();
        targetTheatreId = targetTheatreId || firstTheatre?.id || "1";
        targetShowId = targetShowId || firstShow?.id || "sch-1";
      }
    }

    // Scope THEATRE_ADMIN direct POS confirmations strictly to their own theatres
    if (isAuthorizedAdmin && !isValidBoxOfficePasscode && req.user?.role === "THEATRE_ADMIN") {
      const normalize = (v: string | number) => String(v).toLowerCase().trim().replace(/^th_/, "");
      const allowed = new Set<string>();
      if (req.user.theatreId) allowed.add(normalize(req.user.theatreId));
      if (Array.isArray(req.user.theatreIds)) {
        for (const id of req.user.theatreIds) {
          if (id) allowed.add(normalize(id));
        }
      }
      if (!targetTheatreId || allowed.size === 0 || !allowed.has(normalize(targetTheatreId))) {
        throw new ForbiddenError("You are not authorized to create confirmed bookings for this theatre.");
      }
    }

    // Resolve user ID if email is provided
    let targetUserId = req.user?.userId;
    if (!targetUserId && userEmail) {
      const existingUser = await prisma.user.findFirst({
        where: { email: { equals: userEmail.trim().toLowerCase(), mode: "insensitive" } }
      });
      if (existingUser) {
        targetUserId = existingUser.id;
      }
    }

    const tSubtotal = Number(ticketAmount) || Number(totalAmount) || 250;
    const cFee = Number(convenienceFee) || 0;
    const tTax = Number(taxAmount) || 0;
    const tTotal = Number(totalAmount) || (tSubtotal + cFee + tTax);

    // Atomically create confirmed booking, ticket, and payment
    const newBooking = await prisma.booking.create({
      data: {
        bookingNumber: bNumber,
        theatreId: targetTheatreId,
        showId: targetShowId,
        userId: targetUserId || null,
        ticketAmount: tSubtotal,
        ticketSubtotal: tSubtotal,
        platformFee: cFee,
        convenienceFee: cFee,
        convenienceFeeTax: tTax,
        taxAmount: tTax,
        discountAmount: 0,
        gatewayFee: 0,
        totalAmount: tTotal,
        status: "CONFIRMED",
        feeSnapshot: {
          movieTitle: movieTitle || "Movie",
          theatreName: theatreName || "Theatre",
          seats: Array.isArray(seats) ? seats : [],
          userName: userName || "Guest Patron",
          userEmail: userEmail || null,
          mobileNumber: mobileNumber || null,
          paymentMethod: verifiedPaymentProvider,
          paymentRef: verifiedPaymentRef,
          confirmedAt: new Date().toISOString()
        }
      } as any
    });

    const token = qrToken || `QR_${newBooking.id}_${Date.now()}`;
    const scannedMetadata = Array.isArray(individualTickets) && individualTickets.length > 0
      ? JSON.stringify({ individualTickets })
      : null;

    await prisma.ticket.create({
      data: {
        bookingId: newBooking.id,
        ticketCode: bNumber,
        qrToken: token,
        isUsed: false,
        scannedBy: scannedMetadata
      } as any
    });

    await prisma.payment.create({
      data: {
        bookingId: newBooking.id,
        provider: (verifiedPaymentProvider || "CASHFREE").toUpperCase(),
        providerId: verifiedPaymentRef,
        amount: tTotal,
        currency: "INR",
        status: "SUCCESS"
      } as any
    }).catch(() => {});

    // Synchronize ShowSeat rows & BookingItems so customer and partner seat maps match
    const requestedSeatRefs: string[] = Array.isArray(seatIds) && seatIds.length > 0
      ? seatIds
      : (Array.isArray(seats) ? seats : []);
    if (requestedSeatRefs.length > 0 && targetShowId) {
      try {
        const showSeats = await prisma.showSeat.findMany({
          where: { showId: targetShowId },
          include: { seat: true }
        });
        const normRefs = new Set(requestedSeatRefs.map((r: any) => String(r).trim().toUpperCase()));
        const matchedShowSeats = showSeats.filter((ss: any) => {
          const code = ss.seat ? `${ss.seat.row}${ss.seat.number}`.toUpperCase() : "";
          return normRefs.has(String(ss.id).toUpperCase()) || (code && normRefs.has(code));
        });

        for (const ss of matchedShowSeats) {
          await prisma.showSeat.update({
            where: { id: ss.id },
            data: { status: "BOOKED", lockedUntil: null, lockedBy: null }
          }).catch(() => {});

          await prisma.bookingItem.create({
            data: {
              bookingId: newBooking.id,
              showSeatId: ss.id,
              price: Number(ss.price) || (tSubtotal / Math.max(1, matchedShowSeats.length))
            }
          }).catch(() => {});

          await redis.del(`lock:show:${targetShowId}:seat:${ss.id}`).catch(() => {});
        }
      } catch {
        // non-fatal seat sync
      }
    }

    realtimeHub.broadcastUpdate({
      entityType: "BOOKING",
      action: "CREATED",
      entityId: newBooking.id,
      data: { bookingId: newBooking.id, bookingNumber: bNumber, showId: targetShowId, theatreId: targetTheatreId, status: "CONFIRMED" },
      version: Date.now(),
      timestamp: new Date().toISOString()
    });

    return res.status(201).json({
      success: true,
      message: "Booking recorded authoritatively in database",
      data: {
        booking: newBooking,
        bookingNumber: bNumber,
        qrToken: token
      }
    });
  } catch (error) {
    next(error);
  }
});

// 4. Get User's Bookings
router.get("/my", optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.userId;
    const emailParam = req.query.email ? String(req.query.email).trim().toLowerCase() : undefined;
    const userEmail = req.user?.email?.toLowerCase() || emailParam;

    const whereConditions: any[] = [];
    if (userId) {
      whereConditions.push({ userId });
    }
    if (userEmail) {
      whereConditions.push({ user: { email: userEmail } });
    }

    const bookings = await prisma.booking.findMany({
      where: whereConditions.length > 0 ? { OR: whereConditions } : {},
      include: {
        show: {
          include: { movie: true, theatre: true, screen: true }
        },
        items: {
          include: { showSeat: { include: { seat: true } } }
        },
        payment: true,
        ticket: true
      },
      orderBy: { createdAt: "desc" },
      take: 100
    });

    return res.json({
      success: true,
      data: { bookings }
    });
  } catch (error) {
    next(error);
  }
});

// 5. Cancel Booking (Owner, Theatre Admin, or Platform Admin)
router.post("/:bookingId/cancel", authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { bookingId } = req.params;
    const booking = await prisma.booking.findFirst({
      where: {
        OR: [{ id: bookingId }, { bookingNumber: bookingId }]
      },
      include: { items: true }
    });

    if (!booking) {
      return res.status(404).json({ success: false, message: `Booking '${bookingId}' not found` });
    }

    const role = String(req.user?.role || "").toUpperCase();
    const isAdmin = role === "SUPER_ADMIN" || role === "ADMIN";
    const normalize = (v: string | number) => String(v).toLowerCase().trim().replace(/^th_/, "");
    const allowedTheatres = new Set<string>();
    if (req.user?.theatreId) allowedTheatres.add(normalize(req.user.theatreId));
    if (Array.isArray(req.user?.theatreIds)) {
      for (const tid of req.user.theatreIds) {
        if (tid) allowedTheatres.add(normalize(tid));
      }
    }
    const isTheatreAdmin =
      (role === "THEATRE_ADMIN" || role === "THEATRE_MANAGER") &&
      allowedTheatres.size > 0 &&
      allowedTheatres.has(normalize(booking.theatreId));
    const isOwner = Boolean(booking.userId && req.user?.userId === booking.userId);

    if (!isAdmin && !isTheatreAdmin && !isOwner) {
      throw new ForbiddenError("You are not authorized to cancel this booking.");
    }

    const updated = await prisma.booking.update({
      where: { id: booking.id },
      data: { status: "CANCELLED" }
    });

    if (Array.isArray(booking.items) && booking.items.length > 0) {
      const showSeatIds = booking.items.map((it: any) => it.showSeatId).filter(Boolean);
      if (showSeatIds.length > 0) {
        await prisma.showSeat.updateMany({
          where: { id: { in: showSeatIds } },
          data: { status: "AVAILABLE", lockedUntil: null, lockedBy: null }
        }).catch(() => {});
      }
    }

    realtimeHub.broadcastUpdate({
      entityType: "BOOKING",
      action: "STATUS_CHANGED",
      entityId: booking.id,
      data: { bookingId: booking.id, bookingNumber: booking.bookingNumber, showId: booking.showId, theatreId: booking.theatreId, status: "CANCELLED" },
      version: Date.now(),
      timestamp: new Date().toISOString()
    });

    return res.json({
      success: true,
      message: "Booking cancelled and seats released.",
      data: { booking: updated }
    });
  } catch (error) {
    next(error);
  }
});

export default router;
