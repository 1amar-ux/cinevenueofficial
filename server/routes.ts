import { Router } from "express";
import authRoutes from "./modules/auth/auth.routes";
import movieRoutes from "./modules/movies/movie.routes";
import theatreRoutes from "./modules/theatres/theatre.routes";
import { theatreManagerOperationsRouter } from "./modules/theatres/theatreManagerOperations.routes";
import theatreAdvancedOpsRouter from "./modules/theatres/theatreAdvancedOps.routes";
import { adminSecurityCodeRouter, theatreSecurityCodeRouter } from "./modules/theatres/securityCode.routes";
import adminTheatreManagersRouter from "./modules/admin/adminTheatreManagers.routes";
import showRoutes from "./modules/shows/show.routes";
import bookingRoutes from "./modules/bookings/booking.routes";
import movieFeeRoutes from "./modules/bookings/movieFee.routes";
import paymentRoutes from "./modules/payments/payment.routes";
import cinecoinsRoutes from "./modules/cinecoins/cinecoins.routes";
import eventRoutes from "./modules/events/event.routes";
import marketplaceRoutes from "./modules/marketplace/marketplace.routes";
import filmProductionRoutes from "./modules/marketplace/filmProduction.routes";
import adminRoutes from "./modules/admin/admin.routes";
import posRoutes from "./modules/pos/pos.routes";
import ticketRoutes from "./modules/tickets/ticket.routes";
import notificationRoutes from "./modules/notifications/notification.routes";
import { advertisingPublicRouter, adminAdvertisingRouter } from "./modules/advertising/advertising.routes";
import employeeRouter from "./modules/admin/employee.routes";
import { entryLogsRouter } from "./modules/admin/entryLogs.routes";
import { fraudTrustRouter } from "./modules/admin/fraudTrust.routes";
import { analyticsRouter } from "./modules/admin/analytics.routes";
import { syncPublicRouter, syncAdminRouter } from "./modules/admin/sync.routes";
import { prisma, checkDatabaseConnection } from "./config/database";
import { redis } from "./config/redis";
import { razorpayService } from "./modules/payments/razorpay.service";
import { authenticate, isValidAdminPasscode } from "./middleware/auth";
import { authorize } from "./middleware/authorize";
import proposalsRouter from "./modules/proposals/proposals.routes";
import pricingRouter from "./modules/pricing/pricing.routes";
import feedbackRouter from "./modules/feedback/feedback.routes";
import conciergeRoutes from "./modules/ai/concierge.routes";
import partnerRoutes from "./modules/partners/partners.routes";
import { authRateLimiter, paymentInitRateLimiter } from "./middleware/rateLimiter";

const router = Router();

const verifyAdminAccess = (req: any, res: any, next: any) => {
  const passcode = req.headers["x-admin-passcode"] as string | undefined;
  if (isValidAdminPasscode(passcode)) {
    req.user = {
      userId: "superadmin_direct",
      email: process.env.SUPER_ADMIN_EMAIL || "superadmin@cinevenue.com",
      role: "SUPER_ADMIN",
      name: "Super Admin"
    };
    return next();
  }
  return authenticate(req, res, (err: any) => {
    if (err) return next(err);
    return authorize("SUPER_ADMIN", "ADMIN")(req, res, next);
  });
};

// ==========================================
// 1. HEALTH & READINESS PROBES (Cloud Run / K8s / ECS)
// ==========================================
router.get("/health", (req, res) => {
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    service: "CineVenue Canonical API",
    version: "2.0.0"
  });
});

router.get("/ready", async (req, res) => {
  const dbOk = await checkDatabaseConnection();
  const redisOk = await redis.isHealthy();

  const isReady = dbOk && redisOk;
  return res.status(isReady ? 200 : 503).json({
    status: isReady ? "ready" : "degraded",
    checks: {
      database: dbOk ? "connected" : "alert",
      cache: redisOk ? "connected" : "alert"
    }
  });
});

// ==========================================
// 2. DOMAIN MODULE ROUTERS (/api/v1)
// ==========================================
router.use("/auth", authRateLimiter, authRoutes);
router.use("/partners", partnerRoutes);
router.use("/movies", movieRoutes);
router.use("/theatres", theatreManagerOperationsRouter);
router.use("/theatres", theatreSecurityCodeRouter);
router.use("/theatres", theatreAdvancedOpsRouter);
router.use("/theatres", theatreRoutes);
router.use("/shows", showRoutes);
router.use("/bookings", bookingRoutes);
router.use("/movie-fees", movieFeeRoutes);
router.use("/pricing", pricingRouter);
router.use("/admin/pricing", pricingRouter);
router.use("/feedback", feedbackRouter);
router.use("/admin/feedback", feedbackRouter);
router.use("/payments", paymentRoutes);
router.use("/cinecoins", cinecoinsRoutes);
router.use("/events", eventRoutes);
router.use("/tickets", ticketRoutes);
router.use("/notifications", notificationRoutes);
router.use("/marketplace", marketplaceRoutes);
router.use("/film-production", filmProductionRoutes);
router.use("/marketplace", filmProductionRoutes);
router.use("/advertising", advertisingPublicRouter);
router.use("/admin/advertising", adminAdvertisingRouter);
router.use("/admin/theatre-managers", adminTheatreManagersRouter);
router.use("/admin/security-codes", adminSecurityCodeRouter);
router.use("/admin", adminRoutes);
router.use("/admin", entryLogsRouter);
router.use("/admin/fraud-trust", fraudTrustRouter);
router.use("/admin/analytics", analyticsRouter);
router.use("/admin/sync", syncAdminRouter);
router.use("/sync", syncPublicRouter);
router.use("/", employeeRouter);
router.use("/", posRoutes); // Mounts /admin/integrations and /webhooks/pos
router.use("/", proposalsRouter); // Mounts /proposals and /admin/proposals
router.use("/gemini", conciergeRoutes);
router.use("/concierge", conciergeRoutes);

// ==========================================
// 2A. RAZORPAY STANDARD WEB CHECKOUT ENDPOINTS
// ==========================================
router.post(["/create-order", "/razorpay/create-order", "/payments/razorpay/create-order", "/payments/create-order"], paymentInitRateLimiter, async (req, res, next) => {
  try {
    const { amount, currency = "INR", receipt, notes } = req.body;
    
    // Validate amount: must be present and >= 100 paise
    if (!amount || Number(amount) < 100) {
      return res.status(400).json({
        success: false,
        error: "ValidationError",
        message: "Amount must be at least 100 paise (₹1.00)."
      });
    }

    const order = await razorpayService.createOrder({
      amount: Number(amount),
      currency: String(currency).toUpperCase(),
      receipt: receipt || `rcpt_${Date.now()}`,
      notes: notes || {}
    });

    return res.json({
      success: true,
      order_id: order.order_id,
      amount: order.amount,
      currency: order.currency,
      key_id: razorpayService.getKeyId()
    });
  } catch (err: any) {
    const statusCode = err?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      error: err?.name || "OrderCreationError",
      message: err?.message || "Failed to create Razorpay order"
    });
  }
});

router.post(["/verify-payment", "/razorpay/verify-payment", "/payments/razorpay/verify-payment", "/payments/verify-payment"], async (req, res, next) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, order_id, payment_id, signature } = req.body;
    
    const rzpOrderId = razorpay_order_id || order_id;
    const rzpPaymentId = razorpay_payment_id || payment_id;
    const rzpSignature = razorpay_signature || signature;

    if (!rzpOrderId || !rzpPaymentId || !rzpSignature) {
      return res.status(400).json({
        success: false,
        error: "ValidationError",
        message: "Missing required verification fields (order_id, payment_id, or signature)."
      });
    }

    const result = razorpayService.verifyPayment({
      razorpay_order_id: rzpOrderId,
      razorpay_payment_id: rzpPaymentId,
      razorpay_signature: rzpSignature
    });

    if (!result.verified) {
      return res.status(400).json({
        success: false,
        error: "SignatureMismatch",
        message: "Payment signature mismatch! Transaction rejected."
      });
    }

    return res.json({
      success: true,
      verified: true,
      message: "Payment signature verified successfully."
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: "VerificationError",
      message: err.message || "Payment verification failed"
    });
  }
});

// ==========================================
// 3. PUBLIC APP SETTINGS & CANONICAL PLATFORM CONFIG ROUTES
// ==========================================
router.get(["/public/platform-config", "/public/maintenance-status"], async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0, s-maxage=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("Surrogate-Control", "no-store");
    res.setHeader("X-Accel-Expires", "0");

    const { getGlobalAppSettings } = await import("./middleware/maintenance");
    const settings = await getGlobalAppSettings();
    const sc = (settings.serviceControls as any) || {};

    const isGlobalMaint = settings.maintenanceMode === true || sc.website?.status === false;

    return res.json({
      success: true,
      globalMaintenance: isGlobalMaint,
      modules: {
        movieBooking: {
          maintenance: isGlobalMaint || sc.movieBooking?.status === false || settings.maintenanceMode === true,
          title: sc.movieBooking?.title || settings.maintenanceTitle,
          message: sc.movieBooking?.message || settings.maintenanceMessage
        },
        cineCoins: {
          maintenance: isGlobalMaint || sc.cinecoins?.status === false || sc.cineCoinsLoyalty?.status === false,
          title: sc.cinecoins?.title || "CineCoins Rewards Vault Under Maintenance",
          message: sc.cinecoins?.message || "CineCoins operations are undergoing scheduled updates."
        },
        events: {
          maintenance: isGlobalMaint || sc.eventBooking?.status === false,
          title: sc.eventBooking?.title || "Event Booking Temporarily Unavailable",
          message: sc.eventBooking?.message || "Concerts, celebrity shows and live events are currently unavailable."
        },
        filmProduction: {
          maintenance: isGlobalMaint || sc.filmProduction?.status === false || settings.globalSubwebsiteEnabled === false,
          title: sc.filmProduction?.title || "SUB-WEBSITE TEMPORARILY UNAVAILABLE",
          message: sc.filmProduction?.message || settings.subwebsiteMaintenanceMessage
        },
        eventManagement: {
          maintenance: isGlobalMaint || sc.eventManagement?.status === false || settings.globalSubwebsiteEnabled === false,
          title: sc.eventManagement?.title || "SUB-WEBSITE TEMPORARILY UNAVAILABLE",
          message: sc.eventManagement?.message || settings.subwebsiteMaintenanceMessage
        },
        brandPromotion: {
          maintenance: isGlobalMaint || sc.brandPromotion?.status === false || settings.globalSubwebsiteEnabled === false,
          title: sc.brandPromotion?.title || "SUB-WEBSITE TEMPORARILY UNAVAILABLE",
          message: sc.brandPromotion?.message || settings.subwebsiteMaintenanceMessage
        }
      },
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    next(error);
  }
});

async function getPlatformConfig() {
  try {
    const dbRecord = await prisma.platformSetting.findUnique({
      where: { key: "platform_config" }
    });
    if (dbRecord && dbRecord.value) {
      return JSON.parse(dbRecord.value);
    }
  } catch (dbErr) {
    // Database query failed, fallback to file
  }

  try {
    const fs = await import("fs");
    const path = await import("path");
    const configPath = path.resolve(process.cwd(), "platform_config.json");
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, "utf-8"));
    }
  } catch (fileErr) {}

  return {};
}

async function savePlatformConfig(config: any) {
  config.updatedAt = new Date().toISOString();
  const serialized = JSON.stringify(config);

  try {
    await prisma.platformSetting.upsert({
      where: { key: "platform_config" },
      update: { value: serialized, updatedAt: new Date() },
      create: { key: "platform_config", value: serialized, description: "Platform configuration and highlights" }
    });
  } catch (dbErr) {
    console.error("[savePlatformConfig] Failed to persist to database:", dbErr);
  }

  try {
    const fs = await import("fs");
    const path = await import("path");
    const configPath = path.resolve(process.cwd(), "platform_config.json");
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), "utf-8");
  } catch (fileErr) {
    // Ignore read-only serverless filesystem error on Vercel
  }
}

router.get(["/admin/platform-config", "/public/event-highlights", "/public/platform-config"], async (req, res, next) => {
  try {
    const currentConfig = await getPlatformConfig();
    return res.json({
      success: true,
      trendingExperiences: currentConfig.trendingExperiences || [],
      browseLiveCategories: currentConfig.browseLiveCategories || []
    });
  } catch (error) {
    next(error);
  }
});

router.post("/admin/platform-config", verifyAdminAccess, async (req, res, next) => {
  try {
    const currentConfig = await getPlatformConfig();
    const body = req.body || {};
    if (body.trendingExperiences !== undefined) {
      currentConfig.trendingExperiences = Array.isArray(body.trendingExperiences) ? body.trendingExperiences : [];
    }
    if (body.browseLiveCategories !== undefined) {
      currentConfig.browseLiveCategories = Array.isArray(body.browseLiveCategories) ? body.browseLiveCategories : [];
    }
    await savePlatformConfig(currentConfig);

    return res.json({
      success: true,
      message: "Highlights updated successfully.",
      trendingExperiences: currentConfig.trendingExperiences || [],
      browseLiveCategories: currentConfig.browseLiveCategories || []
    });
  } catch (error) {
    next(error);
  }
});

router.put("/admin/platform-config", verifyAdminAccess, async (req, res, next) => {
  try {
    const currentConfig = await getPlatformConfig();
    const body = req.body || {};
    if (body.trendingExperiences !== undefined) {
      currentConfig.trendingExperiences = Array.isArray(body.trendingExperiences) ? body.trendingExperiences : [];
    }
    if (body.browseLiveCategories !== undefined) {
      currentConfig.browseLiveCategories = Array.isArray(body.browseLiveCategories) ? body.browseLiveCategories : [];
    }
    await savePlatformConfig(currentConfig);

    return res.json({
      success: true,
      message: "Highlights updated successfully.",
      trendingExperiences: currentConfig.trendingExperiences || [],
      browseLiveCategories: currentConfig.browseLiveCategories || []
    });
  } catch (error) {
    next(error);
  }
});

router.get("/settings/app", async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0, s-maxage=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("Surrogate-Control", "no-store");
    res.setHeader("X-Accel-Expires", "0");

    const { getGlobalAppSettings } = await import("./middleware/maintenance");
    const settings = await getGlobalAppSettings();
    return res.json({
      success: true,
      data: {
        maintenanceMode: settings.maintenanceMode,
        maintenanceTitle: settings.maintenanceTitle,
        maintenanceMessage: settings.maintenanceMessage,
        maintenanceCountdownEnabled: settings.maintenanceCountdownEnabled,
        maintenanceEndTime: settings.maintenanceEndTime,
        globalSubwebsiteEnabled: settings.globalSubwebsiteEnabled,
        subwebsiteMaintenanceMessage: settings.subwebsiteMaintenanceMessage,
        serviceControls: settings.serviceControls,
        updatedAt: (settings as any).updatedAt || new Date().toISOString()
      }
    });
  } catch (error) {
    next(error);
  }
});

router.get("/settings/subwebsite", async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0, s-maxage=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("Surrogate-Control", "no-store");
    res.setHeader("X-Accel-Expires", "0");

    const { getGlobalAppSettings } = await import("./middleware/maintenance");
    const settings = await getGlobalAppSettings();
    return res.json({
      success: true,
      data: {
        globalSubwebsiteEnabled: settings.globalSubwebsiteEnabled,
        subwebsiteMaintenanceMessage: settings.subwebsiteMaintenanceMessage
      }
    });
  } catch (error) {
    next(error);
  }
});

// ==========================================
// 4. CANONICAL SYSTEM & SUBSITE MAINTENANCE ROUTES
// ==========================================
export function normalizeSubsiteId(id: string): string {
  const clean = (id || "").toLowerCase().trim();
  if (clean.includes("film") || clean.includes("production") || clean === "24crafts" || clean === "crafts") return "filmProduction";
  if (clean.includes("event-management") || clean === "eventmanagement") return "eventManagement";
  if (clean.includes("brand") || clean.includes("promotion") || clean === "media-promotions" || clean === "media-promotion") return "brandPromotion";
  if (clean.includes("event") || clean === "eventbooking") return "eventBooking";
  if (clean.includes("movie") || clean === "moviebooking" || clean === "movies") return "movieBooking";
  if (clean.includes("coin") || clean === "cinecoinsloyalty") return "cinecoins";
  if (clean.includes("website") || clean === "main" || clean === "global") return "website";
  return id;
}

router.get("/system/maintenance-status", async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0, s-maxage=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("Surrogate-Control", "no-store");
    res.setHeader("X-Accel-Expires", "0");

    const { getGlobalAppSettings } = await import("./middleware/maintenance");
    const settings = await getGlobalAppSettings();
    const sc = (settings.serviceControls as any) || {};

    const isGlobalMaint = settings.maintenanceMode === true || sc.website?.status === false;

    return res.json({
      success: true,
      globalMaintenanceMode: isGlobalMaint,
      globalSubwebsiteEnabled: settings.globalSubwebsiteEnabled !== false,
      maintenanceTitle: settings.maintenanceTitle,
      maintenanceMessage: settings.maintenanceMessage,
      subwebsiteMaintenanceMessage: settings.subwebsiteMaintenanceMessage,
      serviceControls: sc,
      subsites: {
        filmProduction: {
          isMaintenance: isGlobalMaint || settings.globalSubwebsiteEnabled === false || sc.filmProduction?.status === false,
          status: !isGlobalMaint && settings.globalSubwebsiteEnabled !== false && sc.filmProduction?.status !== false,
          title: sc.filmProduction?.title || "SUB-WEBSITE TEMPORARILY UNAVAILABLE",
          message: sc.filmProduction?.message || settings.subwebsiteMaintenanceMessage
        },
        eventManagement: {
          isMaintenance: isGlobalMaint || settings.globalSubwebsiteEnabled === false || sc.eventManagement?.status === false,
          status: !isGlobalMaint && settings.globalSubwebsiteEnabled !== false && sc.eventManagement?.status !== false,
          title: sc.eventManagement?.title || "SUB-WEBSITE TEMPORARILY UNAVAILABLE",
          message: sc.eventManagement?.message || settings.subwebsiteMaintenanceMessage
        },
        brandPromotion: {
          isMaintenance: isGlobalMaint || settings.globalSubwebsiteEnabled === false || sc.brandPromotion?.status === false,
          status: !isGlobalMaint && settings.globalSubwebsiteEnabled !== false && sc.brandPromotion?.status !== false,
          title: sc.brandPromotion?.title || "SUB-WEBSITE TEMPORARILY UNAVAILABLE",
          message: sc.brandPromotion?.message || settings.subwebsiteMaintenanceMessage
        },
        eventBooking: {
          isMaintenance: isGlobalMaint || settings.globalSubwebsiteEnabled === false || sc.eventBooking?.status === false,
          status: !isGlobalMaint && settings.globalSubwebsiteEnabled !== false && sc.eventBooking?.status !== false,
          title: sc.eventBooking?.title || "Event Booking Temporarily Unavailable",
          message: sc.eventBooking?.message || "Concerts, celebrity shows and live events are currently unavailable."
        },
        movieBooking: {
          isMaintenance: isGlobalMaint || sc.movieBooking?.status === false,
          status: !isGlobalMaint && sc.movieBooking?.status !== false,
          title: sc.movieBooking?.title || settings.maintenanceTitle,
          message: sc.movieBooking?.message || settings.maintenanceMessage
        },
        cinecoins: {
          isMaintenance: isGlobalMaint || sc.cinecoins?.status === false || sc.cineCoinsLoyalty?.status === false,
          status: !isGlobalMaint && sc.cinecoins?.status !== false && sc.cineCoinsLoyalty?.status !== false,
          title: sc.cinecoins?.title || "CineCoins Rewards Vault Under Maintenance",
          message: sc.cinecoins?.message || "CineCoins operations are undergoing scheduled updates."
        }
      },
      updatedAt: (settings as any).updatedAt || new Date().toISOString()
    });
  } catch (error) {
    next(error);
  }
});

router.get("/system/subsites/:subsiteId/maintenance", async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0, s-maxage=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("Surrogate-Control", "no-store");
    res.setHeader("X-Accel-Expires", "0");

    const rawId = req.params.subsiteId;
    const subsiteId = normalizeSubsiteId(rawId);

    const { getGlobalAppSettings } = await import("./middleware/maintenance");
    const settings = await getGlobalAppSettings();
    const sc = (settings.serviceControls as any) || {};

    const isGlobalMaint = settings.maintenanceMode === true || sc.website?.status === false;
    const isMasterSubsiteOff = settings.globalSubwebsiteEnabled === false && ["filmProduction", "eventManagement", "brandPromotion", "eventBooking"].includes(subsiteId);
    const isIndividualOff = sc[subsiteId]?.status === false;

    const isMaintenance = isGlobalMaint || isMasterSubsiteOff || isIndividualOff;
    let reason = "LIVE";
    if (isGlobalMaint) reason = "GLOBAL_PLATFORM_MAINTENANCE";
    else if (isMasterSubsiteOff) reason = "ALL_SUBWEBSITES_DISABLED";
    else if (isIndividualOff) reason = "INDIVIDUAL_SUBSITE_MAINTENANCE";

    const config = sc[subsiteId] || {};

    return res.json({
      success: true,
      subsiteId,
      rawId,
      status: !isMaintenance,
      isMaintenance,
      isGloballyBlocked: isGlobalMaint || isMasterSubsiteOff,
      reason,
      title: config.title || (isGlobalMaint ? settings.maintenanceTitle : "SUB-WEBSITE TEMPORARILY UNAVAILABLE"),
      message: config.message || (isGlobalMaint ? settings.maintenanceMessage : settings.subwebsiteMaintenanceMessage),
      expectedTime: config.expectedTime || null,
      updatedAt: (settings as any).updatedAt || new Date().toISOString()
    });
  } catch (error) {
    next(error);
  }
});

export default router;

