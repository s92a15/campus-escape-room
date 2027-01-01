# 50 人場次：玩家 RPC 量測與驗收

**尚未證實正式環境能支撐 50 人。** Muse 重測：加入平均 29 秒、取狀態平均 16.6 秒；13 房、31 玩家、22 進度、103 事件、DB 13 MB。單一時間點的 15 條 idle 連線，不是壓測期間 PostgREST 可借用的連線數。資料筆數少也不能排除鎖、觸發器或 JSON 處理。原始壓測回報為 10 人加入平均 19.1 秒，10 人同時讀狀態全部逾時（60 秒），單人 58.5 秒。逾時不是完成時間，兩次測試的原始逐筆紀錄及執行器都未附上。

## 這次已重現的問題

- `JoinPage` 的新玩家路徑依序預覽、加入、首次讀狀態，原先還等離線包完成才顯示。狀態和離線包共用 15 秒逾時，後者失敗會重跑前者。現在遠端狀態先顯示「正在準備離線資料」，離線包獨立下載，一次一筆，失敗後至少隔 15 秒才在下一次正常同步重試。舊下載不能蓋掉較新的狀態或復活失效玩家。本機仍等離線資料就緒。這縮短首屏相依鏈，**不會縮短單筆加入 SQL**。
- 每次加入都會觸發全房通知；主持端每次重讀發 7 筆請求。以 50 個玩家同步器接收 50 次全房通知（每 20 ms 一次、假時鐘、隨機值固定 0.5、讀取立即完成），不計首次載入，原本額外讀 **200 次**，改後 **100 次**。所有人都收到最後一次變更。這是特定節奏的請求數，不是延遲降低 50%。單一通知、手動操作與跨分頁行為另有測試。
- `scripts/bench-player-local.mjs` 是 **5 批 × 10 人**，批與批串行、批內同發，原先的加入數字不是 50 人同發。`npm run bench:player` 的加入是逐人建立模擬資料，不計時。另以 SDK 2.121.0 共用 1 個或各用 50 個 client，分別測加入與取狀態，每種跑 5 輪，每輪在放行首個回應前都有 **50/50** 個不同請求抵達替代的 `fetch`。這排除了該匿名模擬中的 SDK 強制串行，不代表網路送出或 DB 同時執行。
- 重跑：`node scripts/diagnose-player-rpc.test.mjs`（Node 22.6+，記憶體內 HTTP，無對外連線）和 `npm test -- src/services/__tests__/{playerSync,offlineGame}.test.ts`。同批 50 筆、用戶端 socket 上限為 1 或 50 時，HTTP 測試量到的等候回應峰值分別為 1 和 50。此處沒有 PostgreSQL、PostgREST 或正式環境連線，以下 SQL 尚待實機驗證。

## Muse：先定位秒數在哪一層

1. **不必改正式庫。** 在原壓測機用安全環境變數設定 `BENCH_URL`（HTTPS 專案根網址，省略時只連 `127.0.0.1:54321`）與 `BENCH_ANON_KEY`（publishable 或 anon，勿用私鑰）。執行 `node scripts/diagnose-player-rpc.mjs --rounds=5`。預設只測單人冷、暖 OPTIONS 和房碼為 null 的 `rpc_peek_room_info`，不加入、不傳真實玩家資料。從靠近 eu-west-1 的測試機再跑相同指令。OPTIONS 可能只到邊緣節點，不是到資料庫的 RTT。另在獲准的測試環境加 `--players=50`，再加 `--sockets=1` 作串行對照。這是 HTTP/1.1 測試，並非瀏覽器 HTTP/2 的連線模型。
2. **量原路徑。** 在原壓測前、後各執行一次 `supabase/diagnostics/player_rpc_observe.sql`。第一段在壓測中另開連線每秒取樣（psql 可用 `\watch 1`），看 API 的 `active`、`blocked`、`wait_event`、`oldest_active`。第二段需要可見的 `pg_stat_statements`；同類查詢的 `Δtotal_exec_ms / Δcalls` 是該期間每筆 SQL 平均執行時間，不含借連線。不要重設統計。若有其他流量、統計重置、筆數不符或全量與命中混在一起，不能當成單一請求的耗時。包裝探針的 SQL 會歸到 `probe`，不要和原 RPC 混算。只回傳彙總，不貼查詢、金鑰、房碼或 session。
3. **隔離測試庫才可寫入。** 建一個標題以 `BENCH-` 開頭、有關卡、空白等待中的個人賽，設定 `BENCH_ROOM` 為完整房碼。執行 `node scripts/diagnose-player-rpc.mjs --disposable --players=50 --rounds=5`。腳本先核對房間，一次同發 50 筆加入，再單讀、同發全量與版本命中、抓離線包。`--rounds` 只重複對照與狀態，加入只跑一批，會留下 50 名玩家，失敗也可能已寫入一部分。每次換新房；用 1、10、50 人各跑，加入每種至少 5 房。此測量隔離各 RPC，不開主持台或 Realtime，不能拿分段 p95 相加當首屏耗時。
4. **分離函數。** 僅在隔離測試庫手動執行 `supabase/diagnostics/player_rpc_probe.sql`（非 migration）。等 PostgREST 更新 schema 後，同樣指令加 `--timed`，使用另一個新房間。`SECURITY INVOKER` 探針只用原本權限，另測 `ping`；以 `clock_timestamp()` 夾住原函數，含函數內的鎖等待和同步觸發器，不含之後的回應編碼、提交和傳輸。原路徑與探針輪流跑，探針額外包一層 JSON，不當成正式效能。測後執行 `drop function public.bench_player_rpc(text,jsonb); notify pgrst, 'reload schema';`。勿把這個對外 RPC 裝到正式庫。
5. **驗收。** 以原路徑、真實場地網路和近區機互證；記錄每批平均、p50、p95、最慢、錯誤和逾時，列出至少 5 輪範圍。目標是 50 人同發的 `join` 和 `full` 各自 p95 < 1,000 ms 且零失敗；不能只看 `unchanged`。再開主持台、50 名玩家同時推進、分隊和重連；用瀏覽器 Network 瀑布圖對照 `peek → join → state`、背景 `kit`、通知重讀和 15 秒取消。只分享去識別的階段時間與筆數，不匯出含憑證的 HAR。

### 判讀每行 JSON

|觀察|可判斷的事與下一步|
|---|---|
|`peakWaitingHeaders` 約 1，`socketWaitMs` 高、`sendSpreadMs` 接近 `wallMs`|先查產生器、連線上限或逐筆 await。峰值是送完到回應標頭間的重疊數，不是 SQL 併發數。`totalMs` 由各自開始計時至驗證完成；失敗另列 `failedMs` 和 `reasons`，不重試。|
|`dnsMs`、`tcpMs`、`tlsMs` 高，暖連線快|查建立連線和重用。若只有原場地暖 `empty` 也慢、近區快且 SQL 都快，再查區域路由、代理與閘道，不直接搬區。|
|`functionMs` 本身高|先比 `ping`、`single-state`、`full`、`unchanged`。搭配 `blocked` 與內層計畫查房間列鎖、玩家寫入和 `realtime.send`、排行榜或關卡 JSON。下一節的 `player_rpc.sql` 是**含寫入並回滾的本機腳本**，不是唯讀觀測。|
|`sendSpreadMs` 小、`dbStartSpreadMs` 大、`functionMs` 小|請求在進入 DB 前分批抵達，查閘道與 PostgREST。若管理端可用，對時看 `pgrst_db_pool_waiting`、`pgrst_db_pool_available` 和 `pgrst_db_pool_timeouts_total` 增量；`HTTP504/PGRST003` 是借連線逾時。沒有這些證據不能歸因於池。先減少重讀與長交易，不先加連線。|
|`waitHeadersMs` 高、`bodyParseMs` 低|`outsideFunctionMs` 是每筆等標頭時間減函數時間，混合網路、代理、取連線、交易和序列化，**不是池等待時間**。`transactionMs` 只在 API 提供 `Server-Timing` 時出現。`statementToEntryMs` 從 DB 收到 statement 起算，也不含借連線。`dbStartSpreadMs` 使用同一伺服器時鐘的跨度，不跨機器相減。|
|`bodyParseMs`、`bytesP50` 高|查回應內容、頻寬及 JSON 處理。腳本不要求壓縮，與瀏覽器傳輸量分開判讀。|

## 從 migration 確認的工作量

|項目|舊路徑與證據|`20270101000016_player_sync.sql` 的變更|
|---|---|---|
|加入鎖|`11_room_resume.sql:20` 一律對同一房間 `FOR UPDATE`，持有到交易結束。`07_game_rules.sql` 的開賽與隨機分組也鎖該列。|一般加入 `FOR SHARE`，仍與開賽、重分組互斥。只有自行建隊需依隊數配置起點，先取排他鎖，不從共享鎖升級。|
|查找和競爭|`01_init_schema.sql` 的一般 `room_code` 索引不對應 `upper(room_code)`；原本先查 `lower(display_name)` 再寫入。|新增房號運算式索引、未踢出玩家的同房小寫暱稱唯一索引，以資料庫裁決併發；保留既有精確名稱唯一約束。補主持端每次重讀最近 60 筆事件的 `(room_id, created_at desc)` 索引。|
|關卡 N+1|`11_room_resume.sql:154` 每關執行進度、最長答案、兩種提示共 4 條 SQL，還可能呼叫 `07_game_rules.sql:69` 的 `stage_available` 反覆展開藍圖；`14_live_play.sql:98` 改名再包裝，第二次展開關卡並讀進度。|同一查詢連接個人進度與首通，利用未完成一般關的最小順序與是否仍有未完成關決定可見狀態，最後依序聚合。提示和答案仍依關處理 JSON，不再逐關另查資料表。|
|隊伍與計分|`11_room_resume.sql:77,147` 逐隊計數；`08_leaderboard.sql` 已分組算成員，卻逐人計算相同的未完賽時間。|預覽先分組，狀態沿用排行榜成員數；未完賽共用本次讀取的計時，完賽保留個別凍結時間。|
|心跳與通知|`11_room_resume.sql:133` 每讀必寫玩家列。`06_player_room_notifications.sql` 未把 `last_seen_at` 列為廣播條件，但 `players` 在 publication，主持端訂閱所有玩家異動，每次刷新並行 7 個查詢。|心跳相隔超過 20 秒才寫，已鎖定就跳過這次心跳。不是所有狀態讀取都鎖同一玩家，也不是讀取觸發無限廣播。|
|RLS 與池|兩個對外 RPC 都是 `SECURITY DEFINER`，migration 開 RLS 而未強制擁有者套用；專案未設定 PostgREST 池容量。|未關閉 RLS、未增加匿名讀表權限、未調大池。須核對實庫函式擁有者、等待事件及 API 池排隊，不能從程式碼推斷耗時比例。|

## 快取與請求合併

- 保留兩參數完整 RPC。收到 `revision` 後，才在同一房間、同一 session 的下次請求傳 `p_known_revision`。先驗證玩家與踢出狀態；只有伺服器確認未變時才重用記憶體中的上一份資料。舊版後端不回版本時照常全讀。
- `STABLE` 內部讀取在同一快照計算版本及內容。版本涵蓋房間、本人識別、有效名單與分數、隊伍、全房進度、首通及最新 20 則公告，不含心跳。`xmin` 與 `ctid` 只作短期列版本提示，不作身分或授權依據。資料表重寫可能導致重新全讀。沒有共用可見題目、沒有每次寫入都爭用的房間版本列。
- 命中仍需讀取版本來源，不是常數成本。回傳版本、伺服器時間與未完賽用時，略過排行榜與關卡重建。任一玩家推進都可能使全房失效，忙碌場次要看未命中數據。
- 遠端通知在最後一筆後 150–400 ms 合併，連續通知最晚在第一筆後 600–800 ms 觸發或排入一次讀取，不延遲玩家主動操作。成功後 30–40 秒無新讀取才補輪詢，背景分頁跳過通知和輪詢，回前景補讀。本機跨分頁維持即時。投影端等前次完成後才排下次，避免 3 秒一筆累積。

## 可重跑的模擬

執行 `npm run bench:player`。本次 Node 24.22.1，4 個可見 CPU，50 個不同玩家，同房 SOLO、4 關、各自第一關解題中。每批同時發送，計時從放行到各玩家拿到解析完成的狀態。預熱後交替量 7 輪，核對本人、關卡、50 筆排名、調分及命中數。共 1,785 次計時讀取，0 失敗。

表內是**每輪平均延遲的中位數（各輪平均的範圍）**，單位 ms；最後一欄是各輪 p95 的中位數。

|同時讀取|舊協定全量|新協定有變動|新協定未變|p95 舊／有變／未變|
|---:|---:|---:|---:|---:|
|10|6.92（5.84–9.87）|7.66（5.97–17.29）|2.43（1.09–4.01）|12.51／14.35／3.61|
|25|12.13（11.27–15.28）|12.79（11.53–13.19）|1.38（1.32–1.80）|21.16／21.69／2.02|
|50|23.32（22.21–33.06）|25.57（22.37–32.17）|4.12（2.52–10.34）|42.34／45.61／5.20|

50 人時每次未壓縮 JSON 約 23,153／23,188／107 bytes。命中時傳輸與重建工作減少；**完整讀取沒有可證實的改善**。此測試使用實際 Supabase JS 呼叫、回應解析與 `localAdapter`，以程序內 `fetch` 和調分計數模擬伺服器版本。另跑 CPU profile 最多樣本在本機 `loadDb`。未包含 PostgreSQL 版本查詢、鎖、連線池、網路、實際 Realtime 或媒體，不能拿毫秒數和原始秒數算加速倍率。

## 本機比較 migration 15 與 16

1. 僅在可丟棄的本機 Supabase 上，先保留到 migration 15，建立空的等待中個人賽。從本機安全環境提供 `BENCH_LOCAL_ANON_KEY`、`BENCH_LOCAL_ROOM`，執行 `node scripts/bench-player-local.mjs`。它只呼叫 `127.0.0.1:54321`、拒絕轉址，會留下 50 名測試玩家。先量 5 批各 10 人加入，再量 10／25／50 人全量讀取，若有版本則另量命中。使用全新房間重跑，勿使用真實場次。
2. 在本機執行 `psql -X -h 127.0.0.1 -p 54322 -U postgres -d postgres -v nested=1 -f supabase/diagnostics/player_rpc.sql`。先確認 `conflicting_active_names` 為 0。用另一條連線在壓測中觀察前段的等待、阻擋和連線數。腳本以合成資料在交易內測 10 關、245 筆進度、50 名玩家並回滾。需要 `auto_explain` 權限才能看內層節點；無權限則移除 `-v nested=1`，外層 `Result` 不代表內部沒有掃描。不要將開啟追蹤的時間當作壓測結果。
3. 在本機套用 migration 16，執行 `supabase/tests/` 下每支 SQL（`psql -X -v ON_ERROR_STOP=1`），再以相同劇本的新房間重跑前兩步。確認一般同時加入不互相等待、大小寫同名只能成功一次、開賽與加入互斥。看內層 `loops`、讀取頁數、寫入 WAL、JIT、觸發器耗時，不要強迫小表使用索引。
4. 實際遊玩再測 50 人分隊、連續答題、首通、主持人廣播及斷線重連。記錄 HTTP p95、逾時率、完整回應比例與同時段 SQL 時間。若資料庫快而 HTTP 慢，另查 PostgREST 取用連線等待、閘道及網路；`max_connections` 不等於 API 可用池。不先盲目加連線。
5. 正式套用須經 Muse 驗收。一般建索引會影響並行寫入，挑無場次時段處理；如有歷史重名先人工判定，不自動刪除玩家。驗收失敗時保留舊版資料庫，前端仍支援兩參數協定。
