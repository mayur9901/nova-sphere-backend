// Dependencies
import express, { Request, Response } from "express";
import cookieParser from "cookie-parser";
import cors from "cors";

// Custom modules
import { prismaPg } from "./db/pg.db.js";
import authRoutes from "./routes/auth.routes.js";
import userRoutes from "./routes/user.routes.js";
import chatRoutes from "./routes/chat.routes.js";

import { FRONTEND_ORIGIN } from "./configs/env.js";

const app = express();

app.use(express.json());
app.use(cookieParser());
app.use(
  cors({
    origin: FRONTEND_ORIGIN,
    credentials: true,
  }),
);

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/user", userRoutes);
app.use("/api/user", chatRoutes);

// Home route
app.get("/", (req: Request, res: Response) => {
  res.status(200).json({
    message: "Express.js with TypeScript is running!",
  });
});

// db health check route
app.get("/pg-db-health-check", async (req: Request, res: Response) => {
  try {
    await prismaPg.$queryRaw`SELECT 1`;

    res.status(200).json({
      message: "Database is healthy!",
    });
  } catch (error) {
    res.status(500).json({
      message: "Database is not healthy!",
    });
  }
});

export { app };
