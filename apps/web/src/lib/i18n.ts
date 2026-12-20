/**
 * Interface language (English, Arabic, Turkish). The choice is kept in this browser and applied
 * to <html lang dir>, so Arabic switches the whole layout to right-to-left.
 *
 * Text is translated by its English wording: t('Sign out'). Anything not in a dictionary yet
 * falls back to English, so screens can be translated step by step.
 */
import { useSyncExternalStore } from 'react';

export type Lang = 'en' | 'ar' | 'tr';

export const LANGUAGES: { code: Lang; short: string; name: string; english: string; dir: 'ltr' | 'rtl' }[] = [
  { code: 'en', short: 'EN', name: 'English', english: 'English', dir: 'ltr' },
  { code: 'ar', short: 'AR', name: 'العربية', english: 'Arabic', dir: 'rtl' },
  { code: 'tr', short: 'TR', name: 'Türkçe', english: 'Turkish', dir: 'ltr' },
];

const KEY = 'lang';
const listeners = new Set<() => void>();

function read(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'en' || v === 'ar' || v === 'tr') return v;
  } catch { /* storage blocked */ }
  return 'en';
}

let current: Lang = read();

function apply(lang: Lang) {
  const el = document.documentElement;
  el.lang = lang;
  el.dir = LANGUAGES.find((l) => l.code === lang)!.dir;
}
apply(current);

export function setLang(lang: Lang) {
  current = lang;
  try { localStorage.setItem(KEY, lang); } catch { /* storage blocked */ }
  apply(lang);
  listeners.forEach((l) => l());
}

export function useLang(): Lang {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => current);
}

const AR: Record<string, string> = {
  // Header and profile menu
  'Open menu': 'فتح القائمة',
  'Close menu': 'إغلاق القائمة',
  'POS Billing': 'نقطة البيع',
  'Company Owner': 'مالك الشركة',
  'My profile': 'ملفي الشخصي',
  'Change password': 'تغيير كلمة المرور',
  'Help & support': 'المساعدة والدعم',
  'Sign out': 'تسجيل الخروج',
  Language: 'اللغة',
  Close: 'إغلاق',
  Home: 'الرئيسية',
  Details: 'التفاصيل',
  Notifications: 'الإشعارات',
  'Mark all read': 'تعليم الكل كمقروء',
  "You're all caught up.": 'لا توجد إشعارات جديدة.',
  'Select branch': 'اختر الفرع',
  'No branch assigned': 'لا يوجد فرع',
  'All company branches': 'كل فروع الشركة',
  'Your branches': 'فروعك',
  'Platform admin': 'إدارة المنصة',
  // Menu
  Dashboard: 'لوحة التحكم',
  Business: 'الأعمال',
  'Company Profile': 'ملف الشركة',
  Branches: 'الفروع',
  'Users & Access': 'المستخدمون والصلاحيات',
  Users: 'المستخدمون',
  'Roles & Permissions': 'الأدوار والصلاحيات',
  Masters: 'البيانات الأساسية',
  Categories: 'الفئات',
  Services: 'الخدمات',
  Products: 'المنتجات',
  Packages: 'الباقات',
  'Payment Types': 'طرق الدفع',
  Modules: 'التطبيقات',
  Apps: 'التطبيقات',
  Applications: 'التطبيقات',
  'Module Configuration': 'إعدادات التطبيقات',
  Settings: 'الإعدادات',
  'General Settings': 'الإعدادات العامة',
  Localization: 'اللغة والمنطقة',
  'Security Settings': 'إعدادات الأمان',
  Subscription: 'الاشتراك',
  'Current Plan': 'الباقة الحالية',
  'Subscription Details': 'تفاصيل الاشتراك',
  Activity: 'النشاط',
  'Audit Logs': 'سجل التدقيق',
  'Login History': 'سجل الدخول',
  Reports: 'التقارير',
  'Sales Report': 'تقرير المبيعات',
  'Staff wise Sales Report': 'المبيعات حسب الموظف',
  'Sales Analysis': 'تحليل المبيعات',
  'Staff Commission Report': 'تقرير عمولات الموظفين',
  'Shift Report': 'تقرير الورديات',
  'Daily Report': 'التقرير اليومي',
  'My Sales Report': 'تقرير مبيعاتي',
  'Cash Book': 'دفتر النقدية',
  Inventory: 'المخزون',
  Accounting: 'المحاسبة',
  Sales: 'المبيعات',
  Purchase: 'المشتريات',
  HR: 'الموارد البشرية',
  Payroll: 'الرواتب',
  CRM: 'إدارة العملاء',
  Restaurant: 'المطعم',
  Laundry: 'المغسلة',
  Retail: 'التجزئة',
  // Platform admin menu
  'Platform Dashboard': 'لوحة المنصة',
  Companies: 'الشركات',
  'Companies / Tenants': 'الشركات',
  'Create New Company': 'إنشاء شركة جديدة',
  'Company Status': 'حالة الشركات',
  Subscriptions: 'الاشتراكات',
  'Subscription Management': 'إدارة الاشتراكات',
  'Plans & Packages': 'الباقات والخطط',
  'Global User Management': 'إدارة المستخدمين',
  System: 'النظام',
  'Platform Settings': 'إعدادات المنصة',
  'System Logs': 'سجلات النظام',
  'System Notifications': 'إشعارات النظام',
  'Support / Assistance': 'الدعم والمساعدة',
};

const TR: Record<string, string> = {
  'Open menu': 'Menüyü aç',
  'Close menu': 'Menüyü kapat',
  'POS Billing': 'POS Satış',
  'Company Owner': 'Şirket Sahibi',
  'My profile': 'Profilim',
  'Change password': 'Şifre değiştir',
  'Help & support': 'Yardım ve destek',
  'Sign out': 'Çıkış yap',
  Language: 'Dil',
  Close: 'Kapat',
  Home: 'Ana sayfa',
  Details: 'Ayrıntılar',
  Notifications: 'Bildirimler',
  'Mark all read': 'Tümünü okundu say',
  "You're all caught up.": 'Yeni bildirim yok.',
  'Select branch': 'Şube seçin',
  'No branch assigned': 'Atanmış şube yok',
  'All company branches': 'Tüm şirket şubeleri',
  'Your branches': 'Şubeleriniz',
  'Platform admin': 'Platform yönetimi',
  Dashboard: 'Gösterge Paneli',
  Business: 'İşletme',
  'Company Profile': 'Şirket Profili',
  Branches: 'Şubeler',
  'Users & Access': 'Kullanıcılar ve Erişim',
  Users: 'Kullanıcılar',
  'Roles & Permissions': 'Roller ve İzinler',
  Masters: 'Ana Veriler',
  Categories: 'Kategoriler',
  Services: 'Hizmetler',
  Products: 'Ürünler',
  Packages: 'Paketler',
  'Payment Types': 'Ödeme Türleri',
  Modules: 'Uygulamalar',
  Apps: 'Uygulamalar',
  Applications: 'Uygulamalar',
  'Module Configuration': 'Uygulama Ayarları',
  Settings: 'Ayarlar',
  'General Settings': 'Genel Ayarlar',
  Localization: 'Dil ve Bölge',
  'Security Settings': 'Güvenlik Ayarları',
  Subscription: 'Abonelik',
  'Current Plan': 'Mevcut Plan',
  'Subscription Details': 'Abonelik Ayrıntıları',
  Activity: 'Etkinlik',
  'Audit Logs': 'Denetim Kayıtları',
  'Login History': 'Giriş Geçmişi',
  Reports: 'Raporlar',
  'Sales Report': 'Satış Raporu',
  'Staff wise Sales Report': 'Personele Göre Satış',
  'Sales Analysis': 'Satış Analizi',
  'Staff Commission Report': 'Personel Prim Raporu',
  'Shift Report': 'Vardiya Raporu',
  'Daily Report': 'Günlük Rapor',
  'My Sales Report': 'Satışlarım',
  'Cash Book': 'Kasa Defteri',
  Inventory: 'Stok',
  Accounting: 'Muhasebe',
  Sales: 'Satış',
  Purchase: 'Satın Alma',
  HR: 'İnsan Kaynakları',
  Payroll: 'Bordro',
  CRM: 'Müşteri İlişkileri',
  Restaurant: 'Restoran',
  Laundry: 'Çamaşırhane',
  Retail: 'Perakende',
  'Platform Dashboard': 'Platform Paneli',
  Companies: 'Şirketler',
  'Companies / Tenants': 'Şirketler',
  'Create New Company': 'Yeni Şirket Oluştur',
  'Company Status': 'Şirket Durumu',
  Subscriptions: 'Abonelikler',
  'Subscription Management': 'Abonelik Yönetimi',
  'Plans & Packages': 'Planlar ve Paketler',
  'Global User Management': 'Kullanıcı Yönetimi',
  System: 'Sistem',
  'Platform Settings': 'Platform Ayarları',
  'System Logs': 'Sistem Kayıtları',
  'System Notifications': 'Sistem Bildirimleri',
  'Support / Assistance': 'Destek',
};

const DICTS: Record<Lang, Record<string, string>> = { en: {}, ar: AR, tr: TR };

/** Returns t(), which translates English text into the chosen language (English when missing). */
export function useT() {
  const lang = useLang();
  return (text: string) => DICTS[lang][text] ?? text;
}
