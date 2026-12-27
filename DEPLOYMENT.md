# 驗收與部署紀錄
## 已完成
- 保留已驗收 prototype（root index.html）；生成獨立 demo 與 authenticated UI。
- D1 migration、R2 簽名隔離、Cloudflare Access JWT 校驗、server-side role 與 CSRF、revision guard、idempotency、audit。
- 已實作管理者備份匯出、空白資料庫匯入預覽與確認。
- Node SQLite / R2 mock 整合測試 9 組通過；包含真實 RSA 加解簽測試。
- Node source syntax 與 build 通過。

## 驗收限制
- 尚未以真實 Cloudflare Workers/D1/R2、Access hostname 或真實 API 進行端到端驗收。
- 本執行環境無法啟動 localhost server（socket bind 被拒絕）；未完成正式 UI 的手機、平板、桌面瀏覽器驗收。
- Wrangler 安裝未成功（離線 cache 無完整套件），未驗證帳號登入或供應商實際部署狀態。
- PII 安全與并發設計已納入程式，但正式營運前需外部安全與實機驗收；未通過不收集真實個資。
- 匯入/匯出有大小限制；大量備份需安排離線遷移以及 D1/R2 回復演練。
