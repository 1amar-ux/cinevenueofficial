import { Request, Response, NextFunction } from "express";
import { ForbiddenError, UnauthorizedError } from "../shared/errors";

export type Role = "SUPER_ADMIN" | "ADMIN" | "THEATRE_ADMIN" | "THEATRE_OWNER" | "THEATRE_MANAGER" | "SCREEN_MANAGER" | "EVENT_ORGANIZER" | "EVENT_MANAGER" | "FINANCE" | "MARKETING" | "STAFF" | "CUSTOMER" | string;

export function authorize(...allowedRoles: (Role | Role[])[]) {
  const flatRoles = allowedRoles.flat();
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new UnauthorizedError("Authentication required before authorization"));
    }

    const userRole = req.user.role;
    const isAuthorized =
      flatRoles.includes(userRole) ||
      (userRole === "THEATRE_PARTNER" && (flatRoles.includes("THEATRE_ADMIN") || flatRoles.includes("THEATRE_MANAGER") || flatRoles.includes("THEATRE_OWNER"))) ||
      (userRole === "THEATRE_ADMIN" && (flatRoles.includes("THEATRE_PARTNER") || flatRoles.includes("THEATRE_OWNER"))) ||
      (userRole === "THEATRE_OWNER" && (flatRoles.includes("THEATRE_ADMIN") || flatRoles.includes("THEATRE_PARTNER"))) ||
      (userRole === "SCREEN_MANAGER" && (flatRoles.includes("SCREEN_MANAGER") || flatRoles.includes("STAFF")));

    if (!isAuthorized) {
      return next(
        new ForbiddenError(
          `Access denied. Role '${req.user.role}' is not authorized to access this resource. Required: [${flatRoles.join(", ")}]`
        )
      );
    }

    next();
  };
}

/**
 * Enforces theatre-level access control.
 * Verifies that the authenticated theatre administrator or manager is assigned
 * to the specific theatre requested via params, query, or body.
 * Super Admins and System Admins retain multi-tenant global access.
 */
export function authorizeTheatre(paramName: string = "theatreId") {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new UnauthorizedError("Authentication required before authorization"));
    }

    // Super Admin and System Admin have global multi-tenant access
    if (req.user.role === "SUPER_ADMIN" || req.user.role === "ADMIN") {
      return next();
    }

    // Extract from params, path URL, query, and body
    const pathIdMatch = (req.originalUrl || req.path || "").match(/\/theatres\/([^\/?#]+)/i);
    const pathId = pathIdMatch && pathIdMatch[1] !== "operations" ? pathIdMatch[1] : undefined;

    const candidateTargets = [
      req.params[paramName],
      pathId,
      req.query[paramName],
      req.body?.[paramName]
    ].filter(Boolean);

    if (candidateTargets.length === 0) {
      return next();
    }

    const normalize = (val: string | number) => String(val).toLowerCase().trim().replace(/^th_/, "");
    const userTheatre = req.user.theatreId ? normalize(req.user.theatreId) : undefined;
    const userTheatres = Array.isArray(req.user.theatreIds)
      ? req.user.theatreIds.map(normalize)
      : (userTheatre ? [userTheatre] : []);
    if (req.user.partnerId) userTheatres.push(normalize(req.user.partnerId));

    for (const rawTarget of candidateTargets) {
      const targetTheatre = normalize(rawTarget);
      if (userTheatres.length > 0 && !userTheatres.includes(targetTheatre)) {
        return next(
          new ForbiddenError(
            `Access denied. You are only authorized to manage your assigned theatres (${userTheatres.join(", ")}), not venue '${rawTarget}'.`
          )
        );
      }
    }

    next();
  };
}

export function preventManagerFinancials(req?: any, res?: any, next?: any): any {
  const handler = (r: Request, s: Response, n: NextFunction) => {
    if (r.user?.role === "THEATRE_MANAGER") {
      return n(
        new ForbiddenError(
          "Access denied. Operations Managers are restricted from viewing or altering owner-only bank accounts, settlement routing, or platform commission settings."
        )
      );
    }
    n();
  };

  if (req && res && typeof next === "function") {
    return handler(req, res, next);
  }

  return handler;
}

/**
 * Enforces screen-level access control.
 * Restricts SCREEN_MANAGER role to only screens assigned to them (via req.user.assignedScreens or screen.managerId).
 * SUPER_ADMIN, ADMIN, THEATRE_ADMIN, THEATRE_OWNER, and THEATRE_MANAGER have full screen access within their theatre.
 */
export function authorizeScreen(paramName: string = "screenId") {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new UnauthorizedError("Authentication required before authorization"));
    }

    // Role check: Only SCREEN_MANAGER is restricted to specific screens
    if (req.user.role !== "SCREEN_MANAGER") {
      return next();
    }

    const targetScreenId = req.params[paramName] || req.body?.[paramName] || req.query[paramName];
    if (!targetScreenId) {
      return next();
    }

    const assignedScreens: string[] = Array.isArray((req.user as any).assignedScreens)
      ? (req.user as any).assignedScreens
      : ((req.user as any).screenId ? [(req.user as any).screenId] : []);

    if (assignedScreens.length > 0 && !assignedScreens.includes(String(targetScreenId))) {
      return next(
        new ForbiddenError(
          `Access denied. Screen Manager is only authorized to manage assigned screens: [${assignedScreens.join(", ")}], not screen '${targetScreenId}'.`
        )
      );
    }

    next();
  };
}
