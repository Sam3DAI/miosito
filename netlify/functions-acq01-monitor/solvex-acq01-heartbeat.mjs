import { createHeartbeat } from "../acq01-monitor/runtime-core.mjs";

export const config = {
  path: ["/_solvex/monitor-heartbeat", "/_solvex/monitor-heartbeat/status"],
  method: ["GET", "HEAD"],
  rateLimit: { windowLimit: 6, windowSize: 60, aggregateBy: ["ip", "domain"] }
};

export default createHeartbeat();
