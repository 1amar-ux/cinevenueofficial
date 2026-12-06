import fs from "fs";
import path from "path";
import crypto from "crypto";
import { logger } from "../../shared/logger";

export type ManagerAccountStatus = "PENDING_ACTIVATION" | "ACTIVE" | "DEACTIVATED" | "SUSPENDED";

export interface TheatreManagerRecord {
  id: string;
  userId?: string;
  theatreId: string;
  theatreName?: string;
  fullName: string;
  mobile: string;
  email: string;
  employeeId: string;
  assignedRole: string;
  assignedScreens: string[]; // screen IDs or ['ALL']
  assignedCounter?: string | null;
  status: ManagerAccountStatus;
  activationTokenHash?: string | null;
  activationExpiresAt?: string | null;
  invitedBy: string;
  invitedAt: string;
  activatedAt?: string | null;
  lastLoginAt?: string | null;
  updatedAt: string;
}

export interface ManagerActivityEntry {
  id: string;
  managerId: string;
  theatreId: string;
  action: string;
  actor: string;
  details: string;
  ip?: string;
  timestamp: string;
}

const DATA_DIR = path.resolve(process.cwd(), "server/data");
const MANAGERS_FILE = path.join(DATA_DIR, "theatre_managers_registry.json");
const ACTIVITY_FILE = path.join(DATA_DIR, "theatre_manager_activity.json");

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateActivationToken(): { rawToken: string; tokenHash: string; expiresAt: string } {
  const rawToken = crypto.randomBytes(24).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
  return { rawToken, tokenHash, expiresAt };
}

export class TheatreManagersStore {
  public static loadAll(): TheatreManagerRecord[] {
    try {
      ensureDir();
      if (fs.existsSync(MANAGERS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(MANAGERS_FILE, "utf-8"));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (err: any) {
      logger.warn(`[TheatreManagersStore] Failed reading managers file: ${err.message}`);
    }
    return [];
  }

  public static saveAll(list: TheatreManagerRecord[]): void {
    try {
      ensureDir();
      fs.writeFileSync(MANAGERS_FILE, JSON.stringify(list, null, 2), "utf-8");
    } catch (err: any) {
      logger.error(`[TheatreManagersStore] Failed saving managers file: ${err.message}`);
    }
  }

  public static findById(id: string): TheatreManagerRecord | undefined {
    return this.loadAll().find((m) => m.id === id || m.userId === id);
  }

  public static findByIdentifier(identifier: string): TheatreManagerRecord | undefined {
    const clean = identifier.trim().toLowerCase();
    const digits10 = clean.replace(/\D/g, "").slice(-10);
    return this.loadAll().find((m) => {
      const mDigits = (m.mobile || "").replace(/\D/g, "").slice(-10);
      return (
        m.email.toLowerCase() === clean ||
        m.employeeId.toLowerCase() === clean ||
        m.id.toLowerCase() === clean ||
        (digits10.length === 10 && mDigits === digits10)
      );
    });
  }

  public static findByActivationToken(rawToken: string): TheatreManagerRecord | undefined {
    const tokenHash = hashToken(rawToken.trim());
    return this.loadAll().find((m) => m.activationTokenHash === tokenHash);
  }

  public static upsert(record: TheatreManagerRecord): TheatreManagerRecord {
    const list = this.loadAll();
    const idx = list.findIndex((m) => m.id === record.id);
    if (idx >= 0) {
      list[idx] = record;
    } else {
      list.unshift(record);
    }
    this.saveAll(list);
    return record;
  }

  public static sanitizeForResponse(record: TheatreManagerRecord) {
    const { activationTokenHash, ...safe } = record;
    return {
      ...safe,
      hasPendingActivation: Boolean(activationTokenHash && record.status === "PENDING_ACTIVATION")
    };
  }

  public static loadActivity(filters?: { managerId?: string; theatreId?: string; limit?: number }): ManagerActivityEntry[] {
    try {
      ensureDir();
      let entries: ManagerActivityEntry[] = [];
      if (fs.existsSync(ACTIVITY_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(ACTIVITY_FILE, "utf-8"));
        if (Array.isArray(parsed)) entries = parsed;
      }
      if (filters?.managerId) {
        entries = entries.filter((e) => e.managerId === filters.managerId);
      }
      if (filters?.theatreId) {
        const norm = (v: string) => v.toLowerCase().replace(/^th_/, "");
        entries = entries.filter((e) => norm(e.theatreId) === norm(filters.theatreId!));
      }
      return entries.slice(0, filters?.limit || 100);
    } catch {
      return [];
    }
  }

  public static logActivity(entry: Omit<ManagerActivityEntry, "id" | "timestamp">): ManagerActivityEntry {
    ensureDir();
    const fullEntry: ManagerActivityEntry = {
      id: `MACT-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
      timestamp: new Date().toISOString(),
      ...entry
    };
    const all = this.loadActivity({ limit: 1000 });
    all.unshift(fullEntry);
    try {
      fs.writeFileSync(ACTIVITY_FILE, JSON.stringify(all.slice(0, 1000), null, 2), "utf-8");
    } catch (err: any) {
      logger.warn(`[TheatreManagersStore] Failed logging activity: ${err.message}`);
    }
    return fullEntry;
  }
}
