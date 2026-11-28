/**
 * Mail adapter. No mail provider is configured yet, so messages are written to the server log
 * (and kept in memory outside production so tests can read them). Swap `send` for SMTP or an
 * email API later without touching callers.
 */
import { isProd } from './config';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export const outbox: Mail[] = [];

export async function sendMail(mail: Mail) {
  if (!isProd) outbox.push(mail);
  console.info(`[mail] to=${mail.to} subject="${mail.subject}"\n${isProd ? '(body hidden)' : mail.text}`);
}
