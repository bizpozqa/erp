/**
 * The public PrintMyBill website (Home, Features, Pricing, Contact, Sign up) is shown only on
 * printmybill.com. Every other host (e.g. erp.bizpoz.co) keeps the plain ERP: "/" goes to sign in.
 * The API has its own switch (PUBLIC_SITE=true) for the sign up and contact endpoints.
 */
const host = typeof window !== 'undefined' ? window.location.hostname : '';
export const PUBLIC_SITE = /(^|\.)printmybill\.com$/i.test(host) || import.meta.env.VITE_PUBLIC_SITE === 'true';
