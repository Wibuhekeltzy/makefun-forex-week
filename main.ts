// Quiet Meridian FX sandbox entrypoint (Node 22, offline, no secrets).
// The grader runs this with no network; it only publishes the signed
// bind-by-receipt file that links the entry to its predicted.gg agent.
import { copyFileSync, mkdirSync } from "node:fs";

const receiptUrl = new URL("./PREDICTED.json", import.meta.url);
mkdirSync("/output", { recursive: true });
copyFileSync(receiptUrl, "/output/PREDICTED.json");
// Strategy summary for the sandbox log: 12% gross cap across four
// majors, cash ballast, $300 tranches, 1.2% per-pair stop — tuned for
// MPPM(gamma=10) over five forex trading days.
console.log("quiet-meridian-fx: PREDICTED.json copied to /output (gross cap 12%, tranche $300)");
