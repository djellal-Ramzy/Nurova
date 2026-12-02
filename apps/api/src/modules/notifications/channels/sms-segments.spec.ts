import { smsSegments } from './sms-segments.js';

const GSM_SINGLE = 160;
const GSM_PART = 153;
const UCS_SINGLE = 70;
const UCS_PART = 67;
const TWO = 2;
const THREE = 3;

describe('smsSegments', () => {
  it('plain Latin text is GSM-7: 160 in one message, 153 per part after that', () => {
    expect(smsSegments('a'.repeat(GSM_SINGLE))).toEqual({ encoding: 'GSM-7', units: GSM_SINGLE, segments: 1 });
    expect(smsSegments('a'.repeat(GSM_SINGLE + 1))).toEqual({ encoding: 'GSM-7', units: GSM_SINGLE + 1, segments: TWO });
    expect(smsSegments('a'.repeat(GSM_PART * TWO + 1)).segments).toBe(THREE);
  });

  it('extension characters (€, brackets) count twice', () => {
    expect(smsSegments('€[]')).toEqual({ encoding: 'GSM-7', units: 6, segments: 1 });
  });

  it('Arabic goes as UCS-2: 70 in one message, 67 per part', () => {
    expect(smsSegments('ب'.repeat(UCS_SINGLE))).toEqual({ encoding: 'UCS-2', units: UCS_SINGLE, segments: 1 });
    expect(smsSegments('ب'.repeat(UCS_SINGLE + 1)).segments).toBe(TWO);
    expect(smsSegments('ب'.repeat(UCS_PART * TWO + 1)).segments).toBe(THREE);
  });

  it('one Arabic letter in a French text switches the whole message to UCS-2', () => {
    expect(smsSegments('Commande NV-2026-000123 confirmée. شكرًا').encoding).toBe('UCS-2');
  });

  it('an empty text costs nothing', () => {
    expect(smsSegments('')).toEqual({ encoding: 'GSM-7', units: 0, segments: 0 });
  });
});
