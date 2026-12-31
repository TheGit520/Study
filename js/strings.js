// All user-facing strings live here. Only Persian is provided.
// Technical identifiers (usernames, JSON keys, code) stay Latin by design.

export const STR = {
  // ---------- common ----------
  appTitle: 'درس بخونیم',
  loading: 'در حال بارگذاری…',
  save: 'ذخیره',
  cancel: 'انصراف',
  delete: 'حذف',
  saveFailed: 'ذخیره ناموفق بود',
  switchFailed: 'تغییر ناموفق بود',
  durationLessThanMinute: 'کمتر از ۱د',
  durationZero: '۰ دقیقه',

  // ---------- login ----------
  loginTitle: 'درس بخونیم',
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
  navTrack: 'چیکار',
  navAnalyze: 'تحلیل',
  navTasks: 'تسک‌ها',
  navScoreboard: 'امتیازها',
  navLogout: 'خروج',

  // ---------- track ----------
  trackMeHeading: (name) => `من (<bdi>${name}</bdi>)`,
  trackPartnerHeading: (name) => `<bdi>${name}</bdi>`,
  trackNotTracking: 'هیچی',
  trackSince: (t) => `از ${t}`,
  trackSwitchActivity: 'چیکار میکنی؟',
  trackStop: 'توقف',
  trackManageActivities: 'لیست کارها',
  trackHonorNote: '(مشترک)',
  trackAddActivity: 'اضافه',
  trackNoActivities: 'فعالیتی پیکربندی نشده است. یکی در زیر اضافه کنید.',
  trackNewActivityPrompt: 'نام فعالیت جدید:',
  trackActivityExists: 'این فعالیت از قبل وجود دارد',
  trackAddEntry: 'اضافه',
  trackOpenTimeline: 'خط زمانی امروز',
  trackCurrentLabel: 'الان',

  // ---------- analyze ----------
  analyzeEfficiency: 'بازدهی (٪ زمان در «مطالعه»)',
  analyzeTotalTracked: 'کل زمان ردیابی‌شده:',
  analyzeTimeByActivity: 'میز تحلیل',
  analyzeActivity: 'کار',
  analyzeNoData: 'هیچی ثبت نشده',
  analyzeRangeTitle: { week: 'هفته', month: 'ماه' },
  analyzeSummary: 'خلاصهٔ روز',
  analyzeTracked: 'ردیابی‌شده',
  analyzeUntracked: 'ثبت‌نشده',
  analyzeEfficiencyTracked: 'بازدهی (٪ از زمان ردیابی)',
  analyzeEfficiencyAvg: 'میانگین بازدهی',
  analyzeDateToday: 'امروز',
  analyzeNoEntries: 'هیچی',
  analyzeRange: { day: 'روز', week: 'هفته', month: 'ماه', all: 'کل' },
  
  // ---------- editor ----------
  editorTitleNew: 'افزودن بازهٔ زمانی',
  editorTitleEdit: 'ویرایش بازهٔ زمانی',
  editorActivity: 'فعالیت',
  editorStart: 'شروع',
  editorEnd: 'پایان',
  editorSave: 'ذخیره',
  editorDelete: 'حذف',
  editorSplit: 'تقسیم',
  editorCancel: 'انصراف',
  editorLiveNote: 'این بازه در حال اجراست — با ذخیره، پایان تنظیم می‌شود',
  editorDeleteConfirm: 'این بازه حذف شود؟',
  editorSplitPrompt: 'زمان تقسیم (HH:MM، لاتین):',
  editorSplitInvalid: 'قالب زمان درست نیست (مثال: 14:30)',
  editorSplitOutOfRange: 'زمان تقسیم باید داخل بازه باشد',
  editorErrorNoActivity: 'فعالیتی را انتخاب کنید',
  editorErrorNoStart: 'زمان شروع لازم است',
  editorErrorEndBeforeStart: 'زمان پایان باید بعد از شروع باشد',
  editorErrorCrossDay: 'بازه نمی‌تواند از نیمه‌شب عبور کند؛ آن را به دو بازه تقسیم کنید',
  editorErrorOverlap: (name, start, end) => `تداخل با «${name}» (${start} تا ${end})`,
  editorEdit: 'ویرایش',

  // ---------- tasks ----------
  tasksNoTasks: 'هنوز هیچی',
  tasksAddTitlePlaceholder: 'تسک',
  tasksAddPointsPlaceholder: 'امتیاز',
  tasksAddButton: 'افزودن',
  tasksConfirmDelete: 'این کار حذف شود؟',
  pointsLabel: 'امتیاز',
  tasksMyTasks: (name) => `تسک‌های من (<bdi>${name}</bdi>)`,
  tasksPartnerTasks: (name) => `تسک‌های <bdi>${name}</bdi>`,
  tasksReadOnly: '(فقط خواندنی)',

  // ---------- scoreboard ----------
  scoreboardTitle: 'امتیازها',
  scoreboardRange: 'زمان',
  scoreboardPointsNote: 'امتیازها هنگام تیک زدن کار اعطا می‌شوند.',
  scoreboardRanges: {
    day: 'امروز',
    week: 'این هفته',
    month: 'این ماه',
    all: 'کلا'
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
  alertSaveFailed: (msg) => `ذخیره ناموفق بود: ${msg}`,
  alertOverlap: (msg) => `تداخل: ${msg}`,
  alertEntryNotFound: 'بازه پیدا نشد'

    // ---------- live ----------
    liveBannerBothWorkingTitle: 'هر دو در حال کاریم!',
    liveBannerBothWorkingDesc: 'عالی! هر دو آنلاین و در حال کار/مطالعه هستید.',
    liveBannerBothOnlineTitle: 'هر دو اینجاییم',
    liveBannerBothOnlineDesc: 'یکی از شما هنوز فعالیتی شروع نکرده. یک فعالیت انتخاب کنید تا شروع کنیم.',
    liveBannerOnlyMeTitle: 'پارتنر آفلاین است',
    liveBannerOnlyMeDesc: 'تنها نیستی؛ وقتی برگرده می‌بینه در حال کاری.',
    liveBannerOnlyPartnerTitle: 'پارتنر آنلاین است',
    liveBannerOnlyPartnerDesc: 'شما الان برای پارتنر آنلاین نیستید. این تب را فعال نگه دارید.',
    liveBannerNobodyTitle: 'کسی آنلاین نیست',
    liveBannerNobodyDesc: 'وقتی هر دو در تب لایو باشید، همدیگر را می‌بینید.',
    liveYouHeading: (name) => `شما (<bdi>${name}</bdi>)`,
    livePartnerHeading: (name) => `<bdi>${name}</bdi>`,
    liveStatusOnline: 'آنلاین',
    liveStatusOffline: 'آفلاین',
    liveNotTracking: 'در حال ردیابی نیست',
    liveElapsedLabel: 'زمان',
    liveLastSeen: (ago) => `آخرین بازدید: ${ago}`,
    liveNeverSeen: 'هنوز آنلاین نشده',
    liveRefreshHint: 'برای دیده‌شدن، این تب را باز و مرورگر را فعال نگه دارید.',
    liveSharedTimerLabel: 'زمان کار مشترک',
    liveJustNow: 'همین حالا',
    liveSecondsAgo: (n) => `${n} ثانیه پیش`,
    liveMinutesAgo: (n) => `${n} دقیقه پیش`,
    liveHoursAgo: (n) => `${n} ساعت پیش`,
    liveDaysAgo: (n) => `${n} روز پیش`,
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

/** Format a YYYY-MM-DD local-date string as a Jalali date. */
export function formatDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return _dateFmt.format(new Date(y, m - 1, d));
}

/**
 * Format a duration in milliseconds as a Persian readable string,
 * e.g. ۲ ساعت و ۳۰ دقیقه / ۵ دقیقه / ۴۵ ثانیه.
 */
export function formatDuration(ms) {
  if (ms < 0) ms = 0;
  const totalMinutes = Math.floor(ms / 60000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${toFa(String(h).padStart(2, '0'))}:${toFa(String(m).padStart(2, '0'))}`;
}

/** Format an ISO timestamp as a Persian relative-time string. */
export function formatRelativeTime(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return STR.liveNeverSeen;

  const ms = Date.now() - t;
  if (ms < 5000) return STR.liveJustNow;

  const sec = Math.floor(ms / 1000);
  if (sec < 60) return STR.liveSecondsAgo(toFa(sec));

  const min = Math.floor(sec / 60);
  if (min < 60) return STR.liveMinutesAgo(toFa(min));

  const h = Math.floor(min / 60);
  if (h < 24) return STR.liveHoursAgo(toFa(h));

  const d = Math.floor(h / 24);
  return STR.liveDaysAgo(toFa(d));
}
