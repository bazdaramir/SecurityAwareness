import type { Taxonomy } from "@awareness/domain";
import { useQuery } from "@tanstack/react-query";
import { get } from "../api/client";
import { useLanguage } from "./i18n";

export interface ScenarioMetaEntry {
  titleEn: string;
  titleFa: string;
  summaryEn: string;
  summaryFa: string;
  controlCode?: string;
}

export const SCENARIOS_DICT: Record<string, ScenarioMetaEntry> = {
  "PHISH-001": {
    titleEn: "Mailbox almost full",
    titleFa: "اخطار پر شدن صندوق پست الکترونیک",
    summaryEn: "An email claiming to be IT support warns that your mailbox is nearly full and will stop receiving emails unless you take immediate action.",
    summaryFa: "ایمیلی با عنوان واحد پشتیبانی فناوری اطلاعات (IT) که مدعی است ایمیل شما مسدود خواهد شد مگر اینکه سریعاً حجم را ارتقا دهید.",
    controlCode: "NIST AT-2(1)",
  },
  "PHISH-002": {
    titleEn: "Shared quarterly plan",
    titleFa: "اشتراک‌گذاری برنامه مالی سه‌ماهه",
    summaryEn: "A notification from a cloud file-sharing service claims the strategic planning draft has been shared with you.",
    summaryFa: "اعلان جعلی از سرویس ابری اشتراک فایل مبنی بر دریافت پیش‌نویس برنامه استراتژیک از سوی معاونت برنامه‌ریزی.",
    controlCode: "NIST SI-4",
  },
  "PHISH-003": {
    titleEn: "Payroll update deadline",
    titleFa: "مهلت نهایی به‌روزرسانی اطلاعات حقوق و دستمزد",
    summaryEn: "An urgent message from Human Resources insists on immediate direct-deposit updates before payroll cutoff.",
    summaryFa: "پیامی با فوریت زمانی شدید از واحد منابع انسانی جهت تغییر فوری اطلاعات حساب بانکی کارمندان.",
    controlCode: "NIST AT-2",
  },
  "PHISH-004": {
    titleEn: "Board review portal",
    titleFa: "پرتال محرمانه بررسی اعضای هیئت‌مدیره",
    summaryEn: "An exclusive invitation to review board resolutions via an external authentication portal.",
    summaryFa: "دعوت‌نامه اختصاصی برای مشاهده مصوبات محرمانه هیئت مدیره از طریق یک لینک احراز هویت خارج از سازمان.",
    controlCode: "NIST AC-3",
  },
  "BEC-001": {
    titleEn: "Urgent executive payment request",
    titleFa: "درخواست پرداخت فوری از طرف مدیرعامل",
    summaryEn: "An urgent email from the CEO requesting an immediate wire transfer for equipment before close of business.",
    summaryFa: "ایمیل فوری با نام مدیرعامل سازمان جهت واریز سریع وجه برای قرارداد خرید تجهیزات پیش از پایان وقت اداری.",
    controlCode: "NIST AT-2 / PR.AC",
  },
  "BEC-002": {
    titleEn: "Vendor bank details change",
    titleFa: "اعلام تغییر شماره حساب بانکی تامین‌کننده",
    summaryEn: "An accounting request from an established contractor providing updated bank details for future invoices without prior phone call.",
    summaryFa: "درخواست حسابداری یک پیمانکار قدیمی جهت ثبت شماره شبا/حساب جدید برای فاکتورهای بعدی بدون تماس تلفنی.",
    controlCode: "NIST AC-3 / IA-2",
  },
  "BEC-003": {
    titleEn: "Gift cards for client event",
    titleFa: "خرید فوری کارت هدیه برای رویداد مشتریان",
    summaryEn: "A confidential request from a sales executive to purchase digital gift cards for a client event and forward the codes.",
    summaryFa: "پیامی ظاهراً از سوی مدیر ارشد فروش برای خرید محرمانه کارت‌های هدیه و ارسال کدهای آن‌ها.",
    controlCode: "NIST AT-2",
  },
  "DATA-001": {
    titleEn: "Weekend customer list request",
    titleFa: "درخواست فهرست مشتریان در تعطیلات آخر هفته",
    summaryEn: "A colleague asks over personal chat to forward customer contact sheets to their personal email over the weekend.",
    summaryFa: "پیام همکار در پیام‌رسان غیررسمی برای ارسال فایل اکسل اطلاعات تماس مشتریان به ایمیل شخصی.",
    controlCode: "NIST MP-4 / SC-8",
  },
  "IR-001": {
    titleEn: "I think I clicked",
    titleFa: "گمان می‌کنم روی یک لینک مشکوک کلیک کرده‌ام!",
    summaryEn: "Assess the correct response and reporting workflow after accidentally clicking an unknown link or opening a suspicious file.",
    summaryFa: "سناریوی ارزیابی نحوه واکنش و تصمیم‌گیری درست پس از کلیک اشتباهی روی یک پیوست ناشناس.",
    controlCode: "NIST IR-6",
  },
  "MAL-001": {
    titleEn: "Invoice archive",
    titleFa: "فایل فشرده فاکتور معوقه مالی",
    summaryEn: "A ZIP archive attachment containing a script sent under the guise of an overdue invoice.",
    summaryFa: "پیوست زیپ (ZIP) حاوی فایل اسکریپت که تحت عنوان فاکتور پیگیری ارسال شده است.",
    controlCode: "NIST SI-3",
  },
  "MFA-001": {
    titleEn: "Late-night prompts",
    titleFa: "بمباران اعلان‌های تایید هویت در نیمه‌شب",
    summaryEn: "Multiple consecutive MFA push notifications received on your phone outside normal working hours.",
    summaryFa: "دریافت متوالی درخواست‌های تایید ورود دو مرحله‌ای (MFA Prompt Bombing) روی گوشی همراه در ساعات غیرکاری.",
    controlCode: "NIST IA-2(2)",
  },
  "PWD-001": {
    titleEn: "Borrow your login",
    titleFa: "امانت دادن حساب کاربری به همکار موقت",
    summaryEn: "A contractor or colleague asks to borrow your credentials to complete an urgent task.",
    summaryFa: "درخواست یک مشاور یا همکار برای استفاده موقت از نام کاربری شما جهت انجام یک کار فوری سیستمی.",
    controlCode: "NIST IA-5",
  },
  "SE-001": {
    titleEn: "Contractor remote access",
    titleFa: "درخواست دسترسی از راه دور کارشناس پیمانکار",
    summaryEn: "An individual claiming to be enterprise software support requests remote screen-sharing access via AnyDesk or TeamViewer.",
    summaryFa: "فردی که ادعا می‌کند تکنسین پشتیبانی نرم‌افزار سازمانی است و درخواست دسترسی AnyDesk/TeamViewer دارد.",
    controlCode: "NIST AT-2(2)",
  },
  "SMISH-001": {
    titleEn: "Parcel redelivery fee",
    titleFa: "پیامک پرداخت هزینه ترخیص و ارسال مرسوله پستی",
    summaryEn: "A fake text message from postal delivery asking for a small payment to release a held parcel.",
    summaryFa: "پیامک جعلی با نام شرکت پست جهت پرداخت هزینه ناچیز برای جلوگیری از بازگشت بسته پستی.",
    controlCode: "NIST AT-2(1)",
  },
  "VISH-001": {
    titleEn: "Service desk call",
    titleFa: "تماس تلفنی از مرکز پشتیبانی فناوری (Helpdesk)",
    summaryEn: "A phone call from someone claiming to be IT service desk requesting temporary credentials for a security update.",
    summaryFa: "تماس صوتی فردی که ادعا می‌کند از مرکز داده تماس می‌گیرد و برای ارتقای امنیت رمز عبور موقت می‌خواهد.",
    controlCode: "NIST AT-2(2)",
  },
};

export interface SkillMetaEntry {
  nameEn: string;
  nameFa: string;
  safeBehaviorEn: string;
  safeBehaviorFa: string;
  controlCode: string;
  nistRef: string;
  sansDomain?: string;
}

export const SKILLS_DICT: Record<string, SkillMetaEntry> = {
  phishing_recognition: {
    nameEn: "Phishing Recognition",
    nameFa: "شناسایی ایمیل‌های فیشینگ",
    safeBehaviorEn: "Look for pressure, flattery, or threats in unexpected messages attempting to trick you.",
    safeBehaviorFa: "توجه به نشانه‌های عجله، چاپلوسی یا تهدید در پیام‌ها برای فریب شما.",
    controlCode: "NIST AT-2(1)",
    nistRef: "NIST SP 800-50r1 §2.7.2",
    sansDomain: "SANS Phishing Experiential",
  },
  sender_verification: {
    nameEn: "Sender Verification",
    nameFa: "اعتبارسنجی فرستنده",
    safeBehaviorEn: "Check domain, actual address, and Reply-To instead of trusting the display name.",
    safeBehaviorFa: "بررسی دقیق دامنه، آدرس واقعی و Reply-To به جای اعتماد صرف به نام نمایشی.",
    controlCode: "NIST SI-4",
    nistRef: "NIST SP 800-53r5 SI-4",
    sansDomain: "SANS Message Integrity",
  },
  link_verification: {
    nameEn: "Link Verification",
    nameFa: "بررسی مقصد پیوندها",
    safeBehaviorEn: "Preview actual destination before clicking, or navigate directly.",
    safeBehaviorFa: "پیش‌نمایش آدرس مقصد واقعی لینک قبل از کلیک، یا مراجعه مستقیم به سایت.",
    controlCode: "NIST SI-4 / AT-2",
    nistRef: "NIST SP 800-50r1 §2.7.2",
    sansDomain: "SANS Web Threat Defense",
  },
  incident_reporting: {
    nameEn: "Incident Reporting",
    nameFa: "گزارش‌دهی سریع حوادث",
    safeBehaviorEn: "Report suspicious activity and mistakes promptly to security without fear of reprimand.",
    safeBehaviorFa: "اطلاع‌رسانی سریع فعالیت‌های مشکوک یا اشتباهات فردی به تیم امنیت بدون ترس از توبیخ.",
    controlCode: "NIST IR-6",
    nistRef: "NIST SP 800-50r1 §2.4.2",
    sansDomain: "SANS Security Culture",
  },
  independent_verification: {
    nameEn: "Independent Verification",
    nameFa: "تایید از کانال مستقل",
    safeBehaviorEn: "Confirm sensitive requests through contact info you find yourself out of band.",
    safeBehaviorFa: "تایید درخواست‌های حساس از طریق شماره یا راه ارتباطی معتبر که خودتان پیدا کرده‌اید.",
    controlCode: "NIST AC-3",
    nistRef: "NIST CSF PR.AC-06",
    sansDomain: "SANS Out-of-Band Auth",
  },
  urgency_resistance: {
    nameEn: "Urgency Resistance",
    nameFa: "مقاومت در برابر فوریت و شتاب‌زدگی",
    safeBehaviorEn: "Pause and deliberate when pressure is applied for immediate action.",
    safeBehaviorFa: "ایجاد وقفه و تامل هنگام ایجاد فشار زمانی در درخواست‌ها.",
    controlCode: "NIST AT-2",
    nistRef: "NIST SP 800-50r1 §1.4",
    sansDomain: "SANS Human Risk",
  },
  authority_resistance: {
    nameEn: "Authority Resistance",
    nameFa: "تاب‌آوری در برابر ادعای مقام مدیران",
    safeBehaviorEn: "Follow official process even when the request appears to come from leadership or IT.",
    safeBehaviorFa: "پیروی از فرایند رسمی حتی زمانی که درخواست به ظاهر از سوی مدیر ارشد یا IT باشد.",
    controlCode: "NIST AT-2",
    nistRef: "NIST SP 800-50r1 §2.5.3",
    sansDomain: "SANS Executive Impersonation",
  },
  mfa_awareness: {
    nameEn: "MFA Awareness",
    nameFa: "آگاهی امنیتی MFA",
    safeBehaviorEn: "Approve only sign-ins you initiated, and never disclose one-time codes.",
    safeBehaviorFa: "تایید تنها درخواست‌هایی که خودتان آغاز کرده‌اید و عدم اشتراک کدهای یکبار مصرف.",
    controlCode: "NIST IA-2(1)",
    nistRef: "NIST SP 800-53r5 IA-2",
    sansDomain: "SANS Multi-Factor Hygiene",
  },
  credential_hygiene: {
    nameEn: "Credential Hygiene",
    nameFa: "بهداشت گذرواژه‌ها و اعتبارنامه‌ها",
    safeBehaviorEn: "Keep credentials confidential; never enter them into pages opened from untrusted links.",
    safeBehaviorFa: "شخصی نگه داشتن گذرواژه و وارد نکردن آن در صفحات نامعتبر باز شده از لینک‌ها.",
    controlCode: "NIST IA-5",
    nistRef: "NIST SP 800-50r1 §2.7.1",
    sansDomain: "SANS Credential Defense",
  },
  data_protection: {
    nameEn: "Data Protection",
    nameFa: "حفاظت از داده‌های محرمانه",
    safeBehaviorEn: "Store and handle sensitive data strictly within approved organizational systems.",
    safeBehaviorFa: "نگهداری و انتقال اطلاعات حساس صرفاً در سامانه‌ها و کانال‌های تایید شده سازمانی.",
    controlCode: "NIST MP-4 / SC-8",
    nistRef: "NIST SP 800-50r1 §2.5.3",
    sansDomain: "SANS Data Privacy",
  },
  attachment_awareness: {
    nameEn: "Attachment Awareness",
    nameFa: "هوشیاری در قبال پیوست‌های مشکوک",
    safeBehaviorEn: "Treat unexpected archives, macro-enabled documents, and unknown extensions with caution.",
    safeBehaviorFa: "احتیاط در بازگشایی فایل‌های فشرده، ماکروها و پسوندهای اجرایی پیش‌بینی نشده.",
    controlCode: "NIST SI-3",
    nistRef: "NIST SP 800-53r5 SI-3",
    sansDomain: "SANS Malware Prevention",
  },
  social_engineering_resistance: {
    nameEn: "Social Engineering Resistance",
    nameFa: "مقاومت در برابر مهندسی اجتماعی",
    safeBehaviorEn: "Help colleagues within policy guardrails, not by making informal security exceptions.",
    safeBehaviorFa: "کمک به همکاران در چارچوب ضوابط امنیتی، نه با نادیده گرفتن دستورالعمل‌ها.",
    controlCode: "NIST AT-2(2)",
    nistRef: "NIST SP 800-50r1 §2.7.2",
    sansDomain: "SANS Manipulation Defense",
  },
  suspicious_request_recognition: {
    nameEn: "Suspicious Request Recognition",
    nameFa: "تشخیص درخواست‌های غیرعادی",
    safeBehaviorEn: "Note requests that feel unusual in timing, channel, or scope.",
    safeBehaviorFa: "توجه به درخواست‌های نابهنگام یا نامتعارف نسبت به روال کاری همیشگی.",
    controlCode: "NIST AT-2",
    nistRef: "NIST SP 800-50r1 §2.5",
    sansDomain: "SANS Anomaly Awareness",
  },
  password_security: {
    nameEn: "Password Security",
    nameFa: "امنیت گذرواژه‌ها",
    safeBehaviorEn: "Use strong, distinct passwords managed through the enterprise password manager.",
    safeBehaviorFa: "استفاده از گذرواژه‌های یکتا و پیچیده در نرم‌افزار مدیریت رمز عبور.",
    controlCode: "NIST IA-5(1)",
    nistRef: "NIST SP 800-53r5 IA-5",
    sansDomain: "SANS Password Policy",
  },
  mfa_fatigue_resistance: {
    nameEn: "MFA Fatigue Resistance",
    nameFa: "مقاومت در برابر بمباران اعلان MFA",
    safeBehaviorEn: "Deny unexpected repeated push notifications and alert security immediately.",
    safeBehaviorFa: "رد کردن سریع اعلان‌های مکرر و ناخواسته ورود و گزارش آن به حراست/امنیت.",
    controlCode: "NIST IA-2(2)",
    nistRef: "NIST CSF PR.AC-07",
    sansDomain: "SANS Push Fatigue",
  },
  suspicious_activity_recognition: {
    nameEn: "Suspicious Activity Recognition",
    nameFa: "شناسایی فعالیت‌های مشکوک سیستم",
    safeBehaviorEn: "Report endpoint anomalies and unexpected browser behavior as potential incidents.",
    safeBehaviorFa: "گزارش هرگونه رفتار غیرعادی در دستگاه، مرورگر یا حساب کاربری به عنوان حادثه بالقوه.",
    controlCode: "NIST SI-4",
    nistRef: "NIST SP 800-53r5 SI-4",
    sansDomain: "SANS Endpoint Anomaly",
  },
  safe_decision_making: {
    nameEn: "Safe Decision Making",
    nameFa: "تصمیم‌گیری ایمن در ابهام",
    safeBehaviorEn: "Choose the lowest-risk reversible option when uncertain, and ask security for guidance.",
    safeBehaviorFa: "انتخاب کم‌ریسک‌ترین گزینه در صورت عدم اطمینان و درخواست راهنمایی از کارشناس.",
    controlCode: "NIST AT-2",
    nistRef: "NIST SP 800-50r1 §1.4",
    sansDomain: "SANS Safe Habits",
  },
  policy_awareness: {
    nameEn: "Policy Awareness",
    nameFa: "آگاهی و پایبندی به خط‌مشی‌ها",
    safeBehaviorEn: "Know official security requirements and apply them consistently in daily workflows.",
    safeBehaviorFa: "آشنایی با دستورالعمل‌های رسمی امنیت سازمان و پایبندی به آن‌ها.",
    controlCode: "NIST PL-4",
    nistRef: "NIST SP 800-53r5 PL-4",
    sansDomain: "SANS Compliance",
  },
};

export const DOMAINS_DICT: Record<string, { en: string; fa: string }> = {
  phishing: { en: "Email Phishing", fa: "ایمیل فیشینگ" },
  smishing: { en: "SMS Phishing (Smishing)", fa: "پیامک فریبنده" },
  vishing: { en: "Voice Phishing (Vishing)", fa: "تماس تلفنی مشکوک" },
  social_engineering: { en: "Social Engineering", fa: "مهندسی اجتماعی" },
  bec: { en: "Business Email Compromise (BEC)", fa: "کلاهبرداری ایمیلی تجاری (BEC)" },
  mfa_security: { en: "MFA Security", fa: "امنیت MFA" },
  credential_security: { en: "Credential Security", fa: "امنیت گذرواژه" },
  data_protection: { en: "Data Protection & Privacy", fa: "حفاظت از داده" },
  malware_ransomware: { en: "Malware & Ransomware", fa: "بدافزار و باج‌افزار" },
  incident_reporting: { en: "Incident Reporting", fa: "گزارش‌دهی وقایع" },
};

export const CATEGORIES_DICT: Record<string, { en: string; fa: string }> = {
  recognition: { en: "Recognition & Deception Detection", fa: "تشخیص و شناسایی نشانه‌های فریب" },
  verification: { en: "Verification & Authenticity Check", fa: "اعتبارسنجی و تایید اصالت" },
  manipulation_resistance: { en: "Manipulation Resistance", fa: "مقاومت در برابر تکنیک‌های دستکاری روان‌شناختی" },
  credentials_and_access: { en: "Credentials, Auth & Access", fa: "امنیت گذرواژه، احراز هویت و دسترسی‌ها" },
  data_and_response: { en: "Data Protection & Incident Response", fa: "حفاظت از داده‌ها و گزارش‌دهی حوادث" },
};

export const CUES_DICT: Record<string, { en: string; fa: string }> = {
  urgency: { en: "Urgency Pressure", fa: "فوریت و عجله زمانی" },
  authority: { en: "Authority Claim", fa: "ادعای اقتدار و دستور مدیران" },
  scarcity: { en: "Scarcity & Exclusivity", fa: "محدودیت و کمیابی" },
  fear: { en: "Fear & Threat", fa: "ترس و تهدید به بستن حساب" },
  reward: { en: "Reward / Financial Gain", fa: "پاداش یا جایزه" },
  familiarity: { en: "Familiarity & Mimicry", fa: "تشابه نام و آشنایی" },
  trust: { en: "Brand Trust", fa: "اعتماد به نام برند" },
  social_pressure: { en: "Social Pressure", fa: "رودربایستی و فشار اجتماعی" },
  impersonation: { en: "Direct Impersonation", fa: "جعل هویت مستقیم" },
  curiosity: { en: "Curiosity", fa: "کنجکاوی" },
  helpfulness: { en: "Helpfulness", fa: "تمایل به کمک به دیگران" },
};

export function cleanExplanationBilingual(exp: string, isFa: boolean): string {
  if (!exp) return exp;

  if (isFa) {
    let text = exp;
    text = text.replace(/Based on (\d+) observed decisions? over (\d+) days?: (\d+) safe, (\d+) unsafe\./gi, (_, total, days, safe, unsafe) => `بر اساس ${total} تصمیم ثبت‌شده طی ${days} روز اخیر: (${safe} تصمیم امن، ${unsafe} تصمیم پرخطر).`);
    text = text.replace(/Your recent decisions show improvement\./gi, "تصمیمات اخیر شما نشان‌دهنده پیشرفت و ارتقای مهارت است.");
    text = text.replace(/Recent decisions were less safe than earlier ones\./gi, "تصمیمات اخیر نسبت به ارزیابی‌های پیشین امنیت کمتری داشته‌اند.");
    text = text.replace(/A few more scenarios are needed before a level is shown\./gi, "برای تعیین دقیق سطح تسلط، به انجام چند سناریوی دیگر نیاز است.");
    text = text.replace(/It has been a while since this was last practiced\./gi, "مدت زیادی از آخرین تمرین این مهارت سپری شده و نیازمند یادآوری است.");
    return text;
  } else {
    // English cleanup: replace any Persian skill names or scenario titles that leaked from the DB seed
    let text = exp;
    for (const [key, meta] of Object.entries(SCENARIOS_DICT)) {
      if (meta.titleFa) text = text.split(meta.titleFa).join(meta.titleEn);
    }
    for (const [, skill] of Object.entries(SKILLS_DICT)) {
      if (skill.nameFa) text = text.split(skill.nameFa).join(skill.nameEn);
    }
    // Also clean up common Persian fragments
    text = text.replace(/درخواست مالی فوری از طرف مدیرعامل/g, "Urgent executive payment request");
    text = text.replace(/گزارش‌دهی رخداد/g, "Incident Reporting");
    text = text.replace(/شناسایی درخواست‌های نامتعارف/g, "Suspicious Request Recognition");
    text = text.replace(/مقاومت در برابر اضطرار/g, "Urgency Resistance");
    text = text.replace(/راستی‌آزمایی مستقل/g, "Independent Verification");
    text = text.replace(/درنگ و/g, "Pause and");
    return text;
  }
}

export function useTaxonomy() {
  const query = useQuery({ queryKey: ["taxonomy"], queryFn: () => get<Taxonomy>("/meta/taxonomy"), staleTime: Infinity });
  const { isFa } = useLanguage();
  const data = query.data;

  return {
    data,
    skillName: (id: string) => {
      const entry = SKILLS_DICT[id];
      if (entry) return isFa ? entry.nameFa : entry.nameEn;
      return data?.skills.find((s) => s.id === id)?.name ?? id;
    },
    cueName: (id: string) => {
      const entry = CUES_DICT[id];
      if (entry) return isFa ? entry.fa : entry.en;
      return data?.cues.find((c) => c.id === id)?.name ?? id;
    },
    domainName: (id: string) => {
      const entry = DOMAINS_DICT[id];
      if (entry) return isFa ? entry.fa : entry.en;
      return data?.domains.find((d) => d.id === id)?.name ?? id;
    },
    categoryName: (id: string) => {
      const entry = CATEGORIES_DICT[id];
      if (entry) return isFa ? entry.fa : entry.en;
      return id;
    },
    scenarioTitle: (key: string, fallback?: string) => {
      const entry = SCENARIOS_DICT[key];
      if (entry) return isFa ? entry.titleFa : entry.titleEn;
      return fallback || key;
    },
    scenarioSummary: (key: string, fallback?: string) => {
      const entry = SCENARIOS_DICT[key];
      if (entry) return isFa ? entry.summaryFa : entry.summaryEn;
      return fallback || "";
    },
  };
}
