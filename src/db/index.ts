import { pool } from "../config/db";
import { schemaSQL } from "./schema";

let ready: Promise<void> | null = null;

// Creates the tables if they do not exist yet. Memoised so it runs once per
// process (important for serverless cold starts); retried if it failed.
export const initDB = (): Promise<void> => {
  if (!ready) {
    ready = pool
      .query(schemaSQL)
      .then(() => undefined)
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
};
