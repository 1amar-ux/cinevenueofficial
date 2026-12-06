import fs from "fs";
import path from "path";
import crypto from "crypto";
import { env } from "../../config/env";
import { logger } from "../../shared/logger";

export type SecurityCodeOperation =
  | "PRICE_CHANGE"
  | "SEAT_BLOCK_OVERRIDE"
  | "REFUND_CANCELLATION"
  | "SHOW_DELETION"
  | "ALL";

export type SecurityCodeStatus = "ACTIVE" | "USED" | "REVOKED" | "EXPIRED";

export interface SecurityCodeRecord {
  id: string;
  theatreId: string;
  managerId: string;
  managerName: string;
  managerEmail: string;
  employeeId?: string;
  shift: string; // e.g. MORNING, AFTERNOON, EVENING, NIGHT
  allowedOperations: SecurityCodeOperation[];
  singleUse: boolean;
  salt: string;
  codeHash: string;
  codeHint: string; // e.g., last 2 chars only, never plaintext
  status: SecurityCodeStatus;
  validFrom: string;
  expiresAt: string;
  createdBy: string;
  createdByRole: string;
  createdAt: string;
  usedAt?: string | null;
  usedForOperation?: string | null;
  revokedAt?: string | null;
  revokedBy?: string | null;
  revokeReason?: string | null;
}

export interface SecurityCodeVerificationLog {
  id: string;
  codeId?: string;
  theatreId: string;
  managerId: string;
  managerEmail?: string;
  operation: string;
  result: "SUCCESS" | "INVALID" | "EXPIRED" | "REVOKED" | "ALREADY_USED" | "SCOPE_DENIED" | "RATE_LIMITED";
  details: string;
  ip?: string;
  timestamp: string;
}

const DATA_DIR = path.resolve(process.cwd(), "server/data");
const CODES_FILE = path.join(DATA_DIR, "security_codes_store.json");
const LOGS_FILE = path.join(DATA_DIR, "security_code_audit_logs.json");

// In-memory rate-limit tracking per actor+theatre for verification brute-force protection
const failedAttemptsTracker = new Map<string, { count: number; windowStart: number; lockedUntil?: number }>();
const MAX_FAILED_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
const LOCKOUT_MS = 10 * 60 * 1000;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function hmacHashCode(rawCode: string, salt: string): string {
  const secret = env.JWT_ACCESS_SECRET || "cinevenue_security_code_secret";
  return crypto.createHmac("sha256", `${secret}:${salt}`).update(rawCode.trim().toUpperCase()).digest("hex");
}

function generateSecureReadableCode(): string {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // Ambiguity-free Base32 subset
  const bytes = crypto.randomBytes(8);
  let raw = "";
  for (let i = 0; i < 8; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export function normalizeTheatreId(val: string | number): string {
  return String(val || "").trim().toLowerCase().replace(/^th_/, "");
}

export class SecurityCodeService {
  private loadCodes(): SecurityCodeRecord[] {
    try {
      ensureDir();
      if (fs.existsSync(CODES_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(CODES_FILE, "utf-8"));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (err: any) {
      logger.warn(`[SecurityCodeService] Failed reading codes: ${err.message}`);
    }
    return [];
  }

  private saveCodes(codes: SecurityCodeRecord[]): void {
    try {
      ensureDir();
      fs.writeFileSync(CODES_FILE, JSON.stringify(codes, null, 2), "utf-8");
    } catch (err: any) {
      logger.error(`[SecurityCodeService] Failed saving codes: ${err.message}`);
    }
  }

  public loadLogs(theatreId?: string, managerId?: string, limit = 100): SecurityCodeVerificationLog[] {
    try {
      ensureDir();
      let logs: SecurityCodeVerificationLog[] = [];
      if (fs.existsSync(LOGS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(LOGS_FILE, "utf-8"));
        if (Array.isArray(parsed)) logs = parsed;
      }
      if (theatreId) {
        const normTarget = normalizeTheatreId(theatreId);
        logs = logs.filter((l) => normalizeTheatreId(l.theatreId) === normTarget);
      }
      if (managerId) {
        logs = logs.filter((l) => l.managerId === managerId);
      }
      return logs.slice(0, limit);
    } catch {
      return [];
    }
  }

  private appendLog(entry: Omit<SecurityCodeVerificationLog, "id" | "timestamp">): SecurityCodeVerificationLog {
    ensureDir();
    const record: SecurityCodeVerificationLog = {
      id: `SCLOG-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
      timestamp: new Date().toISOString(),
      ...entry
    };
    const logs = this.loadLogs(undefined, undefined, 2000);
    logs.unshift(record);
    try {
      fs.writeFileSync(LOGS_FILE, JSON.stringify(logs.slice(0, 2000), null, 2), "utf-8");
    } catch (err: any) {
      logger.warn(`[SecurityCodeService] Failed saving audit log: ${err.message}`);
    }
    return record;
  }

  public generateCode(params: {
    theatreId: string;
    managerId: string;
    managerName: string;
    managerEmail: string;
    employeeId?: string;
    shift?: string;
    allowedOperations?: SecurityCodeOperation[];
    singleUse?: boolean;
    validFrom?: string;
    expiresInHours?: number;
    expiresAt?: string;
    createdBy: string;
    createdByRole: string;
  }) {
    const rawCode = generateSecureReadableCode();
    const salt = crypto.randomBytes(16).toString("hex");
    const codeHash = hmacHashCode(rawCode, salt);
    const now = Date.now();
    const validFrom = params.validFrom ? new Date(params.validFrom).toISOString() : new Date(now).toISOString();
    const expHours = Number(params.expiresInHours) || 8;
    const expiresAt = params.expiresAt
      ? new Date(params.expiresAt).toISOString()
      : new Date(now + expHours * 3600 * 1000).toISOString();

    const record: SecurityCodeRecord = {
      id: `SEC-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
      theatreId: String(params.theatreId),
      managerId: params.managerId,
      managerName: params.managerName,
      managerEmail: params.managerEmail,
      employeeId: params.employeeId,
      shift: params.shift || "CUSTOM_SHIFT",
      allowedOperations:
        params.allowedOperations && params.allowedOperations.length > 0
          ? params.allowedOperations
          : ["ALL"],
      singleUse: params.singleUse !== undefined ? Boolean(params.singleUse) : true,
      salt,
      codeHash,
      codeHint: `****-${rawCode.slice(-4)}`,
      status: "ACTIVE",
      validFrom,
      expiresAt,
      createdBy: params.createdBy,
      createdByRole: params.createdByRole,
      createdAt: new Date(now).toISOString()
    };

    const all = this.loadCodes();
    all.unshift(record);
    this.saveCodes(all);

    this.appendLog({
      codeId: record.id,
      theatreId: record.theatreId,
      managerId: record.managerId,
      managerEmail: record.managerEmail,
      operation: "ALLOCATE_SECURITY_CODE",
      result: "SUCCESS",
      details: `Allocated security code (${record.codeHint}) for shift ${record.shift} by ${params.createdBy}`
    });

    // Return plaintext ONCE on creation; it is NEVER saved on disk or returned in list APIs
    const { salt: _s, codeHash: _h, ...safeRecord } = record;
    return {
      securityCode: rawCode,
      record: safeRecord
    };
  }

  public listCodes(filters: { theatreId?: string; managerId?: string; status?: string }) {
    const now = Date.now();
    const all = this.loadCodes();
    let changed = false;

    const updated = all.map((c) => {
      if (c.status === "ACTIVE" && new Date(c.expiresAt).getTime() < now) {
        changed = true;
        return { ...c, status: "EXPIRED" as SecurityCodeStatus };
      }
      return c;
    });
    if (changed) this.saveCodes(updated);

    return updated
      .filter((c) => {
        if (filters.theatreId && normalizeTheatreId(c.theatreId) !== normalizeTheatreId(filters.theatreId)) {
          return false;
        }
        if (filters.managerId && c.managerId !== filters.managerId) {
          return false;
        }
        if (filters.status && c.status !== filters.status) {
          return false;
        }
        return true;
      })
      .map(({ salt: _s, codeHash: _h, ...safe }) => safe);
  }

  public revokeCode(codeId: string, actor: string, reason?: string, theatreIdFilter?: string) {
    const all = this.loadCodes();
    const idx = all.findIndex((c) => c.id === codeId);
    if (idx < 0) return null;
    if (theatreIdFilter && normalizeTheatreId(all[idx].theatreId) !== normalizeTheatreId(theatreIdFilter)) {
      return null;
    }

    all[idx] = {
      ...all[idx],
      status: "REVOKED",
      revokedAt: new Date().toISOString(),
      revokedBy: actor,
      revokeReason: reason || "Revoked by administrator"
    };
    this.saveCodes(all);

    this.appendLog({
      codeId: all[idx].id,
      theatreId: all[idx].theatreId,
      managerId: all[idx].managerId,
      managerEmail: all[idx].managerEmail,
      operation: "REVOKE_SECURITY_CODE",
      result: "REVOKED",
      details: `Security code ${all[idx].codeHint} revoked by ${actor}. Reason: ${all[idx].revokeReason}`
    });

    const { salt: _s, codeHash: _h, ...safe } = all[idx];
    return safe;
  }

  public verifyAndConsume(params: {
    theatreId: string;
    code: string;
    operation: SecurityCodeOperation | string;
    actorUserId?: string;
    actorEmail?: string;
    actorRole?: string;
    ip?: string;
    consume?: boolean;
  }): {
    valid: boolean;
    statusCode: number;
    message: string;
    codeId?: string;
    verificationProof?: string;
  } {
    const rateKey = `${normalizeTheatreId(params.theatreId)}:${params.actorUserId || params.actorEmail || params.ip || "anon"}`;
    const now = Date.now();
    const rateEntry = failedAttemptsTracker.get(rateKey);

    if (rateEntry?.lockedUntil && rateEntry.lockedUntil > now) {
      this.appendLog({
        theatreId: params.theatreId,
        managerId: params.actorUserId || "unknown",
        managerEmail: params.actorEmail,
        operation: String(params.operation),
        result: "RATE_LIMITED",
        details: "Verification rate limit exceeded due to consecutive failed attempts",
        ip: params.ip
      });
      return {
        valid: false,
        statusCode: 429,
        message: "Too many failed security code attempts. Verification temporarily locked for 10 minutes."
      };
    }

    const recordFailure = (codeId?: string, result: SecurityCodeVerificationLog["result"] = "INVALID", msg = "Invalid security code") => {
      const current = failedAttemptsTracker.get(rateKey);
      if (!current || now - current.windowStart > ATTEMPT_WINDOW_MS) {
        failedAttemptsTracker.set(rateKey, { count: 1, windowStart: now });
      } else {
        const nextCount = current.count + 1;
        failedAttemptsTracker.set(rateKey, {
          count: nextCount,
          windowStart: current.windowStart,
          lockedUntil: nextCount >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : undefined
        });
      }
      this.appendLog({
        codeId,
        theatreId: params.theatreId,
        managerId: params.actorUserId || "unknown",
        managerEmail: params.actorEmail,
        operation: String(params.operation),
        result,
        details: msg,
        ip: params.ip
      });
    };

    const cleanCode = String(params.code || "").trim().toUpperCase();
    if (!cleanCode) {
      recordFailure(undefined, "INVALID", "Empty security code supplied");
      return { valid: false, statusCode: 400, message: "Security code is required." };
    }

    const all = this.loadCodes();
    const normTheatre = normalizeTheatreId(params.theatreId);

    // Match hash among codes assigned to this theatre
    const idx = all.findIndex((c) => {
      if (normalizeTheatreId(c.theatreId) !== normTheatre) return false;
      const candidateHash = hmacHashCode(cleanCode, c.salt);
      try {
        return crypto.timingSafeEqual(Buffer.from(candidateHash), Buffer.from(c.codeHash));
      } catch {
        return false;
      }
    });

    if (idx < 0) {
      recordFailure(undefined, "INVALID", "Supplied security code did not match any allocated code for this theatre");
      return { valid: false, statusCode: 403, message: "Invalid security verification code." };
    }

    const rec = all[idx];

    // Check manager assignment binding unless Super Admin or Theatre Owner is verifying explicitly
    const isAdminOrOwner = ["SUPER_ADMIN", "ADMIN", "THEATRE_OWNER"].includes(String(params.actorRole || "").toUpperCase());
    if (!isAdminOrOwner) {
      const emailMatch = params.actorEmail && rec.managerEmail.toLowerCase() === params.actorEmail.toLowerCase();
      const idMatch = params.actorUserId && rec.managerId === params.actorUserId;
      if (!emailMatch && !idMatch) {
        recordFailure(rec.id, "SCOPE_DENIED", `Security code belongs to ${rec.managerEmail}, attempted by ${params.actorEmail || params.actorUserId}`);
        return { valid: false, statusCode: 403, message: "This security code is assigned to a different manager." };
      }
    }

    if (rec.status === "REVOKED") {
      recordFailure(rec.id, "REVOKED", `Revoked security code ${rec.codeHint} attempted`);
      return { valid: false, statusCode: 403, message: "This security code has been revoked." };
    }

    if (rec.status === "USED" && rec.singleUse) {
      recordFailure(rec.id, "ALREADY_USED", `Single-use code ${rec.codeHint} already consumed`);
      return { valid: false, statusCode: 403, message: "This single-use security code has already been used." };
    }

    if (new Date(rec.validFrom).getTime() > now) {
      recordFailure(rec.id, "EXPIRED", `Code ${rec.codeHint} not active yet`);
      return { valid: false, statusCode: 403, message: "Security code shift window has not started yet." };
    }

    if (new Date(rec.expiresAt).getTime() < now || rec.status === "EXPIRED") {
      all[idx].status = "EXPIRED";
      this.saveCodes(all);
      recordFailure(rec.id, "EXPIRED", `Code ${rec.codeHint} expired at ${rec.expiresAt}`);
      return { valid: false, statusCode: 403, message: "This security code has expired." };
    }

    const op = String(params.operation || "ALL").toUpperCase() as SecurityCodeOperation;
    if (!rec.allowedOperations.includes("ALL") && !rec.allowedOperations.includes(op)) {
      recordFailure(rec.id, "SCOPE_DENIED", `Code ${rec.codeHint} not permitted for operation ${op}`);
      return { valid: false, statusCode: 403, message: `Security code is not authorized for ${op}.` };
    }

    // Consume single-use code when verified for action
    if (params.consume !== false) {
      if (rec.singleUse) {
        all[idx].status = "USED";
      }
      all[idx].usedAt = new Date(now).toISOString();
      all[idx].usedForOperation = op;
      this.saveCodes(all);
    }

    failedAttemptsTracker.delete(rateKey);

    this.appendLog({
      codeId: rec.id,
      theatreId: rec.theatreId,
      managerId: rec.managerId,
      managerEmail: rec.managerEmail,
      operation: op,
      result: "SUCCESS",
      details: `Verified security code ${rec.codeHint} for ${op}`,
      ip: params.ip
    });

    const verificationProof = crypto
      .createHmac("sha256", env.JWT_ACCESS_SECRET || "cinevenue_security_code_secret")
      .update(`${rec.id}:${rec.theatreId}:${op}:${Math.floor(now / 60000)}`)
      .digest("hex");

    return {
      valid: true,
      statusCode: 200,
      message: "Security code verified successfully.",
      codeId: rec.id,
      verificationProof
    };
  }
}

export const securityCodeService = new SecurityCodeService();
