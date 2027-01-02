const quantityOrPosition = /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|first|second|third|left|right|middle)\b/i;

export function isReusableArt(value: string) {
  const content = value.normalize('NFKC').replace(/\b(?:A4|3D|3:4|4:3|1:1|16:9|300\s*dpi)\b/gi, '');
  return /[a-z]{3}/i.test(content) && !/[\d\u4e00-\u9fff]/.test(content) && !quantityOrPosition.test(content);
}

export function isArtNote(value: string) {
  const note = value.normalize('NFKC').replace(/\b300\s*dpi\b/gi, '');
  return !/(?:答案|正解|密碼)\s*(?:[：:=]|是|為)|\d{3,}|[\d零一二兩三四五六七八九十]+\s*[隻匹尾朵棵]|[左中右]窗\s*[：:]?\s*\d/.test(note);
}
