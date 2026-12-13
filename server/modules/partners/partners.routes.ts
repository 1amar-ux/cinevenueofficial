import { Router, Request, Response, NextFunction } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { authService, isAdminOtpEnabled } from "../auth/auth.service";
import { authRateLimiter } from "../../middleware/rateLimiter";
import { prisma } from "../../config/database";
import { env } from "../../config/env";
import { logger } from "../../shared/logger";
import { TheatreManagersStore } from "../theatres/theatreManagers.store";

const router = Router();

const DATA_DIR = path.resolve(process.cwd(), "server/data");
const PARTNERS_FILE = path.join(DATA_DIR, "partners_registry.json");

const DEFAULT_PARTNERS = [
  {
    id: "PARTNER-THEATRE-001",
    businessName: "CineVenue Gold Multiplexes Pvt Ltd",
    ownerName: "Vikramaditya Rao",
    category: "THEATRE_PARTNER",
    status: "APPROVED",
    mobile: "+91 98765 43210",
    email: "vikram.rao@cinevenuegold.com",
    businessAddress: "Plot 42, Cinema District, Horizon Towers",
    city: "Pune",
    state: "Maharashtra",
    pinCode: "411045",
    gstNumber: "27AABCC1234H1Z5",
    panNumber: "AABCC1234H",
    activeLocationId: "th_2"
  },
  {
    id: "PARTNER-AMARNATH-001",
    businessName: "AMB Cinemas Gachibowli",
    ownerName: "Amarnath G",
    category: "THEATRE_PARTNER",
    status: "APPROVED",
    mobile: "9491336996",
    email: "amarnathgattem@gmail.com",
    businessAddress: "Gachibowli Main Road, Financial District",
    city: "Hyderabad",
    state: "Telangana",
    pinCode: "500032",
    activeLocationId: "th_2"
  }
];

function loadPartners(): any[] {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(PARTNERS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PARTNERS_FILE, "utf-8"));
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err: any) {
    logger.warn(`[PartnersRouter] Error loading partners registry: ${err.message}`);
  }
  return [...DEFAULT_PARTNERS];
}

function savePartners(list: any[]) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(PARTNERS_FILE, JSON.stringify(list, null, 2), "utf-8");
  } catch (err: any) {
    logger.warn(`[PartnersRouter] Error persisting partners registry: ${err.message}`);
  }
}

function signPartnerJwt(payload: any): string {
  const secret = env.JWT_ACCESS_SECRET || "cinevenue_dev_access_jwt_secret_key_991823";
  const h = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const b = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url");
  const s = crypto.createHmac("sha256", secret).update(`${h}.${b}`).digest("base64url");
  return `${h}.${b}.${s}`;
}

// 1. List Partners
router.get("/", async (_req: Request, res: Response) => {
  const partners = loadPartners();
  return res.json({ success: true, partners });
});

// 2. Partner / SuperAdmin Unified Login
router.post("/login", authRateLimiter, async (req: Request, res: Response) => {
  try {
    const identifier = String(req.body.identifier || req.body.email || req.body.mobile || "").trim();
    const password = String(req.body.password || "").trim();

    if (!identifier || !password) {
      return res.status(400).json({ success: false, message: "Identifier and password are required." });
    }

    // 0. Super Admin Password + Mandatory MFA OTP Challenge Gate
    const configuredSuperAdminEmail = (process.env.SUPER_ADMIN_EMAIL || "superadmin@cinevenue.com").toLowerCase();
    if (identifier.toLowerCase() === configuredSuperAdminEmail) {
      try {
        const saLogin: any = await authService.login({ identifier: configuredSuperAdminEmail, password });
        if (saLogin?.user && (saLogin.user.role === "SUPER_ADMIN" || saLogin.user.role === "ADMIN")) {
          if (!isAdminOtpEnabled()) {
            return res.json({
              success: true,
              role: "ADMIN",
              status: "APPROVED",
              identifier: saLogin.user.email,
              user: saLogin.user,
              token: saLogin.tokens.accessToken,
              accessToken: saLogin.tokens.accessToken,
              message: "Super Admin login successful."
            });
          }
          const mfa = await authService.issueAdminOtpChallenge(saLogin.user);
          return res.json({
            success: true,
            role: "ADMIN",
            status: "OTP_REQUIRED",
            identifier: saLogin.user.email,
            user: {
              id: saLogin.user.id,
              email: saLogin.user.email,
              name: saLogin.user.name,
              role: saLogin.user.role
            },
            ...mfa
          });
        }
      } catch (err: any) {
        return res.status(err?.statusCode || 401).json({
          success: false,
          message: err?.message || "Invalid Super Admin credentials."
        });
      }
    }

    // Check PostgreSQL User authentication first via canonical authService
    const phone10Check = identifier.replace(/\D/g, "").slice(-10);
    const managerRec = TheatreManagersStore.findByIdentifier(identifier);

    if (managerRec) {
      if (managerRec.status === "PENDING_ACTIVATION") {
        return res.status(403).json({
          success: false,
          code: "ACCOUNT_PENDING_ACTIVATION",
          message: "Your manager account is pending activation. Please use your activation link to set your own password before logging in."
        });
      }
      if (managerRec.status === "SUSPENDED" || managerRec.status === "DEACTIVATED") {
        return res.status(403).json({
          success: false,
          code: "ACCOUNT_DISABLED",
          message: `Your manager account has been ${managerRec.status.toLowerCase()}. Please contact your Super Admin or Theatre Owner.`
        });
      }
    }

    const dbUser = await prisma.user.findFirst({
      where: {
        OR: [
          { email: (managerRec?.email || identifier).toLowerCase() },
          ...(phone10Check.length === 10
            ? [{ mobile: identifier }, { mobile: phone10Check }, { mobile: `+91${phone10Check}` }]
            : [])
        ]
      }
    }).catch(() => null);

    if (dbUser) {
      if (dbUser.isActive === false) {
        return res.status(403).json({
          success: false,
          message: "This account has been deactivated."
        });
      }
      try {
        const loginRes: any = await authService.login({ identifier: dbUser.email || identifier, password });
        const u = loginRes?.user;
        if (u) {
          if (u.role === "SUPER_ADMIN" || u.role === "ADMIN") {
            if (!isAdminOtpEnabled()) {
              return res.json({
                success: true,
                role: "ADMIN",
                status: "APPROVED",
                identifier: u.email,
                user: u,
                token: loginRes.tokens.accessToken,
                accessToken: loginRes.tokens.accessToken,
                message: "Admin login successful."
              });
            }
            const mfa = await authService.issueAdminOtpChallenge(u);
            return res.json({
              success: true,
              role: "ADMIN",
              status: "OTP_REQUIRED",
              identifier: u.email,
              user: {
                id: u.id,
                email: u.email,
                name: u.name,
                role: u.role
              },
              ...mfa
            });
          }

          if (managerRec) {
            const managerToken = signPartnerJwt({
              userId: managerRec.userId || u.id,
              managerId: managerRec.id,
              email: managerRec.email,
              name: managerRec.fullName,
              role: managerRec.assignedRole || "THEATRE_MANAGER",
              operationalRole: managerRec.assignedRole || "THEATRE_MANAGER",
              theatreId: managerRec.theatreId,
              employeeId: managerRec.employeeId,
              assignedScreens: managerRec.assignedScreens || ["ALL"],
              assignedCounter: managerRec.assignedCounter || null
            });

            managerRec.lastLoginAt = new Date().toISOString();
            managerRec.updatedAt = managerRec.lastLoginAt;
            TheatreManagersStore.upsert(managerRec);
            TheatreManagersStore.logActivity({
              managerId: managerRec.id,
              theatreId: managerRec.theatreId,
              action: "MANAGER_LOGIN",
              actor: managerRec.email,
              details: `Logged into Partner Portal (${managerRec.assignedRole}, screens: [${(managerRec.assignedScreens || ["ALL"]).join(", ")}])`,
              ip: req.ip
            });

            return res.json({
              success: true,
              status: "APPROVED",
              role: managerRec.assignedRole,
              user: {
                ...u,
                managerId: managerRec.id,
                role: managerRec.assignedRole,
                theatreId: managerRec.theatreId,
                employeeId: managerRec.employeeId,
                assignedScreens: managerRec.assignedScreens,
                assignedCounter: managerRec.assignedCounter
              },
              partner: {
                id: managerRec.id,
                businessName: managerRec.theatreName || "Assigned CineVenue Theatre",
                ownerName: managerRec.fullName,
                category: "THEATRE_PARTNER",
                status: "APPROVED",
                mobile: managerRec.mobile,
                email: managerRec.email,
                role: managerRec.assignedRole,
                employeeId: managerRec.employeeId,
                assignedScreens: managerRec.assignedScreens,
                assignedCounter: managerRec.assignedCounter,
                activeLocationId: managerRec.theatreId
              },
              token: managerToken,
              accessToken: managerToken
            });
          }

          const partners = loadPartners();
          const matchedPartner = partners.find((p) => {
            const pDigits = String(p.mobile || "").replace(/\D/g, "").slice(-10);
            return (
              String(p.email || "").toLowerCase() === String(u.email || "").toLowerCase() ||
              (phone10Check.length === 10 && pDigits === phone10Check)
            );
          }) || {
            id: `PARTNER-${u.id}`,
            businessName: u.name ? `${u.name} Cinemas` : "CineVenue Partner Theatre",
            ownerName: u.name || "Theatre Partner",
            category: "THEATRE_PARTNER",
            status: "APPROVED",
            mobile: u.mobile || identifier,
            email: u.email,
            city: "Hyderabad",
            state: "Telangana",
            activeLocationId: "th_2"
          };

          const partnerTheatreId = matchedPartner.activeLocationId || "th_2";
          const partnerToken = signPartnerJwt({
            userId: u.id,
            email: u.email || matchedPartner.email,
            name: u.name || matchedPartner.ownerName,
            role: "THEATRE_OWNER",
            operationalRole: "THEATRE_OWNER",
            theatreId: partnerTheatreId,
            assignedScreens: ["ALL"]
          });

          return res.json({
            success: true,
            status: matchedPartner.status || "APPROVED",
            role: matchedPartner.category || "THEATRE_PARTNER",
            partner: matchedPartner,
            user: {
              ...u,
              role: "THEATRE_OWNER",
              theatreId: partnerTheatreId,
              assignedScreens: ["ALL"]
            },
            token: partnerToken,
            accessToken: partnerToken
          });
        }
      } catch {
        return res.status(401).json({
          success: false,
          message: "Invalid credentials. Please verify your registered mobile number or email and password."
        });
      }
    }

    const partners = loadPartners();
    const normId = identifier.toLowerCase();
    const partner = partners.find((p) => {
      const pDigits = String(p.mobile || "").replace(/\D/g, "").slice(-10);
      return (
        String(p.email || "").toLowerCase() === normId ||
        String(p.id || "").toLowerCase() === normId ||
        (phone10Check.length === 10 && pDigits === phone10Check)
      );
    });

    if (partner) {
      const storedPass = partner.passwordHash || env.SUPER_ADMIN_PASSWORD;
      if (storedPass && password === storedPass) {
        const token = signPartnerJwt({
          userId: partner.id,
          email: partner.email,
          role: "THEATRE_OWNER",
          theatreId: partner.activeLocationId || "th_2"
        });
        return res.json({
          success: partner.status === "APPROVED",
          status: partner.status,
          role: partner.category || "THEATRE_PARTNER",
          partner,
          token,
          accessToken: token
        });
      }
    }

    return res.status(401).json({
      success: false,
      message: "Invalid credentials. Please verify your registered mobile number or email and password."
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message || "Authentication failed." });
  }
});

// 2B. Verify Super Admin 4-Digit MFA OTP
router.post("/verify-admin-otp", authRateLimiter, async (req: Request, res: Response) => {
  try {
    const challengeToken = String(req.body?.challengeToken || "");
    const otp = String(req.body?.otp || "").trim();
    const result = await authService.verifyAdminOtpChallenge(challengeToken, otp);
    return res.json({
      success: true,
      role: "ADMIN",
      status: "APPROVED",
      user: result.user,
      token: result.tokens.accessToken,
      accessToken: result.tokens.accessToken,
      message: "Super Admin OTP verified successfully."
    });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({
      success: false,
      message: err?.message || "Invalid or expired Admin verification OTP."
    });
  }
});

// 2C. Resend Super Admin 4-Digit MFA OTP
router.post("/resend-admin-otp", authRateLimiter, async (req: Request, res: Response) => {
  try {
    const challengeToken = String(req.body?.challengeToken || "");
    const result = await authService.resendAdminOtpChallenge(challengeToken);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(err?.statusCode || 400).json({
      success: false,
      message: err?.message || "Unable to resend Admin OTP."
    });
  }
});

// 3. Partner Account Password Recovery (OTP Dispatch)
router.post("/forgot-password", authRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const identifier = String(req.body.identifier || req.body.email || req.body.mobile || "").trim();
    if (!identifier) {
      return res.status(400).json({ success: false, message: "Please provide your registered mobile number or email address." });
    }

    const result: any = await authService.requestPasswordReset(identifier);
    return res.json({
      success: true,
      message: result.message || "A 6-digit recovery OTP has been dispatched.",
      ...(process.env.NODE_ENV !== "production" ? { otp: result.code || result.devCode, resetToken: result.code || result.devCode } : {}),
      destination: result.destination,
      channel: result.channel
    });
  } catch (err: any) {
    return next(err);
  }
});

// 4. Partner Account Password Reset
router.post("/reset-password", authRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const identifier = String(req.body.identifier || "").trim();
    const token = String(req.body.otp || req.body.token || req.body.resetToken || "").trim();
    const newPassword = String(req.body.newPassword || "").trim();

    if (!token || !newPassword) {
      return res.status(400).json({ success: false, message: "OTP code and new password are required." });
    }

    const result = await authService.resetPassword(token, newPassword, identifier);
    return res.json({
      success: true,
      message: result?.message || "Password reset successfully."
    });
  } catch (err: any) {
    return next(err);
  }
});

// 4B. Verify Manager Activation Invite Token
router.get("/activate-manager/verify", async (req: Request, res: Response) => {
  const token = String(req.query.token || "").trim();
  if (!token) {
    return res.status(400).json({ success: false, message: "Activation token is required." });
  }
  const manager = TheatreManagersStore.findByActivationToken(token);
  if (!manager) {
    return res.status(404).json({ success: false, message: "Invalid or already consumed activation link." });
  }
  if (manager.activationExpiresAt && new Date(manager.activationExpiresAt).getTime() < Date.now()) {
    return res.status(410).json({ success: false, message: "Activation token has expired. Ask Super Admin to reset access." });
  }
  return res.json({
    success: true,
    data: {
      fullName: manager.fullName,
      email: manager.email,
      mobile: manager.mobile,
      employeeId: manager.employeeId,
      theatreId: manager.theatreId,
      theatreName: manager.theatreName,
      assignedRole: manager.assignedRole,
      assignedScreens: manager.assignedScreens
    }
  });
});

// 4C. Manager Self-Activation & Password Setup
router.post("/activate-manager", authRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = String(req.body?.token || req.body?.activationToken || "").trim();
    const password = String(req.body?.password || "").trim();
    const email = req.body?.email ? String(req.body.email).trim().toLowerCase() : undefined;

    if (!token || !password) {
      return res.status(400).json({ success: false, message: "Activation token and new password are required." });
    }
    if (password.length < 8) {
      return res.status(400).json({ success: false, message: "Password must be at least 8 characters long." });
    }

    const manager = TheatreManagersStore.findByActivationToken(token);
    if (!manager) {
      return res.status(404).json({ success: false, message: "Invalid or already used activation token." });
    }
    if (email && manager.email.toLowerCase() !== email) {
      return res.status(403).json({ success: false, message: "Activation token does not match supplied email address." });
    }
    if (manager.status === "SUSPENDED" || manager.status === "DEACTIVATED") {
      return res.status(403).json({ success: false, message: `Account is currently ${manager.status.toLowerCase()}.` });
    }
    if (manager.activationExpiresAt && new Date(manager.activationExpiresAt).getTime() < Date.now()) {
      return res.status(410).json({ success: false, message: "Activation link expired. Request access reset from Admin." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    if (manager.userId) {
      await prisma.user.update({
        where: { id: manager.userId },
        data: {
          passwordHash,
          isVerified: true,
          isActive: true
        }
      });
    } else {
      await prisma.user.create({
        data: {
          email: manager.email,
          mobile: manager.mobile,
          name: manager.fullName,
          passwordHash,
          role: "THEATRE_ADMIN",
          isVerified: true,
          isActive: true
        }
      });
    }

    const now = new Date().toISOString();
    manager.status = "ACTIVE";
    manager.activationTokenHash = null;
    manager.activationExpiresAt = null;
    manager.activatedAt = now;
    manager.updatedAt = now;
    TheatreManagersStore.upsert(manager);
    TheatreManagersStore.logActivity({
      managerId: manager.id,
      theatreId: manager.theatreId,
      action: "MANAGER_ACTIVATED",
      actor: manager.email,
      details: `Manager activated account and configured personal password`,
      ip: req.ip
    });

    const accessToken = signPartnerJwt({
      userId: manager.userId || manager.id,
      managerId: manager.id,
      email: manager.email,
      name: manager.fullName,
      role: manager.assignedRole,
      operationalRole: manager.assignedRole,
      theatreId: manager.theatreId,
      employeeId: manager.employeeId,
      assignedScreens: manager.assignedScreens,
      assignedCounter: manager.assignedCounter || null
    });

    return res.json({
      success: true,
      message: "Manager account activated successfully. You can now access your assigned theatre dashboard.",
      token: accessToken,
      accessToken,
      role: manager.assignedRole,
      partner: {
        id: manager.id,
        businessName: manager.theatreName || "Assigned CineVenue Theatre",
        ownerName: manager.fullName,
        category: "THEATRE_PARTNER",
        status: "APPROVED",
        mobile: manager.mobile,
        email: manager.email,
        role: manager.assignedRole,
        employeeId: manager.employeeId,
        assignedScreens: manager.assignedScreens,
        assignedCounter: manager.assignedCounter,
        activeLocationId: manager.theatreId
      },
      data: {
        manager: TheatreManagersStore.sanitizeForResponse(manager),
        token: accessToken
      }
    });
  } catch (err) {
    next(err);
  }
});

// 5. Partner Onboarding Registration
router.post("/register", async (req: Request, res: Response) => {
  const list = loadPartners();
  const payload = req.body || {};
  const id = payload.id || `PARTNER-${Date.now()}`;
  const entry = {
    ...payload,
    id,
    status: payload.status || "PENDING",
    appliedAt: new Date().toISOString()
  };
  list.unshift(entry);
  savePartners(list);
  return res.status(201).json({ success: true, partner: entry });
});

// 6. Resubmit Partner Docs
router.post("/:partnerId/resubmit", async (req: Request, res: Response) => {
  const { partnerId } = req.params;
  const list = loadPartners();
  const idx = list.findIndex((p) => p.id === partnerId);
  if (idx >= 0) {
    list[idx] = {
      ...list[idx],
      status: "UNDER_REVIEW",
      resubmissionNotes: req.body?.notes,
      documents: req.body?.documents || list[idx].documents
    };
    savePartners(list);
    return res.json({ success: true, partner: list[idx] });
  }
  return res.status(404).json({ success: false, message: "Partner not found" });
});

// 7. Update Partner Status
router.patch("/:partnerId/status", async (req: Request, res: Response) => {
  const { partnerId } = req.params;
  const list = loadPartners();
  const idx = list.findIndex((p) => p.id === partnerId);
  if (idx >= 0) {
    list[idx] = {
      ...list[idx],
      status: req.body?.status || list[idx].status,
      rejectionReason: req.body?.reason
    };
    savePartners(list);
    return res.json({ success: true, partner: list[idx] });
  }
  return res.status(404).json({ success: false, message: "Partner not found" });
});

export default router;
