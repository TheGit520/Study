// All user-facing strings. Only Persian. Technical identifiers stay Latin.

export const STR = {
  // common
  appTitle: 'درس بخونیم',
  loginTitle: 'درس بخونیم',
  delete: 'حذف',

  // login
  loginError: 'نام کاربری یا رمز عبور نادرست است',
  loginLoadError: 'بارگذاری config.json یا auth.json ناموفق بود. راهنما را ببینید.',
  loginFailedPrefix: 'ورود ناموفق:',

  // track
  trackMeHeading: (name) => `من (<bdi>${name}</bdi>)`,
  trackPartnerHeading: (name) => `<bdi>${name}</bdi>`,
  trackNotTracking: 'هیچی',
  trackSince: (t) => `از ${t}`,
  trackSwitchActivity: 'چیکار میکنی؟',
  trackStop: 'توقف',
  trackManageActivities: 'لیست کارها',
  trackHonorNote: '(مشترک)',
  trackAddActivity: 'اضافه',
  trackNoActivities: 'فعالیتی پیکربندی نشده است.',
  trackNewActivityPrompt: 'نام فعالیت جدید:',
  trackActivityExists: 'این فعالیت از قبل وجود دارد',
  trackFillGapButton: (name) => `پر کردن شکاف تا الان — ${name}`,
  trackFillGapAlreadyTracking: 'در حال حاضر یک فعالیت در جریان است.',
  trackFillGapNoGap: 'شکافی برای پر کردن نیست.',
  trackDefaultStudyName: 'مطالعه',
  trackAddEntry: 'افزودن بازه',
  trackOpenTimeline: 'نمایش خط زمانی امروز',
  trackCurrentLabel: 'الان',

  // analyze
  analyzeTitle: 'تحلیل',
  analyzeModeDay: 'روز',
  analyzeModeWeek: 'هفته',
  analyzeModeMonth: 'ماه',
  analyzeToday: 'امروز',
  analyzePrevDay: 'روز قبل',
  analyzeNextDay: 'روز بعد',
  analyzeSummaryMe: (name) => `من (<bdi>${name}</bdi>)`,
  analyzeSummaryPartner: (name) => `<bdi>${name}</bdi>`,
  analyzeEfficiency: 'بازدهی (٪ مطالعه)',
  analyzePerActivity: 'بر اساس کار',
  analyzeActivityColumn: 'کار',
  analyzeDurationColumn: 'مدت',
  analyzeShareColumn: 'سهم',
  analyzeRollupTitle: (mode) => mode === 'week' ? 'خلاصهٔ هفته' : 'خلاصهٔ ماه',
  analyzeRollupTotal: 'جمع',
  analyzeRollupAvgPerDay: 'میانگین روزانه',
  analyzeRollupEfficiency: 'بازدهی (٪ مطالعه)',
  
  analyzeRangeTitle: { week: 'هفته', month: 'ماه' },
  analyzeSummary: 'خلاصهٔ روز',
  analyzeTracked: 'ردیابی‌شده',
  analyzeUntracked: 'ثبت‌نشده',
  analyzeEfficiencyTracked: 'بازدهی (٪ از زمان ردیابی)',
  analyzeEfficiencyAvg: 'میانگین بازدهی',
  analyzeDateToday: 'امروز',
  analyzeNoEntries: 'هیچی',
  analyzeTimeByActivity: 'زمان بر اساس فعالیت',
  analyzeActivity: 'فعالیت',
  analyzeNoData: 'هیچی ثبت نشده',
  analyzeRange: { day: 'روز', week: 'هفته', month: 'ماه', all: 'همه' },

  // editor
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

  // timeline
  timelineUntilNow: 'الان',
  timelineTo: 'تا',
  timelineTooltip: (act, s, e, d) => `${act} — ${s} ${'تا'} ${e} — ${d}`,

  // entry editor
  editorTitleAdd: 'افزودن ورودی',
  editorTitleEdit: 'ویرایش ورودی',
  editorActivity: 'کار',
  editorStart: 'از',
  editorEnd: 'تا',
  editorSave: 'ذخیره',
  editorCancel: 'انصراف',
  editorSplit: 'تقسیم',
  editorDelete: 'حذف',
  editorConfirmDelete: 'این ورودی حذف شود؟',
  editorErrorMissing: 'همهٔ فیلدها لازم‌اند.',
  editorErrorZeroLength: 'زمان پایان باید بعد از شروع باشد.',
  editorErrorOverlap: 'این ورودی با یک ورودی دیگر هم‌پوشانی دارد.',
  editorErrorSave: 'ذخیره ناموفق بود',
  editorSplitPrompt: 'زمان تقسیم را به شکل HH:MM وارد کنید (مثلاً 11:30):',
  editorSplitInvalid: 'زمان تقسیم باید بین شروع و پایان باشد.',
  editorSplitInvalidFormat: 'قالب زمان نامعتبر است. از HH:MM استفاده کنید.',

  // tasks
  tasksNoTasks: 'هنوز هیچی',
  tasksAddTitlePlaceholder: 'تسک',
  tasksAddPointsPlaceholder: 'امتیاز',
  tasksAddButton: 'افزودن',
  tasksConfirmDelete: 'این کار حذف شود؟',
  tasksPointsLabel: 'امتیاز',
  pointsLabel: 'امتیاز',
  tasksMyTasks: (name) => `تسک‌های من (<bdi>${name}</bdi>)`,
  tasksPartnerTasks: (name) => `تسک‌های <bdi>${name}</bdi>`,
  tasksReadOnly: '(فقط خواندنی)',

  // scoreboard
  scoreboardTitle: 'امتیازها',
  scoreboardRange: 'زمان',
  scoreboardPointsNote: 'امتیازها هنگام تیک زدن کار اعطا می‌شوند.',
  scoreboardRanges: { day: 'امروز', week: 'این هفته', month: 'این ماه', all: 'کلا' },

  // confirmations / alerts
  confirmDeleteActivity: (name) => `آیا فعالیت «${name}» حذف شود؟`,
  alertSwitchFailed: (msg) => `تغییر ناموفق بود: ${msg}`,
  alertSaveFailed: (msg) => `ذخیره ناموفق بود: ${msg}`,
  alertOverlap: (msg) => `تداخل: ${msg}`,
  alertEntryNotFound: 'بازه پیدا نشد',

  // auth-helper
  helperTitle: 'ابزار ساخت auth.json',
  helperEncrypting: 'در حال رمزگذاری…',
  helperFillAtLeastOne: 'حداقل یک کاربر را پر کنید.',
  helperErrorPrefix: 'خطا: ',

  // helper: default activity names
  defaultActivities: ['مطالعه', 'غذا', 'حمام', 'خرید', 'خواب', 'گوشی', 'رفت‌وآمد', 'کلاس'],

  // studying keys (for efficiency)
  studyingKeys: ['مطالعه', 'studying']
};

// ---------- number / date formatting ----------

const LATIN_TO_PERSIAN = {
  '0': '۰', '1': '۱', '2': '۲', '3': '۳', '4': '۴',
  '5': '۵', '6': '۶', '7': '۷', '8': '۸', '9': '۹'
};

export function toFa(value) {
  return String(value).replace(/[0-9]/g, d => LATIN_TO_PERSIAN[d]);
}

const _timeFmt = new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' });
const _dateFmt = new Intl.DateTimeFormat('fa-IR', { year: 'numeric', month: '2-digit', day: '2-digit' });
const _dateLongFmt = new Intl.DateTimeFormat('fa-IR', {
  year: 'numeric', month: 'long', day: 'numeric', weekday: 'long'
});

export function formatTime(iso) { return _timeFmt.format(new Date(iso)); }
export function formatDate(iso) { return _dateFmt.format(new Date(iso)); }
export function formatDateLong(iso) { return _dateLongFmt.format(new Date(iso)); }

/** Format a YYYY-MM-DD local-date string as a Jalali date. */
export function formatDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return _dateFmt.format(new Date(y, m - 1, d));
}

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
