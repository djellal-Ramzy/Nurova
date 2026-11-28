/**
 * How many SMS a text costs. GSM-7 holds 160 characters (153 per part when
 * split); anything outside it, Arabic included, goes as UCS-2: 70 characters
 * (67 per part). Characters of the GSM-7 extension table count twice.
 */
export type SmsEncoding = 'GSM-7' | 'UCS-2';
export type SmsSegments = { encoding: SmsEncoding; units: number; segments: number };

const GSM_SINGLE = 160;
const GSM_PART = 153;
const UCS_SINGLE = 70;
const UCS_PART = 67;
const EXTENSION_WEIGHT = 2;

const GSM_BASIC = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
);
const GSM_EXTENSION = new Set('^{}\\[~]|€\f');

const isGsm = (character: string): boolean => GSM_BASIC.has(character) || GSM_EXTENSION.has(character);

/** UCS-2 counts UTF-16 code units: an emoji takes two. */
const ucsUnits = (text: string): number => text.length;

export const smsSegments = (text: string): SmsSegments => {
  const characters = [...text];
  if (characters.every(isGsm)) {
    const units = characters.reduce((total, character) => total + (GSM_EXTENSION.has(character) ? EXTENSION_WEIGHT : 1), 0);
    return { encoding: 'GSM-7', units, segments: partsOf(units, GSM_SINGLE, GSM_PART) };
  }
  const units = ucsUnits(text);
  return { encoding: 'UCS-2', units, segments: partsOf(units, UCS_SINGLE, UCS_PART) };
};

/** One message up to `single` units; longer ones are split in parts of `part` units. */
const partsOf = (units: number, single: number, part: number): number => {
  if (units === 0) return 0;
  if (units <= single) return 1;
  return Math.ceil(units / part);
};
