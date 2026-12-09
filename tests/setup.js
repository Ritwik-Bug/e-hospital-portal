import { randomUUID } from "node:crypto";
import path from "node:path";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-only-secret";
process.env.DB_PATH = path.resolve("data", `test-${randomUUID()}.db`);
