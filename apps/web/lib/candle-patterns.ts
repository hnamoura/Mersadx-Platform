export interface CandleBarInput {
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface DetectedCandlePattern {
  code: string;
  nameEn: string;
  nameAr: string;
  bull: boolean | null;
}

export const TOTAL_CANDLE_PATTERNS = 34;

/**
 * Pure 34-pattern candlestick recognizer operating sequentially on OHLC bars.
 * Returns the highest-conviction matching pattern for each bar, or null.
 */
export function detectCandlePatterns(dataList: CandleBarInput[]): Array<DetectedCandlePattern | null> {
  return dataList.map((d, i) => {
    const body = Math.abs(d.close - d.open);
    const range = Math.max(1e-9, d.high - d.low);
    const upperWick = d.high - Math.max(d.open, d.close);
    const lowerWick = Math.min(d.open, d.close) - d.low;
    const isBull = d.close >= d.open;
    const isBear = d.close < d.open;
    const p1 = i > 0 ? dataList[i - 1] : null;
    const p2 = i > 1 ? dataList[i - 2] : null;
    const p3 = i > 2 ? dataList[i - 3] : null;
    const p4 = i > 3 ? dataList[i - 4] : null;

    const p1Body = p1 ? Math.abs(p1.close - p1.open) : 0;
    const p1Range = p1 ? Math.max(1e-9, p1.high - p1.low) : 1;
    const p2Body = p2 ? Math.abs(p2.close - p2.open) : 0;

    // ── 3- & 5-Bar Multi-Candle Reversal / Continuation Patterns ────────────
    if (p1 && p2) {
      const p2Down = p2.close < p2.open && p2Body / Math.max(1e-9, p2.high - p2.low) > 0.45;
      const p2Up = p2.close > p2.open && p2Body / Math.max(1e-9, p2.high - p2.low) > 0.45;
      const midSmall = p1Body / p1Range < 0.3;
      const midDoji = p1Body / p1Range < 0.1;

      // 1. Bullish Abandoned Baby
      if (p2Down && midDoji && isBull && p1.high < p2.low && d.low > p1.high) {
        return { code: "BAB", nameEn: "Bullish Abandoned Baby", nameAr: "الطفل المهجور الصاعد", bull: true };
      }
      // 2. Bearish Abandoned Baby
      if (p2Up && midDoji && isBear && p1.low > p2.high && d.high < p1.low) {
        return { code: "SAB", nameEn: "Bearish Abandoned Baby", nameAr: "الطفل المهجور الهابط", bull: false };
      }
      // 3. Morning Doji Star
      if (p2Down && midDoji && isBull && d.close > (p2.open + p2.close) / 2) {
        return { code: "MDS", nameEn: "Morning Doji Star", nameAr: "نجمة الصباح الدوجي", bull: true };
      }
      // 4. Evening Doji Star
      if (p2Up && midDoji && isBear && d.close < (p2.open + p2.close) / 2) {
        return { code: "EDS", nameEn: "Evening Doji Star", nameAr: "نجمة المساء الدوجي", bull: false };
      }
      // 5. Morning Star
      if (p2Down && midSmall && isBull && d.close > (p2.open + p2.close) / 2) {
        return { code: "MS", nameEn: "Morning Star", nameAr: "نجمة الصباح", bull: true };
      }
      // 6. Evening Star
      if (p2Up && midSmall && isBear && d.close < (p2.open + p2.close) / 2) {
        return { code: "ES", nameEn: "Evening Star", nameAr: "نجمة المساء", bull: false };
      }
      // 7. Three White Soldiers
      if (
        p2.close > p2.open &&
        p1.close > p1.open &&
        isBull &&
        p1.close > p2.close &&
        d.close > p1.close &&
        body / range > 0.5
      ) {
        return { code: "3WS", nameEn: "Three White Soldiers", nameAr: "الجنود البيض الثلاثة", bull: true };
      }
      // 8. Three Black Crows
      if (
        p2.close < p2.open &&
        p1.close < p1.open &&
        isBear &&
        p1.close < p2.close &&
        d.close < p1.close &&
        body / range > 0.5
      ) {
        return { code: "3BC", nameEn: "Three Black Crows", nameAr: "الغربان الثلاثة", bull: false };
      }
      // 9. Three Inside Up
      if (
        p2.close < p2.open &&
        p1.close > p1.open &&
        p1.close < p2.open &&
        p1.open > p2.close &&
        isBull &&
        d.close > p2.open
      ) {
        return { code: "3IU", nameEn: "Three Inside Up", nameAr: "ثلاثية الاختراق الصاعدة", bull: true };
      }
      // 10. Three Inside Down
      if (
        p2.close > p2.open &&
        p1.close < p1.open &&
        p1.open < p2.close &&
        p1.close > p2.open &&
        isBear &&
        d.close < p2.open
      ) {
        return { code: "3ID", nameEn: "Three Inside Down", nameAr: "ثلاثية الاختراق الهابطة", bull: false };
      }
      // 11. Three Outside Up
      if (
        p2.close < p2.open &&
        p1.close > p1.open &&
        p1.close > p2.open &&
        p1.open < p2.close &&
        isBull &&
        d.close > p1.close
      ) {
        return { code: "3OU", nameEn: "Three Outside Up", nameAr: "ابتلاع مؤكد صاعد", bull: true };
      }
      // 12. Three Outside Down
      if (
        p2.close > p2.open &&
        p1.close < p1.open &&
        p1.open > p2.close &&
        p1.close < p2.open &&
        isBear &&
        d.close < p1.close
      ) {
        return { code: "3OD", nameEn: "Three Outside Down", nameAr: "ابتلاع مؤكد هابط", bull: false };
      }
      // 13. Bullish Tasuki Gap
      if (
        p2.close > p2.open &&
        p1.close > p1.open &&
        p1.low > p2.high &&
        isBear &&
        d.open < p1.close &&
        d.open > p1.open &&
        d.close > p2.close
      ) {
        return { code: "BTG", nameEn: "Upside Tasuki Gap", nameAr: "فجوة تاسوكي الصاعدة", bull: true };
      }
    }

    if (p1 && p2 && p3 && p4) {
      // 14. Rising Three Methods
      if (
        p4.close > p4.open &&
        p4.close - p4.open > 0 &&
        p3.close < p4.high &&
        p2.close < p4.high &&
        p1.close < p4.high &&
        p3.low > p4.low &&
        p1.low > p4.low &&
        isBull &&
        d.close > p4.close
      ) {
        return { code: "R3M", nameEn: "Rising Three Methods", nameAr: "الطرق الثلاث الصاعدة", bull: true };
      }
      // 15. Falling Three Methods
      if (
        p4.close < p4.open &&
        p3.high < p4.high &&
        p1.high < p4.high &&
        p3.close > p4.low &&
        p1.close > p4.low &&
        isBear &&
        d.close < p4.close
      ) {
        return { code: "F3M", nameEn: "Falling Three Methods", nameAr: "الطرق الثلاث الهابطة", bull: false };
      }
    }

    // ── Two-Candle Patterns ────────────────────────────────────────────────
    if (p1) {
      const p1Mid = (p1.open + p1.close) / 2;
      // 16. Bullish Kicking
      if (p1.close < p1.open && p1Body / p1Range > 0.7 && isBull && body / range > 0.7 && d.open > p1.open) {
        return { code: "BK", nameEn: "Bullish Kicking", nameAr: "الركلة الصاعدة", bull: true };
      }
      // 17. Bearish Kicking
      if (p1.close > p1.open && p1Body / p1Range > 0.7 && isBear && body / range > 0.7 && d.open < p1.open) {
        return { code: "SK", nameEn: "Bearish Kicking", nameAr: "الركلة الهابطة", bull: false };
      }
      // 18. Bullish Engulfing
      if (p1.close < p1.open && isBull && d.close >= p1.open && d.open <= p1.close && body > p1Body) {
        return { code: "BE", nameEn: "Bullish Engulfing", nameAr: "ابتلاع شرائي", bull: true };
      }
      // 19. Bearish Engulfing
      if (p1.close > p1.open && isBear && d.open >= p1.close && d.close <= p1.open && body > p1Body) {
        return { code: "SE", nameEn: "Bearish Engulfing", nameAr: "ابتلاع بيعي", bull: false };
      }
      // 20. Piercing Line
      if (p1.close < p1.open && isBull && d.open < p1.low && d.close > p1Mid && d.close < p1.open) {
        return { code: "PL", nameEn: "Piercing Line", nameAr: "الخط الثاقب", bull: true };
      }
      // 21. Dark Cloud Cover
      if (p1.close > p1.open && isBear && d.open > p1.high && d.close < p1Mid && d.close > p1.open) {
        return { code: "DC", nameEn: "Dark Cloud Cover", nameAr: "الغطاء السحابي الداكن", bull: false };
      }
      // 22. Bullish Harami Cross
      if (p1.close < p1.open && p1Body / p1Range > 0.5 && body / range < 0.1 && d.high <= p1.open && d.low >= p1.close) {
        return { code: "BHC", nameEn: "Bullish Harami Cross", nameAr: "صليب هارامي صاعد", bull: true };
      }
      // 23. Bearish Harami Cross
      if (p1.close > p1.open && p1Body / p1Range > 0.5 && body / range < 0.1 && d.high <= p1.close && d.low >= p1.open) {
        return { code: "SHC", nameEn: "Bearish Harami Cross", nameAr: "صليب هارامي هابط", bull: false };
      }
      // 24. Bullish Harami
      if (p1.close < p1.open && isBull && d.close < p1.open && d.open > p1.close && body < p1Body * 0.6) {
        return { code: "BH", nameEn: "Bullish Harami", nameAr: "هارامي صاعد", bull: true };
      }
      // 25. Bearish Harami
      if (p1.close > p1.open && isBear && d.open < p1.close && d.close > p1.open && body < p1Body * 0.6) {
        return { code: "SH", nameEn: "Bearish Harami", nameAr: "هارامي هابط", bull: false };
      }
      // 26. Tweezer Bottom
      if (p1.close < p1.open && isBull && Math.abs(d.low - p1.low) / range < 0.08 && body / range > 0.25) {
        return { code: "TB", nameEn: "Tweezer Bottom", nameAr: "ملقط القاع", bull: true };
      }
      // 27. Tweezer Top
      if (p1.close > p1.open && isBear && Math.abs(d.high - p1.high) / range < 0.08 && body / range > 0.25) {
        return { code: "TT", nameEn: "Tweezer Top", nameAr: "ملقط القمة", bull: false };
      }
    }

    // ── Single-Candle Patterns (remaining to 34 distinct patterns) ─────────
    const bodyRatio = body / range;
    if (bodyRatio < 0.1) {
      // 28. Dragonfly Doji
      if (lowerWick > range * 0.6 && upperWick < range * 0.12) {
        return { code: "DD", nameEn: "Dragonfly Doji", nameAr: "دوجي اليعسوب", bull: true };
      }
      // 29. Gravestone Doji
      if (upperWick > range * 0.6 && lowerWick < range * 0.12) {
        return { code: "GD", nameEn: "Gravestone Doji", nameAr: "دوجي شاهد القبر", bull: false };
      }
      // 30. Doji / Long-Legged Doji
      return { code: "D", nameEn: "Doji", nameAr: "شمعة دوجي", bull: null };
    }
    // 31. Hammer
    if (lowerWick > body * 2 && upperWick <= Math.max(body * 0.6, range * 0.15) && bodyRatio < 0.38) {
      return { code: "H", nameEn: "Hammer", nameAr: "المطرقة", bull: true };
    }
    // 32. Shooting Star / Inverted Hammer
    if (upperWick > body * 2 && lowerWick <= Math.max(body * 0.6, range * 0.15) && bodyRatio < 0.38) {
      return isBear
        ? { code: "SS", nameEn: "Shooting Star", nameAr: "الشهاب الساقط", bull: false }
        : { code: "IH", nameEn: "Inverted Hammer", nameAr: "المطرقة المقلوبة", bull: true };
    }
    // 33. Bullish / Bearish Marubozu
    if (bodyRatio > 0.88 && upperWick < range * 0.06 && lowerWick < range * 0.06) {
      return isBull
        ? { code: "BM", nameEn: "Bullish Marubozu", nameAr: "ماروبوزو صاعد", bull: true }
        : { code: "SM", nameEn: "Bearish Marubozu", nameAr: "ماروبوزو هابط", bull: false };
    }
    // 34. Spinning Top
    if (bodyRatio < 0.28 && upperWick > body && lowerWick > body) {
      return { code: "ST", nameEn: "Spinning Top", nameAr: "القمة الدوارة", bull: null };
    }

    return null;
  });
}
