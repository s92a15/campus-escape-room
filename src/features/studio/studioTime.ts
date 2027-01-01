const taipei = { timeZone: 'Asia/Taipei', hourCycle: 'h23', timeStyle: 'medium' } as const;

export const savedTime = new Intl.DateTimeFormat('zh-TW', taipei);
export const displayTime = new Intl.DateTimeFormat('zh-TW', { ...taipei, dateStyle: 'short' });
