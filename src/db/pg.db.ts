import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { DATABASE_URL } from "../configs/env.js";

const dbUrl = DATABASE_URL;

if (!dbUrl) {
  throw new Error("Database not connected.");
}

const adapter = new PrismaPg({ connectionString: dbUrl });

export const prismaPg = new PrismaClient({ adapter });
