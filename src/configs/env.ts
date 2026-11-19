import "dotenv/config";

export const PORT = process.env.PORT;
export const NODE_ENV = process.env.NODE_ENV;
export const DATABASE_URL = process.env.DATABASE_URL;
export const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN;

// secret configs
export const ACCESS_TOKEN_SECRET = process.env.ACCESS_TOKEN_SECRET as string;
export const REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET as string;

// cloudinary configs
export const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME;
export const CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY;
export const CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET;
export const CLOUDINARY_URL = process.env.CLOUDINARY_URL;

// redis configs
export const REDIS_URL = process.env.REDIS_URL;

// nodemailer configs
export const SENDER_MAIL = process.env.SENDER_MAIL;
export const SENDER_MAIL_PASSKEY = process.env.SENDER_MAIL_PASSKEY;
