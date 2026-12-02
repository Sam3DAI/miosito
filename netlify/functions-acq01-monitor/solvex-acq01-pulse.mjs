import { createPulse } from "../acq01-monitor/runtime-core.mjs";

export const config = { schedule: "2,17,32,47 * * * *" };
const pulse = createPulse();

export default async (request, context) => {
  let result;
  try {
    result = await pulse(request, context);
  } catch {
    throw new Error("ACQ01_PULSE_FAILED");
  }
  if (result.status === "NOT_ENABLED") return;
  // Emit only this fixed engine status; payloads, secrets and rows never enter logs.
  console.info(JSON.stringify({ event: "SOLVEX_ACQ01_MONITOR", at: new Date().toISOString(), ...result }));
  if (result.complete !== true) throw new Error("ACQ01_CYCLE_INCOMPLETE");
};
