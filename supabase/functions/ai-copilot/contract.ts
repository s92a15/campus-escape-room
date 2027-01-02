import * as z from 'zod/v4/mini';
import { isAttachmentPrompt } from './art.ts';
import { derivationProblem, deriveAnswer, fieldProblems, fieldWarnings, leaksAnswer, mechanism, specIdeaProblem, themeProblem, titleKey, type StageTheme } from './puzzle.ts';
import { puzzleSpec, specQualityProblem, specRule } from './spec.ts';

const text = z.string().check(z.trim(), z.minLength(1));
const texts = z.array(text).check(z.minLength(1));
const count = z.int().check(z.nonnegative());
const hint = z.object({ title: text, content: text, unlockDelaySec: count, penaltyPoints: count });
const orderDraft = z.object({ puzzleSpec: z.object({ kind: z.literal('order'), entities: z.array(z.object({ name: text, item: z.unknown() })) }) });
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

function taskOnly(value: string, field: string) {
  if (field === 'routeRiddle') return riddleDirections(value) === 'only';
  const clean = value.normalize('NFKC').replace(/\s+/g, '').replace(/^[「『【"*#]+/u, '').replace(/^(?:關卡名稱|關名|標題|抵達謎語|謎語):/, '');
  const clauses = clean.split(/[,。!?;、]/).filter(part => /[\p{L}\d]/u.test(part));
  if (!clauses.length) return false;
  if (field === 'questionContent') return clauses.every(hasQuestionSteps);
  if (field !== 'stageTitle' && field !== 'scriptTitle') return false;
  const travel = /^(?:請(?:你們?|大家)?|現在|先|接著|再|一起|立刻|馬上|讓我們|玩家|你們|並且?|然後|試著|依序|(?:按照|依照|根據)提示)*(?:前往|到達|來到|走到|移動到|前去|去找|到(?!.+時)|進入|尋找|找出|找到|完成|解開|蒐集|收集|掃描|輸入|排列|觀察|查看|取得|確認|挑戰)/;
  return /^(?:請|前往|走到|到達|移動到|前去|現在|玩家|你們)/.test(clean) && travel.test(clean);
}

function riddleClause(part: string) {
  const prefix = part.match(/^(?:請(?:你們?|大家|玩家)?|現在|先|接著|再|一起|立刻|馬上|讓我們|玩家|你們|並且?|然後|試著|依序|仔細|(?:按照|依照|根據)提示)+/)?.[0] ?? '';
  const action = part.slice(prefix.length);
  if (/誰|哪[裡兒一個座扇邊]|什麼|為何|何處|能否|猜|彷彿|好像|猶如|沉睡|低語|交會|交織|守候|藏著|(?:不|沒有|無).+卻|會說話|唱歌|開花|的地方|之處/.test(action)) return 'clue';
  const travel = /^(?:(?:沿著?|順著).{1,20})?(?:前往|到達|來到|走到|走向|移動到|移動至|前去|進入)/;
  const destination = /^(?:到|去)(?!處|底|了|年|向|.+時候?$).{0,20}(?:館|場|樓|室|廳|堂|園|門|廊|梯|亭|池|塔|樹|架|櫃|台|臺|處|站|區|旁|附近|入口|出口|盡頭)/;
  if (travel.test(action) || destination.test(action) || /^(?:完成任務|輸入密碼|掃描)/.test(action)) return 'navigation';
  if (prefix.includes('請') && /^(?:到|去|往)/.test(action) && !/找找$/.test(action)) return 'navigation';
  const step = /^(?:去找|尋找|找出|找到|完成|解開|蒐集|收集|輸入|排列|觀察|查看|取得|確認|挑戰|打開|開啟|翻開|拿取|點擊|按下|填寫|記錄|拍照|閱讀)/;
  if (step.test(action)) return prefix.includes('請') ? 'request' : 'step';
  return 'clue';
}

function riddleDirections(value: string) {
  const kinds = value.normalize('NFKC').replace(/^(?:抵達謎語|謎語):/, '').split(/[,。!?;、:\n]/)
    .map(part => part.replace(/\s+/g, '').replace(/^[\p{P}*#\d]+/u, '')).filter(Boolean).map(riddleClause);
  if (kinds.includes('navigation')) return kinds.includes('clue') ? 'fragment' : 'only';
  if (kinds.includes('request')) return 'fragment';
}

function riddleInstruction(value: string) {
  const clean = value.normalize('NFKC').replace(/[^\S\n]/g, '');
  if (/(?:謎語|謎面|題目)(?:的?(?:內容|設計|文字|描述|目的)|中|裡)?(?:應該?|必須|需要?|須|要|不得|不能|不可|不要|避免|請|旨在|用來|用以|是要|是為了)/.test(clean)) return true;
  if (/請.{0,20}(?:寫成|改成|編成).{0,6}(?:謎語|謎面|題目)/.test(clean)) return true;
  if (/(?:以|用|透過).{0,6}(?:謎語|謎面|題目).{0,10}(?:引導|讓玩家|暗示|描述)|(?:引導|讓|帶領)玩家.{0,20}(?:謎語|謎面|題目)/.test(clean)) return true;
  const clauses = clean.split(/[,。!?;\n]/);
  return clauses.some(part => instructionSentence(part) || /(?:請勿|不要|不可|避免|不得|不能|不直接|勿直接).{0,10}(?:地名|目的地|地點名稱|正解|答案|謎底|導航指令)|(?:根據|依照|依據|使用|參考).{0,8}(?:地點備註|場景資訊|locationNote)|(?:只需|只寫|只給|只要|僅限).{0,6}(?:一句|謎語|成稿|文字)|(?:系統指令|寫作要求|輸出格式|抵達謎語)[:：]/i.test(part));
}

export function echo(value: string, system = '', instruction?: string, field = '') {
  const key = titleKey(value);
  if (!key || (instruction && key === titleKey(instruction)) || (key.length >= 8 && titleKey(system).includes(key))) return true;
  if (field === 'propPrompt' && /^請(?:生成|產生|設計|創作|繪製)(?:一張|一幅|一份)/.test(value) && !/提示詞|指令|JSON/i.test(value)) return false;
  if (field === 'routeRiddle' && riddleInstruction(value)) return true;
  if (taskOnly(value, field) || value.normalize('NFKC').split(/[。!?\n]/).filter(line => line.trim()).every(instructionSentence)) return true;
  return /^(?:系統(?:指令|提示)|任務(?:說明|目標|要求)?[：:]|你是(?:一位|一名|實境)|請(?:生成|產生|撰寫|改寫|輸出|回傳|設計|創作)|(?:system|instruction|task|prompt)\b|you are (?:a|an)\b)|(?:suggestions|answersDraft|hintsDraft|questionDraft|systemPrompt|instruction)\b|只(?:能)?(?:輸出|回傳|交付)|(?:輸出|回傳)\s*JSON|(?:撰寫|改寫|生成|取一個|寫一段|設計一個).{0,12}(?:劇名|關名|抵達謎語|過關故事|劇本簡介|漸進提示)/i.test(value);
}

export function writingWarnings(field: string, value: string, stages: StageTheme[] = []) {
  const warnings: string[] = [];
  if (field === 'scriptTitle' || field === 'scriptDescription') {
    const problem = themeProblem(value, stages, field === 'scriptTitle');
    if (problem) warnings.push(problem);
    if (field === 'scriptTitle' && stages.some(stage => titleKey(stage.title) === titleKey(value))) warnings.push('劇名與關名相同，建議結合不同關卡的意象。');
  }
  if (['scriptTitle', 'stageTitle'].includes(field) && (/\n|^(?:劇本標題|關名|標題|劇名)[：:]/.test(value) || Array.from(value).length > 36)) warnings.push('建議使用單行短標題，不加標籤或說明。');
  if (field === 'questionContent' && hasQuestionSteps(value) && !taskOnly(value, field)) warnings.push('謎面含操作步驟，建議改為故事線索。');
  if (field === 'routeRiddle' && riddleDirections(value) === 'fragment') warnings.push('抵達謎語含導航指令片段，建議只留尋路意象。');
  return warnings;
}

export function repairInstruction(field: string, reason: string, user = '') {
  const shape = field === 'puzzleSpec' ? specRule : field === 'puzzleHints'
    ? JSON.stringify({ suggestions: ['三段提示'], hintsDraft: [1, 2, 3].map(index => ({ title: `提示 ${index}`, content: '提示內文', unlockDelaySec: 0, penaltyPoints: 0 })) })
    : field === 'acceptedAnswers' ? '{"suggestions":["答案"],"answersDraft":["答案"]}，推導時另附 derivation'
    : field === 'locationCode' ? '{"suggestions":["暗號一","暗號二","暗號三"]}' : '{"suggestions":["本欄位的實際成稿"]}';
  const spec = context.safeParse(decode(user)).data?.stage?.puzzleSpec;
  const fix = [
    /指令|任務說明/.test(reason) ? '刪除寫作要求、輸出格式及「前往」「請到」等指令片段，關名用名詞短語，謎語用可辨認的景物或隱喻提問。' : '',
    /洩漏|標出正解/.test(reason) ? '刪除正解、答案標記與完整作答序列，只保留可供推理的線索。' : '',
    spec && (field === 'propPrompt' || field === 'explanation') ? `請原樣包含全部${spec.kind === 'books' ? '書名，按閱讀順序排列' : spec.kind === 'order' ? '人名、物品與代碼的對應，打散名牌' : '區位、物件、數量和特徵'}：${spec.requiredProps.join('、')}。` : '',
    spec?.kind === 'order' && field === 'questionContent' ? `保留全部人名，用「甲早於乙」逐對表達：${spec.order.slice(1).map((name, index) => `${spec.order[index]}早於${name}`).join('，')}。核對名牌：${spec.requiredProps.join('、')}。不得直接列出隊伍。` : '',
    spec && (field === 'hintContent' || field === 'puzzleHints') ? `提示只可取用規格實體與已提供的場景。${spec.kind === 'order' ? `先後為${spec.order.join('→')}，` : ''}核對${spec.requiredProps.join('、')}；只暗示局部關係，不透露答案。` : '',
    spec?.kind === 'count' && field === 'questionContent' ? `依次描寫${spec.entities.map(entity => entity.clue).join('、')}，不要寫出實際數量。` : '',
  ].filter(Boolean).join('\n');
  return `上次驗證未通過：${reason}\n${fix}\n只修復此欄，重新核對原始規格與所有缺項。只回傳合法 JSON，字串內的雙引號與換行必須跳脫，不加說明、指令或 Markdown。格式：${shape}。勿照抄範例佔位文字。`;
}

type Review = { value: z.infer<typeof suggestions> & { warnings?: string[] }; error?: never } | { error: string; value?: never };

export function reviewSuggestions(data: unknown, field: string, system = '', user = ''): Review {
  const parsed = context.safeParse(decode(user));
  if (user && !parsed.success) return { error: '關卡資料或謎題規格無效，請重新產生規格。' };
  const input = parsed.success ? parsed.data : undefined;
  let candidate = suggestionObject(data);
  if (field === 'puzzleSpec') {
    const checked = z.object({ puzzleSpec }).safeParse(candidate);
    if (!checked.success) {
      const order = orderDraft.safeParse(candidate).data?.puzzleSpec;
      const missing = order?.entities.filter(entity => !text.safeParse(entity.item).success);
      if (missing?.length) return { error: `排序規格缺少物品對應：${missing.map(entity => `${entity.name}→專屬物品`).join('、')}。逐人補上不同的 item。` };
      const issue = checked.error.issues[0];
      return { error: `謎題規格 ${issue.path.join('.')}：${issue.code === 'custom' ? issue.message : '請依指定 JSON 結構補齊欄位及正確型別'}` };
    }
    const problem = specQualityProblem(checked.data.puzzleSpec) ?? specIdeaProblem(checked.data.puzzleSpec, input?.instruction ?? '');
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
  if (field === 'propPrompt' && (values.length !== 1 || !isAttachmentPrompt(values[0], mechanism(input?.instruction ?? '').labels))) return { error: '只要一段完整附件提示詞，不能標出正解。' };
  const hints = hintsDraft?.flatMap(hint => [hint.title, hint.content]) ?? [];
  if ([...values, ...hints, ...answersDraft ?? []].some(value => echo(value, system, input?.instruction || input?.stage?.questionIdea, field))) return { error: '回覆重複了指令或任務說明，請只寫實際成稿。' };
  const facts = input?.stage;
  const stages = input?.stages ?? [];
  const warnings = values.flatMap(value => writingWarnings(field, value, stages));
  if (values.some(value => leaksAnswer(value, input?.hiddenAnswers ?? []))) return { error: '劇本資訊不可洩漏任何一關答案。' };
  if (field === 'stageTitle' && values.some(value => input?.otherTitles?.some(title => titleKey(title) === titleKey(value)))) return { error: '關名與其他關卡重複，請用本關獨有的意象命名。' };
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
      warnings.push(...fieldWarnings(field, value, facts));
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
  return { value: warnings.length ? { ...result.data, warnings: [...new Set(warnings)] } : result.data };
}

export function parseSuggestions(data: unknown, field: string, system = '', user = '') {
  return reviewSuggestions(data, field, system, user).value ?? null;
}
