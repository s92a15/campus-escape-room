# 謎境校園｜GitHub Pages ＋ Supabase 零基礎部署指南

本專案預設自帶 **「本機即時示範模式（`localStorage` + `BroadcastChannel`）」**：在尚未接上 Supabase 之前，直接部署到 GitHub Pages 也能在同裝置多開分頁體驗完整功能。若要開放給 **20–80 人跨手機／平板即時連線**並啟用真實 AI API，請依下列步驟完成免費開通（全程免綁信用卡）。

---

## 步驟一：建立免費 Supabase 後端專案

1. 前往 [Supabase](https://supabase.com/)，直接用 **GitHub 帳號登入**。
2. 點擊 **New project**，選擇離台灣最近的區域（如 `Northeast Asia (Tokyo)` 或 `Southeast Asia (Singapore)`），設定資料庫密碼並建立專案。
3. 進入 **SQL Editor**，依序執行尚未套用的 migration，直到 `000020`。若已套用到 `000019`，只需執行 `000020`，不要重跑舊檔。**執行 `000019` 前，先確認指定管理員已建立帳號、完成信箱驗證，且 `host_profiles` 的 `is_approved` 和 `is_admin` 都是 `true`。** 新專案請先在 Authentication 建立這位管理員，再套用 `000019`。
   - [20261231000001_init_schema.sql](supabase/migrations/20261231000001_init_schema.sql)（建立資料表、Realtime、Storage Bucket `escape-media` 與 RLS 防作弊規則）
   - [20261231000002_game_rpcs.sql](supabase/migrations/20261231000002_game_rpcs.sql)（建立加入房間、安全讀取字數方格等 RPC）
   - [20261231000003_auth_host_trigger.sql](supabase/migrations/20261231000003_auth_host_trigger.sql)（主持人帳號建立流程）
   - [20261231000004_grants_and_backfill.sql](supabase/migrations/20261231000004_grants_and_backfill.sql)（既有帳號及權限設定）
   - [20261231000005_player_state.sql](supabase/migrations/20261231000005_player_state.sql)（更新玩家狀態 RPC）
   - [20261231000006_player_room_notifications.sql](supabase/migrations/20261231000006_player_room_notifications.sql)（玩家房間更新通知）
   - [20261231000007_game_rules.sql](supabase/migrations/20261231000007_game_rules.sql)（伺服器計時、進度鎖、首殺、組隊與調分）
   - [20261231000008_leaderboard.sql](supabase/migrations/20261231000008_leaderboard.sql)（玩家、主持人與投影共用排行榜）
   - [20261231000009_save_blueprint.sql](supabase/migrations/20261231000009_save_blueprint.sql)（整份劇本交易儲存與版本檢查）
   - [20261231000010_validate_join.sql](supabase/migrations/20261231000010_validate_join.sql)（加入時檢查 1–20 字暱稱）
   - [20261231000011_room_resume.sql](supabase/migrations/20261231000011_room_resume.sql)（先套用，再部署前端。保留舊資料，更新加入規則並建立接續申請與主持人核准 RPC。）
   - [20261231000012_offline_play.sql](supabase/migrations/20261231000012_offline_play.sql)（玩家離線資料包、依序補送操作與防重複計分收據。）
   - [20261231000013_ai_usage_writer.sql](supabase/migrations/20261231000013_ai_usage_writer.sql)（授予 Edge Function 寫入 AI 使用紀錄及取用流水號的權限，不開放玩家或主持人直接寫入。）
   - [20270101000014_live_play.sql](supabase/migrations/20270101000014_live_play.sql)（部署前端前先套用。加入玩家名單、地點與首通狀態，支援掃碼求助及主持人救援復原。）
   - [20270101000015_host_rescue_status.sql](supabase/migrations/20270101000015_host_rescue_status.sql)（依場次狀態限制主持人救援與調分。）
   - [20270101000016_player_sync.sql](supabase/migrations/20270101000016_player_sync.sql)（更新玩家狀態同步。）
   - [20270102000017_answer_cooldown.sql](supabase/migrations/20270102000017_answer_cooldown.sql)（先套用再部署前端。預設每連錯 3 次冷卻 20 秒，冷卻後重新計次，保留排行榜累計錯答。）
   - [20270102000018_cancel_arrival_help.sql](supabase/migrations/20270102000018_cancel_arrival_help.sql)（先套用再部署前端。讓房間主持人取消掃碼解鎖請求，不改動關卡進度或分數。）
   - [20270102000019_host_registration.sql](supabase/migrations/20270102000019_host_registration.sql)（先套用再部署前端。預設關閉教師註冊，保留既有帳號與核准狀態。重跑不會重設開關。）
   - [20270102000020_ai_prompt_templates.sql](supabase/migrations/20270102000020_ai_prompt_templates.sql)（為每位主持人儲存題目草稿和道具設計兩份指令。舊帳號未設定時使用預設值。套用後先重新部署 `ai-copilot`，再部署前端。）
   - [20270102000021_question_design.sql](supabase/migrations/20270102000021_question_design.sql)（儲存想法、題目草稿和道具設計，更新玩家狀態投影。）
   - [20270102000022_puzzle_spec.sql](supabase/migrations/20270102000022_puzzle_spec.sql)（儲存教師用謎題規格。舊劇本不需回填。套用後部署 `ai-copilot`，最後部署前端。）

   選擇沒有進行中場次的時段升級。`000007` 會回填舊通關紀錄；舊資料只有累計暫停時間，無法精確還原完賽後才發生的暫停。舊關卡得分不會重算。部署後請主持人重新載入編輯器，避免舊頁面沿用分次儲存流程。

   在隔離測試專案依序執行 `supabase/tests/player_room.sql`、`supabase/tests/game_rules.sql`、`supabase/tests/save_blueprint.sql`、`supabase/tests/player_sync.sql`、`supabase/tests/host_registration.sql`。五份測試都以 `rollback` 結束，不屬於 migration。再用兩個獨立連線同時答對同一關，確認 `stage_first_clears` 只有一筆、排行榜只有一方取得加分。

   先更新資料庫再部署前端。玩家即時通知使用 Realtime 的公開 Broadcast 頻道 `player-room:<房間 ID>`，只傳送 `changed` 空通知，不需要開放資料表讀取權限。若專案只允許私人頻道，請保留既有的權限要求；此時玩家改由前景每 30 秒輪詢，以及回到頁面或恢復連線時重新同步。請先在測試環境用兩台裝置驗證開始、暫停、廣播與隊友進度，確認不需等待輪詢就能更新後再上線。

4. 到 **Project Settings → API** 複製兩個值：
   - `Project URL` → 對應 `VITE_SUPABASE_URL`
   - `anon public key` → 對應 `VITE_SUPABASE_ANON_KEY`

---

## 步驟二：設定 Email 密碼登入與主持人白名單

1. 在 Supabase 的 **Authentication → Providers** 啟用 Email 密碼登入。
2. 在 **Authentication → URL Configuration** 設定正式站網址，並將部署首頁加入允許的返回網址。驗證信與重設密碼信共用這個網址；保留部署子目錄和結尾的 `/`，不要加 `#/host`。部署後用測試帳號實際收信，確認連結可開啟設定新密碼頁，且新密碼可登入。
3. 使用 `000019` 指定的管理員帳號登入主持人後台，在「劇本庫／活動場次」旁切換「開放教師註冊」。開放後，申請人仍須完成信箱驗證，再由管理者在 `host_profiles` 將 `is_approved` 設為 `true`。其他管理員不能切換。
4. 關閉時，登入頁顯示「暫不開放註冊」。本專案的 Auth 帳號皆為主持人，因此資料庫也會擋下直接建立 Auth 帳號的操作。既有帳號可照常登入、重設密碼，玩家入場與本機示範不受影響。

   若要退回舊前端並恢復原本的開放註冊行為，請先在後台開啟註冊，再回退前端。若必須撤回資料庫攔截，請由資料庫管理者在 SQL Editor 執行 `drop trigger if exists check_host_registration on auth.users;`。這會允許直接註冊，僅在確定要重新開放時執行；重跑 `000019` 即可恢復攔截。

---

## 步驟三：部署 AI 助手 Edge Function（支援 Gemini & OpenAI 相容介面）

若已啟用 AI 助手，套用 `000022` 後請重新部署 `ai-copilot`。上傳 `supabase/functions/ai-copilot/` 內完整六個檔案：`index.ts`、`contract.ts`、`art.ts`、`puzzle.ts`、`spec.ts`、`deno.json`。函式用登入者身分讀取主持人核准狀態、設定與配額，只在寫入使用紀錄時使用服務角色。此步驟不會隨 SQL migration 或前端部署自動執行。

部署後，用已核准帳號開啟劇本的「提示」頁。按「AI 生成三段提示」，確認三段內容直接填入。修改其中一段，再按「AI 改寫三段提示」，確認 AI 參考新內容改寫，沒有追加三段。另確認未核准帳號仍無法呼叫模型。

若已安裝 Supabase CLI：

```bash
supabase login
supabase link --project-ref <你的專案ID>
supabase secrets set PLATFORM_AI_PROVIDER=gemini PLATFORM_AI_API_KEY=<你的Gemini金鑰> PLATFORM_AI_MODEL=gemini-2.5-flash PLATFORM_AI_REVIEW_MODEL=gemini-2.5-pro
supabase functions deploy ai-copilot
```

- 管理者亦可改設 `PLATFORM_AI_PROVIDER=openai_compatible` 並加上 `PLATFORM_AI_BASE_URL` 切換供應商。
- 老師亦可在主持人後台「AI 與金鑰設定」切換為 **自帶 API Key（BYOK）**，不佔用平台額度。
- 選供應商、確認 HTTPS Base URL，填好金鑰後按「抓取模型」。選取後會填入兩個模型欄位並直接向該服務發出少量測試請求。若服務不允許瀏覽器跨來源存取，請確認 CORS 設定或手動填寫模型。測試不會自動儲存設定。

---

## 步驟四：部署前端至 GitHub Pages

離線重整需要 HTTPS、正式建置的 `offline.js` 和同版 `assets/`，請一起部署完整的 `dist/`。第一次加入須先連網；玩家開啟遊戲後，裝置會保留身分、遊戲資料和待補送操作。不要清除網站資料或以無痕模式遊玩。圖片、音訊與 PDF 需允許跨來源下載才能預存；外部連結不保證離線可用。離線判題需要事先下載謎題、提示、解說與答案摘要，不適用於須保密試題的考試。

驗收時請使用同一個加入 QR Code：

1. 在原裝置掃碼，確認畫面顯示該房間的暱稱。選 **重新開始**，確認回到首頁、房碼保留、暱稱已清空。先不要加入，再掃一次，選 **繼續遊戲**，確認原進度仍在。
2. 在掃碼關卡請主持人協助解鎖。主持人選 **取消請求** 後，確認玩家仍在前往階段、分數不變，且可再次求助。
3. 在原裝置斷網、答題、重整，再恢復連線。確認徽章保留，主持台分數只增加一次。
4. 確認舊裝置已上傳所有進度，再用新裝置掃碼。選 **用房碼找回進度**，點自己的名字，由主持人確認本人後核准。尚未上傳的操作不會自動移到另一台裝置。

主持台超過 75 秒沒收到該隊任何玩家的更新便標示離線；關閉遊戲或把瀏覽器切到背景也可能觸發此提示。

1. 將本資料夾推送至 GitHub 新建立的 Repository（分支名稱 `main`）。
2. 進入 GitHub Repository → **Settings → Pages**，在 **Source** 選擇 **GitHub Actions**。
3. 進入 **Settings → Secrets and variables → Actions**，新增兩個 Repository Secrets：
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. 重新觸發 `.github/workflows/deploy.yml`（或推送任何 commit 至 `main`），等待綠燈後即可取得 `https://<你的帳號>.github.io/<儲存庫名稱>/` 正式 HTTPS 網址（手機相機掃碼可直接運作）。
