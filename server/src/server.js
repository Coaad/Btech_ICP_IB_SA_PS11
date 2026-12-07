
import "dotenv/config";
import app from "./app.js";
import { env } from "./config/env.js";
import { connectDB } from "./config/db.js";
import { resetStaleJobs, startQueueWorker } from "./services/queue.service.js";

const startServer = async () => {
  await connectDB(env.MONGO_URI);
  await resetStaleJobs();
  startQueueWorker();
  app.listen(env.PORT, () => {
    console.log(`Munim AI server: http://localhost:${env.PORT}`);
  });
};

startServer().catch((error) => {
  console.error("Server startup failed:", error.message);
  process.exit(1);
});
