import app from "./app.js";
import databaseConnection from "./config/database.js";
import { config } from "./config/env.js";
import { startTokenRefreshJob } from "./services/tokenRefresh.service.js";
import { startQueueWorker } from "./services/queue.service.js"; // ✅ 1. Ye import add karo

async function startServer() {
  try {
    await databaseConnection();

    app.listen(config.port, () => {
      console.log(`Server running on port ${config.port}`);
    });

    // ✅ 2. Dono background jobs ko yahan start karo
    startTokenRefreshJob();
    startQueueWorker(); // ✅ Ye line add karo
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1); 
  }
}

startServer();