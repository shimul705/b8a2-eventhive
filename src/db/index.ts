import { pool } from "../config/db";
import { schemaSQL } from "./schema";

let ready: Promise<void> | null = null;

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
