import fs from "fs";
import path from "path";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomBytes } from "crypto";
import { prisma } from "../../config/database";
import { env } from "../../config/env";
import { logger } from "../../shared/logger";
import { authService } from "../auth/auth.service";
import { realtimeHub } from "../../services/realtimeHub";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from "../../shared/errors";

export type PartnerCategoryType =
  | "THEATRE_PARTNER"
  | "EVENT_ORGANIZER"
  | "PRODUCTION_HOUSE"
  | "ENTERTAINMENT_PARTNER"
  | "EVENT_MANAGEMENT";

export type PartnerApprovalStatusType =
  | "PENDING"
  | "UNDER_REVIEW"
  | "MORE_INFO_REQUIRED"
  | "APPROVED"
  | "REJECTED"
  | "SUSPENDED";

export interface PartnerRecord {
  id: string;
  userId?: string | null;
  businessName: string;
  ownerName: string;
  email: string;
  mobile?: string | null;
  passwordHash?: string | null;
  category: PartnerCategoryType;
  status: PartnerApprovalStatusType;
  city?: string | null;
  state?: string | null;
  pinCode?: string | null;
  gstNumber?: string | null;
  panNumber?: string | null;
  bankDetails?: {
    bankName?: string;
    accountNumber?: string;
    ifscCode?: string;
    accountHolderName?: string;
  } | null;
  documents?: any;
  theatreId?: string | null;
  theatreIds?: string[];
  activeLocationId?: string | null;
  rejectionReason?: string | null;
  moreInfoRequiredText?: string | null;
  resubmissionNotes?: string | null;
  approvedAt?: string | null;
  appliedAt: string;
  createdAt: string;
  updatedAt: string;
}

const STORE_DIR = path.resolve(process.cwd(), "server/data");
const STORE_PATH = path.join(STORE_DIR, "partners_store.json");

function ensureStoreLoaded(): PartnerRecord[] {
  try {
    if (!fs.existsSync(STORE_DIR)) {
      fs.mkdirSync(STORE_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_PATH)) {
      fs.writeFileSync(STORE_PATH, JSON.stringify([], null, 2), "utf-8");
      return [];
    }
    const raw = fs.readFileSync(STORE_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err: any) {
    logger.warn(`[PartnerService] Failed reading partner store: ${err.message}`);
    return [];
  }
}

function saveStore(records: PartnerRecord[]) {
  try {
    if (!fs.existsSync(STORE_DIR)) {
      fs.mkdirSync(STORE_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(records, null, 2), "utf-8");
  } catch (err: any) {
    logger.warn(`[PartnerService] Failed saving partner store: ${err.message}`);
  }
}

function normalizePhone10(val?: string | null): string {
  const digits = String(val || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function mapCategoryToUserRole(category: PartnerCategoryType): "THEATRE_ADMIN" | "EVENT_ORGANIZER" {
  return category === "THEATRE_PARTNER" ? "THEATRE_ADMIN" : "EVENT_ORGANIZER";
}

function mapUserRoleToCategory(role: string): PartnerCategoryType {
  const upper = String(role || "").toUpperCase();
  if (upper.includes("EVENT")) return "EVENT_ORGANIZER";
  return "THEATRE_PARTNER";
}

function sanitizePublicPartner(record: PartnerRecord) {
  const { passwordHash, ...safe } = record;
  return safe;
}

function collectTheatreIds(partner?: PartnerRecord | null, userTheatreId?: string | null): string[] {
  const set = new Set<string>();
  if (partner?.theatreId) set.add(partner.theatreId);
  if (Array.isArray(partner?.theatreIds)) {
    for (const id of partner.theatreIds) {
      if (id) set.add(id);
    }
  }
  if (userTheatreId) set.add(userTheatreId);
  return Array.from(set);
}

export class PartnerService {
  private signPartnerJwt(payload: {
    userId: string;
    email: string;
    role: string;
    name: string;
    theatreId?: string | null;
    theatreIds?: string[];
    partnerId?: string | null;
    partnerCategory?: PartnerCategoryType;
  }) {
    const accessToken = jwt.sign(
      {
        userId: payload.userId,
        email: payload.email,
        role: payload.role,
        name: payload.name,
        theatreId: payload.theatreId || undefined,
        theatreIds: payload.theatreIds && payload.theatreIds.length > 0 ? payload.theatreIds : undefined,
        partnerId: payload.partnerId || undefined,
        partnerCategory: payload.partnerCategory
      },
      env.JWT_ACCESS_SECRET,
      { expiresIn: env.JWT_ACCESS_EXPIRES_IN as any }
    );

    const refreshToken = jwt.sign(
      { userId: payload.userId, type: "refresh", jti: randomBytes(16).toString("hex") },
      env.JWT_REFRESH_SECRET,
      { expiresIn: env.JWT_REFRESH_EXPIRES_IN as any }
    );

    return { accessToken, refreshToken };
  }

  private async persistRefreshToken(userId: string, refreshToken: string) {
    if (!userId || userId === "superadmin_direct") return;
    try {
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 7);
      await prisma.refreshToken.create({
        data: {
          token: refreshToken,
          userId,
          expiresAt
        }
      });
    } catch (err: any) {
      logger.debug(`[PartnerService] RefreshToken persistence notice: ${err?.message || err}`);
    }
  }

  private async upsertInDb(record: PartnerRecord): Promise<void> {
    try {
      const dbPartner = (prisma as any).partner;
      if (!dbPartner) return;
      const existing = await dbPartner.findFirst({
        where: { OR: [{ id: record.id }, { email: record.email }] }
      }).catch(() => null);

      const dbPayload: any = {
        id: record.id,
        userId: record.userId || null,
        businessName: record.businessName,
        ownerName: record.ownerName,
        email: record.email,
        mobile: record.mobile || null,
        category: record.category,
        status: record.status,
        city: record.city || null,
        state: record.state || null,
        pinCode: record.pinCode || null,
        gstNumber: record.gstNumber || null,
        panNumber: record.panNumber || null,
        bankDetails: record.bankDetails || null,
        documents: record.documents || null,
        theatreId: record.theatreId || null,
        theatreIds: Array.isArray(record.theatreIds) ? record.theatreIds : [],
        activeLocationId: record.activeLocationId || null,
        rejectionReason: record.rejectionReason || null,
        moreInfoRequiredText: record.moreInfoRequiredText || null,
        approvedAt: record.approvedAt ? new Date(record.approvedAt) : null,
        updatedAt: new Date()
      };

      if (existing) {
        await dbPartner.update({ where: { id: existing.id }, data: dbPayload });
      } else {
        await dbPartner.create({ data: dbPayload });
      }
    } catch (err: any) {
      logger.debug(`[PartnerService] DB sync notice (using JSON fallback): ${err?.message || err}`);
    }
  }

  private async readAllMerged(): Promise<PartnerRecord[]> {
    const storeRecords = ensureStoreLoaded();
    const byEmail = new Map<string, PartnerRecord>();
    for (const r of storeRecords) {
      byEmail.set(r.email.toLowerCase(), r);
    }

    try {
      const dbPartner = (prisma as any).partner;
      if (dbPartner) {
        const dbRows = await dbPartner.findMany({ orderBy: { createdAt: "desc" } }).catch(() => []);
        if (Array.isArray(dbRows)) {
          for (const row of dbRows) {
            const key = String(row.email || "").toLowerCase();
            if (!key) continue;
            const existing = byEmail.get(key);
            byEmail.set(key, {
              ...existing,
              ...row,
              theatreIds: Array.isArray(row.theatreIds) ? row.theatreIds : existing?.theatreIds || [],
              approvedAt: row.approvedAt ? new Date(row.approvedAt).toISOString() : existing?.approvedAt || null,
              appliedAt: row.appliedAt ? new Date(row.appliedAt).toISOString() : existing?.appliedAt || new Date().toISOString(),
              createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : existing?.createdAt || new Date().toISOString(),
              updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : existing?.updatedAt || new Date().toISOString()
            });
          }
        }
      }
    } catch {
      // keep store records
    }

    return Array.from(byEmail.values());
  }

  public async findByIdentifier(identifier: string): Promise<PartnerRecord | null> {
    const clean = String(identifier || "").trim().toLowerCase();
    if (!clean) return null;
    const phone10 = normalizePhone10(identifier);
    const all = await this.readAllMerged();
    return (
      all.find((p) => {
        if (p.id.toLowerCase() === clean) return true;
        if (p.email.toLowerCase() === clean) return true;
        if (p.mobile && p.mobile.toLowerCase() === clean) return true;
        if (phone10.length >= 10 && normalizePhone10(p.mobile) === phone10) return true;
        return false;
      }) || null
    );
  }

  public async listPartners() {
    const partners = await this.readAllMerged();
    return partners.map(sanitizePublicPartner);
  }

  public async registerPartner(input: any) {
    const businessName = String(input.businessName || input.name || "").trim();
    const ownerName = String(input.ownerName || input.contactName || businessName).trim();
    const email = String(input.email || "").trim().toLowerCase();
    const rawMobile = input.mobile ? String(input.mobile).trim() : "";
    const mobile = rawMobile.length > 0 ? rawMobile : null;
    const phone10 = normalizePhone10(mobile);
    const category: PartnerCategoryType = (input.category || "THEATRE_PARTNER") as PartnerCategoryType;

    if (!businessName || !email) {
      throw new ValidationError("businessName and email are required for partner registration.");
    }

    // Reject duplicate Partner by email OR mobile
    const existingByEmail = await this.findByIdentifier(email);
    if (existingByEmail) {
      throw new ConflictError("A partner account with this email already exists.");
    }
    if (mobile) {
      const existingByMobile = await this.findByIdentifier(mobile);
      if (existingByMobile) {
        throw new ConflictError("A partner account with this mobile number already exists.");
      }
    }

    // Reject if an existing Core User already owns this email or mobile (prevents account takeover)
    const userOrConditions: any[] = [{ email: { equals: email, mode: "insensitive" } }];
    if (mobile) {
      userOrConditions.push({ mobile });
      if (phone10.length >= 10) {
        userOrConditions.push({ mobile: phone10 }, { mobile: `+91${phone10}` }, { mobile: `91${phone10}` });
      }
    }
    const existingUser = await prisma.user.findFirst({ where: { OR: userOrConditions } }).catch(() => null);
    if (existingUser) {
      throw new ConflictError(
        "An account with this email or mobile number already exists in CineVenue. Please sign in with your existing credentials."
      );
    }

    const rawPassword = String(input.password || "").trim();
    if (rawPassword && rawPassword.length < 6) {
      throw new ValidationError("Password must be at least 6 characters long.");
    }
    const passwordToHash = rawPassword || randomBytes(16).toString("hex");
    const passwordHash = await bcrypt.hash(passwordToHash, 12);
    const userRole = mapCategoryToUserRole(category);

    let linkedUserId: string | null = null;
    try {
      const createdUser = await prisma.user.create({
        data: {
          email,
          name: ownerName,
          mobile,
          passwordHash,
          role: userRole as any,
          isActive: true,
          isVerified: true
        }
      });
      linkedUserId = createdUser.id;
    } catch (err: any) {
      logger.debug(`[PartnerService] User creation notice during registration: ${err?.message || err}`);
    }

    const now = new Date().toISOString();
    const catPrefix = category.split("_")[0] || "PTR";
    const partnerId = `PARTNER-${catPrefix}-${randomBytes(4).toString("hex").toUpperCase()}`;

    const record: PartnerRecord = {
      id: partnerId,
      userId: linkedUserId,
      businessName,
      ownerName,
      email,
      mobile,
      passwordHash,
      category,
      status: "PENDING",
      city: input.city || null,
      state: input.state || null,
      pinCode: input.pinCode || null,
      gstNumber: input.gstNumber || null,
      panNumber: input.panNumber || null,
      bankDetails: input.bankDetails || (input.bankName ? {
        bankName: input.bankName,
        accountNumber: input.accountNumber,
        ifscCode: input.ifscCode,
        accountHolderName: ownerName
      } : null),
      documents: input.documents || [],
      theatreId: null,
      theatreIds: [],
      activeLocationId: null,
      rejectionReason: null,
      moreInfoRequiredText: null,
      approvedAt: null,
      appliedAt: now,
      createdAt: now,
      updatedAt: now
    };

    const records = ensureStoreLoaded();
    records.unshift(record);
    saveStore(records);
    await this.upsertInDb(record);

    realtimeHub.broadcastUpdate({
      entityType: "PARTNER",
      action: "CREATED",
      entityId: record.id,
      data: sanitizePublicPartner(record),
      version: Date.now(),
      timestamp: now
    });

    return sanitizePublicPartner(record);
  }

  public async loginPartner(identifier: string, password: string) {
    const cleanId = String(identifier || "").trim();
    const cleanPass = String(password || "").trim();
    if (!cleanId || !cleanPass) {
      throw new ValidationError("Email/mobile and password are required.");
    }

    // 1. Check Core AuthService (Super Admin, preconfigured venue operators, and DB Users)
    let coreAuthResult: { user: any; tokens: { accessToken: string; refreshToken: string } } | null = null;
    try {
      coreAuthResult = await authService.login({ identifier: cleanId, password: cleanPass });
    } catch (err: any) {
      if (err instanceof UnauthorizedError) {
        // Only allow store fallback if account did NOT exist in Core DB
        const msg = String(err.message || "").toLowerCase();
        if (msg.includes("incorrect password") || msg.includes("invalid email or password")) {
          throw err;
        }
      } else if (!(err instanceof ValidationError)) {
        logger.debug(`[PartnerService] Core auth fallback notice: ${err?.message || err}`);
      } else {
        throw err;
      }
    }

    if (coreAuthResult) {
      const user = coreAuthResult.user;
      const upperRole = String(user.role || "").toUpperCase();

      // Case A: Super Admin / Platform Admin
      if (upperRole === "SUPER_ADMIN" || upperRole === "ADMIN") {
        const tokens = this.signPartnerJwt({
          userId: user.id,
          email: user.email,
          role: upperRole,
          name: user.name,
          theatreId: user.theatreId
        });
        await this.persistRefreshToken(user.id, tokens.refreshToken);
        return {
          success: true,
          role: "ADMIN",
          status: "APPROVED" as PartnerApprovalStatusType,
          token: tokens.accessToken,
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          user,
          message: "Super Admin authentication verified."
        };
      }

      // Case B: Partner / Operator User in Core
      if (["THEATRE_ADMIN", "THEATRE_MANAGER", "EVENT_ORGANIZER", "EVENT_MANAGER"].includes(upperRole)) {
        let partner = await this.findByIdentifier(user.email || cleanId);
        if (!partner) {
          const now = new Date().toISOString();
          const category = mapUserRoleToCategory(upperRole);
          partner = {
            id: `PARTNER-${user.id}`,
            userId: user.id,
            businessName: user.name || "CineVenue Partner",
            ownerName: user.name || "Partner Owner",
            email: user.email,
            mobile: user.mobile || null,
            category,
            status: "APPROVED",
            theatreId: user.theatreId || null,
            theatreIds: user.theatreId ? [user.theatreId] : [],
            activeLocationId: user.theatreId || null,
            approvedAt: now,
            appliedAt: now,
            createdAt: now,
            updatedAt: now
          };
          const store = ensureStoreLoaded();
          store.unshift(partner);
          saveStore(store);
          await this.upsertInDb(partner);
        }

        if (partner.status !== "APPROVED") {
          return {
            success: false,
            role: partner.category,
            status: partner.status,
            partner: sanitizePublicPartner(partner),
            message: `Your partner application is currently ${partner.status}.`
          };
        }

        const theatreIds = collectTheatreIds(partner, user.theatreId);
        const resolvedTheatreId = partner.theatreId || user.theatreId || theatreIds[0] || undefined;
        const tokens = this.signPartnerJwt({
          userId: user.id,
          email: user.email,
          role: upperRole,
          name: user.name,
          theatreId: resolvedTheatreId,
          theatreIds,
          partnerId: partner.id,
          partnerCategory: partner.category
        });
        await this.persistRefreshToken(user.id, tokens.refreshToken);

        return {
          success: true,
          role: partner.category,
          status: "APPROVED" as PartnerApprovalStatusType,
          token: tokens.accessToken,
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          user: { ...user, theatreId: resolvedTheatreId, theatreIds, partnerId: partner.id },
          partner: sanitizePublicPartner({ ...partner, theatreId: resolvedTheatreId || partner.theatreId, theatreIds }),
          message: "Login successful."
        };
      }

      throw new ForbiddenError("Customer accounts cannot access the Partner Portal. Please register as a partner.");
    }

    // 2. Store fallback ONLY when Core User record does not exist (e.g. DB offline during registration)
    const partner = await this.findByIdentifier(cleanId);
    if (!partner) {
      throw new UnauthorizedError("Invalid credentials or partner account not found.");
    }
    if (partner.userId) {
      // If partner is linked to a Core User, Core AuthService is authoritative — never bypass it
      throw new UnauthorizedError("Invalid credentials.");
    }
    if (!partner.passwordHash) {
      throw new UnauthorizedError("Invalid credentials.");
    }
    const ok = await bcrypt.compare(cleanPass, partner.passwordHash);
    if (!ok) {
      throw new UnauthorizedError("Incorrect password. Please try again.");
    }

    if (partner.status !== "APPROVED") {
      return {
        success: false,
        role: partner.category,
        status: partner.status,
        partner: sanitizePublicPartner(partner),
        message: `Application status: ${partner.status}`
      };
    }

    const mappedRole = mapCategoryToUserRole(partner.category);
    const theatreIds = collectTheatreIds(partner);
    const tokens = this.signPartnerJwt({
      userId: partner.id,
      email: partner.email,
      role: mappedRole,
      name: partner.ownerName,
      theatreId: partner.theatreId,
      theatreIds,
      partnerId: partner.id,
      partnerCategory: partner.category
    });

    return {
      success: true,
      role: partner.category,
      status: "APPROVED" as PartnerApprovalStatusType,
      token: tokens.accessToken,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: {
        id: partner.id,
        email: partner.email,
        name: partner.ownerName,
        mobile: partner.mobile,
        role: mappedRole,
        theatreId: partner.theatreId,
        theatreIds,
        partnerId: partner.id
      },
      partner: sanitizePublicPartner(partner),
      message: "Login successful."
    };
  }

  public async updatePartnerStatus(partnerId: string, status: PartnerApprovalStatusType, reason?: string) {
    const records = ensureStoreLoaded();
    const idx = records.findIndex((p) => p.id === partnerId);
    const target = idx >= 0 ? records[idx] : await this.findByIdentifier(partnerId);
    if (!target) {
      throw new NotFoundError("Partner", partnerId);
    }

    const now = new Date().toISOString();
    let linkedTheatreId = target.theatreId || null;
    const existingTheatreIds = collectTheatreIds(target);

    // Auto-provision a dedicated Theatre in Core DB upon THEATRE_PARTNER approval if not already linked
    if (status === "APPROVED" && target.category === "THEATRE_PARTNER" && !linkedTheatreId) {
      try {
        const createdTheatre = await prisma.theatre.create({
          data: {
            name: target.businessName,
            address: `${target.businessName}, ${target.city || "Hyderabad"}`,
            city: target.city || "Hyderabad",
            state: target.state || "Telangana",
            phone: target.mobile || null,
            status: "ACTIVE"
          }
        });
        linkedTheatreId = createdTheatre.id;
        existingTheatreIds.push(createdTheatre.id);
        await prisma.screen.create({
          data: {
            theatreId: createdTheatre.id,
            name: "Audi 1 (Dolby Atmos)",
            capacity: 146,
            status: "ACTIVE"
          }
        }).catch(() => {});
      } catch (err: any) {
        logger.warn(`[PartnerService] Auto-create theatre notice: ${err?.message || err}`);
      }
    }

    if (target.userId && status === "APPROVED") {
      try {
        await prisma.user.update({
          where: { id: target.userId },
          data: {
            role: mapCategoryToUserRole(target.category) as any,
            isActive: true,
            partnerId: target.id,
            ...(linkedTheatreId ? { theatreId: linkedTheatreId } : {})
          } as any
        });
      } catch {
        // non-fatal if column isn't migrated yet
      }
    }

    const updated: PartnerRecord = {
      ...target,
      status,
      theatreId: linkedTheatreId,
      theatreIds: Array.from(new Set(existingTheatreIds)),
      activeLocationId: linkedTheatreId || target.activeLocationId || null,
      rejectionReason: status === "REJECTED" ? (reason || target.rejectionReason || null) : target.rejectionReason,
      moreInfoRequiredText: status === "MORE_INFO_REQUIRED" ? (reason || target.moreInfoRequiredText || null) : target.moreInfoRequiredText,
      approvedAt: status === "APPROVED" ? now : target.approvedAt,
      updatedAt: now
    };

    if (idx >= 0) {
      records[idx] = updated;
    } else {
      records.unshift(updated);
    }
    saveStore(records);
    await this.upsertInDb(updated);

    realtimeHub.broadcastUpdate({
      entityType: "PARTNER",
      action: "STATUS_CHANGED",
      entityId: updated.id,
      data: sanitizePublicPartner(updated),
      version: Date.now(),
      timestamp: now
    });

    return sanitizePublicPartner(updated);
  }

  public async resubmitPartner(partnerId: string, actorUser: any, rawUpdates: any) {
    const records = ensureStoreLoaded();
    const idx = records.findIndex((p) => p.id === partnerId);
    const target = idx >= 0 ? records[idx] : await this.findByIdentifier(partnerId);
    if (!target) {
      throw new NotFoundError("Partner", partnerId);
    }

    const actorRole = String(actorUser?.role || "").toUpperCase();
    const isAdmin = actorRole === "SUPER_ADMIN" || actorRole === "ADMIN";
    const isOwner =
      (target.userId && actorUser?.userId === target.userId) ||
      actorUser?.partnerId === target.id ||
      (actorUser?.email && target.email.toLowerCase() === String(actorUser.email).toLowerCase());

    if (!isAdmin && !isOwner) {
      throw new ForbiddenError("You are not authorized to resubmit this partner application.");
    }

    // Strict allowlist — never spread raw req.body (blocks mass assignment of status, passwordHash, userId, theatreId)
    const safeUpdates: Partial<PartnerRecord> = {};
    if (typeof rawUpdates?.notes === "string") safeUpdates.resubmissionNotes = rawUpdates.notes.trim();
    if (Array.isArray(rawUpdates?.documents)) safeUpdates.documents = rawUpdates.documents;
    if (typeof rawUpdates?.businessName === "string" && rawUpdates.businessName.trim()) {
      safeUpdates.businessName = rawUpdates.businessName.trim();
    }
    if (typeof rawUpdates?.ownerName === "string" && rawUpdates.ownerName.trim()) {
      safeUpdates.ownerName = rawUpdates.ownerName.trim();
    }
    if (typeof rawUpdates?.gstNumber === "string") safeUpdates.gstNumber = rawUpdates.gstNumber.trim();
    if (typeof rawUpdates?.panNumber === "string") safeUpdates.panNumber = rawUpdates.panNumber.trim();
    if (typeof rawUpdates?.city === "string") safeUpdates.city = rawUpdates.city.trim();
    if (typeof rawUpdates?.state === "string") safeUpdates.state = rawUpdates.state.trim();
    if (typeof rawUpdates?.pinCode === "string") safeUpdates.pinCode = rawUpdates.pinCode.trim();
    if (rawUpdates?.bankDetails && typeof rawUpdates.bankDetails === "object") {
      safeUpdates.bankDetails = {
        bankName: rawUpdates.bankDetails.bankName,
        accountNumber: rawUpdates.bankDetails.accountNumber,
        ifscCode: rawUpdates.bankDetails.ifscCode,
        accountHolderName: rawUpdates.bankDetails.accountHolderName
      };
    }

    const now = new Date().toISOString();
    const updated: PartnerRecord = {
      ...target,
      ...safeUpdates,
      id: target.id,
      status: "UNDER_REVIEW",
      moreInfoRequiredText: null,
      updatedAt: now
    };

    if (idx >= 0) records[idx] = updated;
    else records.unshift(updated);

    saveStore(records);
    await this.upsertInDb(updated);

    return sanitizePublicPartner(updated);
  }

  public async createTheatreForPartner(partnerId: string | undefined, actorUser: any, input: any) {
    const actorRole = String(actorUser?.role || "").toUpperCase();
    const isAdmin = actorRole === "SUPER_ADMIN" || actorRole === "ADMIN";

    const records = ensureStoreLoaded();
    const targetPartner = partnerId
      ? records.find((p) => p.id === partnerId) || (await this.findByIdentifier(partnerId))
      : records.find((p) => p.userId === actorUser?.userId);

    if (!isAdmin) {
      if (!targetPartner) {
        throw new ForbiddenError("No matching partner profile found for your account.");
      }
      const isOwner =
        (targetPartner.userId && actorUser?.userId === targetPartner.userId) ||
        actorUser?.partnerId === targetPartner.id ||
        (actorUser?.email && targetPartner.email.toLowerCase() === String(actorUser.email).toLowerCase());
      if (!isOwner) {
        throw new ForbiddenError("You are not authorized to add theatres for another partner.");
      }
      if (targetPartner.status !== "APPROVED") {
        throw new ForbiddenError("Partner account must be APPROVED before adding theatres.");
      }
    }

    const name = String(input.name || "").trim();
    if (!name) {
      throw new ValidationError("Theatre name is required.");
    }

    const theatre = await prisma.theatre.create({
      data: {
        name,
        address: input.address || `${name}, ${input.city || "Hyderabad"}`,
        city: input.city || "Hyderabad",
        state: input.state || "Telangana",
        phone: input.phone || actorUser?.mobile || null,
        status: "ACTIVE"
      }
    });

    const numScreens = Math.max(1, Number(input.totalScreens || input.screensCount) || 2);
    for (let i = 1; i <= numScreens; i++) {
      await prisma.screen.create({
        data: {
          theatreId: theatre.id,
          name: `Screen ${i}`,
          capacity: 150,
          status: "ACTIVE"
        }
      }).catch(() => {});
    }

    if (targetPartner) {
      const idx = records.findIndex((p) => p.id === targetPartner.id);
      const nextIds = Array.from(new Set([...collectTheatreIds(targetPartner), theatre.id]));
      const updatedPartner: PartnerRecord = {
        ...targetPartner,
        theatreId: targetPartner.theatreId || theatre.id,
        theatreIds: nextIds,
        activeLocationId: theatre.id,
        updatedAt: new Date().toISOString()
      };
      if (idx >= 0) records[idx] = updatedPartner;
      else records.unshift(updatedPartner);
      saveStore(records);
      await this.upsertInDb(updatedPartner);
    }

    realtimeHub.broadcastUpdate({
      entityType: "THEATRE",
      action: "CREATED",
      entityId: theatre.id,
      data: theatre,
      version: Date.now(),
      timestamp: new Date().toISOString()
    });

    return theatre;
  }
}

export const partnerService = new PartnerService();
