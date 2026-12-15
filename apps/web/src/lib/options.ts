export const CURRENCIES = ['QAR', 'USD', 'EUR', 'GBP', 'INR', 'AED', 'SAR', 'KWD', 'BHD', 'OMR', 'LKR', 'PKR', 'BDT', 'NPR', 'SGD', 'MYR', 'AUD', 'CAD', 'ZAR', 'KES', 'NGN', 'JPY', 'CNY'];

function zones(): string[] {
  try {
    const list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone');
    if (list?.length) return ['UTC', ...list.filter((z) => z !== 'UTC')];
  } catch {
    /* fall through */
  }
  return ['UTC', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Qatar', 'Asia/Dubai', 'Asia/Colombo', 'Asia/Singapore', 'Australia/Sydney'];
}
export const TIMEZONES = zones();
