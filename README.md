# 畫室簽到管理系統｜P0 + P1 正式版候選
原型 `index.html` 為已驗收的第一版，原始內容保持不變。Issue #1 為需求基準。本分支新增正式版與隔離 Demo 的建置及部署，**未完成 Cloudflare 實機驗收前，不得輸入真實學生資料**。

## 目錄
- `index.html`：原始驗收基準，保留完整。
- `demo/index.html`：公開體驗；全部資料為瀏覽器本機，初次載入假資料；不連線正式 API、不提供真實備份匯入。
- `public/index.html` 與 `public/app.js`：正式 UI；由 build 產生，保留原型外觀與主要流程。正式資料不存 localStorage，全部讀寫走授權 API。
- `src/`：Worker API、Cloudflare Access JWT 驗證、資料交易、營運規則、匯入驗證。
- `migrations/`：D1 schema / 初始班級、課程、購課方案。
- `test/`：Node 內建測試，SQLite D1 行為模擬與 R2 記憶體模擬；不依賴真實帳號或資料。

## 本機測試
Node.js >= 22.13（建議 24）。
```sh
npm run build
npm run check
npm test
```
開啟 `demo/index.html` 可直接測試假資料。
正式 Worker 的整合測試須配置 Cloudflare 資源後進行。本 repo 不包含正式憑證、資源 ID 或學生資料。

## Demo 部署（優先）
使用獨立 Worker，沒有 D1、R2、正式帳號設定：
```sh
npm install
npx wrangler login
npm run deploy:demo
```
Cloudflare 回傳實際 URL 後才可發給需求者。只使用虛構學生資訊與測試筆跡。Demo 和正式版務必使用不同 hostname；Demo 不應接收真實學籍或簽名。

## 正式部署（人工設定必要）
1. Cloudflare 帳號登入與授權，建議使用專用專案與最小權限 token。先於隔離 staging 驗收。
2. `npx wrangler d1 create art-studio-production`，取得 database_id；`npx wrangler r2 bucket create art-studio-production-signatures`（**維持 private**，不要開公開 URL）。將 D1 ID、Access team 與 audience 替換到本機部署設定（不把敏感值推回公開 repo）。
3. `npx wrangler d1 migrations apply art-studio-production --remote --config wrangler.toml`。正式與 staging 分別建立 D1/R2，不共用資源。
4. 建立 Cloudflare Zero Trust Access 自管應用，明確限定該正式 hostname 的所有路徑，設定可登入 Email / Identity Provider 與 MFA。取得 Access 應用 AUD 和 team hostname；Worker 驗證簽章、issuer、audience、expiry，未驗證身份及未授權帳號一律拒絕。官方文件見下。
5. 在 D1 console 執行一次 bootstrap（將占位 email 改為已核准的管理者 email，勿把真實 email 提交 repo）：
```sql
INSERT INTO operators(email,role,teacher,enabled)
VALUES ('admin@example.invalid','admin',NULL,1);
```
6. 在 wrangler.toml 配置正式自訂網域（或 Cloudflare dashboard 設定 route），維持 `workers_dev=false`。完成 Access policy 後 `npm run deploy:production`。未配置 Access 或資源會 fail closed，不可啟用 demo bypass。
7. 以未登入、未授權、教師、行政、管理者各角色驗收。驗證正確 hostname、API 沒有跨源、R2 private；測試真實的交易與錯誤重試後才允許正式學生資料。

## 權限（暫定，待畫室確認）
- 管理者：admin。操作全部營運功能、課程/教師/方案設定、帳號、備份匯入匯出、操作紀錄。
- 行政：staff。學生、購課、繳費、簽到、畫材、庫存、結算及報表；不得改系統設定或帳號，不得匯出全部資料。
- 教師：teacher。學生基本學籍/班級/課程、出席與畫材領用；不得查看聯絡電話、聯絡人、學生備註、實際學費、進貨成本、管理報表或結算；出席僅可使用自己對應的教師，簽名僅限自己的登記。教師對所有班級的基本名單暫定可見，需需求者確認是否改為班級限制。
- Access 登入名單及 D1 帳號角色須同時允許；管理者不可停用或降級自己。

## 資料一致性與安全
- D1 正規化表保存方案、付款、學生課程、出席、庫存、領用明細、結算；學費/畫材單價快照保留，方案狀態與收款獨立。
- D1 batch + revision guard trigger 確保一個交易全成功或全回滾。舊版本操作回傳 409 並重新載入；重送同 requestId 與同內容不重複扣堂。
- 方案到期於下一次授權讀寫自動同步（不依賴客戶端時間），台北時區，生效日計入有效天數。逾期不可回補，舊方案到期次日啟動續購；用完則可當日續用。
- 出席不得重疊 150 分鐘、扣堂不超額；非在籍學生不可新增出席（待確認）。已結算不能再次領用；收款不得超過學費；庫存不得為負。
- PNG/JPEG 白名單、魔術碼與尺寸檢查、每張最多 1 MB；R2 signature key 隨機生成，只有授權 API 能讀取。禁止 SVG 及公開 R2。R2 與 D1 非跨資源交易：明確 revision 失敗清除暫存物件；其他不確定錯誤寧可留下 orphan，需定期由管理者核對清除。
- 防 CSRF：驗證同源 Origin、POST JSON；無 CORS。正式前端移除 inline script / inline event handler，以 CSP script-src self + 白名單事件分派，內容轉義，禁止執行資料中的字串；禁止嵌入與公開快取。
- 操作紀錄保存操作者、操作類型、時間及資料版本，不記錄簽名或原始個資內容。資料備份需加密保管。
- 目前為單畫室，完整載入營運資料適合小型初期使用；資料增長後需分頁、索引與容量/效能測試。

## 原型資料遷移與備份
正式管理者可在系統設定匯出小型 JSON（含簽名，最多 100 張、15MB 原始簽名合計），請在私有加密環境保存。**不要上傳 GitHub**。大型備份採 Cloudflare D1 備份/時間回復與私有 R2 物件備份，先定義保存與刪除政策。實際備援演練需人工驗收。
匯入只允許全新、無營運資料的 D1；管理者選擇原型或正式 JSON，先預覽驗證，顯示記錄數、簽名張數，不寫入，明確確認後重新驗證，採同交易寫入。API 上限 2MB，較大備份必須安排管理者在隔離環境遷移，不能直接覆寫現行資料。歷史 ID 重新分配，歷史簽名以 legacy-import 標記，無原操作者資訊時不臆造。
檢查堂數、方案日期、付款總和、外鍵、庫存異動、領用項目金額、結算、重複出席、簽名格式；錯誤整筆拒絕。

## 營運規則待確認
畫材費各方案額度、退款/補繳方式、教師班級範圍、正式使用者與權限、歷史回填規則、非在籍出席、正式網域、備份保留期。原型未提供的畫材額度仍需手動設定，不假造現實價格。
