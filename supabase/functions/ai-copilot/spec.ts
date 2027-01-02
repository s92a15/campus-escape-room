import * as z from 'zod/v4/mini';

const label = z.string().check(z.trim(), z.minLength(1), z.maxLength(60));
const answerFields = {
  answer: label,
  format: z.object({ type: z.enum(['digits', 'text']), slots: z.int().check(z.minimum(1), z.maximum(24)) }),
};
const single = { name: label, quantity: z.literal(1) };
const modelSpec = z.discriminatedUnion('kind', [
  z.object({ ...answerFields, kind: z.literal('count'), operation: z.enum(['concat', 'sum']),
    entities: z.array(z.object({ name: label, quantity: z.int().check(z.minimum(0), z.maximum(99)), clue: label,
      position: z.optional(label) })).check(z.minLength(1)) }),
  z.object({ ...answerFields, kind: z.literal('books'), entities: z.array(z.object(single)).check(z.minLength(2)) }),
  z.object({ ...answerFields, kind: z.literal('order'), order: z.array(label), readout: z.enum(['names', 'items', 'codes', 'first', 'last']),
    entities: z.array(z.object({ ...single, item: label, code: z.optional(label) })).check(z.minLength(2)) }),
]);
type ModelSpec = z.infer<typeof modelSpec>;
type Structure<Spec> = Spec extends ModelSpec ? Omit<Spec, 'answer' | 'format'> : never;
export type PuzzleDesign = Structure<ModelSpec>;

export function solveSpec(spec: PuzzleDesign) {
  switch (spec.kind) {
    case 'count': return spec.operation === 'sum'
      ? String(spec.entities.reduce((total, entity) => total + entity.quantity, 0))
      : spec.entities.map(entity => entity.quantity).join('');
    case 'books': return spec.entities.map(entity => Array.from(entity.name)[0]).join('');
    case 'order': return spec.order.map(name => {
      const person = spec.entities.find(entity => entity.name === name);
      switch (spec.readout) {
        case 'names': return name;
        case 'items': return person?.item;
        case 'codes': return person?.code;
        case 'first': return Array.from(name)[0];
        case 'last': return Array.from(name).at(-1);
      }
    }).join('');
  }
}

function specProblem(spec: ModelSpec) {
  const names = new Set(spec.entities.map(entity => entity.name));
  if (names.size !== spec.entities.length) return '實體名稱不可重複';
  if (spec.kind === 'count' && new Set(spec.entities.map(entity => entity.clue)).size !== names.size) return '每種目標須有不同的可見特徵';
  if (spec.kind === 'order') {
    if (spec.order.length !== names.size || new Set(spec.order).size !== names.size || spec.order.some(name => !names.has(name))) return '排序須且只能包含每個人一次';
    if (new Set(spec.entities.map(entity => entity.item)).size !== names.size) return '人物與物品須一一對應';
    if (spec.readout === 'codes' && (spec.entities.some(entity => !entity.code) || new Set(spec.entities.map(entity => entity.code)).size !== names.size)) return '每件物品都須有唯一代碼';
  }
  const computed = solveSpec(spec);
  if (computed !== spec.answer) return `規格驗算不符，依實體與順序應為「${computed}」`;
  if (/\s/.test(computed) || spec.format.slots !== Array.from(computed).length || spec.format.type !== (/^\d+$/.test(computed) ? 'digits' : 'text')) return '答案格式或格數與驗算結果不符';
}

function requiredProps(spec: ModelSpec) {
  switch (spec.kind) {
    case 'count': return spec.entities.map(entity => `${entity.position ?? ''}${entity.name}×${entity.quantity}（${entity.clue}）`);
    case 'books': return spec.entities.map(entity => `《${entity.name}》`);
    case 'order': return spec.entities.map(entity => [entity.name, entity.item, entity.code].filter(Boolean).join('→'));
  }
}

export const puzzleSpec = z.pipe(modelSpec.check(z.check(context => {
  const message = specProblem(context.value);
  if (message) context.issues.push({ code: 'custom', input: context.value, message });
})), z.transform(spec => ({ ...spec, requiredProps: requiredProps(spec) })));
export type PuzzleSpec = z.infer<typeof puzzleSpec>;

export function specQualityProblem(spec: PuzzleSpec) {
  if (solveSpec(spec) !== spec.answer) return '規格的實體與正解驗算不符';
  if (spec.kind !== 'books') return;
  const placeholder = (word: string) => !/^\p{Script=Han}{2,}$/u.test(word) || new Set(word).size < 2
    || /^[甲乙丙丁戊己庚辛壬癸]+$|^[一二三四五六七八九十]+$|^(?:書名|書本|標題|範例|測試|占位|佔位)[甲乙丙丁戊己庚辛壬癸一二三四五六七八九十]*$/.test(word);
  const titles = spec.entities.filter(entity => placeholder(entity.name)).map(entity => `《${entity.name}》`);
  if (placeholder(spec.answer) || titles.length) {
    return `藏頭不得用字母、序號、重複字或占位書名${titles.join('、')}。先選有意義的中文詞語，再設計完整中文書名，讓首字依序組成該詞語`;
  }
}

export function specTerms(spec: PuzzleSpec) {
  const names = spec.entities.map(entity => entity.name);
  switch (spec.kind) {
    case 'books': return [...names, '書脊', '書名', '書本'];
    case 'count': return [...names, ...spec.entities.flatMap(entity => [entity.clue, entity.position ?? '']).filter(Boolean)];
    case 'order': return [...names, ...spec.entities.map(entity => entity.item), '名牌'];
  }
}

export function specAnswers(spec: PuzzleSpec) {
  return { acceptedAnswers: [spec.answer], answerSlotCountOverride: spec.format.slots };
}

export const specRule = [
  '僅回傳 JSON {"puzzleSpec":{...}}，不用 suggestions。依想法建立可印製且有唯一解的規格，不寫謎面。保留明示事實、數量、對應與順序。未指定時可補足道具內的實體、數量與關係，不能捏造現場設施。',
  '共同欄位：answer 為驗算後的字串，format:{type:"digits"或"text",slots:字元數整數}。entities 不重名。依 kind 僅選以下一型：',
  'count：operation 為 concat（依序串接，保留零）或 sum（加總），entities 按解讀順序，每項 {name:物名,quantity:確切整數,clue:獨特可見特徵短詞,position:區位短詞}。clue 不直接寫物名或數量。',
  'books：entities 按閱讀順序，每項 {name:完整書名不含書名號,quantity:1}，答案為各書名首字串接。',
  'order：entities 打散，每項 {name:人名,quantity:1,item:專屬物品,code:物品代碼字串（沒有則省略）}。order 是含每個人名恰一次的正確順序陣列；readout 為 names（預設串接全名）、first（首字）、last（尾字）、items（物品）或 codes（代碼）。',
].join('\n');
