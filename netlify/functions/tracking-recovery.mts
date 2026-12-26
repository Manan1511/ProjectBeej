import type { NetlifyFunction } from "@netlify/functions";
import { consumeDurableRateLimit } from "../../src/lib/tracking-store.js";
import { runTrackingRecovery } from "../../src/lib/tracking-dispatch.js";

const trackingRecovery: NetlifyFunction = {
  config: { schedule: "*/15 * * * *" },
  async fetch() {
    try {
      // This URL is reachable publicly, so let the job run at most once per window however it is triggered.
      if (!await consumeDurableRateLimit("job:tracking-recovery", { limit: 1, windowSeconds: 600 })) return Response.json({ skipped: true }, { status: 429 });
      await runTrackingRecovery();
      return Response.json({ ok: true });
    } catch {
      return Response.json({ error: "Tracking recovery is temporarily unavailable." }, { status: 503 });
    }
  },
};

export default trackingRecovery;
