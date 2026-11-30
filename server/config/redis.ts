import Redis from "ioredis";
import { logger } from "../shared/logger";

export interface RedisClientInterface {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode?: string, duration?: number): Promise<string | null>;
  setnx(key: string, value: string, durationSeconds?: number): Promise<boolean>;
  acquireLock(key: string, lockToken: string, ttlSeconds?: number): Promise<boolean>;
  releaseLock(key: string, lockToken: string): Promise<boolean>;
  del(key: string): Promise<number>;
  exists(key: string): Promise<number>;
  flushall(): Promise<string>;
  keys(pattern: string): Promise<string[]>;
  isHealthy(): Promise<boolean>;
}

const LUA_RELEASE_LOCK = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

class RealRedisClient implements RedisClientInterface {
  private client: Redis;

  constructor(client: Redis) {
    this.client = client;
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, mode?: string, duration?: number): Promise<string | null> {
    if (mode === "EX" && duration) {
      return this.client.set(key, value, "EX", duration);
    }
    return this.client.set(key, value);
  }

  async setnx(key: string, value: string, durationSeconds = 300): Promise<boolean> {
    const res = await this.client.set(key, value, "EX", durationSeconds, "NX");
    return res === "OK";
  }

  async acquireLock(key: string, lockToken: string, ttlSeconds = 30): Promise<boolean> {
    const res = await this.client.set(key, lockToken, "EX", ttlSeconds, "NX");
    return res === "OK";
  }

  async releaseLock(key: string, lockToken: string): Promise<boolean> {
    try {
      const res = await this.client.eval(LUA_RELEASE_LOCK, 1, key, lockToken);
      return res === 1;
    } catch (err: any) {
      logger.warn(`[Redis] Lua script lock release error for ${key}: ${err.message}`);
      // Fallback: safe check and delete
      const current = await this.client.get(key);
      if (current === lockToken) {
        await this.client.del(key);
        return true;
      }
      return false;
    }
  }

  async del(key: string): Promise<number> {
    return this.client.del(key);
  }

  async exists(key: string): Promise<number> {
    return this.client.exists(key);
  }

  async flushall(): Promise<string> {
    return this.client.flushall();
  }

  async keys(pattern: string): Promise<string[]> {
    return this.client.keys(pattern);
  }

  async isHealthy(): Promise<boolean> {
    try {
      const pong = await this.client.ping();
      return pong === "PONG";
    } catch {
      return false;
    }
  }
}

// In-Memory Fail-Safe Implementation for local dev or when Redis server is not yet provisioned
class InMemoryRedisFallback implements RedisClientInterface {
  private store = new Map<string, { value: string; expiresAt?: number }>();

  async get(key: string): Promise<string | null> {
    const item = this.store.get(key);
    if (!item) return null;
    if (item.expiresAt && Date.now() > item.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return item.value;
  }

  async set(key: string, value: string, mode?: string, duration?: number): Promise<string | null> {
    const expiresAt = mode === "EX" && duration ? Date.now() + duration * 1000 : undefined;
    this.store.set(key, { value, expiresAt });
    return "OK";
  }

  async setnx(key: string, value: string, durationSeconds = 300): Promise<boolean> {
    const existing = await this.get(key);
    if (existing !== null && existing !== value) {
      return false;
    }
    const expiresAt = Date.now() + durationSeconds * 1000;
    this.store.set(key, { value, expiresAt });
    return true;
  }

  async acquireLock(key: string, lockToken: string, ttlSeconds = 30): Promise<boolean> {
    const existing = await this.get(key);
    if (existing !== null) {
      return false; // Lock already held
    }
    const expiresAt = Date.now() + ttlSeconds * 1000;
    this.store.set(key, { value: lockToken, expiresAt });
    return true;
  }

  async releaseLock(key: string, lockToken: string): Promise<boolean> {
    const existing = await this.get(key);
    if (existing === lockToken) {
      this.store.delete(key);
      return true;
    }
    return false;
  }

  async del(key: string): Promise<number> {
    const deleted = this.store.delete(key);
    return deleted ? 1 : 0;
  }

  async exists(key: string): Promise<number> {
    const val = await this.get(key);
    return val !== null ? 1 : 0;
  }

  async flushall(): Promise<string> {
    this.store.clear();
    return "OK";
  }

  async keys(pattern: string): Promise<string[]> {
    const now = Date.now();
    const result: string[] = [];
    const regex = new RegExp(`^${pattern.replace(/\*/g, ".*")}$`);
    for (const [k, v] of this.store.entries()) {
      if (v.expiresAt && now > v.expiresAt) {
        this.store.delete(k);
        continue;
      }
      if (regex.test(k)) {
        result.push(k);
      }
    }
    return result;
  }

  async isHealthy(): Promise<boolean> {
    return true;
  }
}

function initRedis(): RedisClientInterface {
  const isProduction = process.env.NODE_ENV === "production";
  const redisUrl = process.env.REDIS_URL || process.env.REDIS_TLS_URL;
  const redisHost = process.env.REDIS_HOST;

  if (isProduction && !redisUrl && !redisHost) {
    throw new Error(
      "[Redis FATAL] Production environment strictly requires an external distributed Redis instance (REDIS_URL or REDIS_HOST). Silent in-memory fallback is disabled in production to prevent lock isolation across horizontal replicas."
    );
  }

  if (redisUrl || redisHost) {
    try {
      const ioClient = redisUrl
        ? new Redis(redisUrl, {
            maxRetriesPerRequest: 3,
            enableOfflineQueue: false,
            connectTimeout: 5000,
            retryStrategy: (times) => (times > 5 ? null : Math.min(times * 200, 2000))
          })
        : new Redis({
            host: redisHost,
            port: Number(process.env.REDIS_PORT) || 6379,
            password: process.env.REDIS_PASSWORD || undefined,
            maxRetriesPerRequest: 3,
            enableOfflineQueue: false,
            connectTimeout: 5000,
            retryStrategy: (times) => (times > 5 ? null : Math.min(times * 200, 2000))
          });

      ioClient.on("connect", () => {
        logger.info("[Redis] Connected to external distributed Redis instance");
      });

      ioClient.on("error", (err) => {
        logger.warn(`[Redis] Connection warning: ${err.message}`);
      });

      return new RealRedisClient(ioClient);
    } catch (err: any) {
      if (isProduction) {
        throw new Error(`[Redis FATAL] Failed to connect to production Redis instance: ${err.message}`);
      }
      logger.warn(`[Redis] Failed to initialize external Redis (${err.message}). Using In-Memory fallback.`);
    }
  }

  logger.info("[Redis] Initialized with fail-safe atomic lock capability (InMemory fallback active for local development/testing)");
  return new InMemoryRedisFallback();
}

export const redis: RedisClientInterface = initRedis();
