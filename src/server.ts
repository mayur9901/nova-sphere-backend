import { createServer } from "node:http";
import { app } from "./app.js";
import { prismaPg } from "./db/pg.db.js";
import { FRONTEND_ORIGIN, PORT } from "./configs/env.js";
import { connectRedis, redis } from "./configs/redis.js";
import { initializeSocket } from "./socket.js";

const httpServer = createServer(app);

const socketServer = initializeSocket(httpServer, FRONTEND_ORIGIN);

let isShuttingDown = false;
let cleanupPromise: Promise<void> | undefined;

const cleanup = (): Promise<void> => {
  if (!cleanupPromise) {
    cleanupPromise = (async () => {
      const results = await Promise.allSettled([
        prismaPg.$disconnect(),
        ...(redis.isOpen ? [redis.quit()] : []),
      ]);

      for (const result of results) {
        if (result.status === "rejected") {
          console.error("Cleanup error:", result.reason);
        }
      }
    })();
  }

  return cleanupPromise;
};

const shutdown = async (signal: "SIGINT" | "SIGTERM") => {
  if (isShuttingDown) return;

  isShuttingDown = true;
  console.log(`${signal} received. Shutting down gracefully...`);

  // Stop accepting new HTTP connections and close Socket.IO.
  socketServer.close(async () => {
    await cleanup();
    console.log("Server shutdown completed.");
    process.exit(0);
  });

  // Fallback if shutdown gets stuck.
  setTimeout(() => {
    console.error("Graceful shutdown timed out.");
    process.exit(1);
  }, 10_000).unref();
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

const startServer = async () => {
  try {
    // Connect PostgreSQL.
    await prismaPg.$connect();
    console.log("Prisma PostgreSQL connected.");

    // Connect Redis.
    await connectRedis();
    console.log("Redis connected.");

    // Start HTTP server.
    const port = Number(PORT) || 8000;

    httpServer.listen(port, "0.0.0.0", () => {
      console.log(`Server running on port ${port}.`);
    });
  } catch (error) {
    console.error("Server startup failed:", error);

    await cleanup();
    process.exit(1);
  }
};

void startServer();
