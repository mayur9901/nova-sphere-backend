import { BrevoClient } from "@getbrevo/brevo";
import { SENDER_MAIL, BREVO_API_KEY } from "../../configs/env.js";

const brevo = new BrevoClient({
  apiKey: BREVO_API_KEY,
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
  if (!SENDER_MAIL || !BREVO_API_KEY) {
    throw new Error("Email sender credentials are not configured.");
  }

  const result = await brevo.transactionalEmails.sendTransacEmail({
    sender: {
      name: "NovaSphere",
      email: SENDER_MAIL,
    },
    to: [{ email: to }],
    subject,
    textContent: text,
    ...(html ? { htmlContent: html } : {}),
  });

  return result;
};
