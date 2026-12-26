import type { NetlifyFunction } from "@netlify/functions";
import { consumeDurableRateLimit } from "../../src/lib/tracking-store.js";
import { runDailyTrackingReconciliation } from "../../src/lib/tracking-reconciliation.js";

const dailyReconciliation: NetlifyFunction = {
  config: { schedule: "35 0 * * *" },
  async fetch() {
    try {
      // This URL is reachable publicly, so let the job run at most once per window however it is triggered.
      if (!await consumeDurableRateLimit("job:tracking-daily-reconciliation", { limit: 1, windowSeconds: 72000 })) return Response.json({ skipped: true }, { status: 429 });
      const result = await runDailyTrackingReconciliation();
      return Response.json({ ok: true, ...result });
    } catch {
      return Response.json({ error: "Shopify reconciliation is temporarily unavailable." }, { status: 503 });
    }
  },
};

export default dailyReconciliation;
