import app from "./app";
import env from "./config/env";
import { initDB } from "./db";

// Locally (and on Render/Railway) start a normal HTTP server.
// On Vercel the exported app is used as the serverless request handler.
if (!process.env.VERCEL) {
  initDB()
    .then(() => {
      app.listen(env.port, () => {
        console.log(`EventHive API running on port ${env.port}`);
      });
    })
    .catch((error) => {
      console.error("Failed to initialise the database:", error);
      process.exit(1);
    });
}

export default app;
