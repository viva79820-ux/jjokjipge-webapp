declare module "lunar-javascript" {
  interface LunarSolarDate {
    getYear(): number;
    getMonth(): number;
    getDay(): number;
    getHour(): number;
    getMinute(): number;
    getSecond(): number;
    getLunar(): LunarDate;
  }

  interface LunarDate {
    getSolar(): LunarSolarDate;
    getDayInGanZhi(): string;
    getJieQiTable(): Record<string, LunarSolarDate>;
  }

  interface LunarYearData {
    getLeapMonth(): number;
    getJieQiJulianDays(): number[];
  }

  export const Solar: {
    fromYmd(year: number, month: number, day: number): LunarSolarDate;
    fromJulianDay(julianDay: number): LunarSolarDate;
  };

  export const Lunar: {
    fromYmd(year: number, month: number, day: number): LunarDate;
  };

  export const LunarYear: {
    fromYear(year: number): LunarYearData;
  };
}
