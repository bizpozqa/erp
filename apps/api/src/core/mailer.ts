/**
 * Mail adapter. With SMTP_HOST set, mail goes out over SMTP. Otherwise messages are only written
 * to the server log. Outside production every message is also kept in memory so tests can read it.
 */
import nodemailer, { type Transporter } from 'nodemailer';
import { config, isProd, isTest } from './config';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}

export const outbox: Mail[] = [];

let transport: Transporter | null = null;
function getTransport() {
  if (!config.SMTP_HOST || isTest) return null;
  transport ??= nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE ? config.SMTP_SECURE === 'true' : config.SMTP_PORT === 465,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined,
  });
  return transport;
}

export const mailConfigured = () => !!config.SMTP_HOST;

export async function sendMail(mail: Mail) {
  if (!isProd) outbox.push(mail);
  const t = getTransport();
  if (t) {
    try {
      await t.sendMail({ from: config.MAIL_FROM ?? config.SMTP_USER, to: mail.to, subject: mail.subject, text: mail.text, replyTo: mail.replyTo });
      console.info(`[mail] sent to=${mail.to} subject="${mail.subject}"`);
      return true;
    } catch (err) {
      console.error(`[mail] FAILED to=${mail.to} subject="${mail.subject}": ${(err as Error).message}`);
      return false;
    }
  }
  console.info(`[mail] (no SMTP configured) to=${mail.to} subject="${mail.subject}"\n${isProd ? '(body hidden)' : mail.text}`);
  return false;
}
