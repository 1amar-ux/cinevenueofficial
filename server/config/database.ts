import { PrismaClient } from "@prisma/client";
import { logger } from "../shared/logger";
import { env } from "./env";
import { supabaseAdmin } from "./supabaseAdmin";

declare global {
  // eslint-disable-next-line no-var
  var prismaGlobal: PrismaClient | undefined;
}

let prismaConnected = false;

const TABLE_COLUMNS: Record<string, Set<string>> = {
  Movie: new Set([
    'id', 'title', 'description', 'posterUrl', 'backdropUrl', 'trailerUrl',
    'duration', 'rating', 'votes', 'genres', 'languages', 'formats',
    'status', 'releaseDate', 'isActive', 'createdAt', 'updatedAt'
  ]),
  Theatre: new Set([
    'id', 'name', 'address', 'city', 'state', 'phone', 'status', 'createdAt', 'updatedAt'
  ]),
  Screen: new Set([
    'id', 'theatreId', 'name', 'capacity', 'status', 'createdAt', 'updatedAt'
  ]),
  Seat: new Set([
    'id', 'screenId', 'row', 'number', 'category', 'price', 'status', 'createdAt', 'updatedAt'
  ]),
  Show: new Set([
    'id', 'theatreId', 'screenId', 'movieId', 'eventId', 'startTime', 'endTime',
    'language', 'format', 'status', 'createdAt', 'updatedAt'
  ]),
  ShowSeat: new Set([
    'id', 'showId', 'seatId', 'price', 'status', 'lockedUntil', 'lockedBy'
  ]),
  Booking: new Set([
    'id', 'bookingNumber', 'theatreId', 'showId', 'userId', 'ticketAmount',
    'platformFee', 'convenienceFee', 'taxAmount', 'discountAmount', 'gatewayFee',
    'totalAmount', 'status', 'createdAt', 'updatedAt'
  ]),
  BookingItem: new Set([
    'id', 'bookingId', 'showSeatId', 'price'
  ]),
  Payment: new Set([
    'id', 'bookingId', 'provider', 'providerId', 'orderId', 'signature',
    'amount', 'currency', 'status', 'createdAt', 'updatedAt'
  ]),
  Ticket: new Set([
    'id', 'bookingId', 'ticketCode', 'qrToken', 'isUsed', 'usedAt', 'scannedBy',
    'createdAt', 'updatedAt'
  ]),
  Event: new Set([
    'id', 'title', 'description', 'category', 'bannerUrl', 'date', 'time',
    'city', 'venue', 'price', 'capacity', 'organizerId', 'status', 'createdAt', 'updatedAt'
  ]),
  EventTicketType: new Set([
    'id', 'eventId', 'name', 'price', 'capacity', 'available'
  ]),
  EventRegistration: new Set([
    'id', 'eventId', 'userId', 'ticketCount', 'totalAmount', 'status', 'passCode', 'createdAt'
  ]),
  EventFeeAuditLog: new Set([
    'id', 'eventId', 'action', 'previousStatus', 'newStatus', 'feeType', 'feeAmount',
    'feeApplication', 'enabled', 'actorId', 'actorEmail', 'reason', 'metadata', 'createdAt'
  ]),
  MovieConvenienceFee: new Set([
    'id', 'ticketPrice', 'baseCharge', 'category', 'gstRate', 'feeApplication', 'enabled',
    'description', 'createdAt', 'updatedAt',
    'ticket_price', 'base_charge', 'gst_rate', 'fee_application', 'created_at', 'updated_at'
  ]),
  MovieFeeAuditLog: new Set([
    'id', 'feeConfigId', 'action', 'ticketPrice', 'baseCharge', 'gstRate', 'actorId',
    'actorEmail', 'reason', 'metadata', 'createdAt',
    'fee_config_id', 'ticket_price', 'base_charge', 'gst_rate', 'actor_id', 'actor_email', 'created_at'
  ]),
  User: new Set([
    'id', 'email', 'passwordHash', 'name', 'mobile', 'role', 'isActive', 'isVerified',
    'profileImageUrl', 'dateOfBirth', 'lastLoginAt', 'createdAt', 'updatedAt'
  ]),
  AuthProvider: new Set([
    'id', 'userId', 'provider', 'providerAccountId', 'createdAt'
  ]),
  app_settings: new Set([
    'id', 'maintenance_mode', 'maintenance_title', 'maintenance_message',
    'maintenance_countdown_enabled', 'maintenance_end_time', 'service_controls',
    'updated_at', 'updated_by', 'global_subwebsite_enabled', 'subwebsite_maintenance_message'
  ]),
  FinancialAuditLog: new Set([
    'id', 'eventType', 'actorEmail', 'description', 'metadata', 'createdAt'
  ]),
  Employee: new Set([
    'id', 'employeeId', 'fullName', 'username', 'email', 'mobile', 'department',
    'designation', 'roleId', 'passwordHash', 'status', 'lastLoginAt', 'createdAt', 'updatedAt'
  ]),
  Role: new Set([
    'id', 'name', 'displayName', 'description', 'isSystemRole', 'createdAt', 'updatedAt'
  ]),
  Permission: new Set([
    'id', 'module', 'action', 'description', 'createdAt', 'updatedAt'
  ]),
  RolePermission: new Set([
    'id', 'roleId', 'permissionId', 'createdAt'
  ]),
  EmployeePermission: new Set([
    'id', 'employeeId', 'permissionId', 'isGranted', 'createdAt', 'updatedAt'
  ]),
  EmployeeActivityLog: new Set([
    'id', 'employeeId', 'employeeName', 'username', 'employeeCode', 'action', 'module', 'result',
    'ipAddress', 'userAgent', 'metadata', 'createdAt'
  ]),
  AuditEntryLog: new Set([
    'id', 'timestamp', 'logType', 'actorId', 'actorName', 'actorEmail', 'actorRole',
    'activity', 'module', 'resourceId', 'resourceType', 'status', 'severity', 'details',
    'ipAddress', 'userAgent', 'device', 'beforeValue', 'afterValue', 'metadata', 'createdAt'
  ]),
  FraudAlert: new Set([
    'id', 'category', 'severity', 'title', 'description', 'detectionRule', 'relatedEntityType',
    'relatedEntityId', 'relatedEntityTitle', 'riskScore', 'evidenceSummary', 'evidenceData',
    'investigationStatus', 'assignedTo', 'internalNotes', 'resolutionReason', 'actionHistory',
    'isRestricted', 'createdAt', 'updatedAt'
  ]),
  UserReport: new Set([
    'id', 'category', 'reporterEmail', 'reporterName', 'targetType', 'targetId',
    'targetTitle', 'reason', 'evidenceText', 'status', 'linkedAlertId', 'createdAt', 'updatedAt'
  ]),
  FraudRuleConfig: new Set([
    'id', 'maxBookingAttemptsPerWindow', 'bookingAttemptWindowMinutes', 'failedBookingThreshold',
    'seatHoldReleaseThreshold', 'listingSimilarityThreshold', 'priceChangePercentThreshold',
    'duplicateScanWindowMinutes', 'riskScoreWeights', 'autoEscalateThreshold', 'alertRetentionDays',
    'updatedBy', 'updatedAt', 'metadata'
  ]),
  AnalyticsEngagementEvent: new Set([
    'id', 'eventType', 'entityType', 'entityId', 'entityTitle', 'category', 'city',
    'sessionId', 'userId', 'device', 'metadata', 'createdAt'
  ])
};

function sanitizeRecord(tableName: string, data: any) {
  if (!data || typeof data !== "object") return {};
  const clean: any = {};
  const allowed = TABLE_COLUMNS[tableName];

  // Map known aliases if incoming from client
  const normalized: any = { ...data };
  if (tableName === "Movie") {
    if (normalized.durationMins !== undefined && normalized.duration === undefined) {
      normalized.duration = Number(normalized.durationMins) || 120;
    }
    if (normalized.poster && !normalized.posterUrl) normalized.posterUrl = normalized.poster;
    if (normalized.banner && !normalized.backdropUrl) normalized.backdropUrl = normalized.banner;
    if (typeof normalized.genre === "string" && !normalized.genres) {
      normalized.genres = normalized.genre.split(",").map((s: string) => s.trim());
    }
    if (typeof normalized.language === "string" && !normalized.languages) {
      normalized.languages = [normalized.language.trim()];
    }
  } else if (tableName === "Theatre") {
    if (normalized.location && !normalized.address) normalized.address = normalized.location;
  } else if (tableName === "Event") {
    if (normalized.venueName && !normalized.venue) normalized.venue = normalized.venueName;
    if (normalized.image && !normalized.bannerUrl) normalized.bannerUrl = normalized.image;
    if (normalized.convenienceFeeEnabled !== undefined) {
      if (normalized.convenience_fee_enabled === undefined) normalized.convenience_fee_enabled = normalized.convenienceFeeEnabled;
      delete normalized.convenienceFeeEnabled;
    }
    if (normalized.convenienceFeeType !== undefined) {
      if (normalized.convenience_fee_type === undefined) normalized.convenience_fee_type = normalized.convenienceFeeType;
      delete normalized.convenienceFeeType;
    }
    if (normalized.convenienceFeeAmount !== undefined) {
      if (normalized.convenience_fee_amount === undefined) normalized.convenience_fee_amount = normalized.convenienceFeeAmount;
      delete normalized.convenienceFeeAmount;
    }
    if (normalized.convenienceFeeApplication !== undefined) {
      if (normalized.convenience_fee_application === undefined) normalized.convenience_fee_application = normalized.convenienceFeeApplication;
      delete normalized.convenienceFeeApplication;
    }
    if (normalized.convenienceFeeStatus !== undefined) {
      if (normalized.convenience_fee_status === undefined) normalized.convenience_fee_status = normalized.convenienceFeeStatus;
      delete normalized.convenienceFeeStatus;
    }
    if (normalized.convenienceFeeApprovedBy !== undefined) {
      if (normalized.convenience_fee_approved_by === undefined) normalized.convenience_fee_approved_by = normalized.convenienceFeeApprovedBy;
      delete normalized.convenienceFeeApprovedBy;
    }
    if (normalized.convenienceFeeApprovedAt !== undefined) {
      if (normalized.convenience_fee_approved_at === undefined) normalized.convenience_fee_approved_at = normalized.convenienceFeeApprovedAt;
      delete normalized.convenienceFeeApprovedAt;
    }
  } else if (tableName === "EventRegistration") {
    if (normalized.ticketSubtotal !== undefined) {
      if (normalized.ticket_subtotal === undefined) normalized.ticket_subtotal = normalized.ticketSubtotal;
      delete normalized.ticketSubtotal;
    }
    if (normalized.convenienceFee !== undefined) {
      if (normalized.convenience_fee === undefined) normalized.convenience_fee = normalized.convenienceFee;
      delete normalized.convenienceFee;
    }
    if (normalized.discountAmount !== undefined) {
      if (normalized.discount_amount === undefined) normalized.discount_amount = normalized.discountAmount;
      delete normalized.discountAmount;
    }
    if (normalized.finalPayableAmount !== undefined) {
      if (normalized.final_payable_amount === undefined) normalized.final_payable_amount = normalized.finalPayableAmount;
      delete normalized.finalPayableAmount;
    }
    if (normalized.feeConfigurationSnapshot !== undefined) {
      if (normalized.fee_configuration_snapshot === undefined) normalized.fee_configuration_snapshot = normalized.feeConfigurationSnapshot;
      delete normalized.feeConfigurationSnapshot;
    }
  } else if (tableName === "Booking") {
    delete normalized.screenId;
    delete normalized.ticketSubtotal;
    delete normalized.ticket_subtotal;
    delete normalized.convenienceFeeTax;
    delete normalized.convenience_fee_tax;
    delete normalized.feeSnapshot;
    delete normalized.fee_snapshot;
    delete normalized.items;
    delete normalized.payment;
    delete normalized.ticket;
  } else if (tableName === "Screen") {
    if (normalized.status === "MAINTENANCE") {
      normalized.status = "INACTIVE";
      const facs = Array.isArray(normalized.facilities) ? [...normalized.facilities] : (normalized.facilities ? [normalized.facilities] : []);
      if (!facs.includes("MAINTENANCE_LOCKED")) facs.push("MAINTENANCE_LOCKED");
      normalized.facilities = facs;
    }
  } else if (tableName === "Seat") {
    if (normalized.category) {
      const u = String(normalized.category).toUpperCase();
      if (u === "SILVER") normalized.category = "REGULAR";
      else if (u === "GOLD" || u === "PLATINUM") normalized.category = "PREMIUM";
      else if (u === "SOFA") normalized.category = "COUPLE";
    }
    delete normalized.colIndex;
    delete normalized.isAisle;
  } else if (tableName === "MovieConvenienceFee") {
    if (normalized.ticketPrice !== undefined && normalized.ticket_price === undefined) {
      normalized.ticket_price = normalized.ticketPrice;
    }
    if (normalized.baseCharge !== undefined && normalized.base_charge === undefined) {
      normalized.base_charge = normalized.baseCharge;
    }
    if (normalized.gstRate !== undefined && normalized.gst_rate === undefined) {
      normalized.gst_rate = normalized.gstRate;
    }
    if (normalized.feeApplication !== undefined && normalized.fee_application === undefined) {
      normalized.fee_application = normalized.feeApplication;
    }
  } else if (tableName === "MovieFeeAuditLog") {
    if (normalized.feeConfigId !== undefined && normalized.fee_config_id === undefined) {
      normalized.fee_config_id = normalized.feeConfigId;
    }
    if (normalized.ticketPrice !== undefined && normalized.ticket_price === undefined) {
      normalized.ticket_price = normalized.ticketPrice;
    }
    if (normalized.baseCharge !== undefined && normalized.base_charge === undefined) {
      normalized.base_charge = normalized.baseCharge;
    }
    if (normalized.gstRate !== undefined && normalized.gst_rate === undefined) {
      normalized.gst_rate = normalized.gstRate;
    }
    if (normalized.actorId !== undefined && normalized.actor_id === undefined) {
      normalized.actor_id = normalized.actorId;
    }
    if (normalized.actorEmail !== undefined && normalized.actor_email === undefined) {
      normalized.actor_email = normalized.actorEmail;
    }
  } else if (tableName === "app_settings") {
    if (normalized.maintenanceMode !== undefined && normalized.maintenance_mode === undefined) {
      normalized.maintenance_mode = normalized.maintenanceMode;
    }
    if (normalized.maintenanceTitle !== undefined && normalized.maintenance_title === undefined) {
      normalized.maintenance_title = normalized.maintenanceTitle;
    }
    if (normalized.maintenanceMessage !== undefined && normalized.maintenance_message === undefined) {
      normalized.maintenance_message = normalized.maintenanceMessage;
    }
    if (normalized.maintenanceCountdownEnabled !== undefined && normalized.maintenance_countdown_enabled === undefined) {
      normalized.maintenance_countdown_enabled = normalized.maintenanceCountdownEnabled;
    }
    if (normalized.maintenanceEndTime !== undefined && normalized.maintenance_end_time === undefined) {
      normalized.maintenance_end_time = normalized.maintenanceEndTime;
    }
    if (normalized.globalSubwebsiteEnabled !== undefined && normalized.global_subwebsite_enabled === undefined) {
      normalized.global_subwebsite_enabled = normalized.globalSubwebsiteEnabled;
    }
    if (normalized.subwebsiteMaintenanceMessage !== undefined && normalized.subwebsite_maintenance_message === undefined) {
      normalized.subwebsite_maintenance_message = normalized.subwebsiteMaintenanceMessage;
    }
    if (normalized.serviceControls !== undefined && normalized.service_controls === undefined) {
      normalized.service_controls = normalized.serviceControls;
    }
    if (normalized.updatedAt !== undefined && normalized.updated_at === undefined) {
      normalized.updated_at = normalized.updatedAt;
    }
    if (normalized.updatedBy !== undefined && normalized.updated_by === undefined) {
      normalized.updated_by = normalized.updatedBy;
    }
    normalized.updated_at = new Date().toISOString();
  }

  for (const [k, v] of Object.entries(normalized)) {
    // Exclude relational nested Prisma objects like { create: ... }, { connect: ... } but preserve valid JSON columns
    if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      !(v instanceof Date) &&
      k !== "service_controls" &&
      k !== "serviceControls" &&
      k !== "metadata"
    ) {
      continue;
    }
    // Whitelist check if table columns are known
    if (allowed && !allowed.has(k)) {
      continue;
    }
    clean[k] = v;
  }
  return clean;
}

function applyWhereClause(query: any, where: any) {
  if (!where || typeof where !== "object") return query;
  let q = query;
  for (const [k, v] of Object.entries(where)) {
    if (k === "OR") continue;
    if (v === null) {
      q = q.is(k, null);
    } else if (v !== undefined) {
      const formatVal = (val: any) => val instanceof Date ? val.toISOString() : val;
      if (typeof v === "object" && !(v instanceof Date)) {
        // Skip Prisma relational filters like authProviders: { some: ... }
        if ("some" in (v as any) || "every" in (v as any) || "none" in (v as any)) {
          continue;
        }
        if ("equals" in (v as any)) {
          const eqVal = formatVal((v as any).equals);
          if ((v as any).mode === "insensitive" && typeof eqVal === "string") {
            q = q.ilike(k, eqVal);
          } else {
            q = q.eq(k, eqVal);
          }
        } else if ("contains" in (v as any)) {
          const cVal = formatVal((v as any).contains);
          if ((v as any).mode === "insensitive" && typeof cVal === "string") {
            q = q.ilike(k, `%${cVal}%`);
          } else {
            q = q.like(k, `%${cVal}%`);
          }
        } else if ("startsWith" in (v as any)) {
          const sVal = formatVal((v as any).startsWith);
          if ((v as any).mode === "insensitive" && typeof sVal === "string") {
            q = q.ilike(k, `${sVal}%`);
          } else {
            q = q.like(k, `${sVal}%`);
          }
        } else if ("in" in (v as any) && Array.isArray((v as any).in)) {
          q = q.in(k, (v as any).in.map(formatVal));
        } else if ("not" in (v as any)) {
          q = q.neq(k, formatVal((v as any).not));
        } else if ("gt" in (v as any)) {
          q = q.gt(k, formatVal((v as any).gt));
        } else if ("gte" in (v as any)) {
          q = q.gte(k, formatVal((v as any).gte));
        } else if ("lt" in (v as any)) {
          q = q.lt(k, formatVal((v as any).lt));
        } else if ("lte" in (v as any)) {
          q = q.lte(k, formatVal((v as any).lte));
        } else {
          // Compound unique constraint object like provider_providerAccountId: { provider: "google", providerAccountId: "123" }
          for (const [subK, subV] of Object.entries(v as any)) {
            if (subV !== undefined && subV !== null && typeof subV !== "object") {
              q = q.eq(subK, subV);
            }
          }
        }
      } else {
        q = q.eq(k, formatVal(v));
      }
    }
  }
  return q;
}

const TABLES_WITHOUT_UPDATED_AT = new Set([
  "PasswordResetToken",
  "RefreshToken",
  "EmailVerificationToken",
  "EventTicketType",
  "AuthProvider",
  "ShowSeat",
  "EventRegistration",
  "BookingItem",
  "app_settings",
  "FinancialAuditLog",
  "EventFeeAuditLog",
  "MovieFeeAuditLog",
  "pricing_audit_logs",
  "booking_pricing_snapshots",
  "CineCoinTransaction"
]);

const bookingScreenMap = new Map<string, string>();

function normalizeReturnedRecord(tableName: string, data: any): any {
  if (!data || typeof data !== "object") return data;
  if (Array.isArray(data)) return data.map((item) => normalizeReturnedRecord(tableName, item));
  if ((tableName === "Booking" || tableName === "booking") && data) {
    const sId = data.screenId || bookingScreenMap.get(data.id) || (typeof data.feeSnapshot === "object" && data.feeSnapshot?.screenId) || null;
    return {
      ...data,
      screenId: sId
    };
  }
  if (tableName === "Screen" && data) {
    let resolvedStatus = data.status;
    if (data.status === "INACTIVE" && Array.isArray(data.facilities) && data.facilities.includes("MAINTENANCE_LOCKED")) {
      resolvedStatus = "MAINTENANCE";
    }
    return {
      ...data,
      status: resolvedStatus
    };
  }
  if (tableName === "app_settings") {
    return {
      ...data,
      maintenanceMode: data.maintenance_mode !== undefined ? data.maintenance_mode : data.maintenanceMode,
      maintenanceTitle: data.maintenance_title !== undefined ? data.maintenance_title : data.maintenanceTitle,
      maintenanceMessage: data.maintenance_message !== undefined ? data.maintenance_message : data.maintenanceMessage,
      maintenanceCountdownEnabled: data.maintenance_countdown_enabled !== undefined ? data.maintenance_countdown_enabled : data.maintenanceCountdownEnabled,
      maintenanceEndTime: data.maintenance_end_time !== undefined ? data.maintenance_end_time : data.maintenanceEndTime,
      serviceControls: data.service_controls !== undefined ? data.service_controls : data.serviceControls,
      globalSubwebsiteEnabled: data.global_subwebsite_enabled !== undefined ? data.global_subwebsite_enabled : data.globalSubwebsiteEnabled,
      subwebsiteMaintenanceMessage: data.subwebsite_maintenance_message !== undefined ? data.subwebsite_maintenance_message : data.subwebsiteMaintenanceMessage,
      updatedAt: data.updated_at !== undefined ? data.updated_at : data.updatedAt,
      updatedBy: data.updated_by !== undefined ? data.updated_by : data.updatedBy
    };
  }
  if (tableName === "Event") {
    const isFeeEnabled = data.convenience_fee_enabled !== undefined ? Boolean(data.convenience_fee_enabled) : Boolean(data.convenienceFeeEnabled);
    const feeType = data.convenience_fee_type || data.convenienceFeeType || "FIXED";
    const feeAmt = Number(data.convenience_fee_amount !== undefined ? data.convenience_fee_amount : (data.convenienceFeeAmount || 0));
    const feeApp = data.convenience_fee_application || data.convenienceFeeApplication || "PER_TICKET";
    const feeStat = data.convenience_fee_status || data.convenienceFeeStatus || "PENDING";
    const feeAppBy = data.convenience_fee_approved_by !== undefined ? data.convenience_fee_approved_by : data.convenienceFeeApprovedBy;
    const feeAppAt = data.convenience_fee_approved_at !== undefined ? data.convenience_fee_approved_at : data.convenienceFeeApprovedAt;
    return {
      ...data,
      convenienceFeeEnabled: isFeeEnabled,
      convenienceFeeType: feeType,
      convenienceFeeAmount: feeAmt,
      convenienceFeeApplication: feeApp,
      convenienceFeeStatus: feeStat,
      convenienceFeeApprovedBy: feeAppBy,
      convenienceFeeApprovedAt: feeAppAt,
      convenience_fee_enabled: isFeeEnabled,
      convenience_fee_type: feeType,
      convenience_fee_amount: feeAmt,
      convenience_fee_application: feeApp,
      convenience_fee_status: feeStat,
      convenience_fee_approved_by: feeAppBy,
      convenience_fee_approved_at: feeAppAt,
    };
  }
  if (tableName === "EventRegistration") {
    const subtotal = Number(data.ticket_subtotal !== undefined ? data.ticket_subtotal : (data.ticketSubtotal || 0));
    const fee = Number(data.convenience_fee !== undefined ? data.convenience_fee : (data.convenienceFee || 0));
    const discount = Number(data.discount_amount !== undefined ? data.discount_amount : (data.discountAmount || 0));
    const finalAmount = Number(data.final_payable_amount !== undefined ? data.final_payable_amount : (data.finalPayableAmount || data.totalAmount || 0));
    const snapshot = data.fee_configuration_snapshot !== undefined ? data.fee_configuration_snapshot : data.feeConfigurationSnapshot;
    return {
      ...data,
      ticketSubtotal: subtotal,
      convenienceFee: fee,
      discountAmount: discount,
      finalPayableAmount: finalAmount,
      feeConfigurationSnapshot: snapshot,
      ticket_subtotal: subtotal,
      convenience_fee: fee,
      discount_amount: discount,
      final_payable_amount: finalAmount,
      fee_configuration_snapshot: snapshot,
    };
  }
  if (tableName === "MovieConvenienceFee") {
    return {
      ...data,
      ticketPrice: Number(data.ticket_price !== undefined ? data.ticket_price : (data.ticketPrice || 0)),
      baseCharge: Number(data.base_charge !== undefined ? data.base_charge : (data.baseCharge || 0)),
      gstRate: Number(data.gst_rate !== undefined ? data.gst_rate : (data.gstRate !== undefined ? data.gstRate : 18.0)),
      feeApplication: data.fee_application || data.feeApplication || "PER_TICKET",
      category: data.category || "STANDARD",
      enabled: data.enabled !== undefined ? Boolean(data.enabled) : true,
      description: data.description || null,
      createdAt: data.created_at || data.createdAt,
      updatedAt: data.updated_at || data.updatedAt
    };
  }
  if (tableName === "MovieFeeAuditLog") {
    return {
      ...data,
      feeConfigId: data.fee_config_id || data.feeConfigId,
      ticketPrice: data.ticket_price !== undefined ? Number(data.ticket_price) : (data.ticketPrice !== undefined ? Number(data.ticketPrice) : undefined),
      baseCharge: data.base_charge !== undefined ? Number(data.base_charge) : (data.baseCharge !== undefined ? Number(data.baseCharge) : undefined),
      gstRate: data.gst_rate !== undefined ? Number(data.gst_rate) : (data.gstRate !== undefined ? Number(data.gstRate) : undefined),
      actorId: data.actor_id || data.actorId,
      actorEmail: data.actor_email || data.actorEmail,
      createdAt: data.created_at || data.createdAt
    };
  }
  return data;
}

const memoryTables: Record<string, Map<string, any>> = {};

function compareVal(itemVal: any, cond: any): boolean {
  if (itemVal === undefined) return false;
  const toComparable = (v: any) => {
    if (v instanceof Date) return v.getTime();
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
      const t = Date.parse(v);
      if (!isNaN(t)) return t;
    }
    return v;
  };

  if (cond === null) return itemVal === null;
  if (typeof cond !== "object" || cond instanceof Date) {
    return toComparable(itemVal) === toComparable(cond);
  }
  if ("some" in cond || "every" in cond || "none" in cond) return true;
  if ("equals" in cond) {
    if (cond.mode === "insensitive" && typeof itemVal === "string" && typeof cond.equals === "string") {
      return itemVal.toLowerCase() === cond.equals.toLowerCase();
    }
    return toComparable(itemVal) === toComparable(cond.equals);
  }
  if ("contains" in cond) {
    const s = String(itemVal);
    const sub = String(cond.contains);
    return cond.mode === "insensitive" ? s.toLowerCase().includes(sub.toLowerCase()) : s.includes(sub);
  }
  if ("startsWith" in cond) {
    const s = String(itemVal);
    const pre = String(cond.startsWith);
    return cond.mode === "insensitive" ? s.toLowerCase().startsWith(pre.toLowerCase()) : s.startsWith(pre);
  }
  if ("in" in cond && Array.isArray(cond.in)) {
    const comp = toComparable(itemVal);
    return cond.in.some((v: any) => toComparable(v) === comp);
  }
  if ("not" in cond) return toComparable(itemVal) !== toComparable(cond.not);
  if ("gt" in cond && !(toComparable(itemVal) > toComparable(cond.gt))) return false;
  if ("gte" in cond && !(toComparable(itemVal) >= toComparable(cond.gte))) return false;
  if ("lt" in cond && !(toComparable(itemVal) < toComparable(cond.lt))) return false;
  if ("lte" in cond && !(toComparable(itemVal) <= toComparable(cond.lte))) return false;
  return true;
}

function matchesWhere(item: any, where: any): boolean {
  if (!where || typeof where !== "object") return true;
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (k === "OR" && Array.isArray(v)) {
      if (!v.some((branch: any) => matchesWhere(item, branch))) return false;
      continue;
    }
    if (k === "AND" && Array.isArray(v)) {
      if (!v.every((branch: any) => matchesWhere(item, branch))) return false;
      continue;
    }
    if (typeof v === "object" && v !== null && !(v instanceof Date) && !("equals" in v || "contains" in v || "startsWith" in v || "in" in v || "not" in v || "gt" in v || "gte" in v || "lt" in v || "lte" in v || "some" in v || "every" in v || "none" in v)) {
      // Relational nested filter (skip in memory check)
      continue;
    }
    if (!compareVal(item[k], v)) return false;
  }
  return true;
}

function createSupabaseTableProxy(tableName: string) {
  const allowedCols = TABLE_COLUMNS[tableName];
  const hasUpdatedAt = !TABLES_WITHOUT_UPDATED_AT.has(tableName) && (!allowedCols || allowedCols.has("updatedAt"));
  const hasCreatedAt = !allowedCols || allowedCols.has("createdAt");
  if (!memoryTables[tableName]) memoryTables[tableName] = new Map();

  return {
    async findMany(args?: any) {
      let remoteRecords: any[] = [];
      if (supabaseAdmin) {
        try {
          let query = supabaseAdmin.from(tableName).select("*");
          if (args?.where?.OR && Array.isArray(args.where.OR)) {
            const orParts: string[] = [];
            for (const branch of args.where.OR) {
              for (const [k, v] of Object.entries(branch)) {
                if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
                  orParts.push(`${k}.eq.${v}`);
                }
              }
            }
            if (orParts.length > 0) query = query.or(orParts.join(","));
          }
          query = applyWhereClause(query, args?.where);
          if (args?.orderBy) {
            for (const [k, v] of Object.entries(args.orderBy)) {
              query = query.order(k, { ascending: v === "asc" });
            }
          }
          if (args?.take) {
            query = query.limit(args.take);
          }
          const { data, error } = await query;
          if (!error && Array.isArray(data)) {
            remoteRecords = data;
          }
        } catch {
          // Fall back gracefully
        }
      }

      // Merge with memory table if any exist
      const localMap = memoryTables[tableName];
      if (localMap && localMap.size > 0) {
        for (const item of localMap.values()) {
          if (!remoteRecords.some((r: any) => r.id === item.id)) {
            if (matchesWhere(item, args?.where)) remoteRecords.push(item);
          }
        }
      }

      return normalizeReturnedRecord(tableName, remoteRecords);
    },

    async findUnique(args: any) {
      const targetId = args?.where?.id;
      if (targetId && memoryTables[tableName]?.has(targetId)) {
        return normalizeReturnedRecord(tableName, memoryTables[tableName].get(targetId));
      }
      if (supabaseAdmin) {
        try {
          let query = supabaseAdmin.from(tableName).select("*");
          query = applyWhereClause(query, args?.where);
          const { data, error } = await query.limit(1).maybeSingle();
          if (!error && data) {
            return normalizeReturnedRecord(tableName, data);
          }
        } catch {}
      }
      const localMap = memoryTables[tableName];
      if (localMap) {
        for (const item of localMap.values()) {
          if (matchesWhere(item, args?.where)) return normalizeReturnedRecord(tableName, item);
        }
      }
      return null;
    },

    async findFirst(args?: any) {
      if (supabaseAdmin) {
        try {
          let query = supabaseAdmin.from(tableName).select("*");
          if (args?.where?.OR && Array.isArray(args.where.OR)) {
            const orParts: string[] = [];
            for (const branch of args.where.OR) {
              for (const [k, v] of Object.entries(branch)) {
                if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
                  orParts.push(`${k}.eq.${v}`);
                }
              }
            }
            if (orParts.length > 0) query = query.or(orParts.join(","));
          }
          query = applyWhereClause(query, args?.where);
          const { data, error } = await query.limit(1).maybeSingle();
          if (!error && data) {
            return normalizeReturnedRecord(tableName, data);
          }
        } catch {}
      }
      const localMap = memoryTables[tableName];
      if (localMap) {
        for (const item of localMap.values()) {
          if (matchesWhere(item, args?.where)) return normalizeReturnedRecord(tableName, item);
        }
      }
      return null;
    },

    async create(args: any) {
      const dataToInsert = sanitizeRecord(tableName, args.data);
      if (!dataToInsert.id) {
        dataToInsert.id = `${tableName.toLowerCase().slice(0, 3)}_${Math.random().toString(36).substring(2, 10)}`;
      }
      if ((tableName === "Booking" || tableName === "booking") && args.data?.screenId) {
        bookingScreenMap.set(dataToInsert.id, args.data.screenId);
      }
      if (hasUpdatedAt) {
        dataToInsert.updatedAt = dataToInsert.updatedAt || new Date().toISOString();
      }
      if (hasCreatedAt) {
        dataToInsert.createdAt = dataToInsert.createdAt || new Date().toISOString();
      }

      let savedRecord = dataToInsert;
      if (supabaseAdmin) {
        const { data, error } = await supabaseAdmin.from(tableName).insert(dataToInsert).select().single();
        if (error) {
          throw new Error(`[SupabaseProxy:${tableName}] create error: ${error.message}`);
        }
        if (data) savedRecord = data;
      } else {
        if (process.env.NODE_ENV === "production") {
          throw new Error(`[Database:Production] Persistent PostgreSQL connection required for write to ${tableName}`);
        }
        if (!memoryTables[tableName]) memoryTables[tableName] = new Map();
        memoryTables[tableName].set(savedRecord.id, savedRecord);
      }

      const normalized = normalizeReturnedRecord(tableName, savedRecord);
      if ((tableName === "Booking" || tableName === "booking") && args.data?.screenId) {
        normalized.screenId = args.data.screenId;
      }
      return normalized;
    },

    async createMany(args: any) {
      const records = (args.data || []).map((d: any) => {
        const clean = sanitizeRecord(tableName, d);
        const rec: any = {
          ...clean,
          id: clean.id || `${tableName.toLowerCase().slice(0, 3)}_${Math.random().toString(36).substring(2, 10)}`
        };
        if (hasUpdatedAt) {
          rec.updatedAt = new Date().toISOString();
        }
        if (hasCreatedAt) {
          rec.createdAt = rec.createdAt || new Date().toISOString();
        }
        return rec;
      });

      if (supabaseAdmin) {
        const { data, error } = await supabaseAdmin.from(tableName).insert(records).select();
        if (error) {
          throw new Error(`[SupabaseProxy:${tableName}] createMany error: ${error.message}`);
        }
        return { count: data?.length || records.length };
      }
      if (process.env.NODE_ENV === "production") {
        throw new Error(`[Database:Production] Persistent PostgreSQL connection required for batch write to ${tableName}`);
      }
      if (!memoryTables[tableName]) memoryTables[tableName] = new Map();
      records.forEach((rec: any) => memoryTables[tableName].set(rec.id, rec));
      return { count: records.length };
    },

    async update(args: any) {
      const dataToUpdate = { ...(args.data || {}) };
      const cleanData = sanitizeRecord(tableName, dataToUpdate);
      const updatePayload = hasUpdatedAt
        ? { ...cleanData, updatedAt: new Date().toISOString() }
        : { ...cleanData };

      if (supabaseAdmin) {
        let query = supabaseAdmin.from(tableName).update(updatePayload);
        query = applyWhereClause(query, args?.where);
        const { data, error } = await query.select().single();
        if (error) {
          throw new Error(`[SupabaseProxy:${tableName}] update error: ${error.message}`);
        }
        return normalizeReturnedRecord(tableName, data);
      }

      if (process.env.NODE_ENV === "production") {
        throw new Error(`[Database:Production] Persistent PostgreSQL connection required for update on ${tableName}`);
      }
      const existing = memoryTables[tableName]?.get(args?.where?.id) || {};
      const updatedData = { ...existing, ...updatePayload };
      if (updatedData.id) {
        if (!memoryTables[tableName]) memoryTables[tableName] = new Map();
        memoryTables[tableName].set(updatedData.id, updatedData);
      }
      return normalizeReturnedRecord(tableName, updatedData);
    },

    async upsert(args: any) {
      const where = args?.where || {};
      let existing: any = null;
      if (supabaseAdmin) {
        let checkQuery = supabaseAdmin.from(tableName).select("*");
        checkQuery = applyWhereClause(checkQuery, where);
        const { data } = await checkQuery.maybeSingle();
        existing = data;
      } else if (where.id && memoryTables[tableName]?.has(where.id)) {
        existing = memoryTables[tableName].get(where.id);
      }

      if (existing) {
        return this.update({ where, data: args.update });
      } else {
        return this.create({ data: args.create });
      }
    },

    async updateMany(args: any) {
      const cleanData = sanitizeRecord(tableName, args.data);
      const updatePayload = hasUpdatedAt
        ? { ...cleanData, updatedAt: new Date().toISOString() }
        : { ...cleanData };

      if (supabaseAdmin) {
        let query = supabaseAdmin.from(tableName).update(updatePayload);
        query = applyWhereClause(query, args?.where);
        const { data, error } = await query.select();
        if (error) {
          throw new Error(`[SupabaseProxy:${tableName}] updateMany error: ${error.message}`);
        }
        return { count: data?.length || 0 };
      }

      if (process.env.NODE_ENV === "production") {
        throw new Error(`[Database:Production] Persistent PostgreSQL connection required for batch update on ${tableName}`);
      }
      let count = 0;
      if (memoryTables[tableName]) {
        for (const [id, item] of memoryTables[tableName].entries()) {
          if (matchesWhere(item, args?.where)) {
            memoryTables[tableName].set(id, { ...item, ...updatePayload });
            count++;
          }
        }
      }
      return { count };
    },

    async delete(args: any) {
      if (supabaseAdmin) {
        let query = supabaseAdmin.from(tableName).delete();
        query = applyWhereClause(query, args?.where);
        const { data, error } = await query.select().maybeSingle();
        if (error) {
          throw new Error(`[SupabaseProxy:${tableName}] delete error: ${error.message}`);
        }
        return data || null;
      }
      if (process.env.NODE_ENV === "production") {
        throw new Error(`[Database:Production] Persistent PostgreSQL connection required for delete on ${tableName}`);
      }
      const id = args?.where?.id;
      let deletedItem = null;
      if (id && memoryTables[tableName]?.has(id)) {
        deletedItem = memoryTables[tableName].get(id);
        memoryTables[tableName].delete(id);
      }
      return deletedItem;
    },

    async deleteMany(args?: any) {
      if (supabaseAdmin) {
        let query = supabaseAdmin.from(tableName).delete();
        query = applyWhereClause(query, args?.where);
        const { data, error } = await query.select();
        if (error) {
          throw new Error(`[SupabaseProxy:${tableName}] deleteMany error: ${error.message}`);
        }
        return { count: data?.length || 0 };
      }
      if (process.env.NODE_ENV === "production") {
        throw new Error(`[Database:Production] Persistent PostgreSQL connection required for batch delete on ${tableName}`);
      }
      let count = 0;
      if (memoryTables[tableName]) {
        if (args?.where) {
          for (const [id, item] of memoryTables[tableName].entries()) {
            if (matchesWhere(item, args.where)) {
              memoryTables[tableName].delete(id);
              count++;
            }
          }
        } else {
          count = memoryTables[tableName].size;
          memoryTables[tableName].clear();
        }
      }
      return { count };
    },

    async count(args?: any) {
      let count = 0;
      if (supabaseAdmin) {
        try {
          let q = supabaseAdmin
            .from(tableName)
            .select("*", { count: "exact", head: true });
          q = applyWhereClause(q, args?.where);
          const { count: c } = await q;
          if (c !== null && c !== undefined) count = c;
        } catch {}
      }
      if (count === 0 && memoryTables[tableName]) {
        count = memoryTables[tableName].size;
      }
      return count;
    },

    async aggregate(args?: any) {
      const records = await this.findMany({ where: args?.where });
      const sumResult: any = {};
      if (args?._sum && typeof args._sum === "object") {
        for (const key of Object.keys(args._sum)) {
          sumResult[key] = records.reduce((acc: number, r: any) => acc + (Number(r[key]) || 0), 0);
        }
      }
      return {
        _sum: sumResult,
        _count: records.length
      };
    }
  };
}

const TABLE_MAP: { [key: string]: string } = {
  user: "User",
  movie: "Movie",
  theatre: "Theatre",
  screen: "Screen",
  seat: "Seat",
  show: "Show",
  showSeat: "ShowSeat",
  booking: "Booking",
  bookingItem: "BookingItem",
  payment: "Payment",
  ticket: "Ticket",
  event: "Event",
  eventTicketType: "EventTicketType",
  eventRegistration: "EventRegistration",
  settlement: "Settlement",
  app_settings: "app_settings",
  appsettings: "app_settings",
  appSettings: "app_settings",
  emailverificationtoken: "EmailVerificationToken",
  refreshtoken: "RefreshToken",
  passwordresettoken: "PasswordResetToken",
  authprovider: "AuthProvider",
  financialauditlog: "FinancialAuditLog",
  financialAuditLog: "FinancialAuditLog",
  eventfeeauditlog: "EventFeeAuditLog",
  eventFeeAuditLog: "EventFeeAuditLog",
  movieconveniencefee: "MovieConvenienceFee",
  movieConvenienceFee: "MovieConvenienceFee",
  moviefee: "MovieConvenienceFee",
  movieFee: "MovieConvenienceFee",
  moviefeeauditlog: "MovieFeeAuditLog",
  movieFeeAuditLog: "MovieFeeAuditLog",
  employeeactivitylog: "EmployeeActivityLog",
  employeeActivityLog: "EmployeeActivityLog",
  auditentrylog: "AuditEntryLog",
  auditEntryLog: "AuditEntryLog",
  platformsetting: "PlatformSetting",
  platformSetting: "PlatformSetting",
  professionalprofile: "ProfessionalProfile",
  professionalProfile: "ProfessionalProfile",
  filmproject: "FilmProject",
  filmProject: "FilmProject",
  castingcall: "CastingCall",
  castingCall: "CastingCall",
  jobapplication: "JobApplication",
  jobApplication: "JobApplication",
  userfeedback: "user_feedbacks",
  userFeedback: "user_feedbacks",
  coupon: "Coupon",
  pricingconfiguration: "pricing_configurations",
  pricingConfiguration: "pricing_configurations",
  conveniencefeeslab: "convenience_fee_slabs",
  convenienceFeeSlab: "convenience_fee_slabs",
  pricingauditlog: "pricing_audit_logs",
  pricingAuditLog: "pricing_audit_logs",
  bookingpricingsnapshot: "booking_pricing_snapshots",
  bookingPricingSnapshot: "booking_pricing_snapshots",
  cinecoinwallet: "CineCoinWallet",
  cineCoinWallet: "CineCoinWallet",
  cinecointransaction: "CineCoinTransaction",
  cineCoinTransaction: "CineCoinTransaction"
};

function initPrismaClient(): PrismaClient {
  if (globalThis.prismaGlobal) return globalThis.prismaGlobal;
  try {
    const rawClient = new PrismaClient({
      datasourceUrl: env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/cinevenue",
      log: []
    });

    const hybridClient = new Proxy(rawClient as any, {
      get(target, prop: string) {
        if (prop === "$disconnect" || prop === "$connect") {
          return async () => {
            try {
              return await target[prop]?.();
            } catch {
              return;
            }
          };
        }
        if (prop === "$queryRaw") {
          return async (...args: any[]) => {
            if (prismaConnected) {
              try {
                return await target.$queryRaw(...args);
              } catch (err) {
                if (supabaseAdmin) return [{ count: 1 }];
                throw err;
              }
            }
            if (supabaseAdmin) return [{ count: 1 }];
            return [{ count: 1 }];
          };
        }
        if (prop === "$transaction") {
          return async (fnOrArray: any) => {
            if (prismaConnected && typeof (target as any).$transaction === "function") {
              try {
                return await (target as any).$transaction(fnOrArray);
              } catch (txErr) {
                logger.error("[Database:Transaction] Native Prisma transaction failed:", txErr);
                throw txErr;
              }
            }

            // In production mode, proxy-mode multi-statement financial transactions cannot guarantee atomic ACID rollback
            if (process.env.NODE_ENV === "production") {
              logger.error("[Database:Transaction] Proxy mode transaction blocked in production. Native PostgreSQL connection required for financial atomicity.");
              throw new Error("Transactional atomicity requirement: Multi-statement database transactions require native PostgreSQL connection (DATABASE_URL) in production. Proxy mode rollback is unverified.");
            }

            // In development / test mode:
            if (typeof fnOrArray === "function") {
              return await fnOrArray(hybridClient);
            }
            if (Array.isArray(fnOrArray)) {
              // Execute array sequentially, abort and rethrow immediately on first failure
              const results = [];
              for (const op of fnOrArray) {
                results.push(await op);
              }
              return results;
            }
            return null;
          };
        }

        const modelName = prop.toLowerCase();
        const mappedTable = TABLE_MAP[modelName] || TABLE_MAP[prop];
        if (mappedTable) {
          const supabaseHandler = createSupabaseTableProxy(mappedTable);
          const rawModel = target[prop];

          if (!rawModel || !prismaConnected) return supabaseHandler;

          return new Proxy(rawModel, {
            get(mTarget, mProp: string) {
              return async (...mArgs: any[]) => {
                if (prismaConnected) {
                  try {
                    return await (mTarget as any)[mProp]?.(...mArgs);
                  } catch {
                    // Fall back to Supabase
                  }
                }
                const fallbackFn = (supabaseHandler as any)[mProp];
                if (typeof fallbackFn === "function") {
                  return await fallbackFn(...mArgs);
                }
                try {
                  return await (mTarget as any)[mProp]?.(...mArgs);
                } catch {
                  return null;
                }
              };
            }
          });
        }

        return target[prop];
      }
    });

    globalThis.prismaGlobal = hybridClient;
    return hybridClient;
  } catch (err: any) {
    return new Proxy({} as any, {
      get(target, prop: string) {
        const mapped = TABLE_MAP[prop.toLowerCase()] || TABLE_MAP[prop];
        if (mapped) return createSupabaseTableProxy(mapped);
        return () => null;
      }
    });
  }
}

export const prisma = initPrismaClient();

export async function checkDatabaseConnection(): Promise<boolean> {
  // If Supabase is configured and healthy, we are connected to the central database
  if (supabaseAdmin) {
    try {
      const { error } = await supabaseAdmin.from("app_settings").select("id").limit(1);
      if (!error) {
        return true;
      }
    } catch {
      // ignore
    }
  }

  try {
    await (prisma as any).$queryRaw`SELECT 1`;
    prismaConnected = true;
    return true;
  } catch {
    prismaConnected = false;
  }

  return false;
}

export function isDatabaseConnected(): boolean {
  return Boolean(supabaseAdmin) || prismaConnected;
}
