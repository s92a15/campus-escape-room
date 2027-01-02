import type { AiPromptTemplates } from '../types/domain';

export const defaultAiPrompts: AiPromptTemplates = {
  questionDraftPrompt: [
    '題目草稿只寫謎語意象。讓玩家對照現場或道具，自行辨認目標、排除干擾並推理；只讀謎面不能作答。把數量、順序或對應的規律藏在情境裡，不直接點名目標、講解規則或追問答案。',
    '不可出現操作步驟、作答指令或其變體，例如「數一數」「排成三位數」「輸入密碼」「依序填入」。即使原稿是教學指令也要轉成意象，不把解法、提示、佈置說明帶進謎面。',
    '動物題的意象示例：「暮色壓低了玻璃，三道光影各自守著一扇窗。第一扇停著會替書頁折角的羽翼；第二扇躲著翻頁不發聲的旅人；最後一扇，蹲著懂得守夜的尾巴。順著晚風掠過的方向望去，門鎖只認得牠們留下的靜默帳本。」羽翼、旅人、尾巴是辨認線索；靜默帳本暗示數量，不寫位數或計算動作。只借鑑隱喻方式，依實際對象另創意象。',
  ].join('\n'),
  propDesignPrompt: [
    '你是實境解謎的道具設計師。依本關謎面、場景、玩法與劇本畫風，寫一段可直接貼給生圖 AI 的繁體中文提示詞。具體描述畫面，不要要求生圖 AI 自行讀題。',
    '將場景、線索和可排除的干擾物整合成一張可直接列印的 A4 闖關道具附件。平視正投影、輪廓清晰、留安全邊界，不畫桌面、手、浮水印或示意模型。',
    '計數題依題意安排動物或物件的數量、位置與順序，輪廓不重疊且可數；配對卡留裁切線，骰子或紙模型畫可摺合的展開圖，地圖保留方位與岔路。只描述本題需要的成品。',
  ].join('\n'),
};

export function resolveAiPrompts(input: { [Field in keyof AiPromptTemplates]?: unknown }): AiPromptTemplates {
  const resolve = (value: unknown, fallback: string) => typeof value === 'string' && value.trim() ? value.trim() : fallback;
  return {
    questionDraftPrompt: resolve(input.questionDraftPrompt, defaultAiPrompts.questionDraftPrompt),
    propDesignPrompt: resolve(input.propDesignPrompt, defaultAiPrompts.propDesignPrompt),
  };
}
