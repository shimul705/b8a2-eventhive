import type { PoolClient } from "pg";
import { pool } from "../config/db";

// Runs `work` inside a database transaction (BEGIN ... COMMIT / ROLLBACK).
export const withTransaction = async <T>(
  work: (client: PoolClient) => Promise<T>,
): Promise<T> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback failure, surface the original error
    }
    throw error;
  } finally {
    client.release();
  }
};
