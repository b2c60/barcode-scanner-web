# 條碼掃描（網頁版）

由 iOS SwiftUI 版「條碼掃描」移植的網頁版。打開網址、按「開啟相機」，就能用手機、平板或筆電的相機掃描 QR code、Data Matrix、PDF417 與一維條碼，並解析 Dell PPID、SN / PN、商品條碼。

網址：https://b2c60.github.io/barcode-scanner-web/

純靜態網頁，沒有後端；掃描資料只存在使用者自己的瀏覽器（localStorage），不會上傳。

## 功能
- 相機預覽，只讀白框內的條碼；一張標籤有多個條碼時列出讓你選，或全部加入暫存
- 掃描模式切換：全部（預設）／一維條碼（扁長白框、只解一維格式，較快）／2D（方框、只解 Data Matrix、QR、PDF417），各模式各自記住變焦
- 一維條碼補線處理：熱感印表機印字頭壞點造成粗黑條中間有細白線時，掃描會輪流試「補線」後的畫面，避免讀錯（例如 SK hynix 記憶體上方 SN 條碼）
- 拍照辨識：即時掃描讀不到時，按「拍照辨識」用手機相機拍一張高解析度照片，會用多種解析度與補線處理解碼，標籤上讀到的條碼全部列出來選
- 照片也解不出條碼時，用文字辨識（tesseract.js，第一次使用下載約 7 MB）列出像 SN / PN 的文字讓你核對，或直接手動輸入（類型記為「手動輸入」）
- 支援格式：QR code、Data Matrix、PDF417、Code 128 / 39 / 93、EAN-13 / 8、UPC-A / E、ITF
- 解析規則與 iOS 版相同：Dell PPID（23 碼）、MH10 / ISO 15434 Data Matrix、括號欄位格式 (L)規格(S)序號(P)料號（SK hynix 記憶體 Data Matrix）、SN: / PN: 文字、SN 開頭序號、商品條碼檢查碼與 GS1 國碼
- 料件類別下拉選單（CPU、SSD、RAM、HSK、FAN、Riser、BP、Chassis、PSU、cable、Mechanical part、HPM、PERC、SCM）：會記住上次選的類別並套用到下一筆，暫存清單裡也能改；LINE 訊息與 CSV 都會帶出類別
- 結果畫面「重新掃描」：剛加入暫存的這筆會被捨棄（掃錯或不要的），再回到掃描；「繼續掃描」則保留這筆
- 暫存清單（關掉瀏覽器仍保留，相同內容不重複）、傳到 LINE、系統分享、複製、開啟網址
- 存成 CSV（UTF-8 含 BOM，Excel 開中文不亂碼）
- 支援時會出現：相機切換、變焦、手電筒、點畫面對焦
- 可「加到主畫面」當 App 用，離線也能開

## 和 iOS 版的差異
- iOS Safari 不支援點畫面對焦與震動；改用連續自動對焦、提示音與白框變綠
- 權限被拒時無法直接跳到「設定」，畫面上會寫操作步驟
- CSV 會下載到「檔案」App →「下載項目」，不能指定資料夾
- 在 LINE 內建瀏覽器開啟時相機可能不能用，網址加上 `?openExternalBrowser=1` 會改用 Safari / Chrome 開
- iOS Safari 網站 7 天沒開，暫存可能被系統清掉；加到主畫面可避免

## 技術
- 相機：`getUserMedia`（必須 HTTPS）
- 解碼：[barcode-detector](https://github.com/Sec-ant/barcode-detector) 3.2.6 ponyfill，底層為 zxing-cpp WebAssembly（`vendor/`，MIT）。所有瀏覽器都用同一個解碼器，結果一致，Data Matrix 內的 GS 分隔字元會保留
- 文字辨識：[tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 與英文 LSTM 模型（`vendor/tesseract/`，Apache-2.0），只在需要時載入
- 解析邏輯：`js/codeinfo.js`（由 `CodeInfo.swift`、`PPID.swift` 移植）

## 部署
GitHub Pages：Settings → Pages → Source 選 `Deploy from a branch`、`main` / `/ (root)`。

本機測試：`python3 -m http.server 8000` 後用 `http://localhost:8000` 開啟（localhost 視為安全來源，可用相機）。
