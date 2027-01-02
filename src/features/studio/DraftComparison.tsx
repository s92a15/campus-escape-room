import { stageLabel } from '../../lib/blueprint';
import { THEMES } from '../../themes/themes';
import type { GameBlueprint, StageBlueprint } from '../../types/domain';

function scriptFields(script: GameBlueprint) {
  return {
    簡介: script.description,
    主題: THEMES[script.themeId].name,
    限時: `${script.timeLimitSec / 60} 分鐘`,
    過關順序: script.orderMode === 'FREE' ? '自由選關' : '依序過關',
    開場: [script.introTitle, script.introContent].filter(Boolean).join('\n'),
    通關結局: script.outroSuccessContent,
    逾時結局: script.outroTimeoutContent,
  };
}

function stageFields(stage: StageBlueprint, props: GameBlueprint['props']) {
  const rules = stage.matchOptions;
  return {
    地點備註: stage.locationNote,
    抵達方式: { QR_CODE: '掃描現場 QR', LOCATION_CODE: '輸入地點暗號', SELF_CONFIRM: '自行確認' }[stage.arrivalMode],
    暗號: stage.arrivalMode === 'LOCATION_CODE' ? stage.arrivalCode : '',
    謎語: stage.routeRiddle,
    抵達提示: stage.routeHints.map(hint => hint.content).join('\n'),
    說想法: stage.questionIdea ?? '',
    題目: stage.questionContent,
    附件: stage.mediaAttachments.map(item => item.title || item.type).join('、'),
    題型: { PASSWORD: '密碼題', SINGLE_CHOICE: '單選題', MULTI_CHOICE: '多選題' }[stage.questionType],
    選項: stage.choices.join('、'),
    答案: stage.acceptedAnswers.join('、'),
    答案輸入: stage.answerInputMode === 'TEXT' ? '文字框' : `方格 · ${stage.answerSlotCountOverride ?? '自動'}`,
    比對規則: [rules.ignoreCase && '忽略大小寫', rules.ignoreWhitespace && '忽略空白',
      rules.normalizeFullWidth && '全半形一致', rules.ignorePunctuation && '忽略標點'].filter(Boolean).join('、') || '完全相符',
    提示: stage.puzzleHints.map(hint => `${hint.title} ${hint.content}（${hint.unlockDelaySec} 秒 · 扣 ${hint.penaltyPoints} 分）`.trim()).join('\n'),
    計分: `${stage.baseScore} 分 · 首殺加 ${stage.firstBloodBonus} 分`,
    徽章: stage.badgeConfig.label,
    解說: stage.explanation,
    故事片段: stage.storyFragment,
    道具: props.filter(prop => prop.stageId === stage.id).map(prop => `${prop.title}：${prop.promptZh || prop.promptEn}`).join('\n'),
  };
}

function differences(local: Record<string, string>, latest: Record<string, string>) {
  return Object.keys({ ...local, ...latest }).filter(label => (local[label] || '') !== (latest[label] || '')).map(label => (
    <tr key={label}>
      <td><small>{label}</small>{local[label] || '—'}</td>
      <td><small>{label}</small>{latest[label] || '—'}</td>
    </tr>
  ));
}

function heading(stage: StageBlueprint | undefined) {
  return stage ? `${stage.isFinalStage ? '最終關' : `第 ${stage.orderIndex + 1} 關`} · ${stageLabel(stage)}` : '無此關卡';
}

export function DraftComparison({ local, latest }: { local: GameBlueprint; latest: GameBlueprint | null }) {
  const left = new Map(local.stages.map(stage => [stage.id, stage]));
  const right = new Map(latest?.stages.map(stage => [stage.id, stage]));
  const summary = (script: GameBlueprint) => <>{script.title || '未命名劇本'}<small>{script.stages.length} 關 · {script.props.length} 件道具</small></>;
  return <div className="draft-compare" tabIndex={0} role="region" aria-label="劇本版本對照">
    <table>
      <thead><tr><th scope="col">本機草稿</th><th scope="col">劇本庫</th></tr></thead>
      <tbody>
        <tr><th>{summary(local)}</th><th>{latest ? summary(latest) : '劇本庫已無此劇本。'}</th></tr>
        {differences(scriptFields(local), latest ? scriptFields(latest) : {})}
      </tbody>
      {Array.from(new Set([...left.keys(), ...right.keys()]), id => {
        const localStage = left.get(id);
        const latestStage = right.get(id);
        const rows = differences(localStage ? stageFields(localStage, local.props) : {},
          latestStage && latest ? stageFields(latestStage, latest.props) : {});
        if (!rows.length && heading(localStage) === heading(latestStage)) return null;
        return <tbody key={id}>
          <tr><th>{heading(localStage)}</th><th>{heading(latestStage)}</th></tr>
          {rows}
        </tbody>;
      })}
    </table>
  </div>;
}
