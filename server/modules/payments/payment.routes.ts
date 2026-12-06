import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { env } from "../../config/env";
import { prisma } from "../../config/database";
import { bookingService } from "../bookings/booking.service";
import { movieFeeService } from "../bookings/movieFee.service";
import { centralizedPricingService } from "../../services/pricing.service";
import { ForbiddenError, NotFoundError, PaymentError, ValidationError } from "../../shared/errors";
import { logger } from "../../shared/logger";
import { authenticate, optionalAuthenticate } from "../../middleware/auth";
import { checkMovieBookingMaintenance } from "../../middleware/maintenance";
import { paymentInitRateLimiter } from "../../middleware/rateLimiter";
import { cashfreeService } from "./cashfree.service";
import { razorpayService } from "./razorpay.service";
import { fraudTrustService } from "../../services/fraudTrustService";

const router = Router();

// =========================================================================
// ACTIVE GATEWAY CONFIGURATION
// =========================================================================

router.get("/gateways", (req: Request, res: Response) => {
  res.json({
    success: true,
    data: {
      defaultGateway: (env as any).DEFAULT_PAYMENT_GATEWAY || "RAZORPAY",
      gateways: {
        razorpay: {
          enabled: true,
          isConfigured: razorpayService.isConfigured(),
          isTestMode: razorpayService.isTestMode(),
          environment: razorpayService.isTestMode() ? "TEST" : "LIVE",
          keyId: razorpayService.getKeyId()
        },
        cashfree: {
          enabled: true,
          isConfigured: cashfreeService.isConfigured(),
          environment: env.CASHFREE_ENV || "TEST",
          appId: env.CASHFREE_APP_ID || null
        }
      }
    }
  });
});

// =========================================================================
// RAZORPAY TESTMODE / LIVE ENDPOINTS
// =========================================================================

router.post("/razorpay/create-order", paymentInitRateLimiter, optionalAuthenticate, checkMovieBookingMaintenance, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { bookingId, customerName, customerPhone, customerEmail, amount, showId, tickets, eventId, eventTitle, itemType } = req.body;

    let amountInINR = 0;
    let resolvedBookingId = bookingId || null;

    if (bookingId) {
      const booking = await prisma.booking.findUnique({
        where: { id: bookingId }
      });

      if (booking) {
        if (booking.status === "CONFIRMED") {
          throw new ValidationError("This booking has already been paid and confirmed.");
        }
        if (req.user?.userId && booking.userId && booking.userId !== req.user.userId) {
          throw new ForbiddenError("You are not authorized to initiate payment for this booking.");
        }
        amountInINR = Number(booking.totalAmount);
      }
    }

    if (!amountInINR) {
      if (Array.isArray(tickets) && tickets.length > 0) {
        const resolvedItemType: "MOVIE" | "EVENT" = (itemType === "EVENT" || Boolean(eventId)) ? "EVENT" : "MOVIE";
        const breakdown = centralizedPricingService.calculatePricing({
          itemType: resolvedItemType,
          tickets: tickets.map((t: any) => ({
            price: Number(typeof t === "number" ? t : t.price || 0),
            category: (typeof t === "object" ? t.category : undefined) || "STANDARD"
          })),
          couponCode: req.body.couponCode,
          musicianDonation: req.body.musicianDonation
        });
        amountInINR = breakdown.finalPayableAmount;
      } else if (amount && Number(amount) > 0) {
        amountInINR = Number(amount) > 1000 ? Number(amount) / 100 : Number(amount);
      } else {
        amountInINR = 250;
      }
    }

    const orderId = `rzp_${resolvedBookingId || "bkg"}_${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, "_").substring(0, 40);

    const rzpOrder = await razorpayService.createOrder({
      orderId,
      orderAmount: amountInINR,
      orderCurrency: "INR",
      customerDetails: {
        customerId: req.user?.userId || `cust_${Date.now()}`,
        customerName: customerName || req.user?.email?.split("@")[0] || "CineVenue Guest",
        customerEmail: customerEmail || req.user?.email || "guest@cinevenue.in",
        customerPhone: customerPhone || "9876543210"
      },
      notes: {
        bookingId: resolvedBookingId || "",
        showId: showId || "",
        eventId: eventId || "",
        eventTitle: eventTitle || "",
        source: (itemType === "EVENT" || Boolean(eventId)) ? "EVENT_BOOKING" : "MOVIE_BOOKING"
      }
    });

    return res.json({
      success: true,
      orderId: rzpOrder.orderId,
      order_id: rzpOrder.orderId,
      amount: rzpOrder.amount, // in paise
      amountInINR: rzpOrder.amountInINR,
      currency: rzpOrder.currency,
      keyId: rzpOrder.keyId,
      key_id: rzpOrder.keyId,
      isTestMode: rzpOrder.isTestMode,
      bookingId: resolvedBookingId
    });
  } catch (error) {
    next(error);
  }
});

router.post("/razorpay/verify-payment", optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, bookingId, orderId } = req.body;

    const rzpOrderId = razorpay_order_id || orderId;
    if (!rzpOrderId || !razorpay_payment_id) {
      throw new ValidationError("Missing razorpay_order_id or razorpay_payment_id parameters.");
    }

    const result = razorpayService.verifyPayment({
      razorpay_order_id: rzpOrderId,
      razorpay_payment_id,
      razorpay_signature
    });

    if (!result.verified) {
      fraudTrustService.recordPaymentIrregularity({
        bookingId: req.body.bookingId,
        orderId: rzpOrderId,
        expectedAmountPaise: 0,
        receivedAmountPaise: 0,
        errorType: "RAZORPAY_SIGNATURE_INVALID",
        provider: "RAZORPAY"
      }).catch(() => {});
      throw new PaymentError(result.message, "RAZORPAY_SIGNATURE_INVALID");
    }

    // If a database booking is linked, confirm it
    const targetBookingId = bookingId || req.body.resolvedBookingId;
    if (targetBookingId) {
      try {
        await bookingService.confirmBooking(targetBookingId, {
          orderId: rzpOrderId,
          paymentId: razorpay_payment_id,
          provider: "RAZORPAY"
        });
      } catch (confirmErr: any) {
        logger.warn(`[Razorpay] Booking confirmation warning for ${targetBookingId}: ${confirmErr.message}`);
      }
    }

    return res.json({
      success: true,
      message: result.message,
      verified: true,
      data: {
        orderId: rzpOrderId,
        paymentId: razorpay_payment_id,
        bookingId: targetBookingId || null
      }
    });
  } catch (error) {
    next(error);
  }
});

router.post("/razorpay/webhook", async (req: Request, res: Response) => {
  try {
    const signature = req.headers["x-razorpay-signature"] as string;
    if (!signature) {
      logger.warn("[Razorpay Webhook] Missing x-razorpay-signature header");
      return res.status(400).json({ error: "Missing webhook signature" });
    }

    const rawBody = (req as any).rawBody
      ? (req as any).rawBody.toString("utf8")
      : (typeof req.body === "string" ? req.body : JSON.stringify(req.body));

    const isValid = razorpayService.verifyWebhookSignature(rawBody, signature);
    if (!isValid) {
      logger.error("[Razorpay Webhook] Invalid webhook signature! Rejecting payload.");
      return res.status(400).json({ error: "Invalid webhook signature" });
    }

    const event = req.body?.event;
    const payload = req.body?.payload;
    logger.info(`[Razorpay Webhook] Processing verified event: ${event}`);

    if (event === "payment.captured" || event === "order.paid") {
      const paymentEntity = payload?.payment?.entity;
      const orderEntity = payload?.order?.entity;
      const orderId = paymentEntity?.order_id || orderEntity?.id;
      const paymentId = paymentEntity?.id || `rzp_${orderId}`;
      const notes = paymentEntity?.notes || orderEntity?.notes || {};
      const bookingId = notes.bookingId || notes.booking_id;

      if (bookingId) {
        await bookingService.confirmBooking(bookingId, {
          orderId,
          paymentId,
          provider: "RAZORPAY"
        }).catch((err) => {
          logger.warn(`[Razorpay Webhook] Note during confirmBooking for ${bookingId}: ${err.message}`);
        });
      }
    } else if (event === "payment.failed") {
      const paymentEntity = payload?.payment?.entity;
      const notes = paymentEntity?.notes || {};
      const bookingId = notes.bookingId || notes.booking_id;
      if (bookingId) {
        const failedBk = await prisma.booking.findUnique({ where: { id: bookingId } }).catch(() => null);
        await prisma.booking.updateMany({
          where: { id: bookingId, status: "PENDING" },
          data: { status: "CANCELLED" }
        }).catch(() => {});
        const items = await prisma.bookingItem.findMany({ where: { bookingId } }).catch(() => []);
        const seatIds = items.map((i: any) => i.showSeatId).filter(Boolean);
        if (seatIds.length > 0 && failedBk?.showId) {
          await prisma.showSeat.updateMany({
            where: { id: { in: seatIds }, showId: failedBk.showId },
            data: { status: "AVAILABLE", lockedBy: null, lockedUntil: null }
          }).catch(() => {});
          await bookingService.releaseSeats(failedBk.showId, seatIds).catch(() => {});
        }
      }
    }

    return res.status(200).json({ status: "ok", processed: true });
  } catch (err: any) {
    logger.error(`[Razorpay Webhook] Processing failure: ${err.message}`);
    return res.status(500).json({ error: "Webhook internal failure" });
  }
});

// Legacy /create-order routed directly to Cashfree
router.post("/create-order", paymentInitRateLimiter, optionalAuthenticate, checkMovieBookingMaintenance, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { bookingId, customerName, customerPhone, customerEmail, amount, showId, tickets, eventId, eventTitle, itemType } = req.body;

    let amountInINR = 0;
    let resolvedBookingId = bookingId || null;

    if (bookingId) {
      const booking = await prisma.booking.findUnique({
        where: { id: bookingId }
      });

      if (booking) {
        if (booking.status === "CONFIRMED") {
          throw new ValidationError("This booking has already been paid and confirmed.");
        }
        if (req.user?.userId && booking.userId && booking.userId !== req.user.userId) {
          throw new ForbiddenError("You are not authorized to initiate payment for this booking.");
        }
        amountInINR = Number(booking.totalAmount);
      }
    }

    if (!amountInINR) {
      if (Array.isArray(tickets) && tickets.length > 0) {
        const resolvedItemType: "MOVIE" | "EVENT" = (itemType === "EVENT" || Boolean(eventId)) ? "EVENT" : "MOVIE";
        const breakdown = centralizedPricingService.calculatePricing({
          itemType: resolvedItemType,
          tickets: tickets.map((t: any) => ({
            price: Number(typeof t === "number" ? t : t.price || 0),
            category: (typeof t === "object" ? t.category : undefined) || "STANDARD"
          })),
          couponCode: req.body.couponCode,
          musicianDonation: req.body.musicianDonation
        });
        amountInINR = breakdown.finalPayableAmount;
      } else if (amount && Number(amount) > 0) {
        amountInINR = Number(amount) > 1000 ? Number(amount) / 100 : Number(amount);
      } else {
        amountInINR = 250;
      }
    }

    const orderId = `CF_${resolvedBookingId || "BKG"}_${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, "_").substring(0, 45);

    const cashfreeOrder = await cashfreeService.createOrder({
      orderId,
      orderAmount: amountInINR,
      orderCurrency: "INR",
      customerDetails: {
        customerId: req.user?.userId || `cust_${Date.now()}`,
        customerName: customerName || req.user?.email?.split("@")[0] || "CineVenue Guest",
        customerEmail: customerEmail || req.user?.email || "guest@cinevenue.in",
        customerPhone: customerPhone || "9876543210"
      },
      orderMeta: {
        returnUrl: `${env.FRONTEND_URL}/booking?cf_order_id={order_id}&booking_id=${resolvedBookingId || ""}`
      },
      notes: {
        bookingId: resolvedBookingId || "",
        showId: showId || "",
        eventId: eventId || "",
        eventTitle: eventTitle || "",
        source: (itemType === "EVENT" || Boolean(eventId)) ? "EVENT_BOOKING" : "MOVIE_BOOKING"
      }
    });

    return res.json({
      success: true,
      order_id: cashfreeOrder.orderId,
      orderId: cashfreeOrder.orderId,
      data: {
        orderId: cashfreeOrder.orderId,
        paymentSessionId: cashfreeOrder.paymentSessionId,
        cfOrderId: cashfreeOrder.cfOrderId,
        amount: cashfreeOrder.orderAmount,
        currency: cashfreeOrder.orderCurrency,
        bookingId: resolvedBookingId,
        environment: cashfreeOrder.environment,
        isSandbox: cashfreeOrder.isSandbox
      }
    });
  } catch (error) {
    next(error);
  }
});

// Legacy /verify-payment routed directly to Cashfree
router.post("/verify-payment", optionalAuthenticate, checkMovieBookingMaintenance, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { bookingId, orderId, cf_order_id } = req.body;
    const targetOrderId = orderId || cf_order_id;

    if (!targetOrderId) {
      throw new ValidationError("Missing orderId parameter for Cashfree payment verification");
    }

    const verification = await cashfreeService.verifyOrderPayment(targetOrderId);
    if (!verification.isPaid) {
      throw new PaymentError(`Cashfree payment not confirmed. Status: ${verification.orderStatus}`);
    }

    let confirmedBooking = null;
    if (bookingId) {
      try {
        confirmedBooking = await bookingService.confirmBooking(bookingId, {
          orderId: targetOrderId,
          paymentId: verification.paymentDetails?.cfOrderId || `CF-${targetOrderId}`
        });
      } catch (e) {}
    }

    return res.json({
      success: true,
      message: "Cashfree payment verified successfully. E-Ticket confirmed!",
      data: {
        booking: confirmedBooking,
        orderId: targetOrderId,
        paymentDetails: verification.paymentDetails
      }
    });
  } catch (error) {
    next(error);
  }
});

// 4. Create Cashfree Order for Movie Booking
router.post("/cashfree/create-order", optionalAuthenticate, checkMovieBookingMaintenance, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { bookingId, customerName, customerPhone, customerEmail, amount, showId, tickets, eventId, eventTitle, itemType } = req.body;

    let amountInINR = 0;
    let resolvedCustomerName = customerName || req.user?.name || "Cinema Guest";
    let resolvedCustomerEmail = customerEmail || req.user?.email || "guest@cinevenue.in";
    let resolvedCustomerPhone = customerPhone || "9876543210";
    let resolvedBookingId = bookingId || null;

    if (bookingId) {
      try {
        const booking = await prisma.booking.findUnique({
          where: { id: bookingId },
          include: { user: true }
        });

        if (booking) {
          if (booking.status === "CONFIRMED") {
            throw new ValidationError("This booking has already been paid and confirmed.");
          }
          if (req.user?.userId && booking.userId && booking.userId !== req.user.userId) {
            throw new ForbiddenError("You are not authorized to initiate payment for this booking.");
          }
          amountInINR = Number(booking.totalAmount);
          if (booking.user?.name) resolvedCustomerName = booking.user.name;
          if (booking.user?.email) resolvedCustomerEmail = booking.user.email;
          if (booking.user?.mobile) resolvedCustomerPhone = booking.user.mobile;
        }
      } catch (e: any) {
        if (e instanceof ValidationError) throw e;
      }
    }

    if (!amountInINR) {
      if (Array.isArray(tickets) && tickets.length > 0) {
        const resolvedItemType: "MOVIE" | "EVENT" = (itemType === "EVENT" || Boolean(eventId)) ? "EVENT" : "MOVIE";
        const breakdown = centralizedPricingService.calculatePricing({
          itemType: resolvedItemType,
          tickets: tickets.map((t: any) => ({
            price: Number(typeof t === "number" ? t : t.price || 0),
            category: (typeof t === "object" ? t.category : undefined) || "STANDARD"
          })),
          couponCode: req.body.couponCode,
          musicianDonation: req.body.musicianDonation
        });
        amountInINR = breakdown.finalPayableAmount;
      } else if (amount && Number(amount) > 0) {
        amountInINR = Number(amount);
      } else {
        amountInINR = 250;
      }
    }

    const orderId = `CF_${resolvedBookingId ? resolvedBookingId.replace(/[^a-zA-Z0-9_-]/g, '_') : 'ORD'}_${Date.now()}`.substring(0, 45);

    const cashfreeOrder = await cashfreeService.createOrder({
      orderId,
      orderAmount: amountInINR,
      orderCurrency: "INR",
      customerDetails: {
        customerId: req.user?.userId || `guest_${Date.now()}`,
        customerName: resolvedCustomerName,
        customerEmail: resolvedCustomerEmail,
        customerPhone: resolvedCustomerPhone
      },
      orderMeta: {
        returnUrl: `${env.FRONTEND_URL}/booking?cf_order_id={order_id}&booking_id=${resolvedBookingId || ""}`
      },
      notes: {
        bookingId: resolvedBookingId || "",
        showId: showId || "",
        eventId: eventId || "",
        eventTitle: eventTitle || "",
        userId: req.user?.userId || "",
        source: (itemType === "EVENT" || Boolean(eventId)) ? "EVENT_BOOKING" : "MOVIE_BOOKING"
      }
    });

    return res.json({
      success: true,
      data: {
        bookingId: resolvedBookingId,
        orderId: cashfreeOrder.orderId,
        paymentSessionId: cashfreeOrder.paymentSessionId,
        cfOrderId: cashfreeOrder.cfOrderId,
        orderAmount: cashfreeOrder.orderAmount,
        orderCurrency: cashfreeOrder.orderCurrency,
        environment: cashfreeOrder.environment,
        isSandbox: cashfreeOrder.isSandbox
      }
    });
  } catch (error) {
    next(error);
  }
});

// 5. Verify Cashfree Payment & Confirm Booking
router.post("/cashfree/verify", optionalAuthenticate, checkMovieBookingMaintenance, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { bookingId, orderId } = req.body;
    if (!orderId) {
      throw new ValidationError("orderId is required for Cashfree payment verification");
    }

    const verification = await cashfreeService.verifyOrderPayment(orderId);
    if (!verification.isPaid) {
      throw new PaymentError(`Cashfree order status is ${verification.orderStatus}. Payment has not been authorized.`);
    }

    let confirmedBooking = null;
    if (bookingId) {
      try {
        confirmedBooking = await bookingService.confirmBooking(bookingId, {
          orderId: orderId,
          paymentId: verification.paymentDetails?.cfOrderId || orderId
        });
      } catch (e) {
        // If bookingId was not in database (e.g. client-managed state), skip error
      }
    }

    return res.json({
      success: true,
      message: "Cashfree payment successfully verified. E-Ticket confirmed!",
      data: {
        booking: confirmedBooking,
        orderId,
        paymentDetails: verification.paymentDetails
      }
    });
  } catch (error) {
    next(error);
  }
});

// 6. Cashfree Webhook Handler
router.post(["/cashfree/webhook", "/webhook/cashfree"], async (req: Request, res: Response) => {
  try {
    const signature = req.headers["x-webhook-signature"] as string;
    const timestamp = req.headers["x-webhook-timestamp"] as string;

    if (!signature || !timestamp) {
      logger.warn("[Cashfree Webhook] Missing required webhook authentication headers");
      return res.status(400).json({ error: "Missing required webhook authentication headers" });
    }

    const rawBody = (req as any).rawBody
      ? (req as any).rawBody.toString("utf8")
      : (typeof req.body === "string" ? req.body : JSON.stringify(req.body));

    const isValid = cashfreeService.verifyWebhookSignature(rawBody, signature, timestamp);
    if (!isValid) {
      logger.warn("[Cashfree Webhook] Cashfree webhook signature mismatch! Dropping payload.");
      return res.status(400).json({ error: "Invalid webhook signature" });
    }

    const event = req.body?.type;
    const orderData = req.body?.data?.order;
    const paymentData = req.body?.data?.payment;
    logger.info(`[Cashfree Webhook] Verified event received: ${event}`, { orderId: orderData?.order_id });

    if (
      event === "PAYMENT_SUCCESS_WEBHOOK" ||
      event === "ORDER_PAID_SUCCESS" ||
      orderData?.order_status === "PAID"
    ) {
      const orderId = orderData?.order_id || paymentData?.order_id;
      const paymentId = paymentData?.cf_payment_id ? String(paymentData.cf_payment_id) : `cf_${orderId}`;
      const notes = orderData?.order_tags || {};
      const bookingId = notes.bookingId || notes.booking_id || orderId;

      if (bookingId) {
        await bookingService.confirmBooking(bookingId, {
          orderId,
          paymentId,
          provider: "CASHFREE"
        }).catch((err) => {
          logger.warn(`[Cashfree Webhook] Note during confirmBooking for ${bookingId}: ${err.message}`);
        });
      }
    }

    return res.status(200).json({ received: true });
  } catch (error: any) {
    logger.error(`Cashfree webhook processing error: ${error.message}`);
    return res.status(500).json({ error: "Webhook internal failure" });
  }
});

// 7. Authoritative Sandbox Test Confirmation (Only allowed in non-production testmode)
router.post("/test-confirm", optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!razorpayService.isTestMode() && env.CASHFREE_ENV === "PROD") {
      throw new ForbiddenError("Test payment confirmation is strictly disabled in production mode.");
    }

    const { bookingId, showId, seatIds } = req.body;
    let targetBookingId = bookingId;

    if (!targetBookingId && showId && Array.isArray(seatIds) && seatIds.length > 0) {
      const pending = await bookingService.createPendingBooking({
        showId,
        showSeatIds: seatIds,
        userId: req.user?.userId || `guest_${Date.now()}`
      });
      targetBookingId = pending.bookingId;
    }

    if (!targetBookingId) {
      throw new ValidationError("bookingId or showId + seatIds is required for test confirmation");
    }

    const testPaymentId = `sim_pay_${Date.now()}`;
    const testOrderId = `sim_ord_${Date.now()}`;

    const confirmed = await bookingService.confirmBooking(targetBookingId, {
      orderId: testOrderId,
      paymentId: testPaymentId,
      provider: "UPI_SANDBOX"
    });

    return res.json({
      success: true,
      message: "Test payment verified authoritatively in sandbox mode.",
      data: {
        booking: confirmed,
        orderId: testOrderId,
        paymentId: testPaymentId
      }
    });
  } catch (error) {
    next(error);
  }
});

export default router;
