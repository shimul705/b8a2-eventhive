import { Pool } from "pg";
import env from "./env";

// Connection pool: connections are reused across requests instead of
// opening/closing a new client for every query.
export const pool = new Pool({
  connectionString: env.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on("error", (err) => {
  console.error("Unexpected PostgreSQL pool error:", err.message);
});
