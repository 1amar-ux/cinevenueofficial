import fs from "fs";
import path from "path";

export interface ScreenExtendedMeta {
  id: string;
  theatreId: string;
  name: string;
  screenNumber?: number;
  screenType?: string;
  soundSystem?: string;
  projection?: string;
  capacity?: number;
  facilities?: string[];
  seatingConfig?: any;
  status?: "ACTIVE" | "INACTIVE" | "MAINTENANCE";
  managerId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

const DATA_DIR = path.resolve(process.cwd(), "server/data");
const STORE_PATH = path.join(DATA_DIR, "screen_metadata_store.json");

let memoryCache: Record<string, ScreenExtendedMeta> | null = null;

function loadStore(): Record<string, ScreenExtendedMeta> {
  if (memoryCache) return memoryCache;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, "utf-8");
      memoryCache = JSON.parse(raw);
      return memoryCache || {};
    }
  } catch (err) {
    console.warn("[ScreenMetadataStore] Error loading store file, initializing empty:", err);
  }
  memoryCache = {};
  return memoryCache;
}

function persistStore(data: Record<string, ScreenExtendedMeta>): void {
  memoryCache = data;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    console.error("[ScreenMetadataStore] Error persisting store file:", err);
  }
}

export const ScreenMetadataStore = {
  get(screenId: string): ScreenExtendedMeta | undefined {
    const store = loadStore();
    return store[screenId];
  },

  getAll(): Record<string, ScreenExtendedMeta> {
    return loadStore();
  },

  getByTheatre(theatreId: string): ScreenExtendedMeta[] {
    const store = loadStore();
    const norm = (id: string) => String(id).toLowerCase().replace(/^th_/, "");
    const target = norm(theatreId);
    return Object.values(store).filter(s => norm(s.theatreId) === target);
  },

  set(screenId: string, partial: Partial<ScreenExtendedMeta>): ScreenExtendedMeta {
    const store = loadStore();
    const existing = store[screenId] || {
      id: screenId,
      theatreId: partial.theatreId || "",
      name: partial.name || "Screen",
      createdAt: new Date().toISOString()
    };

    const updated: ScreenExtendedMeta = {
      ...existing,
      ...partial,
      id: screenId,
      updatedAt: new Date().toISOString()
    };

    store[screenId] = updated;
    persistStore(store);
    return updated;
  },

  delete(screenId: string): void {
    const store = loadStore();
    if (store[screenId]) {
      delete store[screenId];
      persistStore(store);
    }
  },

  merge(screen: any): any {
    if (!screen || !screen.id) return screen;
    const meta = ScreenMetadataStore.get(screen.id);
    if (!meta) return screen;

    return {
      ...screen,
      screenNumber: meta.screenNumber ?? screen.screenNumber,
      screenType: meta.screenType || screen.screenType || "Dolby Atmos",
      soundSystem: meta.soundSystem || screen.soundSystem || "Dolby Atmos 7.1",
      projection: meta.projection || screen.projection || "4K Laser RGB",
      capacity: meta.capacity || screen.capacity || 100,
      facilities: meta.facilities || screen.facilities || ["Dolby Atmos", "4K Projection"],
      seatingConfig: meta.seatingConfig || screen.seatingConfig || null,
      status: meta.status || screen.status || "ACTIVE",
      managerId: meta.managerId !== undefined ? meta.managerId : screen.managerId
    };
  }
};
