import * as z from 'zod/v4/mini';
import { isAttachmentPrompt } from './art.ts';
import { derivationProblem, deriveAnswer, fieldProblems, leaksAnswer, mechanism, specIdeaProblem, themeProblem, titleKey } from './puzzle.ts';
import { puzzleSpec, specRule } from './spec.ts';

const text = z.string().check(z.trim(), z.minLength(1));
const texts = z.array(text).check(z.minLength(1));
const count = z.int().check(z.nonnegative());
const hint = z.object({ title: text, content: text, unlockDelaySec: count, penaltyPoints: count });
export const propInputs = z.object({ instruction: text, questionDraft: text, input: text });
export const incompleteProp = '請先填寫「說想法」並產生題目草稿，確認題目內容不為空白。';
const suggestions = z.object({
  suggestions: texts,
  puzzleSpec: z.optional(puzzleSpec),
  answersDraft: z.optional(texts),
  derivation: z.optional(z.object({ certain: z.boolean(), reasoning: text, evidence: texts })),
  hintsDraft: z.optional(z.array(hint).check(z.length(3))),
  note: z.optional(text),
  providerLabel: z.optional(text),
  fallbackPrompt: z.optional(text),
  isFallbackCopyOnly: z.optional(z.literal(false)),
  error: z.optional(z.never()),
});

export const aiFailure = z.object({ error: text, message: text });
export const invalidResponse = 'AI 回傳格式或內容不符，已保留原欄位。';

export function hasPropInputs(userPrompt: unknown) {
  if (typeof userPrompt !== 'string') return false;
  try {
    return propInputs.safeParse(JSON.parse(userPrompt)).success;
  } catch {
    return false;
  }
}

export function hasQuestionSteps(text: string) {
  return /數一數|數數看|數出(?!現)|清點|找出|記錄下來|對照表格|排成[一二兩三四五六七八九十\d]+位數|輸入(?:正確的?|這組)?(?:密碼|答案)|依序(?:填入|輸入|排列)|請(?:將|把|依|計算|觀察|填寫)|(?:答案|密碼)(?:為|是|共)?[一二兩三四五六七八九十\d]+[格位字]/.test(text.normalize('NFKC').replace(/\s/g, ''));
}

const summary = z.object({ title: z.string(), locationNote: z.string(), questionContent: z.string(), storyFragment: z.string(), puzzleSpec: z.optional(puzzleSpec) });
const context = z.object({
  instruction: z.optional(z.string()), otherTitles: z.optional(z.array(z.string())),
  stages: z.optional(z.array(summary)), hiddenAnswers: z.optional(z.array(z.string())),
  stage: z.optional(z.object({
    questionIdea: z.string(), questionContent: z.string(), locationNote: z.string(),
    props: z.array(z.string()), acceptedAnswers: z.array(z.string()), puzzleSpec: z.optional(puzzleSpec),
  })),
});

function decode(data: unknown): unknown {
  if (typeof data !== 'string') return data;
  const body = data.trim().match(/```(?:json)?\s*([\s\S]*?)\s*```/i)?.[1] ?? data.trim();
  try { return JSON.parse(body); } catch {
    const wrapped = body.match(/^[^{}]*?(\{[\s\S]*\})[^{}]*$/)?.[1];
    if (wrapped) try { return JSON.parse(wrapped); } catch { return null; }
    return null;
  }
}

function suggestionObject(data: unknown) {
  const decoded = decode(data);
  if (!decoded || typeof decoded !== 'object' || !('suggestions' in decoded)) return decoded;
  return { ...decoded, suggestions: typeof decoded.suggestions === 'string' ? [decoded.suggestions] : decoded.suggestions };
}

function instructionSentence(line: string) {
  const clean = line.replace(/^[\s\p{P}*#\d]+/u, '').replace(/\s+/g, '').replace(/^(?:劇本簡介|簡介|關卡名稱|關名|標題|劇名|任務說明|提示詞):/, '');
  const command = /撰寫|生成|產生|創作|寫出|設計|改寫|編寫|擬定|取名|命名|提供|輸出|回傳|產出|取一個|寫一段|寫一個/;
  if (/^(?:請|麻煩|幫我|依照|按照|依據|根據|你需要|你必須|請務必|重新|務必)/.test(clean) && command.test(clean)) return true;
  return /^(?:好的?|以下是|任務|要求|指令|為我|替我|幫忙|直接|只需|只要|參考|利用|針對|基於|結合|以|從|用|將|把|撰寫|生成|改寫|寫一|取一|設計一)/.test(clean)
    && command.test(clean) && /標題|關卡|關名|劇名|簡介|劇本|謎面|謎語|提示|故事|文案|題目|成稿|內容|名稱|JSON/i.test(clean);
}

export function echo(value: string, system = '', instruction?: string) {
  const key = titleKey(value);
  if (value.normalize('NFKC').split(/[。!?\n]/).some(instructionSentence)) return true;
  return !key || /^(?:系統(?:指令|提示)|任務(?:說明|目標|要求)?[：:]|你是(?:一位|一名|實境)|請(?:依據|根據|生成|產生|撰寫|改寫|提供|輸出|回傳|設計|創作)|(?:system|instruction|task|prompt)\b|you are (?:a|an)\b)|(?:suggestions|answersDraft|hintsDraft|questionDraft|systemPrompt|instruction)\b|只(?:能)?(?:輸出|回傳|交付)|(?:輸出|回傳)\s*JSON|(?:撰寫|改寫|生成|取一個|寫一段|設計一個).{0,12}(?:劇名|關名|抵達謎語|過關故事|劇本簡介|漸進提示)/i.test(value)
    || (instruction && key === titleKey(instruction)) || (key.length >= 8 && titleKey(system).includes(key))
    || system.split(/[。\n]/).some(line => line.length >= 12 && key.includes(titleKey(line)));
}

export function repairInstruction(field: string, reason: string) {
  const shape = field === 'puzzleSpec' ? specRule : field === 'puzzleHints'
    ? JSON.stringify({ suggestions: ['三段提示'], hintsDraft: [1, 2, 3].map(index => ({ title: `提示 ${index}`, content: '提示內文', unlockDelaySec: 0, penaltyPoints: 0 })) })
    : field === 'acceptedAnswers' ? '{"suggestions":["答案"],"answersDraft":["答案"]}，推導時另附 derivation'
    : field === 'locationCode' ? '{"suggestions":["暗號一","暗號二","暗號三"]}' : '{"suggestions":["本欄位的實際成稿"]}';
  return `上次驗證未通過：${reason}\n只修復此欄，重新核對原始規格與所有缺項。只回傳合法 JSON，字串內的雙引號與換行必須跳脫，不加說明、指令或 Markdown。格式：${shape}。勿照抄範例佔位文字。`;
}

export function reviewSuggestions(data: unknown, field: string, system = '', user = '') {
  const parsed = context.safeParse(decode(user));
  if (user && !parsed.success) return { error: '關卡資料或謎題規格無效，請重新產生規格。' };
  const input = parsed.success ? parsed.data : undefined;
  let candidate = suggestionObject(data);
  if (field === 'puzzleSpec') {
    const checked = z.object({ puzzleSpec }).safeParse(candidate);
    if (!checked.success) {
      const issue = checked.error.issues[0];
      return { error: `謎題規格 ${issue.path.join('.')}：${issue.code === 'custom' ? issue.message : '請依指定 JSON 結構補齊欄位及正確型別'}` };
    }
    const problem = specIdeaProblem(checked.data.puzzleSpec, input?.instruction ?? '');
    if (problem) return { error: problem };
    candidate = { ...checked.data, suggestions: ['謎題規格已驗算'] };
  }
  const result = suggestions.safeParse(candidate);
  if (!result.success) {
    const path = result.error.issues[0].path.join('.') || '回覆';
    return { error: `${path} 格式不正確。請回傳 JSON 物件，suggestions 須為非空字串陣列，檢查各草稿欄位與型別。` };
  }
  if (field === 'puzzleSpec') return { value: result.data };
  const { hintsDraft, answersDraft, derivation, suggestions: values } = result.data;
  if ((field === 'puzzleHints') !== Boolean(hintsDraft)) return { error: '僅三段提示須附恰好三項 hintsDraft。' };
  if ((field === 'acceptedAnswers') !== Boolean(answersDraft)) return { error: '僅答案欄須附非空 answersDraft。' };
  if (field === 'locationCode' && (new Set(values).size !== 3 || values.length !== 3 || values.some(code => !/^[A-HJ-NP-Z2-9]{4,6}$/.test(code)))) return { error: '請提供三個不同的 4–6 碼地點暗號，避免 0/O/1/I。' };
  if (field === 'questionContent' && values.some(hasQuestionSteps)) return { error: '謎面不得包含操作步驟或作答指令。' };
  if (field === 'propPrompt' && (values.length !== 1 || !isAttachmentPrompt(values[0], mechanism(input?.instruction ?? '').labels))) return { error: '只要一段完整附件提示詞，不能標出正解。' };
  const hints = hintsDraft?.flatMap(hint => [hint.title, hint.content]) ?? [];
  if ([...values, ...hints, ...answersDraft ?? []].some(value => echo(value, system, input?.instruction || input?.stage?.questionIdea))) return { error: '回覆重複了指令或任務說明，請只寫實際成稿。' };
  const facts = input?.stage;
  const stages = input?.stages ?? [];
  if (field === 'scriptTitle' || field === 'scriptDescription') {
    for (const value of values) {
      if (leaksAnswer(value, input?.hiddenAnswers ?? [])) return { error: '劇本資訊不可洩漏任何一關答案。' };
      const problem = themeProblem(value, stages);
      if (problem) return { error: problem };
      if (field === 'scriptTitle' && stages.some(stage => titleKey(stage.title) === titleKey(value))) return { error: '劇名不能直接複製關名。' };
    }
  }
  if (field === 'stageTitle' && values.some(value => input?.otherTitles?.some(title => titleKey(title) === titleKey(value)))) return { error: '關名與其他關卡重複，請用本關獨有的意象命名。' };
  if (['scriptTitle', 'stageTitle'].includes(field) && values.some(value => /\n|^(?:劇本標題|關名|標題|劇名)[：:]/.test(value) || Array.from(value).length > 36)) return { error: '只交付單行短標題，勿加標籤或說明。' };
  if (facts) {
    const deriving = answersDraft && !facts.acceptedAnswers.length;
    if (deriving) {
      const problem = derivationProblem(facts);
      if (problem) return { error: `無法確定正解，請教師確認：${problem}` };
    }
    if (deriving && answersDraft.length !== 1) return { error: '先推導唯一正解，不要列舉名詞或等價寫法。' };
    const content = answersDraft && !deriving ? [] : answersDraft ?? hintsDraft?.map(hint => `${hint.title}\n${hint.content}`) ?? values;
    for (const value of content) {
      const problems = fieldProblems(field, value, facts);
      if (problems.length) return { error: problems.join('；') };
    }
    if (deriving && (derivation?.certain === false || !deriveAnswer(facts))) {
      const sources = [facts.questionIdea, facts.questionContent, ...facts.props].filter(Boolean);
      if (!derivation?.certain || !derivation.reasoning.includes(answersDraft[0]) || derivation.evidence.length < 2
        || !derivation.evidence.every(quote => quote.length >= 2 && sources.some(source => source.includes(quote)))
        || !facts.props.some(prop => derivation.evidence.some(quote => prop.includes(quote)))
        || !derivation.evidence.some(quote => facts.questionContent.includes(quote))) return { error: '無法確定正解，請教師確認。請附確切線索原文及唯一推導依據。' };
    }
    if (answersDraft && !deriving) {
      const base = facts.acceptedAnswers[0];
      if (/^\d+$/.test(base) && answersDraft.some(answer => {
        const normalized = answer.normalize('NFKC').replace(/\s+/g, '');
        return normalized !== base && !(/年/.test(facts.questionContent) && [base + '年', '西元' + base, '西元' + base + '年'].includes(normalized));
      })) return { error: '數字答案不可改變順序、遺失前導零或添加未指定的單位。' };
      if (answersDraft.some(answer => /[、，,;；]/.test(answer))) return { error: '不可將名詞清單當成等價答案。' };
    }
  }
  return { value: result.data };
}

export function parseSuggestions(data: unknown, field: string, system = '', user = '') {
  return reviewSuggestions(data, field, system, user).value ?? null;
}
