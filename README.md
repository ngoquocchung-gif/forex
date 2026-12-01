# TradeScope – App Android phân tích thị trường (miễn phí, có quảng cáo)

Chuyển thể từ **eurusd_free_bot v3.5** (Telegram) sang app Android viết bằng Kotlin và Jetpack Compose (Material 3).
App phân tích **mọi sản phẩm**: Forex, kim loại, năng lượng, chỉ số, cổ phiếu (Mỹ và Việt Nam, đuôi `.VN`), crypto, nông sản, ETF. Người dùng tìm được bất kỳ mã nào có trên Yahoo Finance.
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

Giá Yahoo có thể trễ vài phút. App ghi rõ điều này trong phần miễn trừ trách nhiệm.

## 3. Tính năng và giao diện

- **Thị trường**: trạng thái các phiên (Á/Âu/Mỹ, chứng khoán Mỹ, crypto), dải "Biến động mạnh", danh mục dạng thẻ, sparkline, % thay đổi, kéo xuống để làm mới, tự cập nhật mỗi 60 giây, yêu thích bằng ★.
- **Tìm kiếm**: tìm theo tên hoặc mã, có gợi ý nhanh.
- **Phân tích**: biểu đồ nến (kéo, chụm để zoom, chạm để xem OHLC) vẽ sẵn vùng vào lệnh, SL, TP và mức thanh khoản. Kèm theo:
  - đồng hồ điểm −1…+1 và khuyến nghị MUA, BÁN hoặc ĐỨNG NGOÀI;
  - kế hoạch MUA/BÁN với entry, SL, TP1–3 và R:R;
  - xác suất 3 kịch bản;
  - 7 tab: Nhận định, Điểm số, Đa khung, Mức giá, Thống kê, Rủi ro, Tin tức;
  - công cụ tính khối lượng lệnh.
- **Tín hiệu**: quét hàng loạt (danh sách yêu thích miễn phí; toàn thị trường thì mở khóa 2 giờ bằng quảng cáo có thưởng), xếp hạng theo độ mạnh, theo dõi trạng thái các vùng đang bật chuông.
- **Lịch & Tin**: lọc theo mức tác động và đồng tiền, nhóm theo ngày; tin tức theo chủ đề.
- **Cá nhân**: tỷ lệ thắng, R trung bình, tổng R, độ chính xác hướng 1 ngày, nhật ký, cài đặt (ngôn ngữ, giao diện tối/sáng, tin quốc tế tiếng Anh, thông báo), quyền riêng tư.
- **Thông báo**: giá chạm vùng, đủ điều kiện vào lệnh, kế hoạch vô hiệu, kịch bản kích hoạt, nhắc tin quan trọng 30 phút trước giờ ra tin.

## 4. Kiếm tiền bằng quảng cáo (AdMob)

App dùng đủ 6 dạng quảng cáo AdMob. Dạng nào cũng có giới hạn tần suất, để vừa thu nhiều vừa không làm người dùng bỏ app. Người dùng ở lại lâu mới là nguồn thu lớn nhất.

| Dạng | Vị trí | Tần suất / giới hạn |
|---|---|---|
| Banner thích ứng | Cuối màn Thị trường, Tín hiệu, Lịch & Tin, Cá nhân | Luôn hiện; ẩn hẳn nếu không tải được (không để khoảng trống) |
| Banner thu gọn (collapsible) | Cuối màn Phân tích | Dạng mở rộng tối đa 1 lần/3 phút, các lần khác là banner thường. eCPM cao hơn banner thường |
| Native (quảng cáo dạng thẻ, có nhãn "Quảng cáo") | Trong danh sách Thị trường (sau dòng 3, rồi mỗi 8 dòng), kết quả quét (mỗi 6), Tin tức (mỗi 5, có ảnh/video), Lịch kinh tế (giữa các ngày), Nhật ký, Tìm kiếm, giữa và cuối màn Phân tích | Mỗi vị trí giữ 1 quảng cáo tối đa 55 phút |
| App open | Khi người dùng quay lại app sau ≥ 30 giây; khi mở app (từ lần thứ 2) | Cách nhau ≥ 20 phút; không hiện khi vừa quay lại từ trang tin tức hay sau khi bấm quảng cáo |
| Interstitial | Khi mở phân tích, khi quét xong | 2 lần thì hiện 1; cách nhau ≥ 60 giây; không hiện trong 30 giây đầu phiên; tối đa 30 lần/ngày |
| Rewarded (người dùng tự chọn xem) | Mở khóa "Quét toàn thị trường" (2 giờ); theo dõi tín hiệu quá 2 sản phẩm (không giới hạn 24 giờ) | Theo yêu cầu |

Giữa 2 quảng cáo toàn màn hình bất kỳ luôn cách nhau ít nhất 45 giây. Mọi con số trên nằm trong `AdConfig` (file `ads/AdManager.kt`). Khi đã có số liệu thật, bạn có thể chỉnh để tăng hay giảm mức dày quảng cáo.

App có sẵn form đồng ý GDPR/UMP. Form này bắt buộc nếu bạn có người dùng ở EU/UK.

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
2. Chọn **File → Open** rồi mở thư mục `TradeScope`. Chờ Gradle sync xong (lần đầu tải khoảng 1 GB thư viện).
3. Cắm điện thoại (bật USB debugging) hoặc tạo máy ảo, rồi bấm ▶ Run.

**Cách B – GitHub Actions (không cần cài gì):**
1. Đưa thư mục này lên một repo GitHub (có thể để private).
2. Vào tab **Actions**, chọn **Build APK**, bấm **Run workflow**.
3. Khoảng 5–8 phút sau, tải file APK trong mục **Artifacts** rồi cài lên điện thoại.

**Bản phát hành lên Google Play (AAB):**
1. Tạo khóa ký: **Build → Generate Signed Bundle / APK → Create new…**, hoặc dùng lệnh `keytool -genkey -v -keystore tradescope-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias tradescope`.
2. Copy `keystore.properties.example` thành `keystore.properties` rồi điền mật khẩu. **Giữ file .jks cẩn thận.** Mất file này thì không cập nhật app được nữa.
3. Chạy `./gradlew bundleRelease`. File AAB nằm ở `app/build/outputs/bundle/release/`.

## 6. Đa ngôn ngữ (18 ngôn ngữ)

App hỗ trợ: English, Español, Português, Français, Deutsch, Italiano, Polski, Русский, Türkçe, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, 日本語, 한국어, 简体中文, 繁體中文. Tiếng Anh là bản gốc và là bản dự phòng khi thiếu một câu.

- **Tự nhận ngôn ngữ**: lần đầu mở, app theo ngôn ngữ của máy; người dùng không biết tiếng Anh vẫn thấy app bằng tiếng của mình. Nếu ngôn ngữ máy chưa có bản dịch thì dùng tiếng Anh.
- **Đổi trong app**: Cá nhân → Cài đặt → Ngôn ngữ. Trên Android 13 trở lên, người dùng cũng đổi được trong Cài đặt hệ thống → Ứng dụng → TradeScope → Ngôn ngữ (khai báo trong `res/xml/locales_config.xml`).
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

- **Chính sách quyền riêng tư**: sửa mẫu `docs/privacy-policy.html` (tiếng Anh, dùng cho Play Store toàn cầu; bản tiếng Việt ở `docs/privacy-policy-vi.html`), đăng lên website (hoặc GitHub Pages), rồi điền link vào `PRIVACY_POLICY_URL` trong `gradle.properties` và vào Play Console.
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
├── work/            # Thông báo nền (WorkManager)
└── ui/              # Compose: theme, components (biểu đồ nến, gauge…), các màn hình
app/src/main/assets/i18n/   # 18 file bản dịch JSON
```

**Thêm sản phẩm mặc định:** sửa `data/AssetCatalog.kt`.
**Chỉnh trọng số chấm điểm:** sửa `Analyzer.GROUPS`.
**Chỉnh ngưỡng quyết định:** sửa `SCORE_TRADE_THRESHOLD` và `MIN_RR` trong `Analyzer`.

## 9. Giới hạn cần biết

- Yahoo Finance là API không chính thức. Nếu Yahoo đổi cấu trúc trả về, cần cập nhật `YahooApi.parseChart`.
- Forex không có volume tập trung. App dùng volume futures CME cho 7 cặp chính; các cặp chéo không có điểm Dòng tiền.
- Xác suất kịch bản là tần suất lịch sử của trạng thái kỹ thuật D1, **không phải xác suất thắng lệnh**.
- Thông báo nền chạy khoảng 15 phút/lần (giới hạn của Android). Tín hiệu M5 có thể đến trễ vài phút.

Chỉ mang tính tham khảo, không phải lời khuyên đầu tư.
