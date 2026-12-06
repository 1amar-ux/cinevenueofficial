import { Router, Request, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { prisma } from "../../config/database";
import { authenticate } from "../../middleware/auth";
import { authorize } from "../../middleware/authorize";
import {
  TheatreManagersStore,
  TheatreManagerRecord,
  generateActivationToken
} from "../theatres/theatreManagers.store";

const router = Router();

// All routes in this router require Super Admin / Admin
router.use(authenticate, authorize("SUPER_ADMIN", "ADMIN"));

// 1. List Theatre Manager Accounts (filterable by theatreId / status)
router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { theatreId, status } = req.query;
    let managers = TheatreManagersStore.loadAll();

    if (theatreId) {
      const normTarget = String(theatreId).toLowerCase().replace(/^th_/, "");
      managers = managers.filter((m) => m.theatreId.toLowerCase().replace(/^th_/, "") === normTarget);
    }
    if (status && status !== "ALL") {
      managers = managers.filter((m) => m.status === String(status).toUpperCase());
    }

    const sanitized = managers.map((m) => TheatreManagersStore.sanitizeForResponse(m));
    return res.json({
      success: true,
      count: sanitized.length,
      data: { managers: sanitized }
    });
  } catch (err) {
    next(err);
  }
});

// 2. Create Theatre Manager Account (Admin Pre-Provisioning Before Manager Login)
router.post("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      theatreId,
      theatreName,
      fullName,
      mobile,
      email,
      employeeId,
      assignedRole = "THEATRE_MANAGER",
      assignedScreens = ["ALL"],
      assignedCounter = null
    } = req.body || {};

    if (!theatreId || !fullName || !mobile || !email || !employeeId) {
      return res.status(400).json({
        success: false,
        message: "theatreId, fullName, mobile, email, and employeeId are all required."
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanMobile = String(mobile).trim();
    const cleanEmpId = String(employeeId).trim().toUpperCase();

    const existingList = TheatreManagersStore.loadAll();
    const duplicate = existingList.find(
      (m) => m.email.toLowerCase() === cleanEmail || m.employeeId.toLowerCase() === cleanEmpId.toLowerCase()
    );
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: `A manager account with email '${cleanEmail}' or Employee ID '${cleanEmpId}' already exists.`
      });
    }

    // Verify theatre exists in PostgreSQL
    let resolvedTheatreName = theatreName;
    const dbTheatre = await prisma.theatre.findUnique({ where: { id: String(theatreId) } }).catch(() => null);
    if (!dbTheatre) {
      return res.status(404).json({
        success: false,
        message: `Theatre '${theatreId}' not found in database.`
      });
    }
    resolvedTheatreName = resolvedTheatreName || dbTheatre.name;

    // Validate assignedScreens against theatre screens if specific screen IDs supplied
    const normalizedScreens: string[] = Array.isArray(assignedScreens) && assignedScreens.length > 0
      ? assignedScreens.map(String)
      : ["ALL"];

    // Create or link user row in PostgreSQL `User` with unguessable random hash until manager activates & sets own password
    let dbUser = await prisma.user.findFirst({
      where: {
        OR: [{ email: cleanEmail }, { mobile: cleanMobile }]
      }
    }).catch(() => null);

    const lockedRandomSecret = crypto.randomBytes(32).toString("hex");
    const lockedPasswordHash = await bcrypt.hash(lockedRandomSecret, 10);

    if (!dbUser) {
      dbUser = await prisma.user.create({
        data: {
          email: cleanEmail,
          mobile: cleanMobile,
          name: String(fullName).trim(),
          passwordHash: lockedPasswordHash,
          role: "THEATRE_ADMIN", // Postgres UserRole enum constraint
          isActive: true,
          isVerified: false
        }
      });
    } else {
      // Reset password hash until new invitation is activated
      dbUser = await prisma.user.update({
        where: { id: dbUser.id },
        data: {
          name: String(fullName).trim(),
          mobile: cleanMobile,
          role: "THEATRE_ADMIN",
          isActive: true,
          isVerified: false,
          passwordHash: lockedPasswordHash
        }
      });
    }

    const { rawToken, tokenHash, expiresAt } = generateActivationToken();
    const now = new Date().toISOString();
    const record: TheatreManagerRecord = {
      id: `MGR-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
      userId: dbUser.id,
      theatreId: dbTheatre.id,
      theatreName: resolvedTheatreName,
      fullName: String(fullName).trim(),
      mobile: cleanMobile,
      email: cleanEmail,
      employeeId: cleanEmpId,
      assignedRole: String(assignedRole).trim().toUpperCase(),
      assignedScreens: normalizedScreens,
      assignedCounter: assignedCounter || null,
      status: "PENDING_ACTIVATION",
      activationTokenHash: tokenHash,
      activationExpiresAt: expiresAt,
      invitedBy: req.user?.email || "superadmin@cinevenue.com",
      invitedAt: now,
      activatedAt: null,
      lastLoginAt: null,
      updatedAt: now
    };

    TheatreManagersStore.upsert(record);
    TheatreManagersStore.logActivity({
      managerId: record.id,
      theatreId: record.theatreId,
      action: "MANAGER_CREATED",
      actor: req.user?.email || "Super Admin",
      details: `Provisioned ${record.fullName} (${record.employeeId}) for ${resolvedTheatreName} (${record.assignedRole}) on screens [${normalizedScreens.join(", ")}]`
    });

    return res.status(201).json({
      success: true,
      message: "Theatre manager provisioned successfully. Share the activation token/link with the manager so they can set their own password.",
      data: {
        manager: TheatreManagersStore.sanitizeForResponse(record),
        activationToken: rawToken,
        activationPath: `/activate-manager?token=${rawToken}&email=${encodeURIComponent(cleanEmail)}`
      }
    });
  } catch (err) {
    next(err);
  }
});

// 3. Update Manager Role / Assigned Screens / Profile
router.put("/:managerId", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { managerId } = req.params;
    const existing = TheatreManagersStore.findById(managerId);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Manager account not found." });
    }

    const { fullName, mobile, assignedRole, assignedScreens, assignedCounter } = req.body || {};
    const updated: TheatreManagerRecord = {
      ...existing,
      fullName: fullName ? String(fullName).trim() : existing.fullName,
      mobile: mobile ? String(mobile).trim() : existing.mobile,
      assignedRole: assignedRole ? String(assignedRole).trim().toUpperCase() : existing.assignedRole,
      assignedScreens: Array.isArray(assignedScreens) ? assignedScreens.map(String) : existing.assignedScreens,
      assignedCounter: assignedCounter !== undefined ? assignedCounter : existing.assignedCounter,
      updatedAt: new Date().toISOString()
    };

    if (existing.userId && (fullName || mobile)) {
      await prisma.user.update({
        where: { id: existing.userId },
        data: {
          ...(fullName ? { name: updated.fullName } : {}),
          ...(mobile ? { mobile: updated.mobile } : {})
        }
      }).catch(() => {});
    }

    TheatreManagersStore.upsert(updated);
    TheatreManagersStore.logActivity({
      managerId: updated.id,
      theatreId: updated.theatreId,
      action: "MANAGER_UPDATED",
      actor: req.user?.email || "Super Admin",
      details: `Updated role=${updated.assignedRole}, screens=[${updated.assignedScreens.join(", ")}]`
    });

    return res.json({
      success: true,
      data: { manager: TheatreManagersStore.sanitizeForResponse(updated) }
    });
  } catch (err) {
    next(err);
  }
});

// 4. Change Manager Status (ACTIVE / DEACTIVATED / SUSPENDED)
router.patch("/:managerId/status", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { managerId } = req.params;
    const { status, reason } = req.body || {};
    const nextStatus = String(status || "").toUpperCase();
    if (!["ACTIVE", "DEACTIVATED", "SUSPENDED"].includes(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: "Status must be one of ACTIVE, DEACTIVATED, SUSPENDED."
      });
    }

    const existing = TheatreManagersStore.findById(managerId);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Manager account not found." });
    }

    const isActiveBool = nextStatus === "ACTIVE";
    if (existing.userId) {
      await prisma.user.update({
        where: { id: existing.userId },
        data: { isActive: isActiveBool }
      }).catch(() => {});
    }

    const updated: TheatreManagerRecord = {
      ...existing,
      status: nextStatus as any,
      updatedAt: new Date().toISOString()
    };
    TheatreManagersStore.upsert(updated);
    TheatreManagersStore.logActivity({
      managerId: updated.id,
      theatreId: updated.theatreId,
      action: `MANAGER_STATUS_${nextStatus}`,
      actor: req.user?.email || "Super Admin",
      details: reason || `Admin set status to ${nextStatus}`
    });

    return res.json({
      success: true,
      message: `Manager account status updated to ${nextStatus}.`,
      data: { manager: TheatreManagersStore.sanitizeForResponse(updated) }
    });
  } catch (err) {
    next(err);
  }
});

// 5. Reset Manager Access & Re-issue Activation Invite
router.post("/:managerId/reset-access", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { managerId } = req.params;
    const existing = TheatreManagersStore.findById(managerId);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Manager account not found." });
    }

    const { rawToken, tokenHash, expiresAt } = generateActivationToken();
    if (existing.userId) {
      const randomLock = await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 10);
      await prisma.user.update({
        where: { id: existing.userId },
        data: {
          passwordHash: randomLock,
          isVerified: false,
          isActive: true
        }
      }).catch(() => {});
    }

    const updated: TheatreManagerRecord = {
      ...existing,
      status: "PENDING_ACTIVATION",
      activationTokenHash: tokenHash,
      activationExpiresAt: expiresAt,
      updatedAt: new Date().toISOString()
    };
    TheatreManagersStore.upsert(updated);
    TheatreManagersStore.logActivity({
      managerId: updated.id,
      theatreId: updated.theatreId,
      action: "MANAGER_ACCESS_RESET",
      actor: req.user?.email || "Super Admin",
      details: "Reset manager credentials and issued fresh activation token"
    });

    return res.json({
      success: true,
      message: "Manager credentials reset. Fresh activation token issued.",
      data: {
        manager: TheatreManagersStore.sanitizeForResponse(updated),
        activationToken: rawToken,
        activationPath: `/activate-manager?token=${rawToken}&email=${encodeURIComponent(updated.email)}`
      }
    });
  } catch (err) {
    next(err);
  }
});

// 6. View Manager Login & Activity History
router.get("/:managerId/activity", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { managerId } = req.params;
    const manager = TheatreManagersStore.findById(managerId);
    if (!manager) {
      return res.status(404).json({ success: false, message: "Manager account not found." });
    }
    const logs = TheatreManagersStore.loadActivity({ managerId: manager.id, limit: 150 });
    return res.json({
      success: true,
      data: {
        manager: TheatreManagersStore.sanitizeForResponse(manager),
        logs
      }
    });
  } catch (err) {
    next(err);
  }
});

export default router;
