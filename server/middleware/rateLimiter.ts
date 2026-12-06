import { Request, Response, NextFunction } from "express";

function createMemoryRateLimiter(options: {
  windowMs: number;
  max: number;
  message: any;
  skip?: (req: Request) => boolean;
}) {
  const hits = new Map<string, { count: number; resetTime: number }>();

  return (req: Request, res: Response, next: NextFunction) => {
    if (options.skip && options.skip(req)) {
      return next();
    }

    const ip = req.ip || req.socket?.remoteAddress || "unknown_ip";
    const now = Date.now();
    const clientRecord = hits.get(ip);

    if (!clientRecord || now > clientRecord.resetTime) {
      hits.set(ip, { count: 1, resetTime: now + options.windowMs });
      return next();
    }

    clientRecord.count++;
    if (clientRecord.count > options.max) {
      return res.status(429).json(options.message);
    }

    return next();
  };
}

/**
 * Strict rate limiter for Authentication Endpoints (Login, Register, Refresh, Forgot Password)
 * Prevents credential stuffing and brute-force attacks.
 */
export const authRateLimiter = createMemoryRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === "test" ? 1000 : 25, // 25 attempts per window per IP
  message: {
    success: false,
    error: "TooManyRequests",
    message: "Too many authentication attempts from this IP. Please try again after 15 minutes."
  },
  skip: (req: Request) => {
    // Never throttle internal health checks or non-mutating preflights
    return req.method === "OPTIONS";
  }
});

/**
 * Rate limiter for Payment Order Creation & Checkout Initialization
 * Prevents checkout spam and inventory exhaustion attempts.
 */
export const paymentInitRateLimiter = createMemoryRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  max: process.env.NODE_ENV === "test" ? 1000 : 30, // 30 orders per minute per IP
  message: {
    success: false,
    error: "TooManyRequests",
    message: "Too many payment initialization requests. Please wait a moment before trying again."
  },
  skip: (req: Request) => {
    // CRITICAL: Webhooks from payment gateways and POS systems must NEVER be rate-limited!
    const p = req.path.toLowerCase();
    if (
      p.includes("webhook") ||
      p.includes("/webhooks/") ||
      Boolean(req.headers["x-razorpay-signature"]) ||
      Boolean(req.headers["x-webhook-signature"])
    ) {
      return true;
    }
    return req.method === "OPTIONS";
  }
});
