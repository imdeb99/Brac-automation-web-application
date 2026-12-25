import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

// Every test file gets its own throwaway database instead of the real ./data/app.db.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "kisti-unit-"));
