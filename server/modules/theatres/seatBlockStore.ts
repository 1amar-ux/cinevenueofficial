import fs from "fs";
import path from "path";
import crypto from "crypto";
import { logger } from "../../shared/logger";

export type SeatBlockCategory = "VIP" | "MAINTENANCE" | "MANAGEMENT" | "TECHNICAL" | "OTHER";

export interface SeatBlockAuditEntry {
  id: string;
  theatreId: string;
  screenId: string;
  seatCodes: string[];
  action: "BLOCK" | "UNBLOCK";
  category: SeatBlockCategory;
  reason: string;
  blockedBy: string;
  blockedByRole: string;
  timestamp: string;
}

export interface ActiveSeatBlockMetadata {
  seatCode: string;
  category: SeatBlockCategory;
  reason: string;
  blockedBy: string;
  blockedByRole: string;
  blockedAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), "server/data");
const AUDIT_FILE = path.join(DATA_DIR, "seat_blocks_audit.json");
const ACTIVE_FILE = path.join(DATA_DIR, "seat_blocks_active.json");

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function keyFor(theatreId: string, screenId: string) {
  return `${theatreId.toLowerCase().replace(/^th_/, "")}::${screenId}`;
}

export class SeatBlockStore {
  public static getActiveMap(theatreId: string, screenId: string): Record<string, ActiveSeatBlockMetadata> {
    try {
      ensureDir();
      if (!fs.existsSync(ACTIVE_FILE)) return {};
      const all = JSON.parse(fs.readFileSync(ACTIVE_FILE, "utf-8")) || {};
      return all[keyFor(theatreId, screenId)] || all[`${theatreId}::${screenId}`] || {};
    } catch {
      return {};
    }
  }

  public static setBlockedSeats(params: {
    theatreId: string;
    screenId: string;
    seatCodes: string[];
    category: SeatBlockCategory;
    reason: string;
    actor: string;
    actorRole: string;
  }): SeatBlockAuditEntry {
    ensureDir();
    const now = new Date().toISOString();
    const mapKey = keyFor(params.theatreId, params.screenId);

    let allActive: Record<string, Record<string, ActiveSeatBlockMetadata>> = {};
    try {
      if (fs.existsSync(ACTIVE_FILE)) {
        allActive = JSON.parse(fs.readFileSync(ACTIVE_FILE, "utf-8")) || {};
      }
    } catch {
      allActive = {};
    }
    if (!allActive[mapKey]) allActive[mapKey] = {};

    for (const code of params.seatCodes) {
      const upper = code.trim().toUpperCase();
      allActive[mapKey][upper] = {
        seatCode: upper,
        category: params.category,
        reason: params.reason,
        blockedBy: params.actor,
        blockedByRole: params.actorRole,
        blockedAt: now
      };
    }

    fs.writeFileSync(ACTIVE_FILE, JSON.stringify(allActive, null, 2), "utf-8");

    return this.appendAudit({
      theatreId: params.theatreId,
      screenId: params.screenId,
      seatCodes: params.seatCodes.map((s) => s.trim().toUpperCase()),
      action: "BLOCK",
      category: params.category,
      reason: params.reason,
      blockedBy: params.actor,
      blockedByRole: params.actorRole,
      timestamp: now
    });
  }

  public static clearBlockedSeats(params: {
    theatreId: string;
    screenId: string;
    seatCodes: string[];
    reason: string;
    actor: string;
    actorRole: string;
  }): SeatBlockAuditEntry {
    ensureDir();
    const now = new Date().toISOString();
    const mapKey = keyFor(params.theatreId, params.screenId);

    let allActive: Record<string, Record<string, ActiveSeatBlockMetadata>> = {};
    try {
      if (fs.existsSync(ACTIVE_FILE)) {
        allActive = JSON.parse(fs.readFileSync(ACTIVE_FILE, "utf-8")) || {};
      }
    } catch {
      allActive = {};
    }
    if (allActive[mapKey]) {
      for (const code of params.seatCodes) {
        delete allActive[mapKey][code.trim().toUpperCase()];
      }
    }
    fs.writeFileSync(ACTIVE_FILE, JSON.stringify(allActive, null, 2), "utf-8");

    return this.appendAudit({
      theatreId: params.theatreId,
      screenId: params.screenId,
      seatCodes: params.seatCodes.map((s) => s.trim().toUpperCase()),
      action: "UNBLOCK",
      category: "MANAGEMENT",
      reason: params.reason,
      blockedBy: params.actor,
      blockedByRole: params.actorRole,
      timestamp: now
    });
  }

  public static appendAudit(entry: Omit<SeatBlockAuditEntry, "id">): SeatBlockAuditEntry {
    ensureDir();
    const record: SeatBlockAuditEntry = {
      id: `SBLK-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
      ...entry
    };
    const existing = this.getHistory(undefined, undefined, 2000);
    existing.unshift(record);
    try {
      fs.writeFileSync(AUDIT_FILE, JSON.stringify(existing.slice(0, 2000), null, 2), "utf-8");
    } catch (err: any) {
      logger.warn(`[SeatBlockStore] Failed writing audit: ${err.message}`);
    }
    return record;
  }

  public static getHistory(theatreId?: string, screenId?: string, limit = 200): SeatBlockAuditEntry[] {
    try {
      ensureDir();
      if (!fs.existsSync(AUDIT_FILE)) return [];
      let list: SeatBlockAuditEntry[] = JSON.parse(fs.readFileSync(AUDIT_FILE, "utf-8")) || [];
      if (theatreId) {
        const normT = theatreId.toLowerCase().replace(/^th_/, "");
        list = list.filter((e) => e.theatreId.toLowerCase().replace(/^th_/, "") === normT);
      }
      if (screenId) {
        list = list.filter((e) => e.screenId === screenId);
      }
      return list.slice(0, limit);
    } catch {
      return [];
    }
  }
}
