// Copies schema.sql into src/db/schema.ts so the server can bootstrap the DB
// without depending on file paths at runtime (works on serverless too).
import { readFileSync, writeFileSync } from "node:fs";

const sql = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const out =
  "// Keep in sync with /schema.sql (run `npm run schema:sync` after editing it).\n" +
  "export const schemaSQL = `\n" +
  sql.replace(/`/g, "\\`") +
  "`;\n";
writeFileSync(new URL("../src/db/schema.ts", import.meta.url), out);
console.log("src/db/schema.ts updated from schema.sql");
