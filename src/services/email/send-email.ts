import nodemailer from "nodemailer";
import { SENDER_MAIL_PASSKEY, SENDER_MAIL } from "../../configs/env.js";

const transporter = nodemailer.createTransport({
  service: "gmail",
  secure: true,
  port: 465,
  auth: {
    user: SENDER_MAIL,
    pass: SENDER_MAIL_PASSKEY,
  },
  pool: true,
  maxConnections: 5,
  maxMessages: 100,
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 30_000,
  disableFileAccess: true,
  disableUrlAccess: true,
});

export const sendEmail = async ({
  to,
  subject,
  text,
  html,
}: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}) => {
  if (!SENDER_MAIL || !SENDER_MAIL_PASSKEY) {
    throw new Error("Email sender credentials are not configured.");
  }

  const result = await transporter.sendMail({
    from: {
      name: "NovaSphere",
      address: SENDER_MAIL,
    },
    to,
    subject,
    text,
    html,
  });

  if (result.accepted.length === 0) {
    throw new Error("Email provider did not accept the message.");
  }

  return result;
};
