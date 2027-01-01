import { describe, expect, it } from 'vitest';
import {
  buildPropImagePrompt,
  checkAnswer,
  computeAnswerSlotCount,
  computeEffectiveElapsedMs,
  computeRemainingSeconds,
  computeStageScore,
  exportLeaderboardCsv,
  generateCode,
  normalizeAnswer,
  recordWrongAnswer,
  sortLeaderboard,
} from '../gameLogic';
import type { LeaderboardEntry, MatchOptions, RoomSession } from '../../types/domain';

const defaultMatch: MatchOptions = {
  ignoreCase: true,
  ignoreWhitespace: true,
  normalizeFullWidth: true,
  ignorePunctuation: true,
};

it('freezes the remaining time at the recorded end, excluding pauses even when viewed later', () => {
  const room = { startedAt: new Date(0).toISOString(), endedAt: new Date(35000).toISOString(),
    pausedAt: null, totalPausedMs: 10000, timeLimitSec: 60 };
  expect(computeRemainingSeconds(room, 35000)).toBe(35);
  expect(computeRemainingSeconds(room, 90000)).toBe(35);
});

describe('normalizeAnswer & checkAnswer', () => {
  it('normalizes case, whitespace, fullwidth chars, and punctuation', () => {
    expect(normalizeAnswer(' １９２８年！ ', defaultMatch)).toBe('1928年');
    expect(checkAnswer('  ＡbＣ - 123 ', ['abc123'], defaultMatch, 'PASSWORD')).toBe(true);
    expect(checkAnswer('昭和三年', ['1928', '1928年', '昭和三年'], defaultMatch, 'PASSWORD')).toBe(true);
    expect(checkAnswer('1930', ['1928', '1928年'], defaultMatch, 'PASSWORD')).toBe(false);
  });

  it('handles multi-choice answers independent of order', () => {
    expect(checkAnswer(['B', 'A'], ['a', 'b'], defaultMatch, 'MULTI_CHOICE')).toBe(true);
    expect(checkAnswer(['A'], ['a', 'b'], defaultMatch, 'MULTI_CHOICE')).toBe(false);
  });
});

describe('computeAnswerSlotCount', () => {
  it('shows no slot hint after removing the last answer even with a previous override', () => {
    expect(computeAnswerSlotCount([], 6)).toMatchObject({ slotCount: 0, maxAcceptedLength: 0 });
    expect(computeAnswerSlotCount(['  ']).slotCount).toBe(0);
  });

  it('counts Unicode characters safely and detects mismatches', () => {
    const res = computeAnswerSlotCount(['1928', '1928年', '昭和三年']);
    expect(res.slotCount).toBe(4);
    expect(res.maxAcceptedLength).toBe(5);
    expect(res.hasLengthMismatch).toBe(true);
    expect(res.allowOverflow).toBe(true);
  });

  it('honors host override slot count', () => {
    const res = computeAnswerSlotCount(['1928'], 6);
    expect(res.slotCount).toBe(6);
    expect(res.hasLengthMismatch).toBe(true);
  });

  it('reports no mismatch when all alternatives match length', () => {
    const res = computeAnswerSlotCount(['圖書館', '音樂廳']);
    expect(res.slotCount).toBe(3);
    expect(res.hasLengthMismatch).toBe(false);
    expect(res.allowOverflow).toBe(false);
  });
});

describe('computeStageScore', () => {
  it('adds first blood and subtracts both hint types without extra deductions or clamping', () => {
    expect(
      computeStageScore({
        baseScore: 100,
        firstBloodBonus: 20,
        isFirstBlood: true,
        puzzlePenalty: 15,
        routePenalty: 10,
      })
    ).toBe(95);

    expect(
      computeStageScore({
        baseScore: 50,
        firstBloodBonus: 0,
        isFirstBlood: false,
        puzzlePenalty: 80,
        routePenalty: 0,
      })
    ).toBe(-30);
  });
});

describe('computeEffectiveElapsedMs', () => {
  it('subtracts accumulated pause duration', () => {
    const room = {
      startedAt: '2026-12-31T00:00:00.000Z',
      pausedAt: null,
      totalPausedMs: 60_000,
      endedAt: '2026-12-31T00:10:00.000Z',
    };
    expect(computeEffectiveElapsedMs(room)).toBe(540_000);
  });
});

describe('sortLeaderboard', () => {
  it('orders completed first, then score desc, then elapsed asc', () => {
    const base: LeaderboardEntry = {
      participantId: 'a',
      name: 'A',
      memberNames: ['A'],
      clearedCount: 5,
      totalRequired: 5,
      isCompleted: true,
      totalScore: 500,
      scoreAdjustment: 0,
      completionBonusEarned: 50,
      effectiveElapsedMs: 600_000,
      lastClearedAt: '2026-12-31T00:10:00.000Z',
      totalWrongAttempts: 0,
      totalHintsUnlocked: 0,
    };
    const sorted = sortLeaderboard([
      { ...base, participantId: 'incomplete', isCompleted: false, clearedCount: 4, totalScore: 999 },
      { ...base, participantId: 'slow', totalScore: 500, effectiveElapsedMs: 900_000 },
      { ...base, participantId: 'fast', totalScore: 500, effectiveElapsedMs: 400_000 },
      { ...base, participantId: 'top', totalScore: 540, effectiveElapsedMs: 700_000 },
    ]);
    expect(sorted.map((e) => e.participantId)).toEqual(['top', 'fast', 'slow', 'incomplete']);
  });
});

describe('generateCode & cooldown', () => {
  it('excludes ambiguous characters 0, O, 1, I, L', () => {
    for (let i = 0; i < 40; i++) {
      expect(generateCode(6)).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    }
  });

  it('discards a legacy streak on expiry even when the saved blueprint used progressive cooldowns', () => {
    const config = { cooldownThreshold: 3, cooldownSeconds: 20, progressiveCooldown: true, stuckAlertMinutes: 8 };
    const now = Date.now();
    const progress = { wrongAttempts: 6, consecutiveWrong: 6, cooldownUntil: new Date(now).toISOString() };
    expect(recordWrongAnswer(progress, config, now)).toMatchObject({ remainingAttemptsBeforeCooldown: 2, cooldownUntil: null });
    expect(progress).toMatchObject({ wrongAttempts: 7, consecutiveWrong: 1 });
    expect(recordWrongAnswer(progress, config, now).remainingAttemptsBeforeCooldown).toBe(1);
    expect(recordWrongAnswer(progress, config, now).cooldownUntil).toBe(new Date(now + 20_000).toISOString());
  });
});

describe('buildPropImagePrompt & CSV export', () => {
  it('adds blank-zone anti-garbled-text instruction for overlay posters', () => {
    const { promptEn } = buildPropImagePrompt(
      {
        title: '百年校史泛黃平面圖',
        usageType: 'PRINTABLE_POSTER',
        clueSpec: ['clock showing 4:15', 'three red birds'],
        aspectRatio: '3:4',
        textOverlayMode: 'BLANK_ZONE_OVERLAY',
        overlayText: '藏書編號 1928',
      },
      { themeId: 'campus', styleAnchor: 'cream paper field journal', targetAudience: '國小高年級' },
      'natural'
    );
    expect(promptEn).toContain('blank parchment');
    expect(promptEn).toContain('Do NOT generate any letters');
    expect(promptEn).toContain('cream paper field journal');
  });

  it('includes UTF-8 BOM in exported CSV', () => {
    const csv = exportLeaderboardCsv({} as RoomSession, []);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('排名');
  });
});
