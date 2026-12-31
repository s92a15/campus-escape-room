# 謎境校園｜GitHub Pages ＋ Supabase 零基礎部署指南

本專案預設自帶 **「本機即時示範模式（`localStorage` + `BroadcastChannel`）」**：在尚未接上 Supabase 之前，直接部署到 GitHub Pages 也能在同裝置多開分頁體驗完整功能。若要開放給 **20–80 人跨手機／平板即時連線**並啟用真實 AI API，請依下列步驟完成免費開通（全程免綁信用卡）。

---

## 步驟一：建立免費 Supabase 後端專案

1. 前往 [Supabase](https://supabase.com/)，直接用 **GitHub 帳號登入**。
2. 點擊 **New project**，選擇離台灣最近的區域（如 `Northeast Asia (Tokyo)` 或 `Southeast Asia (Singapore)`），設定資料庫密碼並建立專案。
3. 進入 **SQL Editor**，依序執行尚未套用的 migration。若已套用到 `000009`，只執行 `000010`，不要重跑舊檔：
   - [20261231000001_init_schema.sql](supabase/migrations/20261231000001_init_schema.sql)（建立資料表、Realtime、Storage Bucket `escape-media` 與 RLS 防作弊規則）
   - [20261231000002_game_rpcs.sql](supabase/migrations/20261231000002_game_rpcs.sql)（建立加入房間、安全讀取字數方格、一次性重連碼等 RPC）
   - [20261231000003_auth_host_trigger.sql](supabase/migrations/20261231000003_auth_host_trigger.sql)（主持人帳號建立流程）
   - [20261231000004_grants_and_backfill.sql](supabase/migrations/20261231000004_grants_and_backfill.sql)（既有帳號及權限設定）
   - [20261231000005_player_state.sql](supabase/migrations/20261231000005_player_state.sql)（更新玩家狀態 RPC）
   - [20261231000006_player_room_notifications.sql](supabase/migrations/20261231000006_player_room_notifications.sql)（玩家房間更新通知）
   - [20261231000007_game_rules.sql](supabase/migrations/20261231000007_game_rules.sql)（伺服器計時、進度鎖、首殺、組隊與調分）
   - [20261231000008_leaderboard.sql](supabase/migrations/20261231000008_leaderboard.sql)（玩家、主持人與投影共用排行榜）
   - [20261231000009_save_blueprint.sql](supabase/migrations/20261231000009_save_blueprint.sql)（整份劇本交易儲存與版本檢查）
   - [20261231000010_validate_join.sql](supabase/migrations/20261231000010_validate_join.sql)（加入時檢查 1–20 字暱稱及場次要求的班級座號）

   選擇沒有進行中場次的時段升級。`000007` 會回填舊通關紀錄；舊資料只有累計暫停時間，無法精確還原完賽後才發生的暫停。舊關卡得分不會重算。部署後請主持人重新載入編輯器，避免舊頁面沿用分次儲存流程。

   在隔離測試專案依序執行 `supabase/tests/player_room.sql`、`supabase/tests/game_rules.sql`、`supabase/tests/save_blueprint.sql`。三份測試都以 `rollback` 結束，不屬於 migration。再用兩個獨立連線同時答對同一關，確認 `stage_first_clears` 只有一筆、排行榜只有一方取得加分。

   先更新資料庫再部署前端。玩家即時通知使用 Realtime 的公開 Broadcast 頻道 `player-room:<房間 ID>`，只傳送 `changed` 空通知，不需要開放資料表讀取權限。若專案只允許私人頻道，請保留既有的權限要求；此時玩家改由前景每 30 秒輪詢，以及回到頁面或恢復連線時重新同步。請先在測試環境用兩台裝置驗證開始、暫停、廣播與隊友進度，確認不需等待輪詢就能更新後再上線。

4. 到 **Project Settings → API** 複製兩個值：
   - `Project URL` → 對應 `VITE_SUPABASE_URL`
   - `anon public key` → 對應 `VITE_SUPABASE_ANON_KEY`

---

## 步驟二：設定 Google 帳號一鍵登入與主持人白名單

1. 在 Supabase 左側選單進入 **Authentication → Providers → Google**，啟用並填入 Google Cloud OAuth Client ID / Secret。
2. 在 **Authentication → URL Configuration** 將 GitHub Pages 網址加入 **Redirect URLs**（例如 `https://<你的帳號>.github.io/<儲存庫名稱>/`）。
3. 主持人首次登入後，到 **Table Editor → `host_profiles`** 新增該老師的帳號並將 `is_approved` 設為 `true`（未核准帳號無法編輯劇本或開房）。

---

## 步驟三：部署 AI 助手 Edge Function（支援 Gemini & OpenAI 相容介面）

若已啟用 AI 助手，本次升級也請重新部署 `ai-copilot`（包含同目錄的 `deno.json` 與 `contract.ts`），讓設定、配額、使用紀錄與模型回覆格式錯誤都能傳回明確訊息。此步驟不會隨 SQL migration 或前端部署自動執行。

若已安裝 Supabase CLI：

```bash
supabase login
supabase link --project-ref <你的專案ID>
supabase secrets set PLATFORM_AI_PROVIDER=gemini PLATFORM_AI_API_KEY=<你的Gemini金鑰> PLATFORM_AI_MODEL=gemini-2.5-flash PLATFORM_AI_REVIEW_MODEL=gemini-2.5-pro
supabase functions deploy ai-copilot
```

- 管理者亦可改設 `PLATFORM_AI_PROVIDER=openai_compatible` 並加上 `PLATFORM_AI_BASE_URL` 切換供應商。
- 老師亦可在主持人後台「AI 與金鑰設定」切換為 **自帶 API Key（BYOK）**，不佔用平台額度。

---

## 步驟四：部署前端至 GitHub Pages

1. 將本資料夾推送至 GitHub 新建立的 Repository（分支名稱 `main`）。
2. 進入 GitHub Repository → **Settings → Pages**，在 **Source** 選擇 **GitHub Actions**。
3. 進入 **Settings → Secrets and variables → Actions**，新增兩個 Repository Secrets：
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. 重新觸發 `.github/workflows/deploy.yml`（或推送任何 commit 至 `main`），等待綠燈後即可取得 `https://<你的帳號>.github.io/<儲存庫名稱>/` 正式 HTTPS 網址（手機相機掃碼可直接運作）。
