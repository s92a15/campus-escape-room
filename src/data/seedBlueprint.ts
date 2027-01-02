import type {
  BroadcastMessage,
  GameBlueprint,
  Player,
  PropAsset,
  RoomSession,
  StageBlueprint,
  StageProgress,
  Team,
} from '../types/domain';
import { THEMES } from '../themes/themes';
import { SEED_ROOM_CODE } from './demoRoom';

const SAMPLE_CLUE_MAP_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
  <rect width="800" height="500" fill="#F3ECE1"/>
  <rect x="24" y="24" width="752" height="452" fill="#FBF7F0" stroke="#8C7B65" stroke-width="3"/>
  <g stroke="#2E6F5E" stroke-width="2" fill="none">
    <rect x="90" y="90" width="220" height="140"/>
    <rect x="90" y="260" width="220" height="150"/>
    <rect x="370" y="130" width="320" height="250"/>
    <line x1="310" y1="160" x2="370" y2="160"/>
    <line x1="310" y1="330" x2="370" y2="330"/>
  </g>
  <g font-family="sans-serif" fill="#172B2E" font-size="20" font-weight="700">
    <text x="145" y="165">舊書庫 [1]</text>
    <text x="145" y="340">地圖室 [9]</text>
    <text x="455" y="250">音樂廊道 [2]</text>
    <text x="470" y="286" fill="#D96B27" font-size="18">東側紅磚柱 [8]</text>
  </g>
  <g transform="translate(690,85)" stroke="#D96B27" stroke-width="2.5" fill="none">
    <circle cx="0" cy="0" r="32"/>
    <path d="M0 -28 L6 0 L0 28 L-6 0 Z" fill="#D96B27"/>
    <text x="-7" y="-38" font-family="sans-serif" font-size="16" font-weight="700" fill="#172B2E" stroke="none">N</text>
  </g>
  <text x="60" y="450" font-family="monospace" font-size="15" fill="#665648">ARCHIVE PLAN #04-A · 1928</text>
</svg>
`)}`;

export const SEED_BLUEPRINT_ID = 'bp_school_history_1928';
export const SEED_ROOM_ID = 'room_demo_k7m9p2';
export { SEED_ROOM_CODE };

export function createSeedBlueprint(ownerId = 'host_demo'): GameBlueprint {
  const now = new Date().toISOString();
  const stages: StageBlueprint[] = [
    {
      id: 'st_gate',
      blueprintId: SEED_BLUEPRINT_ID,
      orderIndex: 0,
      isFinalStage: false,
      title: '校門石碑',
      locationNote: '大門口右側創校石碑旁佈告欄',
      badgeConfig: { label: '校史啟程章', iconName: 'Compass', color: '#D96B27' },
      routeRiddle: '每日晨光最先照亮的地方，有塊沉默的石頭記著所有學長姐入學的第一步。走近它，答案就藏在石碑背面的數字裡。',
      routeHints: [
        { id: 'rh_1', content: '往學校正門警衛室右側的草坪邊緣尋找直立石碑。', penaltyPoints: 0 },
      ],
      arrivalMode: 'SELF_CONFIRM',
      arrivalToken: 'qr_gate_demo_01',
      arrivalCode: 'GATE',
      arrivalInputMode: 'BOXED',
      questionContent: '石碑右側刻著創校首屆畢業班的「三字校訓」，請觀察石碑並選出最符合精神的選項。',
      mediaAttachments: [],
      questionType: 'SINGLE_CHOICE',
      choices: ['誠毅勤樸', '禮義廉恥', '博學審問', '格物致知'],
      acceptedAnswers: ['誠毅勤樸'],
      matchOptions: { ignoreCase: true, ignoreWhitespace: true, normalizeFullWidth: true, ignorePunctuation: true },
      answerInputMode: 'BOXED',
      answerSlotCountOverride: null,
      puzzleHints: [
        { id: 'h_gate_1', orderIndex: 0, title: '提示 1 · 觀察方位', content: '站在石碑正面，往右邊側面刻字處看。', unlockDelaySec: 0, penaltyPoints: 5 },
        { id: 'h_gate_2', orderIndex: 1, title: '提示 2 · 第一字線索', content: '第一個字代表真誠守信。', unlockDelaySec: 30, penaltyPoints: 10 },
      ],
      baseScore: 100,
      firstBloodBonus: 20,
      explanation: '「誠毅勤樸」是本校自創校沿用至今的校訓，象徵真誠、堅毅、勤學與樸實。',
      storyFragment: '你在石碑縫隙裡找到一張泛黃借書卡，背面寫著一個被撕掉一半的日期。',
    },
    {
      id: 'st_pond',
      blueprintId: SEED_BLUEPRINT_ID,
      orderIndex: 1,
      isFinalStage: false,
      title: '生態池木棧道',
      locationNote: '生態池南側涼亭立柱下方',
      badgeConfig: { label: '水波密碼章', iconName: 'Waves', color: '#2E6F5E' },
      routeRiddle: '沒有教室的屋頂，卻住著最安靜的居民；當微風吹皺水面的倒影，木頭鋪成的小路會帶你抵達。',
      routeHints: [
        { id: 'rh_pond_1', content: '穿越穿堂往操場西側生態池的木頭平台走。', penaltyPoints: 5 },
      ],
      arrivalMode: 'LOCATION_CODE',
      arrivalToken: 'qr_pond_demo_02',
      arrivalCode: 'LEAF',
      arrivalInputMode: 'BOXED',
      questionContent: '請站在木棧道終點面朝東方，輸入「生態解說牌」上寫的關鍵水生植物名稱（提示：現場暗號為 LEAF，答案為 2 字）。',
      mediaAttachments: [],
      questionType: 'PASSWORD',
      choices: [],
      acceptedAnswers: ['睡蓮', '荷花'],
      matchOptions: { ignoreCase: true, ignoreWhitespace: true, normalizeFullWidth: true, ignorePunctuation: true },
      answerInputMode: 'BOXED',
      answerSlotCountOverride: null,
      puzzleHints: [
        { id: 'h_pond_1', orderIndex: 0, title: '提示 1 · 觀察目標', content: '看解說牌左下角最大的彩色植物插圖。', unlockDelaySec: 0, penaltyPoints: 10 },
        { id: 'h_pond_2', orderIndex: 1, title: '提示 2 · 字義線索', content: '白天會開花、晚上像「睡」著了一樣。', unlockDelaySec: 30, penaltyPoints: 15 },
      ],
      baseScore: 100,
      firstBloodBonus: 20,
      explanation: '睡蓮在夜間花瓣會閉合，是校園生態池中最具代表性的浮葉植物。',
      storyFragment: '涼亭石桌下留著一隻折成青蛙的舊信紙，裡面藏著音樂廊道的座標。',
    },
    {
      id: 'st_library',
      blueprintId: SEED_BLUEPRINT_ID,
      orderIndex: 2,
      isFinalStage: false,
      title: '舊圖書館迴廊',
      locationNote: '舊圖書館二樓西側紅磚迴廊公告欄',
      badgeConfig: { label: '典籍之鑰章', iconName: 'BookOpen', color: '#234B6E' },
      routeRiddle: '成千上萬個聲音安靜地躺在木架上等待被翻開，推開二樓西側的紅磚長廊，紙張與樟腦的香氣會引領你。',
      routeHints: [
        { id: 'rh_lib_1', content: '從東側樓梯上二樓，面向北方沿著紅磚拱門迴廊走到底。', penaltyPoints: 5 },
      ],
      arrivalMode: 'QR_CODE',
      arrivalToken: 'qr_lib_demo_03',
      arrivalCode: 'BOOK',
      arrivalInputMode: 'BOXED',
      questionContent:
        '推開舊圖書館二樓的木門，你在西側紅磚迴廊發現一張泛黃平面圖。圖上依序標記著「舊書庫 [1]」、「地圖室 [9]」、「音樂廊道 [2]」與「東側紅磚柱 [8]」。請依照圖上從左到右、由上到下的順序，輸入這座圖書館落成的年份密碼。',
      mediaAttachments: [
        {
          id: 'att_map_04',
          type: 'image',
          title: '舊圖書館泛黃平面圖 #04-A',
          url: SAMPLE_CLUE_MAP_SVG,
        },
      ],
      questionType: 'PASSWORD',
      choices: [],
      acceptedAnswers: ['1928', '1928年', '昭和三年'],
      matchOptions: { ignoreCase: true, ignoreWhitespace: true, normalizeFullWidth: true, ignorePunctuation: true },
      answerInputMode: 'BOXED',
      answerSlotCountOverride: 4,
      puzzleHints: [
        { id: 'h_lib_1', orderIndex: 0, title: '提示 1 · 觀察平面圖', content: '放大平面圖，注意方括號 [ ] 裡的四個阿拉伯數字。', unlockDelaySec: 0, penaltyPoints: 10 },
        { id: 'h_lib_2', orderIndex: 1, title: '提示 2 · 排列順序', content: '從左上角的舊書庫開始，接著左下、右上、最後右下。', unlockDelaySec: 30, penaltyPoints: 20 },
        { id: 'h_lib_3', orderIndex: 2, title: '提示 3 · 臨門一腳', content: '前兩碼為 19，代表二十世紀初的落成年代。', unlockDelaySec: 60, penaltyPoints: 30 },
      ],
      baseScore: 120,
      firstBloodBonus: 25,
      explanation: '四個房間編號依序組合為 1928，正是舊圖書館落成的那一年。',
      storyFragment: '你把 1928 填入館長筆記本後，最後一頁浮現了禮堂鐘樓的暗號！',
    },
    {
      id: 'st_boss',
      blueprintId: SEED_BLUEPRINT_ID,
      orderIndex: 3,
      isFinalStage: true,
      title: '禮堂鐘樓（最終壓軸）',
      locationNote: '大禮堂正門右側紅漆告示櫃',
      badgeConfig: { label: '百年守護徽章', iconName: 'Crown', color: '#B33A2B' },
      routeRiddle: '集齊前三枚徽章，最後的線索指向整座校園最高的報時者。站在大禮堂正門抬頭望，鐘聲即將響起。',
      routeHints: [
        { id: 'rh_boss_1', content: '回到中央廣場大禮堂正面入口處。', penaltyPoints: 0 },
      ],
      arrivalMode: 'SELF_CONFIRM',
      arrivalToken: 'qr_boss_demo_04',
      arrivalCode: 'BELL',
      arrivalInputMode: 'BOXED',
      questionContent: '館長留下的最後兩個字，代表這場百年慶典要守護的精神是什麼？',
      mediaAttachments: [],
      questionType: 'PASSWORD',
      choices: [],
      acceptedAnswers: ['傳承'],
      matchOptions: { ignoreCase: true, ignoreWhitespace: true, normalizeFullWidth: true, ignorePunctuation: true },
      answerInputMode: 'BOXED',
      answerSlotCountOverride: null,
      puzzleHints: [
        { id: 'h_boss_1', orderIndex: 0, title: '提示 1 · 回顧前關', content: '想想石碑、睡蓮與 1928 年的圖書館，都是為了把過去交給下一代。', unlockDelaySec: 0, penaltyPoints: 10 },
        { id: 'h_boss_2', orderIndex: 1, title: '提示 2 · 雙字成語', content: '第一個字是「傳」。', unlockDelaySec: 30, penaltyPoints: 20 },
      ],
      baseScore: 150,
      firstBloodBonus: 30,
      explanation: '百年校史的真正密碼不是某個年份，而是每一屆學生親手接棒的「傳承」。',
      storyFragment: '鐘樓大門緩緩開啟，你成功集滿所有徽章，守護了學校百年的記憶！',
    },
  ];

  const props: PropAsset[] = [
    {
      id: 'prop_lib_poster',
      blueprintId: SEED_BLUEPRINT_ID,
      stageId: 'st_library',
      usageType: 'PRINTABLE_POSTER',
      title: '張貼海報：百年校史泛黃平面圖',
      clueSpec: [
        'four clearly drawn connected rooms',
        'warm aged parchment background',
        'small compass rose pointing north in top right corner',
      ],
      aspectRatio: '3:4',
      textOverlayMode: 'BLANK_ZONE_OVERLAY',
      overlayTitle: '舊圖書館二樓藏書配置圖（1928）',
      overlayText: '舊書庫 [1]　→　地圖室 [9]\n音樂廊道 [2]　→　東側紅磚柱 [8]\n\n※ 請依編號順序拼出落成年份密碼。',
      promptEn:
        'High-contrast printable A4 escape room poster illustration with crisp readable details. Vintage aged parchment campus library floor plan. Key visual clues that must be clearly depicted: four clearly drawn connected rooms; warm aged parchment background; small compass rose pointing north in top right corner. Visual style: warm tactile hand-illustrated field journal style, cream paper texture, terracotta and forest green accents, crisp ink linework, high print clarity. Leave a clean uncluttered blank parchment or panel zone in the center for later Chinese text overlay. Do NOT generate any letters, words, numbers, or characters anywhere on the image. Aspect ratio 3:4.',
      promptZh: '1920 年代復古羊皮紙校園建築平面圖，手繪墨水線稿。中央預留乾淨留白區域供系統疊加繁體中文房間編號，右上角繪有指北羅盤。',
      negativePrompt: 'text, letters, chinese characters, garbled typography, watermark, blurry details',
      status: 'UPLOADED',
      fileUrl: SAMPLE_CLUE_MAP_SVG,
      printNote: '彩印 A4 直式 1 張，張貼於舊圖書館二樓西側紅磚迴廊公告欄高度 140cm 處。',
    },
    {
      id: 'prop_pond_card',
      blueprintId: SEED_BLUEPRINT_ID,
      stageId: 'st_pond',
      usageType: 'DIGITAL_CLUE',
      title: '線索插畫：生態池清晨與夜晚睡蓮對比',
      clueSpec: ['two botanical sketches of water lily', 'left flower open in morning sun', 'right flower closed under moonlight'],
      aspectRatio: '4:3',
      textOverlayMode: 'NO_TEXT',
      promptEn:
        'Digital clue illustration optimized for mobile screen zoom inspection. Botanical field sketch showing water lily day and night cycle. Key visual clues that must be clearly depicted: two botanical sketches of water lily; left flower open in morning sun; right flower closed under moonlight. Visual style: ' +
        THEMES.campus.styleAnchor +
        '. Pure visual storytelling clue with zero text, zero letters, zero numbers, zero captions, and zero watermarks. Aspect ratio 4:3.',
      promptZh: '純視覺自然觀察手帳插畫：左側睡蓮於晨光中盛開，右側睡蓮於月光下閉合，畫面不可含任何文字。',
      negativePrompt: 'text, letters, chinese characters, watermark, blurry',
      status: 'PROMPT_ONLY',
      printNote: '上傳至本關題目附圖（手機放大檢視用）。',
    },
  ];

  for (const [stage, promptZh] of [
    [stages[0], '畫出校門的創校石碑與首屆畢業班的浮雕，保留右側校訓的拓印位置。'],
    [stages[3], '畫出禮堂鐘樓與三枚相扣的徽章，讓手帳末頁留出兩個空格。'],
  ] as const) {
    props.push({
      id: `prop_${stage.id}`, blueprintId: SEED_BLUEPRINT_ID, stageId: stage.id,
      title: stage.title, usageType: 'PRINTABLE_POSTER', textOverlayMode: 'NO_TEXT', aspectRatio: '3:4',
      clueSpec: [], promptZh, promptEn: '', negativePrompt: '', status: 'PROMPT_ONLY', printNote: stage.locationNote,
    });
  }

  return {
    id: SEED_BLUEPRINT_ID,
    ownerId,
    title: '百年校史館之謎',
    description: '結合校門石碑、生態池、舊圖書館迴廊與大禮堂鐘樓的校園實境解謎冒險。',
    targetAudience: '國小高年級 / 國中',
    themeId: 'campus',
    styleAnchor: THEMES.campus.styleAnchor,
    introTitle: '一封來自 1928 年的遺失信件',
    introContent:
      '各位探險員好！校慶前夕，圖書館館長在老書櫃夾層發現了一本殘缺的百年記憶手帳。請與隊友合作解開前往謎語、掃描現場 QR 或輸入暗號解鎖題目，集滿全部徽章並喚醒禮堂鐘樓的最終密碼！',
    outroSuccessContent: '恭喜完成所有關卡！你們成功找回百年校史的每一塊拼圖，成為校園最棒的記憶守護者！',
    outroTimeoutContent: '時間到了！雖然還差最後幾步，但大家在解謎過程中的團隊合作一樣精彩。請回大廳觀看完整解答回顧。',
    orderMode: 'FREE',
    hasFinalStage: true,
    timeLimitSec: 3600,
    scoringConfig: {
      defaultBaseScore: 100,
      defaultFirstBloodBonus: 20,
      completionBonus: 50,
      minStageScore: 10,
      wrongAnswerPenalty: 5,
      freeWrongAttempts: 2,
    },
    antiCheatConfig: {
      cooldownThreshold: 3,
      cooldownSeconds: 20,
      progressiveCooldown: false,
      stuckAlertMinutes: 8,
    },
    stages,
    props,
    createdAt: now,
    updatedAt: now,
  };
}

export function createSeedDemoRoom(bp: GameBlueprint): {
  room: RoomSession;
  teams: Team[];
  players: Player[];
  progress: StageProgress[];
  broadcasts: BroadcastMessage[];
} {
  const startMs = Date.now() - 18 * 60 * 1000;
  const startedAt = new Date(startMs).toISOString();
  const room: RoomSession = {
    id: SEED_ROOM_ID,
    roomCode: SEED_ROOM_CODE,
    blueprintId: bp.id,
    blueprintSnapshot: structuredClone(bp),
    hostId: 'host_demo',
    playMode: 'TEAM',
    teamRule: 'PRESET_SELECT',
    allowSplitTeam: true,
    allowLateJoin: true,
    status: 'PLAYING',
    timeLimitSec: 3600,
    startedAt,
    pausedAt: null,
    totalPausedMs: 0,
    endedAt: null,
    createdAt: new Date(startMs - 10 * 60 * 1000).toISOString(),
  };

  const teams: Team[] = [
    { id: 'tm_breeze', roomId: SEED_ROOM_ID, name: '微風小隊', recommendedStartStageId: 'st_gate', scoreAdjustment: 0, createdAt: startedAt },
    { id: 'tm_star', roomId: SEED_ROOM_ID, name: '星辰小隊', recommendedStartStageId: 'st_pond', scoreAdjustment: 0, createdAt: startedAt },
    { id: 'tm_library', roomId: SEED_ROOM_ID, name: '圖書特攻隊', recommendedStartStageId: 'st_library', scoreAdjustment: 0, createdAt: startedAt },
  ];

  const players: Player[] = [
    { id: 'pl_1', roomId: SEED_ROOM_ID, teamId: 'tm_breeze', displayName: '林宥辰', sessionToken: 'tok_demo_1', lastSeenAt: new Date().toISOString(), isKicked: false },
    { id: 'pl_2', roomId: SEED_ROOM_ID, teamId: 'tm_breeze', displayName: '陳妍希', sessionToken: 'tok_demo_2', lastSeenAt: new Date().toISOString(), isKicked: false },
    { id: 'pl_3', roomId: SEED_ROOM_ID, teamId: 'tm_star', displayName: '張宇翔', sessionToken: 'tok_demo_3', lastSeenAt: new Date().toISOString(), isKicked: false },
    { id: 'pl_4', roomId: SEED_ROOM_ID, teamId: 'tm_library', displayName: '王小明', sessionToken: 'tok_demo_4', lastSeenAt: new Date().toISOString(), isKicked: false },
    { id: 'pl_5', roomId: SEED_ROOM_ID, teamId: 'tm_library', displayName: '林小華', sessionToken: 'tok_demo_5', lastSeenAt: new Date().toISOString(), isKicked: false },
  ];

  const stuckArrivedAt = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const progress: StageProgress[] = [
    // 微風小隊：已過 3 關，正進行最終壓軸
    { id: 'pr_1', roomId: SEED_ROOM_ID, participantId: 'tm_breeze', stageId: 'st_gate', status: 'CLEARED', startedNavigatingAt: startedAt, arrivedAt: startedAt, clearedAt: new Date(startMs + 4 * 60_000).toISOString(), wrongAttempts: 0, consecutiveWrong: 0, cooldownUntil: null, unlockedHintIds: [], unlockedRouteHintIds: [], earnedScore: 120, isFirstBlood: true, clearedByPlayerId: 'pl_1' },
    { id: 'pr_2', roomId: SEED_ROOM_ID, participantId: 'tm_breeze', stageId: 'st_pond', status: 'CLEARED', startedNavigatingAt: startedAt, arrivedAt: startedAt, clearedAt: new Date(startMs + 9 * 60_000).toISOString(), wrongAttempts: 1, consecutiveWrong: 0, cooldownUntil: null, unlockedHintIds: [], unlockedRouteHintIds: [], earnedScore: 120, isFirstBlood: true, clearedByPlayerId: 'pl_2' },
    { id: 'pr_3', roomId: SEED_ROOM_ID, participantId: 'tm_breeze', stageId: 'st_library', status: 'CLEARED', startedNavigatingAt: startedAt, arrivedAt: startedAt, clearedAt: new Date(startMs + 15 * 60_000).toISOString(), wrongAttempts: 0, consecutiveWrong: 0, cooldownUntil: null, unlockedHintIds: ['h_lib_1'], unlockedRouteHintIds: [], earnedScore: 135, isFirstBlood: true, clearedByPlayerId: 'pl_1' },
    { id: 'pr_4', roomId: SEED_ROOM_ID, participantId: 'tm_breeze', stageId: 'st_boss', status: 'NAVIGATING', startedNavigatingAt: new Date(startMs + 16 * 60_000).toISOString(), arrivedAt: null, clearedAt: null, wrongAttempts: 0, consecutiveWrong: 0, cooldownUntil: null, unlockedHintIds: [], unlockedRouteHintIds: [], earnedScore: 0, isFirstBlood: false, clearedByPlayerId: null },
    // 星辰小隊：已過 2 關
    { id: 'pr_5', roomId: SEED_ROOM_ID, participantId: 'tm_star', stageId: 'st_gate', status: 'CLEARED', startedNavigatingAt: startedAt, arrivedAt: startedAt, clearedAt: new Date(startMs + 6 * 60_000).toISOString(), wrongAttempts: 0, consecutiveWrong: 0, cooldownUntil: null, unlockedHintIds: [], unlockedRouteHintIds: [], earnedScore: 100, isFirstBlood: false, clearedByPlayerId: 'pl_3' },
    { id: 'pr_6', roomId: SEED_ROOM_ID, participantId: 'tm_star', stageId: 'st_pond', status: 'CLEARED', startedNavigatingAt: startedAt, arrivedAt: startedAt, clearedAt: new Date(startMs + 13 * 60_000).toISOString(), wrongAttempts: 0, consecutiveWrong: 0, cooldownUntil: null, unlockedHintIds: ['h_pond_1'], unlockedRouteHintIds: [], earnedScore: 90, isFirstBlood: false, clearedByPlayerId: 'pl_3' },
    { id: 'pr_7', roomId: SEED_ROOM_ID, participantId: 'tm_star', stageId: 'st_library', status: 'NAVIGATING', startedNavigatingAt: new Date(startMs + 14 * 60_000).toISOString(), arrivedAt: null, clearedAt: null, wrongAttempts: 0, consecutiveWrong: 0, cooldownUntil: null, unlockedHintIds: [], unlockedRouteHintIds: [], earnedScore: 0, isFirstBlood: false, clearedByPlayerId: null },
    // 圖書特攻隊：於第 3 關卡關 10 分鐘（觸發預警）
    { id: 'pr_8', roomId: SEED_ROOM_ID, participantId: 'tm_library', stageId: 'st_gate', status: 'CLEARED', startedNavigatingAt: startedAt, arrivedAt: startedAt, clearedAt: new Date(startMs + 5 * 60_000).toISOString(), wrongAttempts: 0, consecutiveWrong: 0, cooldownUntil: null, unlockedHintIds: [], unlockedRouteHintIds: [], earnedScore: 100, isFirstBlood: false, clearedByPlayerId: 'pl_4' },
    { id: 'pr_9', roomId: SEED_ROOM_ID, participantId: 'tm_library', stageId: 'st_library', status: 'SOLVING', startedNavigatingAt: stuckArrivedAt, arrivedAt: stuckArrivedAt, clearedAt: null, wrongAttempts: 2, consecutiveWrong: 2, cooldownUntil: null, unlockedHintIds: ['h_lib_1'], unlockedRouteHintIds: [], earnedScore: 0, isFirstBlood: false, clearedByPlayerId: null },
  ];

  const broadcasts: BroadcastMessage[] = [
    { id: 'br_1', roomId: SEED_ROOM_ID, content: '歡迎來到百年校史館之謎！移動時請在走廊慢走，注意安全。', createdAt: new Date(startMs + 1 * 60_000).toISOString() },
    { id: 'br_2', roomId: SEED_ROOM_ID, content: '小提醒：舊圖書館迴廊的平面圖有四個房間編號喔！', createdAt: new Date(Date.now() - 2 * 60_000).toISOString() },
  ];

  return { room, teams, players, progress, broadcasts };
}
