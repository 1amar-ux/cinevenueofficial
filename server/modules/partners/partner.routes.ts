import { Router, Request, Response, NextFunction } from "express";
import { partnerService, PartnerApprovalStatusType } from "./partner.service";
import { authService } from "../auth/auth.service";
import { authenticate, isValidAdminPasscode } from "../../middleware/auth";
import { authorize } from "../../middleware/authorize";
import { authRateLimiter } from "../../middleware/rateLimiter";

const router = Router();

const verifyAdminAccess = (req: Request, res: Response, next: NextFunction) => {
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
  return authenticate(req, res, (err) => {
    if (err) return next(err);
    return authorize("SUPER_ADMIN", "ADMIN")(req, res, next);
  });
};

// 1. Unified Partner & Admin Login Gateway
router.post("/login", authRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const identifier = req.body?.identifier || req.body?.email || req.body?.mobile;
    const password = req.body?.password;
    const result = await partnerService.loginPartner(identifier, password);

    const secure = process.env.NODE_ENV === "production";
    if (result.accessToken) {
      res.cookie("cine_access_token", result.accessToken, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 1000
      });
    }
    if (result.refreshToken) {
      res.cookie("cine_refresh_token", result.refreshToken, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        maxAge: 7 * 24 * 60 * 60 * 1000
      });
    }

    return res.json(result);
  } catch (error) {
    next(error);
  }
});

// 2. Self-Serve Partner Onboarding Registration
router.post("/register", authRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const partner = await partnerService.registerPartner(req.body);
    return res.status(201).json({
      success: true,
      message: "Partner application submitted successfully and is pending verification.",
      partner
    });
  } catch (error) {
    next(error);
  }
});

// 3. Partner Forgot Password (never leaks OTP in HTTP response outside explicit test mode)
router.post("/forgot-password", authRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const identifier = req.body?.identifier || req.body?.email || req.body?.mobile;
    const result = await authService.requestPasswordReset(identifier);
    const { code, devCode, ...safeResult } = result as any;
    const allowOtpEcho = process.env.NODE_ENV === "test" || process.env.ALLOW_TEST_OTP_ECHO === "true";
    return res.json({
      ...safeResult,
      ...(allowOtpEcho ? { otp: devCode, resetToken: devCode } : {})
    });
  } catch (error) {
    next(error);
  }
});

// 4. Partner Reset Password (delegates to Core AuthService)
router.post("/reset-password", authRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = req.body?.otp || req.body?.resetToken || req.body?.token;
    const newPass = req.body?.newPassword || req.body?.password;
    const identifier = req.body?.identifier || req.body?.email || req.body?.mobile;
    const result = await authService.resetPassword(token, newPass, identifier);
    return res.json(result);
  } catch (error) {
    next(error);
  }
});

// 5. List All Partner Applications (Admin)
router.get("/", verifyAdminAccess, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const partners = await partnerService.listPartners();
    return res.json({
      success: true,
      count: partners.length,
      partners,
      data: { partners }
    });
  } catch (error) {
    next(error);
  }
});

// 6. Approve / Reject / Suspend / Request Info on Partner (Admin)
router.patch("/:partnerId/status", verifyAdminAccess, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { partnerId } = req.params;
    const { status, reason } = req.body;
    const partner = await partnerService.updatePartnerStatus(
      partnerId,
      status as PartnerApprovalStatusType,
      reason
    );
    return res.json({
      success: true,
      message: `Partner status updated to ${status}.`,
      partner,
      data: { partner }
    });
  } catch (error) {
    next(error);
  }
});

// 7. Partner Resubmission (Authenticated owner or Admin only, strict field allowlist)
const handleResubmit = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { partnerId } = req.params;
    const partner = await partnerService.resubmitPartner(partnerId, req.user, req.body);
    return res.json({
      success: true,
      message: "Application resubmitted for review.",
      partner
    });
  } catch (error) {
    next(error);
  }
};
router.patch("/:partnerId/resubmit", authenticate, handleResubmit);
router.post("/:partnerId/resubmit", authenticate, handleResubmit);

// 8. Create Theatre Location for Approved Theatre Partner (Ownership verified in service)
router.post(
  "/:partnerId/theatres",
  authenticate,
  authorize("SUPER_ADMIN", "ADMIN", "THEATRE_ADMIN"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { partnerId } = req.params;
      const theatre = await partnerService.createTheatreForPartner(partnerId, req.user, req.body);
      return res.status(201).json({
        success: true,
        message: "Theatre created and linked to partner account.",
        theatre,
        data: { theatre }
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
