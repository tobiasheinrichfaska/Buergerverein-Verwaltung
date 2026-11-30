import {
  TYP,
  festeLaenge,
  wertLesen,
  type Spaltentyp,
} from '../../../../src/logic/import/bak/typen';

const t = (typ: number, laenge = 0, praezision = 0, skala = 0): Spaltentyp => ({
  typ,
  laenge,
  praezision,
  skala,
});
const b = (...x: number[]) => new Uint8Array(x);
const le = (v: bigint, n: number) => {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = Number((v >> BigInt(8 * i)) & 0xffn);
  return out;
};

describe('column types', () => {
  it('integers; bigint beyond the safe range as text', () => {
    expect(wertLesen(b(0xff), t(TYP.tinyint))).toBe(255);
    expect(wertLesen(b(0xfe, 0xff), t(TYP.smallint))).toBe(-2);
    expect(wertLesen(le(-5n, 4), t(TYP.int))).toBe(-5);
    expect(wertLesen(le(42n, 8), t(TYP.bigint))).toBe(42);
    expect(wertLesen(le(2n ** 62n, 8), t(TYP.bigint))).toBe('4611686018427387904');
  });

  it('decimal and money exact, also negative', () => {
    // decimal(9,2): sign byte (1 = positive) and the unscaled value
    expect(wertLesen(new Uint8Array([1, ...le(123456n, 4)]), t(TYP.decimal, 5, 9, 2))).toBe(
      '1234.56',
    );
    expect(wertLesen(new Uint8Array([0, ...le(5n, 4)]), t(TYP.numeric, 5, 9, 2))).toBe('-0.05');
    expect(wertLesen(le(14315000n, 8), t(TYP.money, 8))).toBe('1431.5000');
    expect(wertLesen(le(-1n & ((1n << 64n) - 1n), 8), t(TYP.money, 8))).toBe('-0.0001');
    expect(wertLesen(le(25000n, 4), t(TYP.smallmoney, 4))).toBe('2.5000');
  });

  it('dates and times', () => {
    // datetime: 1/300 s since midnight, then days since 1900-01-01
    const dt = new Uint8Array([...le(300n * 3661n, 4), ...le(45000n, 4)]);
    expect(wertLesen(dt, t(TYP.datetime, 8))).toBe('2023-03-17T01:01:01');
    expect(wertLesen(new Uint8Array([...le(61n, 2), ...le(1n, 2)]), t(TYP.smalldatetime, 4))).toBe(
      '1900-01-02T01:01:00',
    );
    // date: days since 0001-01-01 (3 bytes); 2000-01-01 = 730119
    expect(wertLesen(le(730119n, 3), t(TYP.date, 3))).toBe('2000-01-01');
    // datetime2(7): 5 bytes of 100 ns since midnight, then 3 bytes of days
    const d2 = new Uint8Array([...le(12_345_678n + 10_000_000n * 3600n, 5), ...le(730119n, 3)]);
    expect(wertLesen(d2, t(TYP.datetime2, 8, 27, 7))).toBe('2000-01-01T01:00:01.2345678');
    // trailing zeros stay (SQL Server's JSON gives `.5500000`, before the reader gave `.55`); a zero
    // fraction is left out
    const d2b = new Uint8Array([...le(5_500_000n + 10_000_000n * 3600n, 5), ...le(730119n, 3)]);
    expect(wertLesen(d2b, t(TYP.datetime2, 8, 27, 7))).toBe('2000-01-01T01:00:00.5500000');
    const d2c = new Uint8Array([...le(10_000_000n * 3600n, 5), ...le(730119n, 3)]);
    expect(wertLesen(d2c, t(TYP.datetime2, 8, 27, 7))).toBe('2000-01-01T01:00:00');
    expect(festeLaenge(t(TYP.datetime2, 8, 27, 7))).toBe(8);
    expect(festeLaenge(t(TYP.datetime2, 6, 19, 0))).toBe(6);
    expect(wertLesen(le(36000n * 100n + 5n, 4), t(TYP.time, 4, 12, 3))).toBe('01:00:00.005');
  });

  it('text: nvarchar UTF-16, varchar Windows-1252, binary as hex, GUID in its mixed order', () => {
    expect(wertLesen(new Uint8Array([0x4d, 0, 0xfc, 0, 0x6c, 0]), t(TYP.nvarchar, -1))).toBe('Mül');
    expect(wertLesen(b(0x4d, 0xfc, 0x80), t(TYP.varchar, 50))).toBe('Mü€');
    expect(wertLesen(b(0x00, 0xab), t(TYP.varbinary, -1))).toBe('00ab');
    const guid = b(
      0x5c,
      0xa2,
      0xbd,
      0xcf,
      0x71,
      0xdf,
      0xa7,
      0x47,
      0xb8,
      0x1b,
      0x64,
      0xee,
      0x16,
      0x1a,
      0xa3,
      0x7c,
    );
    expect(wertLesen(guid, t(TYP.uniqueidentifier, 16))).toBe(
      'cfbda25c-df71-47a7-b81b-64ee161aa37c',
    );
  });

  it('an unknown type is refused, not guessed', () => {
    expect(() => wertLesen(b(1), t(200))).toThrow(/unbekannt/);
  });
});
