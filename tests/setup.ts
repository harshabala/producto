import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Isolate the encrypted store and never touch real provider APIs: tests must stub fetch explicitly.
process.env.TOKEN_STORE_PATH = join(mkdtempSync(join(tmpdir(), "producto-test-")), "store.enc");
process.env.TOKEN_STORE_SECRET = "test-secret-test-secret-test-secret-123";
process.env.LOG_LEVEL = "error";
process.env.GOOGLE_CLIENT_ID = "test-google-id";
process.env.GOOGLE_CLIENT_SECRET = "test-google-secret";
process.env.OUTLOOK_CLIENT_ID = "test-outlook-id";
process.env.OUTLOOK_CLIENT_SECRET = "test-outlook-secret";
process.env.APP_BASE_URL = "http://localhost:3000";
