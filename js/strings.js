// All user-facing strings live here. Only Persian is provided.
// Technical identifiers (usernames, JSON keys, code) stay Latin by design.

export const STR = {
  // ---------- common ----------
  appTitle: 'ردیاب مطالعه',
  loading: 'در حال بارگذاری…',
  save: 'ذخیره',
  cancel: 'انصراف',
  delete: 'حذف',
  saveFailed: 'ذخیره ناموفق بود',
  switchFailed: 'تغییر ناموفق بود',

  // ---------- login ----------
  loginTitle: 'ردیاب مطالعه',
  loginUser: 'کاربر',
  loginPassword: 'رمز عبور',
  loginButton: 'ورود',
  loginError: 'نام کاربری یا رمز عبور نادرست است',
  loginLoadError: 'بارگذاری config.json یا auth.json ناموفق بود. راهنما را ببینید.',
  loginHelperLink: 'ساخت auth.json',
  loginReadmeLink: 'راهنما',
  loginFooterNote: 'سایت عمومی، احراز هویت در مرورگر.',
  loginFailedPrefix: 'ورود ناموفق:',

  // ---------- nav ----------
  navTrack: 'ردیابی',
  navAnalyze: 'تحلیل',
  navTasks: 'کارها',
  navScoreboard: 'امتیازات',
  navLogout: 'خروج',

  // ---------- track ----------
  trackMeHeading: (name) => `من (<bdi>${name}</bdi>)`,
  trackPartnerHeading: (name) => `<bdi>${name}</bdi>`,
  trackNotTracking: 'در حال ردیابی نیست',
  trackSince: (t) => `از ${t}`,
  trackSwitchActivity: 'تغییر فعالیت',
  trackStop: 'توقف',
  trackManageActivities: 'مدیریت فعالیت‌ها',
  trackHonorNote: '(مشترک، ویرایش امانی)',
  trackAddActivity: 'افزودن فعالیت',
  trackNoActivities: 'فعالیتی پیکربندی نشده است. یکی در زیر اضافه کنید.',
  trackNewActivityPrompt: 'نام فعالیت جدید:',
  trackActivityExists: 'این فعالیت از قبل وجود دارد',

  // ---------- analyze ----------
  analyzeEfficiency: 'بازدهی (٪ زمان در «مطالعه»)',
  analyzeTotalTracked: 'کل زمان ردیابی‌شده:',
  analyzeTimeByActivity: 'زمان بر اساس فعالیت',
  analyzeActivity: 'فعالیت',
  analyzeNoData: 'در این بازه داده‌ای وجود ندارد.',
  analyzeRange: {
    day: 'روز',
    week: 'هفته',
    month: 'ماه',
    all: 'همه'
  },

  // ---------- tasks ----------
  tasksMyTasks: (name) => `کارهای من (<bdi>${name}</bdi>)`,
  tasksPartnerTasks: (name) => `کارهای <bdi>${name}</bdi>`,
  tasksReadOnly: '(فقط خواندنی)',
  tasksNoTasks: 'هنوز کاری نیست.',
  tasksAddTitlePlaceholder: 'عنوان کار',
  tasksAddPointsPlaceholder: 'امتیاز',
  tasksAddButton: 'افزودن',
  tasksConfirmDelete: 'این کار حذف شود؟',

  // ---------- scoreboard ----------
  scoreboardTitle: 'جدول امتیازات',
  scoreboardRange: 'بازه',
  scoreboardPointsNote: 'امتیازها هنگام تیک زدن کار اعطا می‌شوند.',
  scoreboardRanges: {
    day: 'امروز',
    week: 'این هفته',
    month: 'این ماه',
    all: 'همه زمان‌ها'
  },

  // ---------- chart ----------
  chartMinutes: 'دقیقه',

  // ---------- auth-helper ----------
  helperTitle: 'ابزار ساخت auth.json',
  helperIntroHtml:
    'این فایل را <strong>به‌صورت محلی</strong> باز کنید ' +
    '(<code>file://</code>). رمزها و توکن‌ها را در صفحه‌های میزبانی‌شده وارد نکنید.',
  helperUser1: 'کاربر ۱',
  helperUser2: 'کاربر ۲',
  helperUsernamePlaceholder: 'نام کاربری (لاتین، مثل alice)',
  helperPasswordPlaceholder: 'رمز عبور (کلید رمزگشایی)',
  helperTokenPlaceholder: 'توکن گیت‌هاب (github_pat_...)',
  helperGenerate: 'تولید auth.json',
  helperOutputHint: 'خروجی زیر را در فایل auth.json در ریشهٔ مخزن Study کپی کنید.',
  helperOutputInitial: '(روی «تولید auth.json» بزنید)',
  helperEncrypting: 'در حال رمزگذاری… (چند ثانیه طول می‌کشد)',
  helperFillAtLeastOne: 'حداقل یک کاربر را پر کنید (نام کاربری + رمز + توکن).',
  helperErrorPrefix: 'خطا: ',

  // ---------- confirmations ----------
  confirmDeleteActivity: (name) => `آیا فعالیت «${name}» حذف شود؟`,

  // ---------- alert wrapper messages ----------
  alertSwitchFailed: (msg) => `تغییر ناموفق بود: ${msg}`,
  alertSaveFailed: (msg) => `ذخیره ناموفق بود: ${msg}`
};

// ---------- number / date formatting helpers ----------

const LATIN_TO_PERSIAN = {
  '0': '۰', '1': '۱', '2': '۲', '3': '۳', '4': '۴',
  '5': '۵', '6': '۶', '7': '۷', '8': '۸', '9': '۹'
};

/** Convert every Latin digit in the input to its Persian counterpart. */
export function toFa(value) {
  return String(value).replace(/[0-9]/g, d => LATIN_TO_PERSIAN[d]);
}

const _timeFmt = new Intl.DateTimeFormat('fa-IR', {
  hour: '2-digit', minute: '2-digit'
});
const _dateFmt = new Intl.DateTimeFormat('fa-IR', {
  year: 'numeric', month: '2-digit', day: '2-digit'
});

/** Format an ISO timestamp as a Persian time-of-day string. */
export function formatTime(iso) {
  return _timeFmt.format(new Date(iso));
}

/** Format an ISO timestamp as a Jalali date string. */
export function formatDate(iso) {
  return _dateFmt.format(new Date(iso));
}

/**
 * Format a duration in milliseconds as a Persian readable string,
 * e.g. ۲ ساعت و ۳۰ دقیقه / ۵ دقیقه / ۴۵ ثانیه.
 */
export function formatDuration(ms) {
  if (ms < 0) ms = 0;
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;

  if (h > 0 && m > 0) return `${toFa(h)} ساعت و ${toFa(m)} دقیقه`;
  if (h > 0) return `${toFa(h)} ساعت`;
  if (m > 0 && s > 0) return `${toFa(m)} دقیقه و ${toFa(s)} ثانیه`;
  if (m > 0) return `${toFa(m)} دقیقه`;
  return `${toFa(s)} ثانیه`;
}
