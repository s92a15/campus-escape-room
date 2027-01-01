# DESIGN.md — 謎境校園（Campus Escape Room）設計系統

本文件定義多人連線校園實境密室逃脫系統的視覺設計規範、4 套內建主題皮膚 Token、響應式與列印排版規則，供後續 React + Tailwind CSS v4 實作與 AI 生圖風格錨點統一引用。

---

## 1. Hallmark Floor 核心設計規則

1. **全面 Token 化**：所有色彩、字型、圓角與陰影一律透過 `:root` 與 `[data-theme="..."]` CSS 變數宣告；元件樣式禁止出現寫死的 hex 色碼或 `font-family`。
2. **禁止廉價 AI 視覺模板**：
   - 禁止紫藍漸層（purple-to-blue gradients）。
   - 禁止卡片包卡片（nested cards inside cards）；次層級區塊改用分隔線、`--surface-muted` 底色帶或留白區隔。
   - 禁止以 Emoji 充當介面圖示；統一使用 Lucide 向量圖示或自訂 SVG 徽章外框。
   - 禁止裝飾性狀態圓點（status dots）；狀態改用清晰文字標籤＋底色膠囊。
3. **動畫與效能底線**：
   - 禁止 `transition: all`；僅允許對 `transform`、`opacity`、`color`、`background-color`、`border-color` 做過渡，動畫僅使用 `transform` 與 `opacity`。
   - 必須提供 `@media (prefers-reduced-motion: reduce)` 降級規則，停止非必要動態。
4. **版面與無障礙**：
   - `html, body` 設定 `overflow-x: clip`（禁止 `overflow-x: hidden` 與 `100vw`）。
   - 所有可互動元素具備立即可見的 `:focus-visible` 外框。
   - 行動端與平板玩家端所有可點擊控制項最小尺寸 `44px × 44px`。
   - 圖片網格欄位一律使用 `minmax(0, 1fr)`；大標題套用 `overflow-wrap: break-word; min-width: 0`。
   - 標籤與欄位名稱使用內文字型縮小一階，不使用全大寫追蹤字距（tracked uppercase）。

---

## 2. 四套內建主題皮膚（依劇本 `themeId` 動態切換）

### 2.1 `campus` — 校園探險（Campus Expedition，預設亮色）
溫暖、具紙本手帳觸感的校園實境探索風格，適合國小高年級至高中校園活動。

- **Surface**
  - `--bg`: `#FAF7F0`
  - `--surface`: `#FFFFFF`
  - `--surface-muted`: `#EFE9DC`
  - `--border`: `#DDD4C3`
- **Text**
  - `--ink`: `#172B2E`
  - `--ink-muted`: `#4E6366`
- **Brand & Semantic**
  - `--primary`: `#D96B27`（陶土琥珀）
  - `--primary-ink`: `#FFFFFF`
  - `--secondary`: `#2E6F5E`（森林墨綠）
  - `--danger`: `#C0392B`
  - `--success`: `#257A4B`
  - `--warning`: `#B86E14`
- **Typography & Shape**
  - 標題字型：`"Plus Jakarta Sans", "Noto Sans TC", sans-serif`
  - 內文字型：`"Noto Sans TC", "Plus Jakarta Sans", sans-serif`
  - 數字／計時：`"JetBrains Mono", "Plus Jakarta Sans", monospace`（啟用 `tabular-nums`）
  - 圓角：`--radius-sm: 8px`、`--radius-md: 12px`、`--radius-full: 9999px`
  - 徽章外框：圓形郵戳章（stamp-seal）風格，外環雙細線。
- **AI 生圖 `styleAnchor`**：
  ```text
  warm tactile hand-illustrated field journal style, cream paper texture, terracotta and forest green accents, crisp ink linework, high print clarity
  ```

### 2.2 `manor` — 神秘古堡（Arcane Manor，深色襯線）
燭光書房與黃銅火漆印章氛圍，適合懸疑推理、奇幻或歷史古蹟劇本。

- **Surface**
  - `--bg`: `#161311`
  - `--surface`: `#231E1A`
  - `--surface-muted`: `#2F2822`
  - `--border`: `#4A3E32`
- **Text**
  - `--ink`: `#F2E9DC`
  - `--ink-muted`: `#B6A896`
- **Brand & Semantic**
  - `--primary`: `#D4A351`（古銅黃銅）
  - `--primary-ink`: `#161311`
  - `--secondary`: `#A8383B`（火漆緋紅）
  - `--danger`: `#E05252`
  - `--success`: `#4E9A6F`
  - `--warning`: `#E0A84C`
- **Typography & Shape**
  - 標題字型：`"Playfair Display", "Noto Serif TC", serif`
  - 內文字型：`"Noto Sans TC", sans-serif`
  - 數字／計時：`"IBM Plex Mono", monospace`（`tabular-nums`）
  - 圓角：`--radius-sm: 4px`、`--radius-md: 6px`
  - 邊框質感：細黃銅線條（hairline brass border）。
  - 徽章外框：浮雕火漆印章（embossed wax-seal）風格。
- **AI 生圖 `styleAnchor`**：
  ```text
  atmospheric vintage arcane library illustration, candlelight warm brass gold and deep espresso shadows, aged parchment, fine etching detail
  ```

### 2.3 `cyber` — 賽博特務（Cyber Agent，深色戰術）
高對比藍圖戰術終端風格，嚴格禁止紫藍漸層，適合資訊科技、解密任務或密室逃脫特務劇本。

- **Surface**
  - `--bg`: `#0A0F18`
  - `--surface`: `#131C2B`
  - `--surface-muted`: `#1B273B`
  - `--border`: `#2A3B54`
- **Text**
  - `--ink`: `#E6F1F5`
  - `--ink-muted`: `#8CA1B8`
- **Brand & Semantic**
  - `--primary`: `#00D4C8`（戰術青）
  - `--primary-ink`: `#0A0F18`
  - `--secondary`: `#F5A623`（警示琥珀）
  - `--danger`: `#FF4D5E`
  - `--success`: `#2CD67B`
  - `--warning`: `#F5A623`
- **Typography & Shape**
  - 標題字型：`"Space Grotesk", "Noto Sans TC", sans-serif`
  - 內文字型：`"Noto Sans TC", "Space Grotesk", sans-serif`
  - 數字／計時：`"JetBrains Mono", monospace`（`tabular-nums`）
  - 圓角：`--radius-sm: 2px`、`--radius-md: 4px`
  - 裝飾質感：低對比度線框戰術網格（wireframe grid），無發光暈染漸層。
  - 徽章外框：六角形戰術證章（hexagonal tactical insignia）。
- **AI 生圖 `styleAnchor`**：
  ```text
  clean tactical blueprint espionage illustration, deep midnight slate background, crisp cyan and amber schematic lines, high-contrast minimal graphic design
  ```

### 2.4 `archive` — 古籍偵探（Vintage Archive，暖色編輯）
檔案夾、打字機編號與墨印蓋章風格，適合文史踏查、圖書館解密或偵探調查劇本。

- **Surface**
  - `--bg`: `#F3ECE1`
  - `--surface`: `#FBF7F0`
  - `--surface-muted`: `#E6DCCB`
  - `--border`: `#C9BBA6`
- **Text**
  - `--ink`: `#2A1F18`
  - `--ink-muted`: `#665648`
- **Brand & Semantic**
  - `--primary`: `#234B6E`（普魯士墨藍）
  - `--primary-ink`: `#FBF7F0`
  - `--secondary`: `#B33A2B`（朱印紅）
  - `--danger`: `#B33A2B`
  - `--success`: `#2F6F4E`
  - `--warning`: `#9E6216`
- **Typography & Shape**
  - 標題字型：`"Noto Serif TC", serif`
  - 內文字型：`"Noto Sans TC", sans-serif`
  - 案號／計時：`"IBM Plex Mono", monospace`（`tabular-nums`）
  - 圓角：`--radius-sm: 2px`、`--radius-md: 4px`
  - 裝飾質感：卷宗標籤頁（dossier folder tabs）。
  - 徽章外框：矩形檔案印泥戳章（stamped ink seal）。
- **AI 生圖 `styleAnchor`**：
  ```text
  1930s detective case dossier illustration, vintage newsprint paper grain, Prussian blue and vermilion stamp ink accents, clean mid-century editorial line art
  ```

---

## 3. 字級與間距基準（Shared Scale）

- 基礎間距（4px 網格）：`4 / 8 / 12 / 16 / 20 / 24 / 32 / 40 / 48 / 64px`
- 內文最小字級：行動端與桌面端內文一律 `>= 16px`（輔助說明最小 `13px`，大螢幕投影端最小 `20px`）。
- 行高：繁體中文內文 `1.65`，標題 `1.25`。
- 等寬對齊：所有倒數計時器、分數、房碼與排行榜數字一律使用 `font-variant-numeric: tabular-nums`。

---

## 4. 響應式斷點與四大視角佈局

| 視角 | 目標裝置與寬度 | 佈局重點 |
|---|---|---|
| 玩家行動端 (`Player`) | 手機 `360px–430px` / 平板 `768px–1024px` | 題目區可捲動，鍵盤開啟時保留輸入區與提交鈕。頂部顯示時間與分數，底部 3 分頁為地圖／目前關卡／徽章牆（含徽章數）。地圖以綠色勾章和關卡編號標示已過關關卡。 |
| 劇本與 AI 工坊 (`Studio`) | 桌面 `1280px–1920px`（內容置中限寬 `1600px`） | 三欄工作區：左欄關卡列表 20%、中欄表單編輯 45%、右欄 AI 助手與道具 Prompt 工坊 35% |
| 主持人即時控場台 (`Host Console`) | 桌面 `1280px–1920px`（內容置中限寬 `1600px`） | 頂部指令列 + 單排 KPI 摘要條 + 左 70% 即時戰況矩陣 / 右 30% 隊伍救援抽屜 |
| 大螢幕投影看板 (`Projector`) | `16:9` 投影／電視（6 公尺遠距可讀） | 超大候場 QR 與 6 碼房碼、高對比即時積分排行榜、全場廣播橫幅與首殺播報 |

---

## 5. 現場道具列印包（`@media print`）A4 規範

- 紙張設定：`@page { size: A4 portrait; margin: 12mm; }`，橫式道具另套用 `@page landscape-poster { size: A4 landscape; margin: 10mm; }`。
- 分頁控制：每張 QR 驗證海報與實體道具海報強制 `page-break-after: always; break-inside: avoid;`。
- 色彩保真：`print-color-adjust: exact;` 確保主題邊框與徽章列印清晰。
- 留白文字疊加（`BLANK_ZONE_OVERLAY`）：以相對定位容器疊加向量清晰的繁體中文字塊，避免 AI 生圖中文字亂碼，保證影印機／彩印輸出銳利可讀。
- 隱藏非列印元素：列印時自動隱藏頂部導覽列、按鈕與側邊欄。
- 列印包內容順序：
  1. 房間加入 QR Code 總海報
  2. 各關卡現場張貼到達驗證 QR Code（含關卡編號與張貼地點備註）
  3. 所有 `PRINTABLE_POSTER` 實體道具海報（含疊加中文字）
  4. 場地張貼檢核表（Setup Checklist）

---

## 6. 字數方格答題輸入規範（Character-Slot Answer Input）

- **預設行為**：文字／數字密碼題預設啟用字數方格輸入（`answerInputMode = 'BOXED'`），依第一組「主要標準答案」去除空白後的 Unicode 字元數（`Array.from(str).length`）呈現對應數量的方格作為字數提示（例如 4 字答案呈現 4 個方格）；到達驗證 `LOCATION_CODE` 亦可選配啟用。
- **主持人可覆寫與多組答案相容**：
  - 主持人可在關卡編輯器切換為一般文字框（`TEXT`），或手動覆寫顯示格數（`answerSlotCountOverride`）。
  - 若該關設定多組可接受答案且與主要答案字數不同，編輯器自動提示主持人（建議統一字數或改用一般文字框）；方格輸入框預設對應顯示格數，若後端存在較長替代答案則允許彈性延伸不阻擋輸入。
- **中文輸入法（IME）安全實作底線**：
  - 禁止使用多個獨立 `<input maxLength={1}>`（會破壞注音／倉頡／拼音組字與連續貼上）。
  - 採用單一透明／隱藏原生 `<input type="text">` 承接完整 IME 組字（`compositionstart` / `compositionend`）、貼上與 Backspace；外層以 `Array.from(value)` 渲染 `N` 個方格。
  - 單格最小尺寸 `44px × 44px`，當前游標格套用 `:focus-visible` 高亮邊框；超過 8 字自動換行排列，避免手機水平溢位。
- **防作弊安全原則**：後端 `verify_arrival` RPC 僅回傳 `answer_input_mode` 與 `answer_slot_count` 整數，絕不下發任何答案明文或長度以上的驗證細節。
