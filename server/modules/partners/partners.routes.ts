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
import { authenticate, verifyAdminAccess } from "../../middleware/auth";

const router = Router();

const partnerDashboards: Record<string, string> = {
  THEATRE_OWNER: "THEATRE_OWNER", THEATRE_MANAGER: "THEATRE_MANAGER",
  EVENT_ORGANIZER: "EVENT_ORGANIZER", EVENT_MANAGER: "EVENT_MANAGER",
  FILM_PRODUCTION: "UNAVAILABLE", BRAND_MEDIA: "UNAVAILABLE"
};
const adminOnly = [authenticate, (req: Request, res: Response, next: NextFunction) => {
  if (!req.user || !["SUPER_ADMIN", "ADMIN"].includes(req.user.role)) return res.status(403).json({ success: false, message: "Founder admin access required." });
  next();
}];

// Database-backed founder partner management. Temporary passwords are returned once only.
router.get("/manage", ...adminOnly, async (_req: Request, res: Response) => {
  try {
    const rows = await (prisma as any).partnerAccount.findMany({ include: { user: { select: { email: true, mobile: true, isActive: true, lastLoginAt: true } } }, orderBy: { createdAt: "desc" } });
    return res.json({ success: true, partners: rows.map(({ user, ...p }: any) => ({ ...p, email: user.email, mobile: user.mobile, lastLoginAt: user.lastLoginAt })) });
  } catch { return res.status(503).json({ success: false, message: "Partner management database is unavailable. Apply the partner account migration." }); }
});

router.post("/manage", ...adminOnly, async (req: Request, res: Response) => {
  const body = req.body || {};
  const type = String(body.type || "").toUpperCase();
  const email = String(body.email || "").trim().toLowerCase();
  const ownerName = String(body.ownerName || "").trim();
  const businessName = String(body.businessName || "").trim();
  const mobile = String(body.mobile || "").trim() || null;
  const username = String(body.username || email.split("@")[0] || "").trim().toLowerCase();
  const dashboard = partnerDashboards[String(body.role || "").toUpperCase()];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !ownerName || !businessName || !["THEATRE", "EVENT", "FILM_PRODUCTION", "BRAND_MEDIA"].includes(type) || !username || !dashboard) {
    return res.status(400).json({ success: false, message: "Valid email, names, partner type, username and supported role are required." });
  }
  if (dashboard === "UNAVAILABLE") return res.status(400).json({ success: false, message: "This dashboard is not implemented and cannot be assigned yet." });
  const rawPassword = String(body.temporaryPassword || crypto.randomBytes(9).toString("base64url"));
  if (rawPassword.length < 10 || rawPassword.length > 128) return res.status(400).json({ success: false, message: "Temporary password must be 10–128 characters." });
  const partnerId = `CVP-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  const role = type === "EVENT" ? "EVENT_ORGANIZER" : "THEATRE_ADMIN";
  try {
    const resourceId = String(body.resourceId || "").trim();
    if (resourceId && type === "THEATRE" && !(await prisma.theatre.findUnique({ where: { id: resourceId }, select: { id: true } }))) return res.status(400).json({ success: false, message: "Assigned theatre was not found." });
    if (resourceId && type === "EVENT" && !(await prisma.event.findUnique({ where: { id: resourceId }, select: { id: true } }))) return res.status(400).json({ success: false, message: "Assigned event was not found." });
    const passwordHash = await bcrypt.hash(rawPassword, 12);
    const result = await (prisma as any).$transaction(async (tx: any) => {
      const user = await tx.user.create({ data: { email, passwordHash, name: ownerName, mobile, role, isActive: true, isVerified: true } });
      const partner = await tx.partnerAccount.create({ data: {
        partnerId, userId: user.id, type, businessName, ownerName, address: String(body.address || "").trim() || null,
        username, dashboard, resourceId: resourceId || null,
        permissions: Array.isArray(body.permissions) ? body.permissions.filter((p: unknown) => typeof p === "string").slice(0, 50) : [],
        createdBy: req.user!.userId, tempPasswordExpiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000)
      } });
      await tx.partnerActivity.create({ data: { partnerId: partner.id, actorId: req.user!.userId, action: "PARTNER_CREATED", ipAddress: req.ip } });
      return partner;
    });
    return res.status(201).json({ success: true, partner: result, credentials: { username, email, temporaryPassword: rawPassword, expiresAt: result.tempPasswordExpiresAt } });
  } catch (error: any) {
    const duplicate = error?.code === "P2002" || /unique/i.test(String(error?.message || ""));
    return res.status(duplicate ? 409 : 503).json({ success: false, message: duplicate ? "Email, mobile or username is already in use." : "Partner account could not be saved. Confirm the database migration is applied." });
  }
});

router.patch("/manage/:partnerId", ...adminOnly, async (req: Request, res: Response) => {
  const status = req.body?.status === undefined ? undefined : String(req.body.status).toUpperCase();
  if (status && !["ACTIVE", "SUSPENDED", "DEACTIVATED"].includes(status)) return res.status(400).json({ success: false, message: "Invalid account status." });
  const username = req.body?.username === undefined ? undefined : String(req.body.username).trim().toLowerCase();
  const email = req.body?.email === undefined ? undefined : String(req.body.email).trim().toLowerCase();
  const permissions = req.body?.permissions === undefined ? undefined : req.body.permissions;
  if (permissions !== undefined && (!Array.isArray(permissions) || permissions.length > 50 || permissions.some((p: unknown) => typeof p !== "string" || p.length > 80))) return res.status(400).json({ success: false, message: "Permissions must be a list of up to 50 permission names." });
  if (username !== undefined && !/^[a-z0-9._-]{3,40}$/.test(username)) return res.status(400).json({ success: false, message: "Username must be 3–40 letters, numbers, dots, dashes or underscores." });
  if (email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, message: "Valid email is required." });
  try {
    const account = await (prisma as any).partnerAccount.findUnique({ where: { partnerId: req.params.partnerId }, include: { user: true } });
    if (!account) return res.status(404).json({ success: false, message: "Partner not found." });
    await (prisma as any).$transaction(async (tx: any) => {
      await tx.partnerAccount.update({ where: { id: account.id }, data: { ...(status ? { status } : {}), ...(username ? { username } : {}), ...(permissions ? { permissions } : {}), ...(status ? { sessionVersion: { increment: 1 } } : {}) } });
      await tx.user.update({ where: { id: account.userId }, data: { ...(status ? { isActive: status === "ACTIVE" } : {}), ...(email ? { email } : {}) } });
      if (status && status !== "ACTIVE") await tx.refreshToken.updateMany({ where: { userId: account.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.partnerActivity.create({ data: { partnerId: account.id, actorId: req.user!.userId, action: status ? `STATUS_${status}` : permissions ? "PERMISSIONS_UPDATED" : "ACCOUNT_UPDATED", ipAddress: req.ip } });
    });
    return res.json({ success: true, status: status || account.status });
  } catch { return res.status(503).json({ success: false, message: "Could not update partner account." }); }
});

router.get("/manage/:partnerId/activity", ...adminOnly, async (req: Request, res: Response) => {
  try {
    const account = await (prisma as any).partnerAccount.findUnique({ where: { partnerId: req.params.partnerId }, select: { id: true } });
    if (!account) return res.status(404).json({ success: false, message: "Partner not found." });
    const activities = await (prisma as any).partnerActivity.findMany({ where: { partnerId: account.id }, orderBy: { createdAt: "desc" }, take: 100 });
    return res.json({ success: true, activities });
  } catch { return res.status(503).json({ success: false, message: "Could not load activity history." }); }
});

router.post("/manage/:partnerId/reset-password", ...adminOnly, async (req: Request, res: Response) => {
  const password = String(req.body?.temporaryPassword || crypto.randomBytes(9).toString("base64url"));
  if (password.length < 10 || password.length > 128) return res.status(400).json({ success: false, message: "Temporary password must be 10–128 characters." });
  try {
    const account = await (prisma as any).partnerAccount.findUnique({ where: { partnerId: req.params.partnerId } });
    if (!account) return res.status(404).json({ success: false, message: "Partner not found." });
    await (prisma as any).$transaction(async (tx: any) => {
      await tx.user.update({ where: { id: account.userId }, data: { passwordHash: await bcrypt.hash(password, 12) } });
      await tx.partnerAccount.update({ where: { id: account.id }, data: { forcePasswordChange: true, tempPasswordExpiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000), sessionVersion: { increment: 1 } } });
      await tx.refreshToken.updateMany({ where: { userId: account.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.partnerActivity.create({ data: { partnerId: account.id, actorId: req.user!.userId, action: "PASSWORD_RESET", ipAddress: req.ip } });
    });
    return res.json({ success: true, temporaryPassword: password, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) });
  } catch { return res.status(503).json({ success: false, message: "Could not reset partner password." }); }
});

router.post("/change-temporary-password", authenticate, authRateLimiter, async (req: Request, res: Response) => {
  const password = String(req.body?.newPassword || "");
  if (password.length < 10 || password.length > 128) return res.status(400).json({ success: false, message: "New password must be 10–128 characters." });
  try {
    const account = await (prisma as any).partnerAccount.findUnique({ where: { userId: req.user!.userId } });
    if (!account || !account.forcePasswordChange) return res.status(403).json({ success: false, message: "No temporary password change is required." });
    if (account.tempPasswordExpiresAt && account.tempPasswordExpiresAt < new Date()) return res.status(403).json({ success: false, message: "Temporary password has expired. Ask an admin to reset it." });
    await (prisma as any).$transaction(async (tx: any) => {
      await tx.user.update({ where: { id: req.user!.userId }, data: { passwordHash: await bcrypt.hash(password, 12) } });
      await tx.partnerAccount.update({ where: { id: account.id }, data: { forcePasswordChange: false, tempPasswordExpiresAt: null, sessionVersion: { increment: 1 } } });
      await tx.refreshToken.updateMany({ where: { userId: req.user!.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.partnerActivity.create({ data: { partnerId: account.id, actorId: req.user!.userId, action: "INITIAL_PASSWORD_CHANGED", ipAddress: req.ip } });
    });
    return res.json({ success: true, message: "Password changed. Sign in again with your new password." });
  } catch { return res.status(503).json({ success: false, message: "Could not change password." }); }
});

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
router.get("/", ...adminOnly, async (_req: Request, res: Response) => {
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

    // Provisioned accounts are resolved before legacy partner login paths.
    const provisioned = await (prisma as any).partnerAccount.findFirst({
      where: { OR: [{ username: identifier.toLowerCase() }, { user: { email: identifier.toLowerCase() } }, ...(identifier.includes("@") ? [] : [{ user: { mobile: identifier } }])] },
      include: { user: true }
    }).catch(() => null);
    if (provisioned) {
      if (provisioned.status !== "ACTIVE" || !provisioned.user?.isActive) return res.status(403).json({ success: false, code: "ACCOUNT_DISABLED", message: "This partner account is suspended or inactive." });
      if (provisioned.forcePasswordChange && provisioned.tempPasswordExpiresAt && provisioned.tempPasswordExpiresAt < new Date()) return res.status(403).json({ success: false, code: "TEMP_PASSWORD_EXPIRED", message: "Temporary password expired. Contact the system administrator." });
      try {
        const login = await authService.login({ identifier: provisioned.user.email, password });
        const token = signPartnerJwt({
          userId: provisioned.userId, partnerId: provisioned.partnerId, sessionVersion: provisioned.sessionVersion, email: provisioned.user.email,
          name: provisioned.ownerName, role: provisioned.dashboard, operationalRole: provisioned.dashboard,
          theatreId: provisioned.type === "THEATRE" ? provisioned.resourceId : undefined,
          eventId: provisioned.type === "EVENT" ? provisioned.resourceId : undefined,
          permissions: provisioned.permissions || [], forcePasswordChange: provisioned.forcePasswordChange
        });
        await (prisma as any).partnerActivity.create({ data: { partnerId: provisioned.id, actorId: provisioned.userId, action: "PARTNER_LOGIN", ipAddress: req.ip } });
        return res.json({ success: true, status: "APPROVED", role: provisioned.dashboard, forcePasswordChange: provisioned.forcePasswordChange,
          partner: { id: provisioned.partnerId, businessName: provisioned.businessName, ownerName: provisioned.ownerName, category: provisioned.type, status: provisioned.status, email: provisioned.user.email, mobile: provisioned.user.mobile, activeLocationId: provisioned.resourceId, dashboard: provisioned.dashboard, permissions: provisioned.permissions },
          user: { id: provisioned.userId, email: provisioned.user.email, name: provisioned.ownerName, role: provisioned.dashboard, forcePasswordChange: provisioned.forcePasswordChange }, token, accessToken: token });
      } catch { return res.status(401).json({ success: false, message: "Invalid credentials." }); }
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
              refreshToken: saLogin.tokens.refreshToken,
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
          if (!managerRec && !["THEATRE_ADMIN", "EVENT_ORGANIZER"].includes(String(u.role))) {
            return res.status(403).json({ success: false, message: "This account has no approved partner dashboard assignment." });
          }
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
                refreshToken: loginRes.tokens.refreshToken,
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
      const storedPass = partner.passwordHash;
      if (partner.status === "APPROVED" && storedPass && await bcrypt.compare(password, storedPass).catch(() => false)) {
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
      refreshToken: result.tokens.refreshToken,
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
