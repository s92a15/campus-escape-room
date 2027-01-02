const quantityOrPosition = /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|first|second|third|left|right|middle)\b/i;

export function isReusableArt(value: string) {
  const content = value.normalize('NFKC').replace(/\b(?:A4|3D|3:4|4:3|1:1|16:9|300\s*dpi)\b/gi, '');
  return /[a-z]{3}/i.test(content) && !/[\d\u4e00-\u9fff]/.test(content) && !quantityOrPosition.test(content);
}

export function isAttachmentPrompt(value: string, required: readonly string[] = []) {
  const prompt = value.normalize('NFKC');
  if (/(?:底圖|干擾層|素材庫|關卡圖片)提示詞\s*:|(?:^|\n)\s*(?:base|distractors|底圖|干擾層)\s*:/i.test(prompt)) return false;
  if (/^\s*(?:```|\{|\[\s*")/.test(prompt)) return false;
  if (/(?:答案|正解|謎底|通關碼|密碼|answer|solution)\s*(?:[：:=]|是|為|is\b)/i.test(prompt)) return false;
  for (const match of prompt.matchAll(/(?:印上|寫上|print|write)\s*[「“"]?(\d{3,})/gi)) {
    if (!required.some(label => label.normalize('NFKC').includes(match[1]))) return false;
  }
  return true;
}
