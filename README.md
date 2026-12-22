# Aupip – App Android phân tích thị trường (miễn phí, có quảng cáo)

Chuyển thể từ **eurusd_free_bot v3.5** (Telegram) sang app Android viết bằng Kotlin và Jetpack Compose (Material 3).
App phân tích **mọi sản phẩm**: Forex, kim loại, năng lượng, chỉ số, cổ phiếu (Mỹ và Việt Nam, đuôi `.VN`), crypto, nông sản, ETF. Người dùng tìm được bất kỳ mã nào có trên Yahoo Finance.
Tên cũ của app là TradeScope. Mã gói `com.tradescope.app` được giữ nguyên để Google Play vẫn nhận là cùng một app.
App không cần API key. Toàn bộ dữ liệu lấy miễn phí từ Internet.

## 1. Lấy logic gì từ bot

| Bot (Python) | App (Kotlin) | Ghi chú |
|---|---|---|
| `ta.py`: EMA, RSI, MACD, ATR, swing, BOS/CHoCH, FVG, Order Block, Equal H/L, Fibonacci, Premium/Discount, Volume Profile, delta proxy | `engine/Indicators.kt`, `engine/Structure.kt` | Port từng hàm, giữ nguyên quy tắc (EMA kiểu pandas `adjust=False`, RSI kiểu Wilder…) |
| `engine.py`: Daily Open theo 17:00 NY, PDH/PDL/PWH/PWL/PMH/PML, ADR, phiên Á/Âu/Mỹ, quét thanh khoản, đa khung MN→M5, thanh khoản, kế hoạch vào lệnh (R:R ≥ 2), kịch bản và xác suất lịch sử, backtest in/out-of-sample, quyết định BUY/SELL/WAIT | `engine/Analyzer.kt` | **Tổng quát hóa**: ngày giao dịch theo loại tài sản (Forex/hàng hóa: 17:00 NY; crypto: UTC 7 ngày/tuần; cổ phiếu: múi giờ của sàn). Khoảng cách tính theo ATR thay vì pip cố định. Số tròn tự co giãn theo biên độ giá |
| `signals.py`: chạm vùng → M5 đổi cấu trúc (CHoCH/BOS/MSS) → vô hiệu khi qua SL; kịch bản H1 | `engine/Tracker.kt` + `work/SignalWorker.kt` | Chạy nền khoảng 15 phút/lần, gửi thông báo đẩy |
| `journal.py`: tự chấm lệnh (chốt 50% ở TP1 rồi dời SL về hòa vốn, 50% ở TP2), tỷ lệ đúng hướng sau 1 ngày | `engine/Tracker.kt` (`Journal`) + màn **Cá nhân** | |
| Chấm điểm 14 nhóm dữ liệu (Macro/Derivatives… của EURUSD) | 12 chỉ tiêu chung, gom 5 nhóm: Kỹ thuật 30%, Động lượng 15%, Dòng tiền & Thanh khoản 20%, Liên thị trường 20%, Thống kê 15% | Phần riêng của EURUSD (FRED/ECB/COT) được thay bằng chỉ tiêu dùng được cho mọi tài sản, như tương quan với DXY, S&P 500, VIX, vàng, lợi suất 10Y, dầu và BTC |

Lõi phân tích đã được biên dịch và chạy thử với dữ liệu giả lập cho Forex, cổ phiếu, crypto và vàng.

## 2. Nguồn dữ liệu miễn phí (không cần key)

- **Giá OHLC** M5, M15, H1, D1 (H4/W1/MN gộp từ đó): Yahoo Finance chart API. Riêng Forex, volume lấy từ hợp đồng futures CME (6E, 6B, 6J…) giống bot.
- **Tìm mã**: Yahoo Finance search API.
- **Lịch kinh tế**: Forex Factory (feed JSON công khai), lưu cache 30 phút.
- **Tin tức**: Google News RSS, lấy theo ngôn ngữ và quốc gia của người dùng (hoặc luôn tiếng Anh nếu bật trong Cài đặt).

- **Giá thời gian thực** (chỉ chạy khi màn hình đang mở):

| Loại | Nguồn | Tốc độ |
|---|---|---|
| Crypto | Binance WebSocket (`data-stream.binance.vision`, dự phòng `stream.binance.com`) | Từng giao dịch, dưới 1 giây |
| Forex | Swissquote, giá mua/bán công khai | Khoảng 1,5 giây (màn Phân tích), 3 giây (danh sách) |
| Vàng, bạc, bạch kim, palladium giao ngay | Swissquote XAU/XAG/XPT/XPD, hiện thêm 1 dòng cạnh giá hợp đồng tương lai | Khoảng 2 giây |
| Cổ phiếu, chỉ số, hợp đồng tương lai, nông sản | Yahoo Finance | 4 giây (màn Phân tích), 8 giây (danh sách) |

Mỗi sản phẩm luôn có Yahoo làm nguồn dự phòng, và app luôn lấy giá có mốc thời gian mới nhất. Nguồn nào bị chặn hay dừng cập nhật thì app tự chuyển sang nguồn khác. Huy hiệu bên cạnh giá ghi trung thực **● Trực tiếp** (giá chưa quá 90 giây), **Trễ N phút** (nguồn bị trễ, ví dụ hợp đồng tương lai CME trên Yahoo) hoặc **Đóng cửa**. Cây nến cuối trên biểu đồ chạy theo giá trực tiếp. Khi đang mở app, cảnh báo giá được báo ngay lúc giá chạm mức, không phải chờ 15 phút. Người dùng có thể tắt tính năng này ở Cá nhân → Giá thời gian thực.

## 3. Tính năng và giao diện

- **Thị trường**: trạng thái các phiên (Á/Âu/Mỹ, chứng khoán Mỹ, crypto), dải "Biến động mạnh", danh mục dạng thẻ, sparkline, % thay đổi, kéo xuống để làm mới, tự cập nhật mỗi 60 giây, yêu thích bằng ★.
- **Tìm kiếm**: tìm theo tên hoặc mã, có gợi ý nhanh.
- **Phân tích**: biểu đồ nến (kéo, chụm để zoom, chạm để xem OHLC) vẽ sẵn vùng vào lệnh, SL, TP và mức thanh khoản. Kèm theo:
  - đồng hồ điểm −1…+1 và nhận định MUA, BÁN hoặc ĐỨNG NGOÀI;
  - kế hoạch MUA/BÁN với entry, SL, TP1–3 và R:R;
  - xác suất 3 kịch bản;
  - 7 tab: Nhận định, Điểm số, Đa khung, Mức giá, Thống kê, Rủi ro, Tin tức;
  - công cụ tính khối lượng lệnh.
- **Tín hiệu**: quét hàng loạt (danh sách yêu thích miễn phí; toàn thị trường thì mở khóa 2 giờ bằng quảng cáo có thưởng), xếp hạng theo độ mạnh, theo dõi trạng thái các vùng đang bật chuông.
- **Lịch & Tin**: lọc theo mức tác động và đồng tiền, nhóm theo ngày; tin tức theo chủ đề.
- **Cá nhân**: tỷ lệ thắng, R trung bình, tổng R, độ chính xác hướng 1 ngày, nhật ký, cài đặt (ngôn ngữ, giao diện tối/sáng, tin quốc tế tiếng Anh, thông báo), quyền riêng tư.
- **Thông báo**: giá chạm vùng, đủ điều kiện vào lệnh, kế hoạch vô hiệu, kịch bản kích hoạt, nhắc tin quan trọng 30 phút trước giờ ra tin.
- **Cảnh báo giá**: trong màn phân tích, bấm biểu tượng chuông báo thức (⏰+) để đặt mức giá; có gợi ý nhanh theo mức thanh khoản và ±1%, ±2%. Khoảng 15 phút kiểm tra 1 lần bằng nến M5, nên vẫn bắt được cú giật nhanh ở giữa. Bản miễn phí giữ được 3 cảnh báo; muốn nhiều hơn thì xem quảng cáo thưởng (24 giờ) hoặc mua Premium. Danh sách cảnh báo nằm ở màn Cá nhân.
- **Widget màn hình chính**: giá và % thay đổi của 5 mã yêu thích đầu tiên. Bấm vào một dòng là mở phân tích mã đó. Tự cập nhật khoảng 15 phút một lần, và ngay khi bạn đổi danh sách yêu thích. Người dùng thêm widget bằng cách giữ tay lên màn hình chính → Tiện ích → Aupip.
- **Premium (bỏ quảng cáo)**: gói tháng và gói mua một lần, mua qua Google Play. Premium tắt toàn bộ banner, native, xen kẽ và mở app, đồng thời mở khóa vĩnh viễn quét toàn thị trường, theo dõi tín hiệu và cảnh báo giá không giới hạn. Có nút Khôi phục giao dịch mua.

## 4. Kiếm tiền bằng quảng cáo (AdMob)

App dùng đủ 6 dạng quảng cáo AdMob. Dạng nào cũng có giới hạn tần suất, để vừa thu nhiều vừa không làm người dùng bỏ app. Người dùng ở lại lâu mới là nguồn thu lớn nhất.

| Dạng | Vị trí | Tần suất / giới hạn |
|---|---|---|
| Banner thích ứng | Cuối màn Thị trường, Tín hiệu, Lịch & Tin, Cá nhân | Luôn hiện; ẩn hẳn nếu không tải được (không để khoảng trống) |
| Banner thu gọn (collapsible) | Cuối màn Phân tích | Dạng mở rộng tối đa 1 lần/3 phút, các lần khác là banner thường. eCPM cao hơn banner thường |
| Native (quảng cáo dạng thẻ, có nhãn "Quảng cáo") | Trong danh sách Thị trường (sau dòng 3, rồi mỗi 8 dòng), kết quả quét (mỗi 6), Tin tức (mỗi 5, có ảnh/video), Lịch kinh tế (giữa các ngày), Nhật ký, Tìm kiếm, giữa và cuối màn Phân tích | Mỗi vị trí giữ 1 quảng cáo tối đa 55 phút |
| App open | Khi người dùng quay lại app sau ≥ 30 giây; khi mở app (từ lần thứ 2) | Cách nhau ≥ 20 phút; không hiện khi vừa quay lại từ trang tin tức hay sau khi bấm quảng cáo |
| Interstitial | Khi đóng màn Phân tích (không chen vào lúc mở), khi quét xong | 2 lần thì hiện 1; cách nhau ≥ 60 giây; không hiện trong 30 giây đầu phiên; tối đa 30 lần/ngày |
| Rewarded (người dùng tự chọn xem) | Mở khóa "Quét toàn thị trường" (2 giờ); theo dõi tín hiệu quá 2 sản phẩm (không giới hạn 24 giờ) | Theo yêu cầu |

Giữa 2 quảng cáo toàn màn hình bất kỳ luôn cách nhau ít nhất 45 giây. Mọi con số trên nằm trong `AdConfig` (file `ads/AdManager.kt`). Khi đã có số liệu thật, bạn có thể chỉnh để tăng hay giảm mức dày quảng cáo.

App có sẵn form đồng ý GDPR/UMP. Form này bắt buộc nếu bạn có người dùng ở EU/UK. Nếu không lấy được thông tin đồng ý (mất mạng, chưa tạo thông báo trong AdMob), app không tải quảng cáo cho người ở EU/UK/Thụy Sĩ và tự thử lại khi họ quay lại app; người ở nơi khác vẫn thấy quảng cáo bình thường.

**Trước khi phát hành:**
1. Trong AdMob, tạo app và 6 ad unit: Banner, Banner (dùng cho banner thu gọn; có thể dùng chung ID banner), Interstitial, Rewarded, App open, Native advanced.
2. Thay ID trong `gradle.properties`: `ADMOB_APP_ID`, `ADMOB_BANNER_ID`, `ADMOB_COLLAPSIBLE_ID`, `ADMOB_INTERSTITIAL_ID`, `ADMOB_REWARDED_ID`, `ADMOB_APP_OPEN_ID`, `ADMOB_NATIVE_ID`. Mặc định đang là **ID thử nghiệm** của Google. Đừng tự bấm quảng cáo thật của mình, vì làm vậy có thể bị khóa tài khoản AdMob.
3. Trong AdMob, vào **Privacy & messaging** và tạo thông báo GDPR (và thông báo US states nếu có người dùng Mỹ).
4. **Bắt buộc**: đặt file `app-ads.txt` trên website khai báo ở Google Play. Thiếu file này, nhiều nhà quảng cáo không mua và doanh thu giảm mạnh.

**Tăng doanh thu thêm (không cần sửa code nhiều):**
- **Banner**: trong AdMob, để chế độ làm mới "Google optimized" (hoặc 60 giây).
- **Mediation**: bật AdMob Mediation, thêm Meta Audience Network, AppLovin, Unity Ads, Liftoff… Nhiều mạng cùng đấu giá thì eCPM và tỷ lệ lấp đầy cao hơn, thường tăng 20–50% doanh thu. Mỗi mạng cần thêm 1 dòng `implementation` adapter vào `app/build.gradle.kts`.
- **Đa ngôn ngữ**: app đã hỗ trợ 18 ngôn ngữ, nên hãy dịch trang Play Store sang tiếng Anh. Người dùng ở Mỹ, Anh, Đức, Nhật, Úc, Canada có eCPM cao gấp nhiều lần.
- Theo dõi **eCPM theo định dạng** trong AdMob. Định dạng nào thấp mà làm phiền thì giảm, định dạng nào cao (native, rewarded) thì tăng.

## 5. Build và chạy

**Cách A – Android Studio (khuyên dùng):**
1. Cài Android Studio (bản Ladybug 2024.2 trở lên).
2. Chọn **File → Open** rồi mở thư mục dự án. Chờ Gradle sync xong (lần đầu tải khoảng 1 GB thư viện).
3. Cắm điện thoại (bật USB debugging) hoặc tạo máy ảo, rồi bấm ▶ Run.

**Cách B – GitHub Actions (không cần cài gì):**
1. Đưa thư mục này lên một repo GitHub (có thể để private).
2. Vào tab **Actions**, chọn **Build APK**, bấm **Run workflow**.
3. Khoảng 5–8 phút sau, tải file APK trong mục **Artifacts** rồi cài lên điện thoại.

**Tạo file AAB tự động trên GitHub (khuyên dùng):**
1. Tạo khóa ký 1 lần trên máy có Java: `keytool -genkey -v -keystore upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload`.
2. Đổi file sang base64: trên Windows chạy `certutil -encode upload.jks upload.b64` (xóa 2 dòng BEGIN/END trong file), trên Mac/Linux chạy `base64 -w0 upload.jks > upload.b64`.
3. Trên GitHub: **Settings → Secrets and variables → Actions → New repository secret**, tạo 4 secret: `KEYSTORE_BASE64` (nội dung file .b64), `KEYSTORE_PASSWORD`, `KEY_ALIAS` (= `upload`), `KEY_PASSWORD`.
4. Mỗi lần push, workflow sẽ tạo thêm artifact **Aupip-release-aab**. Đó là file để tải lên Google Play.
5. **Lưu `upload.jks` và mật khẩu ở nơi an toàn** (ví dụ Google Drive riêng). Mất khóa thì phải nhờ Google đặt lại khóa tải lên, rất mất thời gian.
6. Mỗi lần phát hành bản mới, tăng `versionCode` (và `versionName`) trong `app/build.gradle.kts`.

**Bản phát hành lên Google Play (AAB) bằng Android Studio:**
1. Tạo khóa ký: **Build → Generate Signed Bundle / APK → Create new…**, hoặc dùng lệnh `keytool -genkey -v -keystore tradescope-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias tradescope`.
2. Copy `keystore.properties.example` thành `keystore.properties` rồi điền mật khẩu. **Giữ file .jks cẩn thận.** Mất file này thì không cập nhật app được nữa.
3. Chạy `./gradlew bundleRelease`. File AAB nằm ở `app/build/outputs/bundle/release/`.

## 6. Đa ngôn ngữ (18 ngôn ngữ)

App hỗ trợ: English, Español, Português, Français, Deutsch, Italiano, Polski, Русский, Türkçe, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, 日本語, 한국어, 简体中文, 繁體中文. Tiếng Anh là bản gốc và là bản dự phòng khi thiếu một câu.

- **Tự nhận ngôn ngữ**: lần đầu mở, app theo ngôn ngữ của máy; người dùng không biết tiếng Anh vẫn thấy app bằng tiếng của mình. Nếu ngôn ngữ máy chưa có bản dịch thì dùng tiếng Anh.
- **Đổi trong app**: Cá nhân → Cài đặt → Ngôn ngữ. Trên Android 13 trở lên, người dùng cũng đổi được trong Cài đặt hệ thống → Ứng dụng → Aupip → Ngôn ngữ (khai báo trong `res/xml/locales_config.xml`).
- **Tiếng Ả Rập** tự động hiển thị từ phải sang trái (RTL).
- **Mọi chữ đều được dịch**: giao diện, toàn bộ phần phân tích (tóm tắt, lý do, rủi ro, kịch bản), tên sản phẩm, thông báo nền, kênh thông báo. Ngày giờ và số định dạng theo ngôn ngữ. Giờ rủi ro (rollover, chiều thứ Sáu) tính theo giờ New York, nên đúng với người dùng ở mọi múi giờ.
- **Tin tức theo vùng**: Google News lấy tin theo ngôn ngữ và quốc gia (ví dụ tiếng Nhật lấy tin Nhật, tiếng Bồ Đào Nha lấy tin Brazil).

**Thêm một ngôn ngữ mới** (ví dụ tiếng Hà Lan):
1. Copy `app/src/main/assets/i18n/en.json` thành `nl.json` và dịch phần giá trị. Giữ nguyên khóa và các chỗ `{0}`, `{1}`…
2. Thêm 1 dòng vào `I18n.LANGS` trong `engine/I18n.kt`: `Lang("nl", "Nederlands", hl = "nl", gl = "NL", ceid = "NL:nl")`.
3. Thêm `<locale android:name="nl" />` vào `res/xml/locales_config.xml`.

**Sửa một câu dịch**: chỉ cần sửa file JSON tương ứng, không phải sửa code.

**Google Play**: nên dịch phần mô tả và ảnh chụp màn hình trên Play Console cho từng ngôn ngữ chính (Play Console có công cụ dịch tự động). Đây là yếu tố quan trọng để app được tìm thấy ở các nước khác.

## 7. Hồ sơ Google Play cần chuẩn bị

- **Chính sách quyền riêng tư**: https://ngoquocchung-gif.github.io/aupip/privacy/ (điều khoản: https://ngoquocchung-gif.github.io/aupip/terms/). Nội dung nằm ở repo `ngoquocchung-gif.github.io`, thư mục `apps/aupip`. Link trong app là `PRIVACY_POLICY_URL` ở `gradle.properties`, phải trùng với link trong Play Console.
- **Data safety**: khai báo "Có thu thập": Device or other IDs (Advertising ID, do AdMob). Mục đích: Advertising, Analytics. App **không** có tài khoản và không thu thập thông tin cá nhân. Dữ liệu nhật ký chỉ lưu trên máy.
- **Ads**: chọn "Có chứa quảng cáo".
- **Danh mục**: Finance. Theo chính sách Google Play về dịch vụ tài chính, app chỉ cung cấp thông tin tham khảo; app không phải sàn giao dịch và không giữ tiền của người dùng. Phần miễn trừ trách nhiệm đã có trong app (cuối màn Phân tích và mục Giới thiệu).
- **Target audience**: 18+.

## 8. Cấu trúc mã

```
app/src/main/java/com/tradescope/app/
├── engine/          # Lõi phân tích thuần Kotlin (port từ bot), không phụ thuộc Android
│   ├── Indicators.kt  Structure.kt  Analyzer.kt  Tracker.kt  Results.kt  Models.kt  Format.kt  I18n.kt
├── data/            # Yahoo, Forex Factory, Google News, danh mục tài sản, lưu trữ
├── ads/AdManager.kt # AdMob + UMP
├── ads/AdSwitch.kt  # Công tắc ads_enabled (Firebase Remote Config)
├── work/            # Thông báo nền (WorkManager)
├── widget/          # Widget màn hình chính (giá mã yêu thích)
├── billing/         # Gói bỏ quảng cáo (Google Play Billing 8)
├── Telemetry.kt     # Firebase Analytics + Crashlytics (tự tắt nếu chưa có google-services.json)
└── ui/              # Compose: theme, components (biểu đồ nến, gauge…), các màn hình
app/src/main/assets/i18n/   # 18 file bản dịch JSON
```

**Thêm sản phẩm mặc định:** sửa `data/AssetCatalog.kt`.
**Chỉnh trọng số chấm điểm:** sửa `Analyzer.GROUPS`.
**Chỉnh ngưỡng quyết định:** sửa `SCORE_TRADE_THRESHOLD` và `MIN_RR` trong `Analyzer`.

## 9. Firebase: thống kê sử dụng và báo lỗi (Analytics + Crashlytics)

Code đã có sẵn. Firebase chỉ bật khi có file `app/google-services.json`; không có file này app vẫn build và chạy, nhưng **không có quảng cáo** (xem công tắc bên dưới).
1. Vào console.firebase.google.com → **Add project** (có thể liên kết với Google Analytics).
2. **Add app → Android** hai lần, với package name `com.tradescope.app` (bản đưa lên Play) và `com.tradescope.app.debug` (APK cài thử). Thêm đủ cả hai rồi mới tải file `google-services.json`; thiếu app `.debug` thì build Debug báo lỗi "No matching client found".
3. Đặt file vào thư mục `app/` (cạnh `build.gradle.kts`) và push lên GitHub.
4. Trong Firebase, bật **Crashlytics**. Sau lần mở app đầu tiên, lỗi sẽ hiện trong mục Crashlytics, còn sự kiện sử dụng trong mục Analytics.

### Công tắc quảng cáo `ads_enabled` (Remote Config)

Toàn bộ quảng cáo chỉ chạy khi tham số `ads_enabled` = `true`. Mặc định trong app là `false`: chưa có Firebase, chưa tạo tham số, hoặc lần đầu mở app mà không có mạng thì không có quảng cáo, không gọi `MobileAds`, không hiện form đồng ý quảng cáo.
1. Firebase → **Remote Config → Create configuration** → tham số `ads_enabled`, kiểu **Boolean**, giá trị `false` → **Publish changes**.
2. Muốn bật: đổi thành `true` → **Publish changes**. Có thể đặt điều kiện theo app, phiên bản hay quốc gia.
3. Muốn app đang mở nhận thay đổi ngay: bật **Firebase Remote Config Realtime API** trong Google Cloud Console. Nếu không, app hỏi lại khi mở hoặc quay lại app, tối đa 1 lần mỗi giờ (bản Debug: lần nào cũng hỏi).
4. Kiểm tra trên máy: Cá nhân → chạm 7 lần vào dòng phiên bản → dòng "Công tắc ads_enabled".

App nhớ giá trị nhận được lần cuối và dùng nó khi mất mạng. Khi công tắc tắt, các giới hạn vốn mở bằng quảng cáo thưởng (quét toàn thị trường, theo dõi, cảnh báo giá) được mở cho mọi người, vì không có quảng cáo để xem. Code: `ads/AdSwitch.kt`.

Các sự kiện app gửi lên: `analysis_open` (mã, loại), `scan_run`, `rewarded_unlock` (scan, tracking, alerts), `price_alert_add`, `price_alert_hit`, `premium_checkout`, `premium_purchase`. Dựa vào đó bạn biết tính năng nào được dùng nhiều để đặt quảng cáo và ưu tiên phát triển. Chính sách quyền riêng tư đã có mục Firebase. Trong Play Console, mục **Data safety** cần khai báo: App activity, App info and performance (crash logs), Device or other IDs (vì có quảng cáo).

## 10. Bán gói bỏ quảng cáo (Google Play Billing 8)

1. Trong Play Console → app → **Monetize → Products**:
   - **Subscriptions**: tạo gói có ID `remove_ads_monthly`, thêm 1 base plan hằng tháng và đặt giá (ví dụ 2,49 USD). Google tự quy đổi sang tiền từng nước.
   - **In-app products**: tạo sản phẩm `remove_ads_lifetime` (ví dụ 9,99 USD).
2. Nếu đặt ID khác, sửa `PREMIUM_SUB_ID` và `PREMIUM_LIFETIME_ID` trong `gradle.properties`.
3. Chỉ mua thử được sau khi app đã lên một kênh thử nghiệm (internal hoặc closed testing). Thêm email của bạn vào **Settings → License testing** để mua thử không mất tiền.
4. Google thu phí trên mỗi giao dịch (gói đăng ký thường là 15%; mua một lần là 15% cho 1 triệu USD đầu tiên mỗi năm nếu bạn đăng ký mức phí 15% trong Play Console, sau đó là 30%). Bạn cần tạo hồ sơ thanh toán (Payments profile) trong Play Console.

## 11. Mediation (nhiều mạng quảng cáo cùng đấu giá)

1. Trong AdMob → **Mediation → Create mediation group**, thêm các mạng: Meta Audience Network, AppLovin, Unity Ads, Liftoff (Vungle), ironSource. Mỗi mạng cần tạo tài khoản và app bên họ, rồi dán ID vào AdMob theo hướng dẫn trên màn hình.
2. Bật adapter trong `gradle.properties`, ví dụ `MEDIATION_ADAPTERS=meta,applovin,unity`. Chỉ bật mạng đã cấu hình xong.
3. Cập nhật file `app-ads.txt` với dòng của từng mạng (mỗi mạng có hướng dẫn riêng).
4. Phiên bản adapter khai báo trong `app/build.gradle.kts`. Nếu build báo lỗi phiên bản, lấy số mới nhất tại developers.google.com/admob/android/mediation.

## 12. Hồ sơ Google Play bằng 18 ngôn ngữ

Thư mục `store_listing/` có sẵn tên app (≤ 30 ký tự), mô tả ngắn (≤ 80) và mô tả đầy đủ cho 18 ngôn ngữ. Trong Play Console → **Grow → Store presence → Main store listing → Manage translations → Add your own translations**, chọn từng ngôn ngữ và dán nội dung tương ứng.

Ảnh cần chuẩn bị (Play bắt buộc):
- Icon 512×512 PNG: có sẵn ở `store_listing/graphics/icon-512.png`.
- Ảnh bìa (feature graphic) 1024×500: có sẵn ở `store_listing/graphics/feature-1024x500.png`.
- Ít nhất 2 ảnh chụp màn hình điện thoại (nên có 4–8). Nên chụp: màn Phân tích có biểu đồ và vùng vào lệnh, Kế hoạch giao dịch, Quét tín hiệu, Lịch kinh tế, Widget. Chụp trên máy hoặc máy ảo Android Studio, đổi ngôn ngữ trong app để có ảnh từng thứ tiếng cho các thị trường lớn (Anh, Tây Ban Nha, Bồ Đào Nha, Nhật, Đức).

## 13. Giới hạn cần biết

- Yahoo Finance là API không chính thức. Nếu Yahoo đổi cấu trúc trả về, cần cập nhật `YahooApi.parseChart`.
- Forex không có volume tập trung. App dùng volume futures CME cho 7 cặp chính; các cặp chéo không có điểm Dòng tiền.
- Xác suất kịch bản là tần suất lịch sử của trạng thái kỹ thuật D1, **không phải xác suất thắng lệnh**.
- Thông báo nền, cảnh báo giá và widget cập nhật khoảng 15 phút/lần (giới hạn của Android). Tín hiệu có thể đến trễ vài phút.
- Trạng thái Premium được kiểm tra trên máy qua Google Play (không có máy chủ riêng). Với ứng dụng miễn phí thế này là đủ dùng.

Chỉ mang tính tham khảo, không phải lời khuyên đầu tư.
