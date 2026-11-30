import express, { Express } from "express";
import cors from "cors";
import { env } from "./config/env";
import apiV1Router from "./routes";
import { requestIdMiddleware } from "./middleware/requestId";
import { errorHandler } from "./middleware/errorHandler";
import { logger } from "./shared/logger";
import { checkGlobalSubwebsiteMiddleware } from "./middleware/subwebsiteGate";

export function createApp(): Express {
  const app = express();

  // 1. Basic Security & Correlation Middleware
  app.use(requestIdMiddleware);

  // Security Headers (HSTS, Frame Options, Sniff Protection)
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("X-XSS-Protection", "1; mode=block");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (req.secure || req.headers["x-forwarded-proto"] === "https") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  });

  const allowedOrigins = [
    "https://cinevenue.com",
    "https://partners.cinevenue.com",
    "https://staging.cinevenue.com",
    "https://staging-partner.cinevenue.com",
    "https://staging-partners.cinevenue.com",
    "http://localhost:3000",
    "http://localhost:3001",
    "http://localhost:5173",
    "http://localhost:8080",
    "capacitor://localhost",
    "https://localhost",
    "http://localhost"
  ];

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const configured = env.CORS_ORIGIN ? env.CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean) : [];
        const isAllowed =
          configured.includes(origin) ||
          allowedOrigins.includes(origin) ||
          origin.startsWith("capacitor://") ||
          /^https?:\/\/localhost(:\d+)?$/.test(origin) ||
          /^https?:\/\/127\.0\.0\.1(:\d+)?$/.test(origin);

        if (isAllowed) {
          return callback(null, true);
        }
        return callback(new Error(`CORS blocked: Origin '${origin}' is not authorized.`));
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "x-request-id", "x-admin-passcode", "x-theatre-id", "x-client-platform", "Cache-Control"]
    })
  );

  // Brute-force rate limiting for authentication endpoints
  const authRateLimitMap = new Map<string, { count: number; resetAt: number }>();
  app.use((req, res, next) => {
    const p = (req.originalUrl || req.path).toLowerCase();
    if (p.includes("/login") || p.includes("/auth/")) {
      const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.ip || "unknown_ip";
      const now = Date.now();
      const record = authRateLimitMap.get(ip);
      if (!record || now > record.resetAt) {
        authRateLimitMap.set(ip, { count: 1, resetAt: now + 60000 });
      } else {
        record.count++;
        if (record.count > 20) {
          res.setHeader("Retry-After", "60");
          return res.status(429).json({
            success: false,
            message: "Too many authentication attempts. Please wait 60 seconds before trying again."
          });
        }
      }
    }
    next();
  });

  // 2. Request Parsers
  app.use((req, res, next) => {
    if (req.body && typeof req.body === "object" && Object.keys(req.body).length > 0) {
      (req as any)._body = true;
    }
    next();
  });
  app.use(express.json({
    limit: "10mb",
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    }
  }));
  app.use(express.urlencoded({ extended: true, limit: "10mb" }));

  // 3. Request Logging in Development
  app.use((req, res, next) => {
    logger.debug(`${req.method} ${req.originalUrl}`, { ip: req.ip }, req.id);
    next();
  });

  // 4. Root Health Route
  app.get("/health", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0, s-maxage=0");
    res.json({ status: "ok", service: "CineVenue Full Stack Unified Server" });
  });

  // 4A. IAB Authoritative ads.txt Route
  app.get("/ads.txt", (req, res) => {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.send(
      `# CineVenue Authoritative ads.txt\n` +
      `# Authorized Digital Sellers file for CineVenue Portal\n` +
      `google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0\n`
    );
  });

  // 4B. Strict No-Cache Middleware for all API and admin routes to guarantee global real-time synchronization
  app.use((req, res, next) => {
    const p = req.path.toLowerCase();
    if (
      p.startsWith("/api") ||
      p.includes("/settings") ||
      p.includes("/admin") ||
      p.includes("/health") ||
      p.includes("/ready")
    ) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0, s-maxage=0");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.setHeader("Surrogate-Control", "no-store");
      res.setHeader("X-Accel-Expires", "0");
    }
    next();
  });

  // 5. Authoritative Global Sub-Website Gatekeeper
  // Enforces HTTP 503 HTML for direct browser visits & HTTP 503 JSON for subwebsite APIs when disabled
  app.use(checkGlobalSubwebsiteMiddleware);

  // 6. Mount Canonical API Routes under /api/v1 and alias to /api for backward compatibility
  app.use("/api/v1", apiV1Router);

  app.use("/api", apiV1Router);

  // 6. Centralized Error Handler (Must be last middleware)
  app.use(errorHandler);

  return app;
}
