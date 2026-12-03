import { BRANCH_LIST, STEM_LIST } from "./characters";
import type { Pillar } from "./types";

function mod(value: number, size: number) {
  return ((value % size) + size) % size;
}

export function yearPillar(year: number): Pillar {
  return {
    stem: STEM_LIST[mod(year - 4, 10)],
    branch: BRANCH_LIST[mod(year - 4, 12)],
  };
}

// 오호둔. 인월 천간: 갑·기→병, 을·경→무, 병·신→경, 정·임→임, 무·계→갑.
const TIGER_STEM_INDEX = [2, 4, 6, 8, 0, 2, 4, 6, 8, 0];

export function monthPillar(yearStem: string, monthBranch: string): Pillar {
  const yearIndex = STEM_LIST.indexOf(yearStem as (typeof STEM_LIST)[number]);
  const branchIndex = BRANCH_LIST.indexOf(
    monthBranch as (typeof BRANCH_LIST)[number],
  );
  if (yearIndex < 0 || branchIndex < 0) {
    throw new Error("Unknown month pillar character");
  }
  const offset = mod(branchIndex - 2, 12);
  const stemIndex = mod(TIGER_STEM_INDEX[yearIndex] + offset, 10);
  return {
    stem: STEM_LIST[stemIndex],
    branch: BRANCH_LIST[branchIndex],
  };
}

// 오서둔. 자시 천간: 갑·기→갑, 을·경→병, 병·신→무, 정·임→경, 무·계→임.
const RAT_STEM_INDEX = [0, 2, 4, 6, 8, 0, 2, 4, 6, 8];

export function hourBranchIndex(hour: number) {
  if (hour >= 23) return 0;
  return Math.floor((hour + 1) / 2);
}

export function hourPillar(dayStem: string, hour: number): Pillar {
  const dayIndex = STEM_LIST.indexOf(dayStem as (typeof STEM_LIST)[number]);
  if (dayIndex < 0) {
    throw new Error("Unknown day stem");
  }
  const branchIndex = hourBranchIndex(hour);
  const stemIndex = mod(RAT_STEM_INDEX[dayIndex] + branchIndex, 10);
  return {
    stem: STEM_LIST[stemIndex],
    branch: BRANCH_LIST[branchIndex],
  };
}
