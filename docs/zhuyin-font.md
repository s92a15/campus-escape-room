# 校正玩家端注音

Campus Zhuyin 是專案自建的原生注音字型。每個漢字、直排注音與聲調都在同一個 TrueType 複合字形內。字型採用 Noto Sans CJK TC 2.004 的 Regular 漢字與 Bold 注音，依 SIL OFL 1.1 改名、修改及散布。部署時保留 `public/campus-zhuyin-OFL.txt` 與 `public/unihan-LICENSE.txt`。

評估過注音芫荽等 Bopomofo IVS 字型。IVS 用異體選擇符指定讀音；這裡改用 OpenType `ss01`～`ss03`，不必改變原文或在複製內容中插入不可見字元。建置時使用同一份詞表製作對應字形，補充讀音不受現成字型收字限制，但仍須有來源漢字。

## 新增或更正讀音

1. 在 `src/lib/zhuyin-words.txt` 找到目標字。每行依序為「漢字 注音 字形 詞語…」。例如 `行 ㄏㄤˊ ss01 銀行 行庫`。同一讀音直接追加詞語；既有規則以較長的詞優先，同長時優先匹配目標字前方的文字。
2. 若是新讀音，另開一行，使用該字未占用的 `ss01`～`ss09`。輕聲的 `˙` 放在最前面，其餘聲調放最後，一聲不標。`base` 指 `src/lib/unihan-zhuyin.txt` 的預設讀音；可用較長的 `base` 詞排除誤判。例如「排行程」中的「行」不套用「排行」的讀音。
3. 在 `src/lib/__tests__/zhuyin.test.ts` 加入讀音及字形回歸案例。用實際連續文句測試，特別是相鄰的多音字。詞表不做語意推斷，遇到人名或歧義詞須補明確脈絡。
4. 執行以下命令。一般部署直接使用 `src/fonts/` 的 WOFF2；只有更新字形或調整分包才需要重建。重建環境為 Python 3.10+、fontTools 4.46、Brotli 與 Noto Sans CJK 2.004 的 `NotoSansCJK-Regular.ttc`、`NotoSansCJK-Bold.ttc`。字型預設目錄為 `/usr/share/fonts/opentype/noto`，可用 `--source 目錄` 指定。

```sh
python3 scripts/build-zhuyin-font.py
python3 scripts/build-zhuyin-font.py --check
npm test
npm run build
npm run test:zhuyin
npm run test:layout
```

`--check` 直接解碼現有 WOFF2，核對字碼、替代字形、注音輪廓、聲調座標、上下界及符號間距。兩項版面測試使用 Playwright Chromium，需先完成正式建置。

## 離線使用

先連線開啟注音並瀏覽活動內容。加入頁只需核心字型，劇本其他用字按需下載常用字與 Unicode 區段。正式版的 Service Worker 會快取已下載的分包，不在安裝時預抓整套。未下載、字型未收錄或載入失敗的字會沿用一般字型；沒有網路時不保證新劇本的所有字都有注音。清除網站資料或更新版本後請重新確認。
