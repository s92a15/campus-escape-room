import { offlineKit, type OfflineKit, type PlayAction } from '../lib/contracts';
import { computeEffectiveElapsedMs, computeRemainingSeconds, computeStageScore, getCooldownDurationSec, isStageUnlockedForParticipant, normalizeAnswer, sortLeaderboard } from '../lib/gameLogic';
import type { PlayerSessionState, RoomSession } from '../types/domain';

async function digest(room: string, stage: string, value: string) {
  const bytes = new TextEncoder().encode(`${room}:${stage}:${value}`);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function makeOfflineKit(room: RoomSession): Promise<OfflineKit> {
  return offlineKit.parse(await Promise.all(room.blueprintSnapshot.stages.map(async stage => {
    const normalize = (value: string) => normalizeAnswer(value, stage.matchOptions);
    const hash = (value: string) => digest(room.id, stage.id, value);
    return {
      ...stage,
      arrivalDigest: await hash(stage.arrivalMode === 'QR_CODE' ? stage.arrivalToken : normalize(stage.arrivalCode)),
      answerDigests: await Promise.all(stage.acceptedAnswers.map(normalize).filter(Boolean).map(hash)),
    };
  })));
}

export async function applyPlayAction(previous: PlayerSessionState, kit: OfflineKit, action: PlayAction, now: number) {
  const state = structuredClone(previous);
  const { room, stages } = state;
  const stage = stages.find(item => item.id === action.stageId);
  const rule = kit.find(item => item.id === action.stageId);
  if (!stage || !rule || stage.status === 'LOCKED') throw new Error('此關尚未解鎖。');
  if (room.status !== 'PLAYING' || !computeRemainingSeconds(room, now)) throw new Error('目前不在遊戲時間內。');
  if (room.playMode === 'TEAM') {
    if (!state.player.teamId) throw new Error('請等待主持人分組。');
    if (!room.allowSplitTeam && stages.some(item => item !== stage && ['NAVIGATING', 'SOLVING'].includes(item.status))) {
      throw new Error('本場不可分頭挑戰，請先與隊友完成進行中的關卡。');
    }
  }
  const result = (ok: boolean, message: string) => ({ state, ok, message });
  const iso = new Date(now).toISOString();
  const hash = (value: string) => digest(room.id, action.stageId, value);
  const normalize = (value: string) => normalizeAnswer(value, rule.matchOptions);
  if (stage.status === 'CLEARED') return result(true, '本關已通關！');
  switch (action.type) {
    case 'select':
      if (stage.status === 'AVAILABLE') stage.status = 'NAVIGATING';
      stage.routeRiddle = rule.routeRiddle;
      stage.routeRiddleImageUrl = rule.routeRiddleImageUrl;
      return result(true, '已選取關卡');
    case 'arrive': {
      const qr = stage.arrivalMode === 'QR_CODE';
      const proof = qr ? action.proof.qrToken?.trim() : normalize(action.proof.locationCode ?? '');
      if (stage.arrivalMode !== 'SELF_CONFIRM' && (!proof || await hash(proof) !== rule.arrivalDigest)) {
        return result(false, qr ? 'QR Code 不符合本關卡，請確認現場海報標示。' : '地點暗號不正確，請再查看現場線索。');
      }
      stage.arrivedAt ??= iso;
      stage.status = 'SOLVING';
      stage.questionContent = rule.questionContent;
      stage.choices = rule.choices;
      stage.mediaAttachments = rule.mediaAttachments;
      return result(true, '抵達驗證成功，題目已解鎖！');
    }
    case 'hint': {
      const route = action.kind === 'route';
      const hint = (route ? stage.routeHints : stage.puzzleHints).find(item => item.id === action.hintId);
      const source = (route ? rule.routeHints : rule.puzzleHints).find(item => item.id === action.hintId);
      if (!hint || !source || (stage.status !== 'SOLVING' && !(route && stage.status === 'NAVIGATING'))) {
        throw new Error('目前無法開啟此提示。');
      }
      if ('unlockDelaySec' in hint && typeof hint.unlockDelaySec === 'number' && stage.arrivedAt && Date.parse(stage.arrivedAt) + hint.unlockDelaySec * 1000 > now) {
        throw new Error('請等倒數結束再開啟提示。');
      }
      Object.assign(hint, source, { unlocked: true });
      return result(true, '提示已解鎖！');
    }
    case 'answer': {
      if (stage.status !== 'SOLVING') throw new Error('請先完成抵達驗證再作答。');
      if (stage.cooldownUntil && Date.parse(stage.cooldownUntil) > now) throw new Error('答錯冷卻中，請稍候再試。');
      const answers = Array.isArray(action.submitted) ? action.submitted : [action.submitted];
      const multi = stage.questionType === 'MULTI_CHOICE';
      const hashes = await Promise.all((multi ? answers : [answers.join('')]).map(normalize).filter(Boolean).map(hash));
      const correct = hashes.length > 0 && (multi
        ? hashes.sort().join() === [...rule.answerDigests].sort().join()
        : rule.answerDigests.includes(hashes[0]));
      if (!correct) {
        stage.wrongAttempts++;
        stage.consecutiveWrong++;
        const { cooldownThreshold, cooldownSeconds, progressiveCooldown } = room.antiCheatConfig;
        const delay = getCooldownDurationSec(stage.consecutiveWrong, cooldownThreshold, cooldownSeconds, progressiveCooldown);
        stage.cooldownUntil = delay ? new Date(now + delay * 1000).toISOString() : null;
        return result(false, delay ? `答案不正確，已啟動 ${delay} 秒冷卻保護。` : '答案不正確，再試試看。');
      }
      stage.status = 'CLEARED';
      stage.clearedAt = iso;
      stage.consecutiveWrong = 0;
      stage.cooldownUntil = null;
      stage.explanation = rule.explanation;
      stage.storyFragment = rule.storyFragment;
      const penalty = (hints: typeof stage.routeHints) => hints.reduce((sum, hint) => sum + (hint.unlocked ? hint.penaltyPoints : 0), 0);
      stage.isFirstBlood = stage.firstClearAvailable !== false && stage.firstBloodBonus > 0;
      stage.firstClearAvailable = false;
      stage.earnedScore = computeStageScore({ ...stage,
        puzzlePenalty: penalty(stage.puzzleHints), routePenalty: penalty(stage.routeHints) });
      const cleared = new Set(stages.filter(item => item.status === 'CLEARED').map(item => item.id));
      for (const item of stages) {
        item.isRecommendedStart = false;
        if (item.status === 'LOCKED' && isStageUnlockedForParticipant(item, stages, cleared, room.orderMode)) item.status = 'AVAILABLE';
      }
      state.clearedCount = cleared.size;
      state.isCompleted = cleared.size === state.totalRequired;
      const bonus = state.isCompleted ? room.scoringConfig.completionBonus : 0;
      state.totalScore += stage.earnedScore + bonus;
      state.leaderboard = sortLeaderboard(state.leaderboard.map(entry => entry.participantId !== state.participantId ? entry : {
        ...entry, clearedCount: cleared.size, isCompleted: state.isCompleted, totalScore: state.totalScore,
        completionBonusEarned: bonus, lastClearedAt: iso, effectiveElapsedMs: computeEffectiveElapsedMs(room, now),
      }));
      return result(true, `答對了！獲得「${stage.badgeConfig.label}」，本關 ${stage.earnedScore} 分！`);
    }
  }
}
