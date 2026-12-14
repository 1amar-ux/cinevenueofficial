import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { UnauthorizedError } from "../shared/errors";
import { prisma } from "../config/database";

export type UserRoleType =
  | "SUPER_ADMIN"
  | "ADMIN"
  | "THEATRE_ADMIN"
  | "THEATRE_OWNER"
  | "THEATRE_MANAGER"
  | "ASSISTANT_MANAGER"
  | "SCREEN_MANAGER"
  | "FLOOR_SUPERVISOR"
  | "BOOKING_EXECUTIVE"
  | "CASHIER"
  | "SECURITY_SUPERVISOR"
  | "EVENT_ORGANIZER"
  | "EVENT_MANAGER"
  | "FINANCE"
  | "MARKETING"
  | "STAFF"
  | "CUSTOMER"
  | string;

export interface AuthenticatedUserPayload {
  userId: string;
  email: string;
  role: UserRoleType;
  operationalRole?: string;
  name?: string;
  theatreId?: string;
  employeeId?: string;
  assignedScreens?: string[];
  assignedCounter?: string | null;
  permissions?: string[];
  partnerId?: string;
  forcePasswordChange?: boolean;
  sessionVersion?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUserPayload;
    }
  }
}

export function isValidAdminPasscode(passcode: string | undefined): boolean {
  // Passcodes are not authenticated admin sessions and must never bypass OTP.
  return false;
}

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    const cookieToken = req.headers.cookie?.split(";").map(v => v.trim()).find(v => v.startsWith("cine_access_token="))?.split("=")[1];
    const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : undefined;
    const token = bearerToken || cookieToken;

    if (token) {
      const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AuthenticatedUserPayload;
      if (decoded.partnerId) {
        const account = await (prisma as any).partnerAccount.findUnique({ where: { partnerId: decoded.partnerId }, select: { status: true, forcePasswordChange: true, sessionVersion: true } }).catch(() => null);
        if (!account || account.status !== "ACTIVE") return res.status(403).json({ success: false, message: "Partner account is inactive or has been revoked." });
        if (decoded.sessionVersion !== account.sessionVersion) return res.status(401).json({ success: false, message: "Partner session has been revoked. Sign in again." });
        if (account.forcePasswordChange && !req.path.endsWith("/change-temporary-password")) return res.status(403).json({ success: false, code: "PASSWORD_CHANGE_REQUIRED", message: "Change your temporary password before continuing." });
      }
      req.user = decoded;
      return next();
    }

    throw new UnauthorizedError("Authentication token is missing. Format: Bearer <token>");
  } catch (error: any) {
    if (error.name === "TokenExpiredError") {
      return next(new UnauthorizedError("Authentication token has expired. Please refresh your session."));
    }
    if (error.name === "JsonWebTokenError") {
      return next(new UnauthorizedError("Invalid authentication token"));
    }
    next(error);
  }
}

export function optionalAuthenticate(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    const cookieToken = req.headers.cookie?.split(";").map(v => v.trim()).find(v => v.startsWith("cine_access_token="))?.split("=")[1];
    const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : undefined;
    const token = bearerToken || cookieToken;
    if (token) {
      const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AuthenticatedUserPayload;
      req.user = decoded;
    }
    next();
  } catch {
    // Optional auth silently continues
    next();
  }
}

export function verifyAdminAccess(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const cookieToken = req.headers.cookie?.split(";").map(v => v.trim()).find(v => v.startsWith("cine_access_token="))?.split("=")[1];
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : undefined;
  const token = bearerToken || cookieToken;

  if (token) {
    try {
      const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AuthenticatedUserPayload;
      if (decoded.role === "SUPER_ADMIN" || decoded.role === "ADMIN") {
        req.user = decoded;
        return next();
      }
    } catch {}
  }

  return res.status(401).json({
    success: false,
    message: "Administrator authentication required. Pass a valid admin passcode or admin token."
  });
}
