import { Router, Request, Response, NextFunction } from "express";
import { authenticate } from "../../middleware/auth";
import { authorize, authorizeTheatre } from "../../middleware/authorize";
import { securityCodeService } from "./securityCode.service";
import { TheatreManagersStore } from "./theatreManagers.store";

export const adminSecurityCodeRouter = Router();
export const theatreSecurityCodeRouter = Router();

// =========================================================================
// SUPER ADMIN SECURITY CODE ROUTES (/api/v1/admin/security-codes)
// =========================================================================
adminSecurityCodeRouter.use(authenticate, authorize("SUPER_ADMIN", "ADMIN"));

adminSecurityCodeRouter.get("/", (req: Request, res: Response) => {
  const { theatreId, managerId, status } = req.query;
  const codes = securityCodeService.listCodes({
    theatreId: theatreId ? String(theatreId) : undefined,
    managerId: managerId ? String(managerId) : undefined,
    status: status ? String(status) : undefined
  });
  const logs = securityCodeService.loadLogs(
    theatreId ? String(theatreId) : undefined,
    managerId ? String(managerId) : undefined,
    100
  );
  return res.json({ success: true, data: { codes, logs } });
});

adminSecurityCodeRouter.post("/", (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      theatreId,
      managerId,
      managerName,
      managerEmail,
      employeeId,
      shift,
      allowedOperations,
      singleUse,
      validFrom,
      expiresInHours,
      expiresAt
    } = req.body || {};

    if (!theatreId || !managerId) {
      return res.status(400).json({
        success: false,
        message: "theatreId and managerId are required."
      });
    }

    const mgr = TheatreManagersStore.findById(String(managerId));
    const result = securityCodeService.generateCode({
      theatreId: String(theatreId),
      managerId: mgr?.id || String(managerId),
      managerName: managerName || mgr?.fullName || "Assigned Manager",
      managerEmail: managerEmail || mgr?.email || "manager@cinevenue.com",
      employeeId: employeeId || mgr?.employeeId,
      shift: shift || "GENERAL_SHIFT",
      allowedOperations: Array.isArray(allowedOperations) ? allowedOperations : ["ALL"],
      singleUse: singleUse !== undefined ? Boolean(singleUse) : true,
      validFrom,
      expiresInHours,
      expiresAt,
      createdBy: req.user?.email || "superadmin@cinevenue.com",
      createdByRole: req.user?.role || "SUPER_ADMIN"
    });

    return res.status(201).json({
      success: true,
      message: "Shift security code allocated. Copy and share securely—this code will not be shown again.",
      data: result
    });
  } catch (err) {
    next(err);
  }
});

adminSecurityCodeRouter.post("/:codeId/revoke", (req: Request, res: Response) => {
  const { codeId } = req.params;
  const updated = securityCodeService.revokeCode(
    codeId,
    req.user?.email || "Super Admin",
    req.body?.reason
  );
  if (!updated) {
    return res.status(404).json({ success: false, message: "Security code not found." });
  }
  return res.json({ success: true, message: "Security code revoked.", data: { record: updated } });
});

// =========================================================================
// THEATRE-SCOPED SECURITY CODE ROUTES (/api/v1/theatres/:theatreId/security-codes)
// =========================================================================
theatreSecurityCodeRouter.get(
  "/:theatreId/security-codes",
  authenticate,
  authorizeTheatre("theatreId"),
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER", "THEATRE_MANAGER", "ASSISTANT_MANAGER"),
  (req: Request, res: Response) => {
    const { theatreId } = req.params;
    const isManagerOnly = !["SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER"].includes(req.user?.role || "");
    const codes = securityCodeService.listCodes({
      theatreId,
      managerId: isManagerOnly ? req.user?.userId : undefined
    });
    const logs = securityCodeService.loadLogs(theatreId, isManagerOnly ? req.user?.userId : undefined, 100);
    return res.json({ success: true, data: { codes, logs } });
  }
);

theatreSecurityCodeRouter.post(
  "/:theatreId/security-codes",
  authenticate,
  authorizeTheatre("theatreId"),
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER"),
  (req: Request, res: Response) => {
    const { theatreId } = req.params;
    const {
      managerId,
      managerName,
      managerEmail,
      employeeId,
      shift,
      allowedOperations,
      singleUse,
      validFrom,
      expiresInHours,
      expiresAt
    } = req.body || {};

    if (!managerId) {
      return res.status(400).json({ success: false, message: "managerId is required." });
    }
    const mgr = TheatreManagersStore.findById(String(managerId));
    const result = securityCodeService.generateCode({
      theatreId,
      managerId: mgr?.id || String(managerId),
      managerName: managerName || mgr?.fullName || "Theatre Manager",
      managerEmail: managerEmail || mgr?.email || "manager@cinevenue.com",
      employeeId: employeeId || mgr?.employeeId,
      shift: shift || "GENERAL_SHIFT",
      allowedOperations: Array.isArray(allowedOperations) ? allowedOperations : ["ALL"],
      singleUse: singleUse !== undefined ? Boolean(singleUse) : true,
      validFrom,
      expiresInHours,
      expiresAt,
      createdBy: req.user?.email || "Theatre Owner",
      createdByRole: req.user?.role || "THEATRE_OWNER"
    });

    return res.status(201).json({
      success: true,
      message: "Shift security code allocated. Copy now—plaintext is never stored or displayed again.",
      data: result
    });
  }
);

theatreSecurityCodeRouter.post(
  "/:theatreId/security-codes/verify",
  authenticate,
  authorizeTheatre("theatreId"),
  (req: Request, res: Response) => {
    const { theatreId } = req.params;
    const { code, operation = "ALL", consume = true } = req.body || {};
    const verification = securityCodeService.verifyAndConsume({
      theatreId,
      code,
      operation,
      actorUserId: req.user?.userId,
      actorEmail: req.user?.email,
      actorRole: req.user?.role,
      ip: req.ip,
      consume: Boolean(consume)
    });

    return res.status(verification.statusCode).json({
      success: verification.valid,
      message: verification.message,
      ...(verification.valid
        ? { data: { codeId: verification.codeId, verificationProof: verification.verificationProof } }
        : {})
    });
  }
);

theatreSecurityCodeRouter.post(
  "/:theatreId/security-codes/:codeId/revoke",
  authenticate,
  authorizeTheatre("theatreId"),
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN", "THEATRE_OWNER"),
  (req: Request, res: Response) => {
    const { theatreId, codeId } = req.params;
    const revoked = securityCodeService.revokeCode(
      codeId,
      req.user?.email || "Theatre Owner",
      req.body?.reason,
      theatreId
    );
    if (!revoked) {
      return res.status(404).json({ success: false, message: "Security code not found for this theatre." });
    }
    return res.json({ success: true, message: "Security code revoked.", data: { record: revoked } });
  }
);
