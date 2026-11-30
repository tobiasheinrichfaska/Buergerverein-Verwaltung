import { describe, expect, it } from 'vitest';
import { TAG_MS, fristStand } from '../../../src/logic/geraete/frist';

const t0 = Date.UTC(2026, 10, 1, 12);
const nach = (tage: number, extra = 0) => t0 + tage * TAG_MS + extra;

describe('fristStand', () => {
  it('fresh contact → ok', () => {
    const s = fristStand(t0, nach(0), nach(0), nach(0));
    expect(s).toMatchObject({ art: 'ok', tage: 0, restTage: 10 });
  });
  it('day 6 (and 6 days 23 h) is still ok', () => {
    expect(fristStand(t0, nach(6, TAG_MS - 1), nach(6), t0).art).toBe('ok');
  });
  it('day 7 warns with 3 days left', () => {
    const s = fristStand(t0, nach(7), nach(7), t0);
    expect(s).toMatchObject({ art: 'warnung', tage: 7, restTage: 3 });
    expect(s.grund).toContain('In 3 Tagen werden die Daten');
  });
  it('day 9 warns, singular', () => {
    const s = fristStand(t0, nach(9), nach(9), t0);
    expect(s).toMatchObject({ art: 'warnung', restTage: 1 });
    expect(s.grund).toContain('In 1 Tag werden die Daten');
  });
  it('9 days 23 h is still a warning, day 10 locks', () => {
    expect(fristStand(t0, nach(9, TAG_MS - 1), nach(9), t0).art).toBe('warnung');
    expect(fristStand(t0, nach(10), nach(10), t0)).toMatchObject({
      art: 'loeschen',
      anlass: 'karenz',
      tage: 10,
      restTage: 0,
    });
  });
  it('long offline stays locked', () => {
    expect(fristStand(t0, nach(40), nach(40), t0)).toMatchObject({ art: 'loeschen', tage: 40 });
  });
  it('device clock set back is locked even with a fresh contact', () => {
    const s = fristStand(t0, nach(1), nach(0), nach(1));
    expect(s).toMatchObject({ art: 'loeschen', anlass: 'uhr' });
    expect(s.grund).toContain('zurückgestellt');
  });
  it('a set-back clock seen once keeps the lock until server contact, even when the clock is right again', () => {
    const k = 0;
    const jetzt = 2 * 24 * 3_600_000;
    expect(fristStand(k, jetzt, jetzt, 3 * 24 * 3_600_000).art).toBe('loeschen');
    // clock right again, flag kept by the device
    const spaeter = 4 * 24 * 3_600_000;
    expect(fristStand(k, spaeter, spaeter, 3 * 24 * 3_600_000).art).toBe('ok');
    expect(
      fristStand(k, spaeter, spaeter, 3 * 24 * 3_600_000, { uhrZurueckGesehen: true }).art,
    ).toBe('loeschen');
  });
  it('clock equal to last use is fine', () => {
    expect(fristStand(t0, nach(1), nach(1), nach(1)).art).toBe('ok');
  });
  it('day 11 and later delete without asking', () => {
    expect(fristStand(t0, nach(11), nach(11), t0)).toMatchObject({
      art: 'loeschen',
      anlass: 'karenz',
      tage: 11,
    });
  });
  it('blocked by the server: delete the data', () => {
    const s = fristStand(t0, nach(0), nach(0), t0, { gesperrtVomServer: true });
    expect(s).toMatchObject({ art: 'loeschen', anlass: 'server' });
    expect(s.grund).toContain('Daten auf diesem Gerät werden gelöscht');
  });
  it('never in contact → delete; server time before contact does not give negative days', () => {
    expect(fristStand(undefined, nach(0), nach(0), undefined).art).toBe('loeschen');
    expect(fristStand(nach(2), nach(0), nach(0), undefined)).toMatchObject({ art: 'ok', tage: 0 });
  });
});
