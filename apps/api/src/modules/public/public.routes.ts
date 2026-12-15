/**
 * Public website API (no sign in): plans for the Pricing page, the Contact us form, and
 * self-service sign up with email verification.
 *
 * Sign up flow:
 *  1. POST /signup        business name, name, email -> emails a one-time link (valid 24 hours).
 *  2. GET  /signup/verify ?token -> confirms the link is valid and shows who is signing up.
 *  3. POST /signup/complete token + password -> creates the company (trial on the first plan),
 *     the owner account, and signs the owner in.
 */
import { contactSchema, signupCompleteSchema, signupSchema } from '@biz/shared';
import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { config } from '../../core/config';
import { randomToken, sha256 } from '../../core/crypto';
import { schema, withSystem, type Tx } from '../../core/db';
import { badRequest } from '../../core/errors';
import { sendMail } from '../../core/mailer';
import { parse } from '../../core/validate';
import { setSessionCookie } from '../../plugins/auth';
import { createSession } from '../auth/session.service';
import { provisionTenant } from '../platform/provisioning';

const { subscriptionPlans, planModules, modules, signupRequests, contactMessages, tenants, users } = schema;

const SIGNUP_HOURS = 24;
const BRAND = 'PrintMyBill';

/** A short company code from the business name, made unique: "Glow Salon" -> GLOWSALON, GLOWSALON2... */
async function uniqueCompanyCode(tx: Tx, name: string) {
  const base = (name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'COMPANY').padEnd(3, 'X');
  for (let i = 1; i < 1000; i++) {
    const candidate = i === 1 ? base : `${base}${i}`;
    const [hit] = await tx.select({ id: tenants.id }).from(tenants).where(sql`lower(${tenants.code}) = ${candidate.toLowerCase()}`);
    if (!hit) return candidate;
  }
  return `${base}${randomToken(3).toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
}

function usernameFromEmail(email: string) {
  const u = email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
  return u.length >= 3 ? u : `${u}owner`;
}

export default async function publicRoutes(app: FastifyInstance) {
  const limit = (max: number) => ({ config: { rateLimit: { max: config.NODE_ENV === 'test' ? 1000 : max, timeWindow: '1 minute' } } });

  // ---------------------------------------------------------------- plans (Pricing page)
  app.get('/plans', async () => {
    return withSystem(async (tx) => {
      const plans = await tx.select().from(subscriptionPlans).where(eq(subscriptionPlans.status, 'active')).orderBy(asc(subscriptionPlans.sortOrder), asc(subscriptionPlans.monthlyPrice));
      const mods = await tx.select({ planId: planModules.planId, name: modules.name }).from(planModules).innerJoin(modules, eq(modules.key, planModules.moduleKey));
      return {
        items: plans.map((p) => ({
          id: p.id, name: p.name, code: p.code, description: p.description, monthlyPrice: p.monthlyPrice, annualPrice: p.annualPrice,
          maxBranches: p.maxBranches, maxUsers: p.maxUsers, trialDays: p.trialDays,
          modules: mods.filter((m) => m.planId === p.id).map((m) => m.name),
        })),
      };
    });
  });

  // ---------------------------------------------------------------- contact form
  app.post('/contact', limit(5), async (req) => {
    const body = parse(contactSchema, req.body);
    await withSystem((tx) => tx.insert(contactMessages).values({ ...body, ip: req.ip }));
    const to = config.CONTACT_TO ?? config.MAIL_FROM ?? config.SMTP_USER;
    if (to) {
      await sendMail({
        to,
        replyTo: body.email,
        subject: `[${BRAND}] Contact form: ${body.name}`,
        text: `Name: ${body.name}\nEmail: ${body.email}\nPhone: ${body.phone ?? '-'}\n\n${body.message}`,
      });
    }
    return { ok: true, message: 'Thanks! We received your message and will get back to you soon.' };
  });

  // ---------------------------------------------------------------- sign up: step 1, send the link
  app.post('/signup', limit(5), async (req) => {
    const body = parse(signupSchema, req.body);
    const token = randomToken(32);
    // Someone who already owns a company gets a reminder instead of a second company. The
    // response is the same either way, so the form never reveals which emails have accounts.
    const existing = await withSystem(async (tx) => {
      const [u] = await tx
        .select({ code: tenants.code })
        .from(users)
        .innerJoin(tenants, eq(tenants.id, users.tenantId))
        .where(and(eq(users.email, body.email), eq(users.isOwner, true), isNull(users.deletedAt), isNull(tenants.deletedAt)))
        .limit(1);
      if (u) return u.code;
      await tx.insert(signupRequests).values({
        email: body.email, businessName: body.businessName, fullName: body.fullName, phone: body.phone ?? null,
        tokenHash: sha256(token), expiresAt: new Date(Date.now() + SIGNUP_HOURS * 3600_000), ip: req.ip,
      });
      return null;
    });
    if (existing) {
      await sendMail({
        to: body.email,
        subject: `Your ${BRAND} account`,
        text: `Someone (hopefully you) tried to sign up with this email, but you already have an account.\n\nCompany code: ${existing}\nSign in: ${config.APP_URL}/login\nForgot your password? ${config.APP_URL}/forgot-password\n\nIf this wasn't you, you can ignore this email.`,
      });
    } else {
      await sendMail({
        to: body.email,
        subject: `Verify your email for ${BRAND}`,
        text: `Hi ${body.fullName},\n\nThanks for signing up for ${BRAND}. Open this link within ${SIGNUP_HOURS} hours to verify your email and set your password:\n${config.APP_URL}/verify-email?token=${token}\n\nIf you didn't sign up, you can ignore this email.`,
      });
    }
    return { ok: true, message: `We sent a verification link to ${body.email}. Open it to set your password.` };
  });

  // ---------------------------------------------------------------- sign up: step 2, check the link
  const findValid = (tx: Tx, token: string) =>
    tx.select().from(signupRequests).where(and(eq(signupRequests.tokenHash, sha256(token)), isNull(signupRequests.usedAt), gt(signupRequests.expiresAt, new Date())));
  const invalid = () => badRequest('This verification link is invalid or has expired. Please sign up again.');

  app.get('/signup/verify', async (req) => {
    const token = String((req.query as { token?: string }).token ?? '');
    if (token.length < 20 || token.length > 200) throw invalid();
    const [r] = await withSystem((tx) => findValid(tx, token));
    if (!r) throw invalid();
    return { email: r.email, fullName: r.fullName, businessName: r.businessName };
  });

  // ---------------------------------------------------------------- sign up: step 3, set password
  app.post('/signup/complete', limit(10), async (req, reply) => {
    const body = parse(signupCompleteSchema, req.body);
    const result = await withSystem(async (tx) => {
      const [r] = await findValid(tx, body.token);
      if (!r) throw invalid();
      // Mark used first: a link works exactly once.
      await tx.update(signupRequests).set({ usedAt: new Date() }).where(eq(signupRequests.id, r.id));

      const [plan] = await tx.select().from(subscriptionPlans).where(eq(subscriptionPlans.status, 'active')).orderBy(asc(subscriptionPlans.sortOrder), asc(subscriptionPlans.monthlyPrice)).limit(1);
      if (!plan) throw badRequest('Sign up is not available right now. Please contact us.');

      const code = await uniqueCompanyCode(tx, r.businessName);
      const p = await provisionTenant(tx, {
        name: r.businessName, code, contactPerson: r.fullName, phone: r.phone, email: r.email,
        country: 'Qatar', currency: 'QAR', timezone: 'Asia/Qatar', notes: 'Signed up on the website',
        planId: plan.id, subscriptionStatus: 'trial', billingCycle: 'monthly',
        owner: { fullName: r.fullName, username: usernameFromEmail(r.email), email: r.email, password: body.password },
      });
      await tx.update(signupRequests).set({ tenantId: p.tenant.id }).where(eq(signupRequests.id, r.id));
      await tx.insert(schema.auditLogs).values({
        tenantId: p.tenant.id, actorType: 'user', actorId: p.owner.id, actorName: p.owner.fullName, action: 'tenant.signup',
        entityType: 'tenant', entityId: p.tenant.id, summary: `Signed up on the website (${plan.name} trial)`, ip: req.ip,
      });
      const { token } = await createSession(tx, {
        actorType: 'user', userId: p.owner.id, tenantId: p.tenant.id, activeBranchId: p.mainBranch.id,
        idleMinutes: 480, ip: req.ip, userAgent: req.headers['user-agent']?.slice(0, 300),
      });
      return { token, code: p.tenant.code, email: r.email, fullName: r.fullName, username: p.owner.username, trialDays: plan.trialDays };
    });
    setSessionCookie(reply, result.token);
    await sendMail({
      to: result.email,
      subject: `Welcome to ${BRAND}`,
      text: `Hi ${result.fullName},\n\nYour account is ready. Keep these details to sign in:\n\nCompany code: ${result.code}\nEmail: ${result.email}\nSign in: ${config.APP_URL}/login\n\nYour free trial lasts ${result.trialDays} days.`,
    });
    return { ok: true, companyCode: result.code };
  });
}
