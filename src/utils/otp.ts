import { randomInt, timingSafeEqual } from "node:crypto";
import { sendEmail } from "../services/email/send-email.js";

export const generateOTP = () => {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
};

export const verifyOTP = (otp: string, storedOTP: string) => {
  const provided = Buffer.from(otp);
  const stored = Buffer.from(storedOTP);

  return provided.length === stored.length && timingSafeEqual(provided, stored);
};

export const sendOtpEmail = async (email: string, otp: string) => {
  await sendEmail({
    to: email,
    subject: "NovaSphere OTP Verification",
    text: `Your NovaSphere verification code is ${otp}. It expires in 5 minutes. If you did not request this code, you can ignore this email.`,
    html: `
      <p>Your NovaSphere verification code is:</p>
      <p style="font-size:24px;font-weight:bold;letter-spacing:4px">${otp}</p>
      <p>This code expires in 5 minutes. If you did not request it, you can ignore this email.</p>
    `,
  });
};
