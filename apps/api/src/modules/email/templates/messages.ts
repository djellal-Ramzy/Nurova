/**
 * Copy of every e-mail NUVORA sends from code: security and account mail.
 * Reviewed text, versioned with the code; marketing copy will live in the
 * database later. Links are added by the layout, never written here.
 */

export const EMAIL_LOCALES = ['ar', 'fr', 'en'] as const;
export type EmailLocale = (typeof EMAIL_LOCALES)[number];

export const SECURITY_NOTICES = [
  'password_changed',
  'password_reset',
  'email_changed',
  'google_linked',
  'registration_attempt',
  'account_deleted',
] as const;
export type SecurityNotice = (typeof SECURITY_NOTICES)[number];

export const ACCOUNT_NOTICES = ['welcome'] as const;
export type AccountNotice = (typeof ACCOUNT_NOTICES)[number];

export const LINK_EMAILS = ['verify_email', 'reset_password', 'change_email'] as const;
export type LinkEmail = (typeof LINK_EMAILS)[number];

export type EmailKind = LinkEmail | SecurityNotice | AccountNotice;

export type EmailCopy = {
  subject: string;
  heading: string;
  paragraphs: readonly string[];
  /** Button label, for e-mails that carry a link. */
  action?: string;
};

const IGNORE_AR = 'إذا لم تطلب ذلك، تجاهل هذه الرسالة.';
const IGNORE_FR = "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.";
const IGNORE_EN = 'If you did not ask for this, ignore this message.';
const ALERT_AR = 'إذا لم تكن أنت، غيّر كلمة المرور فوراً أو تواصل معنا.';
const ALERT_FR = "Si ce n'était pas vous, changez votre mot de passe immédiatement ou contactez-nous.";
const ALERT_EN = 'If this was not you, change your password now or contact us.';

export const EMAIL_COPY: Readonly<Record<EmailKind, Readonly<Record<EmailLocale, EmailCopy>>>> = {
  verify_email: {
    ar: { subject: 'أكّد بريدك الإلكتروني', heading: 'مرحباً بك في NUVORA', paragraphs: ['اضغط على الزر لتأكيد بريدك الإلكتروني. الرابط صالح لمدة 24 ساعة.', IGNORE_AR], action: 'تأكيد البريد' },
    fr: { subject: 'Confirmez votre adresse e-mail', heading: 'Bienvenue chez NUVORA', paragraphs: ['Cliquez sur le bouton pour confirmer votre adresse. Le lien est valable 24 heures.', IGNORE_FR], action: "Confirmer l'adresse" },
    en: { subject: 'Confirm your e-mail address', heading: 'Welcome to NUVORA', paragraphs: ['Click the button to confirm your address. The link is valid for 24 hours.', IGNORE_EN], action: 'Confirm address' },
  },
  reset_password: {
    ar: { subject: 'إعادة تعيين كلمة المرور', heading: 'طلب إعادة تعيين كلمة المرور', paragraphs: ['اضغط على الزر لاختيار كلمة مرور جديدة. الرابط صالح لمدة 30 دقيقة ولمرة واحدة.', IGNORE_AR], action: 'اختيار كلمة مرور جديدة' },
    fr: { subject: 'Réinitialisation du mot de passe', heading: 'Réinitialiser votre mot de passe', paragraphs: ['Cliquez sur le bouton pour choisir un nouveau mot de passe. Le lien est valable 30 minutes, une seule fois.', IGNORE_FR], action: 'Choisir un mot de passe' },
    en: { subject: 'Reset your password', heading: 'Password reset', paragraphs: ['Click the button to choose a new password. The link is valid for 30 minutes and works once.', IGNORE_EN], action: 'Choose a new password' },
  },
  change_email: {
    ar: { subject: 'أكّد عنوان بريدك الجديد', heading: 'تغيير البريد الإلكتروني', paragraphs: ['اضغط على الزر لاعتماد هذا العنوان لحسابك. الرابط صالح لمدة 24 ساعة.', IGNORE_AR], action: 'تأكيد العنوان الجديد' },
    fr: { subject: 'Confirmez votre nouvelle adresse', heading: "Changement d'adresse e-mail", paragraphs: ['Cliquez sur le bouton pour utiliser cette adresse pour votre compte. Le lien est valable 24 heures.', IGNORE_FR], action: 'Confirmer la nouvelle adresse' },
    en: { subject: 'Confirm your new address', heading: 'E-mail change', paragraphs: ['Click the button to use this address for your account. The link is valid for 24 hours.', IGNORE_EN], action: 'Confirm new address' },
  },
  password_changed: {
    ar: { subject: 'تم تغيير كلمة المرور', heading: 'تم تغيير كلمة مرورك', paragraphs: ['تم تغيير كلمة مرور حسابك للتو.', ALERT_AR] },
    fr: { subject: 'Mot de passe modifié', heading: 'Votre mot de passe a été modifié', paragraphs: ['Le mot de passe de votre compte vient d’être modifié.', ALERT_FR] },
    en: { subject: 'Password changed', heading: 'Your password was changed', paragraphs: ['The password of your account was just changed.', ALERT_EN] },
  },
  password_reset: {
    ar: { subject: 'تمت إعادة تعيين كلمة المرور', heading: 'تمت إعادة تعيين كلمة مرورك', paragraphs: ['تمت إعادة تعيين كلمة مرورك وأُغلقت كل الجلسات المفتوحة.', ALERT_AR] },
    fr: { subject: 'Mot de passe réinitialisé', heading: 'Votre mot de passe a été réinitialisé', paragraphs: ['Votre mot de passe a été réinitialisé et toutes vos sessions ont été fermées.', ALERT_FR] },
    en: { subject: 'Password reset', heading: 'Your password was reset', paragraphs: ['Your password was reset and every open session was signed out.', ALERT_EN] },
  },
  email_changed: {
    ar: { subject: 'تم تغيير بريد حسابك', heading: 'تغيّر البريد الإلكتروني لحسابك', paragraphs: ['لم يعد هذا العنوان مرتبطاً بحسابك في NUVORA.', ALERT_AR] },
    fr: { subject: 'Adresse e-mail modifiée', heading: 'L’adresse de votre compte a changé', paragraphs: ['Cette adresse n’est plus associée à votre compte NUVORA.', ALERT_FR] },
    en: { subject: 'E-mail address changed', heading: 'Your account address changed', paragraphs: ['This address is no longer linked to your NUVORA account.', ALERT_EN] },
  },
  google_linked: {
    ar: { subject: 'تم ربط حساب Google', heading: 'تم ربط حساب Google بحسابك', paragraphs: ['يمكنك الآن الدخول إلى NUVORA بحساب Google.', ALERT_AR] },
    fr: { subject: 'Compte Google associé', heading: 'Un compte Google a été associé', paragraphs: ['Vous pouvez désormais vous connecter à NUVORA avec Google.', ALERT_FR] },
    en: { subject: 'Google account linked', heading: 'A Google account was linked', paragraphs: ['You can now sign in to NUVORA with Google.', ALERT_EN] },
  },
  registration_attempt: {
    ar: { subject: 'محاولة تسجيل بعنوانك', heading: 'لديك حساب بالفعل', paragraphs: ['حاول أحدهم إنشاء حساب بهذا البريد، لكن لديك حساباً بالفعل. يمكنك الدخول أو استعادة كلمة المرور من صفحة الدخول.', IGNORE_AR] },
    fr: { subject: 'Tentative d’inscription avec votre adresse', heading: 'Vous avez déjà un compte', paragraphs: ['Quelqu’un a essayé de créer un compte avec cette adresse, mais vous en avez déjà un. Vous pouvez vous connecter ou réinitialiser votre mot de passe depuis la page de connexion.', IGNORE_FR] },
    en: { subject: 'Sign-up attempt with your address', heading: 'You already have an account', paragraphs: ['Someone tried to create an account with this address, but you already have one. You can sign in or reset your password from the sign-in page.', IGNORE_EN] },
  },
  account_deleted: {
    ar: { subject: 'تم حذف حسابك', heading: 'تم حذف حسابك', paragraphs: ['حُذف حسابك في NUVORA وبياناته الشخصية. طلباتك السابقة محفوظة لأغراض قانونية.'] },
    fr: { subject: 'Compte supprimé', heading: 'Votre compte a été supprimé', paragraphs: ['Votre compte NUVORA et ses données personnelles ont été supprimés. Vos commandes passées sont conservées pour des raisons légales.'] },
    en: { subject: 'Account deleted', heading: 'Your account was deleted', paragraphs: ['Your NUVORA account and its personal data were deleted. Past orders are kept for legal reasons.'] },
  },
  welcome: {
    ar: { subject: 'مرحباً بك في NUVORA', heading: 'تم تأكيد حسابك', paragraphs: ['شكراً لانضمامك. ستصلك العروض والكوبونات الخاصة بالأعضاء إن وافقت على ذلك من صفحة حسابك.'] },
    fr: { subject: 'Bienvenue chez NUVORA', heading: 'Votre compte est confirmé', paragraphs: ['Merci de nous avoir rejoints. Vous recevrez nos offres et coupons réservés aux membres si vous l’acceptez depuis votre compte.'] },
    en: { subject: 'Welcome to NUVORA', heading: 'Your account is confirmed', paragraphs: ['Thanks for joining. You will get member-only offers and coupons if you opt in from your account page.'] },
  },
};
