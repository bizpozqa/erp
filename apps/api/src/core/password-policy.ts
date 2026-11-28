import { badRequest } from './errors';

export interface PasswordPolicy {
  passwordMinLength: number;
  passwordRequireMixed: boolean;
}

export function assertPasswordPolicy(password: string, policy: PasswordPolicy, field = 'password') {
  const fail = (msg: string) => badRequest(msg, { fields: { [field]: msg } });
  if (password.length < policy.passwordMinLength) throw fail(`Use at least ${policy.passwordMinLength} characters.`);
  if (policy.passwordRequireMixed && !(/[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password))) {
    throw fail('Use upper and lower case letters and at least one number.');
  }
}
