import Redis from "ioredis";

const url = process.env.REDIS_URL ?? "redis://redis:6379/0";
export const redis = new Redis(url, { lazyConnect: false, maxRetriesPerRequest: 2 });
export const JOB_QUEUE = process.env.WORKER_QUEUE ?? "daftar:jobs";
