import { clamp, isFiniteNumber, roundToIncrement, safeDivide, toFinite } from './safety';

describe('@mezo/progression safety', () => {
  describe('clamp', () => {
    it.each<[string, number, number, number, number]>([
      ['returns the value when already in range', 5, 0, 10, 5],
      ['clamps below the range up to min', -3, 0, 10, 0],
      ['clamps above the range down to max', 42, 0, 10, 10],
      ['keeps a value sitting on the lower bound', 0, 0, 10, 0],
      ['keeps a value sitting on the upper bound', 10, 0, 10, 10],
      ['treats NaN as the lower bound (no NaN escapes the engine)', Number.NaN, 2, 8, 2],
      ['collapses +Infinity onto max', Number.POSITIVE_INFINITY, 0, 10, 10],
      ['collapses -Infinity onto min', Number.NEGATIVE_INFINITY, 0, 10, 0],
      ['applies the upper bound last when min > max', 5, 10, 0, 0],
      ['keeps max winning when the value sits above an inverted min > max range', 50, 10, 0, 0],
      ['supports fully negative ranges', -7, -10, -5, -7],
    ])('%s', (_label, value, min, max, expected) => {
      expect(clamp(value, min, max)).toBe(expected);
    });
  });

  describe('isFiniteNumber', () => {
    it.each<[string, unknown, boolean]>([
      ['accepts a finite number', 3.14, true],
      ['accepts zero', 0, true],
      ['accepts a negative number', -42, true],
      ['rejects NaN', Number.NaN, false],
      ['rejects +Infinity', Number.POSITIVE_INFINITY, false],
      ['rejects -Infinity', Number.NEGATIVE_INFINITY, false],
      ['rejects a numeric string', '5', false],
      ['rejects null', null, false],
      ['rejects undefined', undefined, false],
      ['rejects an object', {}, false],
    ])('%s', (_label, value, expected) => {
      expect(isFiniteNumber(value)).toBe(expected);
    });
  });

  describe('toFinite', () => {
    it.each<[string, number, number, number]>([
      ['passes a finite value through', 12.5, 0, 12.5],
      ['passes zero through', 0, 99, 0],
      ['replaces NaN with the fallback', Number.NaN, 7, 7],
      ['replaces +Infinity with the fallback', Number.POSITIVE_INFINITY, 7, 7],
      ['replaces -Infinity with the fallback', Number.NEGATIVE_INFINITY, 7, 7],
    ])('%s', (_label, value, fallback, expected) => {
      expect(toFinite(value, fallback)).toBe(expected);
    });

    it('defaults the fallback to 0', () => {
      expect(toFinite(Number.NaN)).toBe(0);
    });
  });

  describe('safeDivide', () => {
    it.each<[string, number, number, number, number]>([
      ['divides two finite numbers', 10, 2, 0, 5],
      ['returns the fallback on divide-by-zero', 1, 0, -1, -1],
      ['returns the fallback when the numerator is NaN', Number.NaN, 2, 3, 3],
      ['returns the fallback when the denominator is +Infinity', 5, Number.POSITIVE_INFINITY, 3, 3],
      ['returns the fallback when the denominator is -Infinity', 5, Number.NEGATIVE_INFINITY, 3, 3],
      ['returns the fallback when the numerator is +Infinity', Number.POSITIVE_INFINITY, 2, 3, 3],
      ['returns the fallback when the denominator is NaN', 5, Number.NaN, 3, 3],
      [
        'returns the fallback when a finite division overflows to Infinity',
        Number.MAX_VALUE,
        Number.MIN_VALUE,
        -1,
        -1,
      ],
      ['supports negative results', -9, 3, 0, -3],
    ])('%s', (_label, numerator, denominator, fallback, expected) => {
      expect(safeDivide(numerator, denominator, fallback)).toBe(expected);
    });

    it('defaults the fallback to 0 when the division is undefined', () => {
      expect(safeDivide(1, 0)).toBe(0);
    });
  });

  describe('roundToIncrement', () => {
    it.each<[string, number, number, number]>([
      ['rounds down to the nearest 2.5 kg', 101, 2.5, 100],
      ['rounds up to the nearest 2.5 kg', 104, 2.5, 105],
      ['rounds half up to the nearest 2.0 kg', 21, 2, 22],
      ['leaves an exact multiple unchanged', 100, 2.5, 100],
      ['rounds zero to zero', 0, 2.5, 0],
      ['rounds onto a 1.0 kg pin', 7.4, 1, 7],
      ['returns the value unrounded when increment is zero', 100, 0, 100],
      ['returns the value unrounded when increment is negative', 100, -2.5, 100],
      ['sanitises a NaN value to 0 before rounding', Number.NaN, 2.5, 0],
      ['returns the value when increment is +Infinity', 100, Number.POSITIVE_INFINITY, 100],
      ['returns the value when increment is -Infinity', 100, Number.NEGATIVE_INFINITY, 100],
      ['returns the value when increment is NaN', 100, Number.NaN, 100],
    ])('%s', (_label, value, increment, expected) => {
      expect(roundToIncrement(value, increment)).toBe(expected);
    });
  });
});
