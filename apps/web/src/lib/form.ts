/** Tiny form helper: controlled values + server-side field errors. */
import { useState } from 'react';
import { toast } from '../components/ui';
import { ApiError } from './api';

export function useForm<T extends Record<string, any>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const set = <K extends keyof T>(key: K, value: T[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => (e[key as string] ? { ...e, [key as string]: '' } : e));
  };
  /** Props for an <Input>/<Select>/<Textarea> bound to a string field. */
  const bind = (key: keyof T & string) => ({
    value: (values[key] ?? '') as string,
    onChange: (e: { target: { value: string } }) => set(key, e.target.value as T[typeof key]),
    invalid: !!errors[key],
    name: key,
  });

  const submit = (fn: (v: T) => Promise<unknown>, success?: string) => async (e?: { preventDefault: () => void }) => {
    e?.preventDefault();
    setSubmitting(true);
    setErrors({});
    try {
      await fn(values);
      if (success) toast.success(success);
      return true;
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        toast.error(err.message);
      } else toast.error('Something went wrong.');
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  return { values, setValues, set, bind, errors, submitting, submit };
}

/** Run an action with toast feedback. */
export async function act(fn: () => Promise<unknown>, success?: string) {
  try {
    await fn();
    if (success) toast.success(success);
    return true;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Something went wrong.');
    return false;
  }
}
