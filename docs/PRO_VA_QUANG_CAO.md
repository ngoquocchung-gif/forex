# Gói PRO và quảng cáo AdMob

Mã nguồn: PRO ở `src/premium.js` (logic, hẹn giờ hết hạn, trang PRO), `src/app.js` (điểm chặn `AppHost.apiFetch`, thẻ PRO ở Cá nhân), `src/index.html` (huy hiệu), `tools/build.py` (`app.config.json → pro`), máy chủ đếm lượt `tools/pro-quota-worker`. Quảng cáo ở `src/ads.js`. Phần Python (`billing.py`) không tham gia: `app_runtime` vẫn cấp VIP nội bộ; PRO chỉ nằm ở vỏ app, không đổi schema SQLite.

---

## Phần 1. Gói PRO

### 1.1 Quy tắc hiện hành

- **Không giới hạn số cuộc gọi** (từ 14/12/2026) cho ba tính năng giọng nói ở bản miễn phí: Trò chuyện với giáo viên (kênh `teacher_live`), Hội thoại Live (`voice_live`), Phiên dịch Live (`translator`, tính năng `interp`). Cấu hình `PRO_FREE_LIMIT=0` và `PRO_FREE_INTERP=0` (0 = không giới hạn): `AppPro.quota(f)` trả `{unlimited: true, left: Infinity, mins}`, không đếm lượt trên máy, không gửi `consume`/`refund` lên Worker, không cần máy chủ đếm lượt. Giáo viên và Hội thoại Live vẫn cần **1 video thưởng cho mỗi buổi** (mục 1.1b); Phiên dịch Live không cần video. **Khóa hẳn** Luyện thi IELTS & SAT (chỉ PRO, không dùng thử; mở cho mọi người bằng `PRO_LOCK_EXAM=0`).
- **Chế độ có giới hạn lượt vẫn được hỗ trợ** bằng cấu hình (`PRO_FREE_LIMIT` / `PRO_FREE_INTERP` > 0): mỗi chu kỳ `PRO_CYCLE_DAYS` ngày tính từ lượt đầu, ba bộ đếm riêng, một lượt = một buổi Live bắt đầu thành công, buổi hỏng ngay đầu (< 60 giây, chưa nói câu nào) được hoàn lượt tối đa 3 lần/chu kỳ, hết lượt → 402 + trang PRO, có thể đếm trên Worker (mục 1.4). `tools/e2e_live_pro.py` chạy ở chế độ này (5/5/2, 3 phút).
- **Mỗi cuộc gọi miễn phí tối đa 4 phút** (giao diện ghi "4 phút/cuộc gọi", không ghi "phút/buổi" để người học không hiểu nhầm là mỗi ngày; PRO: "Không giới hạn thời gian cuộc gọi") cho cả ba tính năng (giáo viên, Hội thoại Live, Phiên dịch Live). Báo trước 1 phút; hết giờ app gửi `app-pro-timeup` tới trang (giáo viên tổng kết rồi kết thúc, Phiên dịch dừng phiên), mở trang PRO với lời mời đúng ngữ cảnh; 20 giây không dừng thì đóng trang, giải phóng mic/âm thanh.
- **Trình độ A1–C2 mở cho mọi người** ở Gặp giáo viên và Hội thoại Live; không có khóa PRO theo trình độ (kiểm tra tự động trong `tools/test_commercial_config.py`).
- **PRO** = không quảng cáo (kể cả video thưởng trước cuộc gọi), không giới hạn thời gian mỗi cuộc gọi, mở Luyện thi IELTS & SAT, **Tiếng Anh chuyên ngành (Career English, id tính năng `career_english`)** và các tính năng PRO mới khi ra mắt (trang PRO có dòng "Tính năng PRO mới"). Vẫn dùng API key của người dùng và hạn mức của Google.
- **Khóa Career English** (không dùng thử, không có đường FREE): thẻ ở tab Học hiện khóa + huy hiệu PRO; `AppPro.isLocked('career_english')`, `AppPro.requirePro`, `status().careerLocked`; `AppPro.beforeApi` chặn mọi phương thức tới `/api/career-english/*` **trước** nhánh `if (method !== 'POST') return null;` bằng 402 `{ok:false, pro_required:true, feature:'career_english'}` rồi mở trang PRO; `src/app.js` (`careerBlocked`) chặn mở trang/deep link/iframe và `AppHost.apiFetch` có lớp dự phòng. Hết hạn hoặc hoàn tiền → chặn từ request kế tiếp, **dữ liệu giữ nguyên**. Nguồn sự thật là entitlement `pro` của vỏ app, không phải `billing.is_vip()`. Chi tiết và giới hạn: `docs/CAREER_ENGLISH.md` mục 11; kiểm thử: `tools/test_career_pro.mjs`.
- Thanh toán bắt buộc qua **Google Play Billing**, xác minh bằng **RevenueCat**, entitlement duy nhất `pro`. Chưa cấu hình thanh toán thì app vẫn chạy: bản miễn phí dùng bình thường, trang PRO hiện bình thường, nút mua báo "sắp mở" (và Luyện thi bị khóa với tất cả; đặt `PRO_LOCK_EXAM=0` để mở).
- Giá hiển thị là giá dự phòng; khi nối Google Play, trang PRO tự lấy giá thật (`priceString`), tự tính "≈ …/tháng", "−…%". Dòng "dùng thử 7 ngày" **chỉ** hiện khi sản phẩm trên Google Play thực sự có ưu đãi miễn phí (`defaultOption.freePhase` / `introPrice` = 0); không có giá trị dùng thử mặc định trong mã.

| Paywall (thứ tự) | Giá | Hình thức | Hiển thị |
|---|---|---|---|
| PRO 12 tháng · Thành thạo | 599.000đ | Thuê bao tự gia hạn, `$rc_annual` | Chọn sẵn; ≈ 49.900đ/tháng; −25% so với gia hạn 3 tháng cả năm |
| PRO 3 tháng · Tăng tốc | 199.000đ | Thuê bao tự gia hạn, `$rc_three_month` | ≈ 66.300đ/tháng; hủy được trên Google Play |
| PRO Trọn đời | 1.490.000đ | Sản phẩm một lần **Non-consumable**, `$rc_lifetime` | Thẻ riêng (viền vàng nét đứt); "thanh toán một lần", không ghi giá theo tháng/năm |

Gói 1 tháng (79.000đ, `$rc_monthly`) và 6 tháng (349.000đ, `$rc_six_month`) **đã ngừng bán cho khách mới** nhưng **không được xóa** khỏi Play Console/RevenueCat: khách cũ vẫn gia hạn, khôi phục, nhận hoàn tiền và được nhận diện "PRO 1 tháng / PRO 6 tháng" vì entitlement `pro` vẫn gắn hai sản phẩm này.

**Trọn đời:** `applyCustomerInfo` coi entitlement đang active mà không có `expirationDate` là Trọn đời (`state.lifetime`), trạng thái "Mua một lần · không có ngày hết hạn". Người đang có thuê bao mở trang PRO thấy thẻ "Chuyển sang PRO Trọn đời" kèm nhắc tắt gia hạn thuê bao cũ trong Google Play (Google không tự hủy). Hoàn tiền/thu hồi: RevenueCat gỡ entitlement → listener/`refresh` → FREE, quảng cáo bật lại.

**Mua sản phẩm một lần:** dùng cùng hàm `purchasePackage({ aPackage })` như thuê bao, qua Offering package `$rc_lifetime` (nếu đặt identifier khác, app nhận package có `packageType` = `LIFETIME`). CHƯA XÁC MINH: chưa đọc được typings `@revenuecat/purchases-capacitor@15.1.0` trong môi trường này (không có `node_modules`, không có mạng); cần kiểm tra trên Internal Testing.

**Khi PRO hết hạn (sửa lỗi quảng cáo không bật lại):**
- `premium.js` hẹn giờ theo `state.expires`; tới hạn gọi lại RevenueCat (`getCustomerInfo`). Mất mạng/lỗi thì vẫn coi là hết hạn (không tự gia hạn khi chưa có xác nhận); Google Play xác nhận gia hạn thì PRO trở lại. Mỗi lần app về foreground: `AppPro.recheck()` (cả từ `visibilitychange` và `appStateChange`).
- Hủy tự gia hạn nhưng còn hạn → vẫn PRO tới đúng `expires`. Thuê bao hết hạn cũng bị bỏ khi mở app (`init`).
- `Ads.start()` không còn tin riêng `ads_premium`: nếu `AppPro.ready` thì lấy `AppPro.isPro()`, giá trị cũ chỉ dùng khi AppPro chưa sẵn sàng. PRO còn hạn → không khởi tạo AdMob, không hiện biểu mẫu đồng ý.
- `Ads.setPremium(false)` khởi tạo AdMob nếu chưa khởi tạo (một lần, `boot()` có khóa), rồi `activate()`: chuẩn bị xen kẽ, video thưởng, App Open (sau 15 giây), tạo lại Native, banner sau `bannerDelaySec`. `setPremium(true)` → `teardown()`: `removeBanner` và đặt `bannerShown=false` (lần sau dùng `showBanner`, không `resumeBanner` trên banner đã xóa), hủy Native. Mọi thao tác banner chạy tuần tự (không hai instance); listener AdMob và `appStateChange` chỉ đăng ký một lần.
- Không còn chế độ "xem video → tắt quảng cáo 2 giờ": `Ads.adFree()` chỉ phản ánh PRO; khóa `ads_free_until` của bản cũ bị xóa khi `Ads.start()` (người dùng cũ không còn được miễn quảng cáo theo giờ).

Nguyên tắc khóa: khóa thứ tạo "khoảnh khắc wow" và tốn nhiều lượt (giọng nói thời gian thực, luyện thi), mở miễn phí thứ tạo thói quen (6000 từ, bài theo trình độ, luyện kỹ năng, Kho bài, sao lưu, Xưởng tạo bài, Bài học AI). Chỉnh hạn mức bằng biến CI mà không sửa mã.

### 1.1b Video thưởng → 1 cuộc gọi Gặp giáo viên / 1 cuộc gọi Hội thoại Live

Áp dụng cho người dùng **FREE** trên Android khi bản build bật quảng cáo và có ad unit Rewarded (`Ads.rewardSupported()`: `ads.config.json.enabled` + `rewarded` + nền tảng gốc hoặc `__ADS_MOCK__`). PRO, trình duyệt (không có AdMob gốc) và bản build `ADS_ENABLED=false` không bị yêu cầu xem video. Định dạng: **AdMob Rewarded Video tiêu chuẩn** (`prepareRewardVideoAd` / `showRewardVideoAd` của `@capacitor-community/admob` 8.4.2), không dùng xen kẽ, Rewarded Interstitial hay App Open cho mục đích này.

- **Hai quyền độc lập** (`src/premium.js`, localStorage `app_pro_tickets_v1`, khóa `^app_pro_` nên không vào bản sao lưu): `teacher` (teacher_session, kênh `teacher_live`) và `voice` (voice_session, kênh `voice_live`). Mỗi ticket: `id`, `f` (loại), `at` (thời điểm cấp), `state` (`ready` → `reserved` → `used`), `src: admob_rewarded`, `ad` (mã phần thưởng), `session`/`usedAt` khi đã dùng. Tối đa 1 ticket chưa dùng cho mỗi loại (không tích trữ). Ticket chưa dùng không hết hạn, giữ qua đóng/mở app.
- **Cấp ticket**: `Ads.showRewarded(purpose)` → `{status: rewarded|dismissed|failed|nofill|timeout|unavailable|busy|premium, token?}`. Chỉ `rewarded` khi plugin xác nhận phần thưởng (sự kiện `onRewardedVideoAdReward` hoặc Promise `showRewardVideoAd` trả item có `amount > 0`) **và** quảng cáo đã đóng (`onRewardedVideoAdDismissed`; chờ thêm 0,4 s nếu Reward đến sau). Mã `token` một lần (`Ads.redeem`), `AppPro.tickets.grant(f, token)` chỉ cấp khi đổi được mã → Promise + sự kiện không thể cấp trùng, iframe/console không tự cấp được. Khóa `rewardBusy` + `fsBusy()` chặn bấm lặp, không chồng xen kẽ / App Open; listener dọn đúng một lần; banner/native ẩn rồi khôi phục.
- **Tiêu thụ ticket** ở cổng duy nhất `AppPro.beforeApi` (`POST /api/vip/teacher/live/setup`): PRO → bỏ qua; kiểm tra lượt (`quota.left`) **trước**; cần ticket mà không còn → **403** `{reward_required:true}`; có → đặt chỗ (`reserved`). `afterApi` (gọi trong `finally` của `AppHost.apiFetch`, chạy một lần mỗi yêu cầu): 200 + `session_id` → ticket `used` + trừ 1 lượt; lỗi/không có phản hồi → trả ticket về `ready`. Buổi hỏng ngay đầu (`/end` với `learner_turns` 0, < 60 s) → hoàn ticket (`Tickets.restore`, trong 10 phút) cùng cơ chế hoàn lượt. Mở lại app → ticket đang `reserved` trở về `ready`.
- **Gặp giáo viên** (`bot/webapp/teacher_room.js`): mở phòng, chọn Lily/Leo, giọng, trình độ, tình huống, ngữ pháp, chi tiết bài — **miễn phí, không quảng cáo**. Chỉ `startCall(t)` (điểm chung của `#trDetailStart` chủ đề/ngữ pháp, `#trCuStart`, `__free`, `__review`, `#trAgain`) gọi `AppWebView.session.ensure('teacher')` trước khi đóng bảng chi tiết; thất bại → vẫn ở chi tiết bài, giữ nguyên lựa chọn; thành công → tiếp tục đúng bài. `prepareCall`, `teacherToggleLive`, tự nối lại Live không quảng cáo.
- **Hội thoại Live**: mọi đường mở `/webapp/voice` đi qua `WebApp.open` (`src/app.js`) → `SessionGate.ensure('voice')` **trước** khi tải `voice.html`; không có quảng cáo xen kẽ trước đó (`navAd()` bỏ qua `beforeAction('nav')` với trang Live). Khung tải `voice.html` mà chưa qua cổng (điều hướng nội bộ) → `WebApp.onLoad` đóng và chuyển lại qua cổng. Trong `voice.html`, Start/Ôn tập gọi `AppWebView.session.ensure('voice')`: còn ticket → bắt đầu ngay (không quảng cáo lần 2); phiên trước đã dùng ticket → phải nhận quyền mới.
- **Cổng chung** `SessionGate` (`src/app.js`): PRO/không yêu cầu → cho qua; hết lượt (chỉ ở chế độ có giới hạn) → mở trang PRO (không phát video); còn ticket → cho qua; ngược lại hộp thoại nêu rõ phần thưởng (`rw.title_*`, `rw.body_*`, "buổi miễn phí tối đa 4 phút" `rw.free_min` – hoặc lượt còn lại `rw.left` ở chế độ có giới hạn, "Các tính năng khác vẫn dùng bình thường") với nút Xem video / PRO / Để sau → video → thành công: ticket + tiếp tục; đóng sớm / lỗi / không có quảng cáo: thông báo + Thử lại / Để sau. Cầu nối trang: `AppHost.ensureSession(f)`, `AppHost.sessionStatus(f)` → `AppWebView.session.ensure/status` (`src/inpage.js`); trang không truy cập AdMob trực tiếp.
- **Thời gian chờ** (mặc định trong `src/ads.js`, không phải biến build): chờ tải video tối đa `rewardLoadWaitSec` = 15 s, một lần hiển thị tối đa `rewardMaxShowSec` = 600 s rồi coi như đã đóng (chỉ cấp nếu đã có xác nhận phần thưởng).
- **Ad unit**: dùng chung `ADMOB_REWARDED_ID` cho hai luồng (phân biệt bằng `purpose`/loại ticket); không cần ad unit mới. Bản build không có `ADMOB_REWARDED_ID` (khi đã có ID thật cho định dạng khác) → `rewarded` rỗng → không yêu cầu video (người dùng FREE học như trước).
- **Xác minh phía máy chủ (SSV)**: chưa tích hợp – dự án không có backend nhận callback AdMob; ticket lưu trên máy (`localStorage`) nên APK bị sửa có thể bỏ qua (giống giới hạn của bộ đếm lượt). Nếu sau này cần, thêm SSV qua `tools/pro-quota-worker` (option `ssv` của `prepareRewardVideoAd`).

### 1.2 Biến cấu hình (GitHub → Settings → Secrets and variables → Actions → Variables)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `REVENUECAT_ANDROID_KEY` | — | Khóa SDK công khai Android (bắt đầu `goog_`) |
| `PRO_ENTITLEMENT` | `pro` | Tên entitlement |
| `PRO_FREE_LIMIT` | 0 | Lượt miễn phí/chu kỳ cho giáo viên và Hội thoại Live; `0` = không giới hạn số cuộc gọi |
| `PRO_FREE_INTERP` | 0 | Lượt miễn phí/chu kỳ cho Phiên dịch Live; `0` = không giới hạn số cuộc gọi |
| `PRO_CYCLE_DAYS` | 30 | Độ dài chu kỳ |
| `PRO_FREE_TEACHER_MIN` / `PRO_FREE_SESSION_MIN` / `PRO_FREE_INTERP_MIN` | 4 / 4 / 4 | Phút tối đa của cuộc gọi miễn phí (giáo viên / Hội thoại Live / Phiên dịch); `0` = không giới hạn |
| `PRO_LOCK_EXAM` | bật | `0`/`false` để mở Luyện thi cho mọi người |
| `PRO_QUOTA_URL`, secret `PRO_QUOTA_KEY` | — | Máy chủ đếm lượt (xem 1.4) |

Các giá trị hạn mức `PRO_FREE_*`, `PRO_CYCLE_DAYS` và tần suất quảng cáo `ADS_*` (mục 2.1) được **ghi cố định** trong khối `env` của `.github/workflows/android.yml` (không đọc `vars.*`), nên biến GitHub cũ như `PRO_FREE_LIMIT=10` không còn ghi đè được. Muốn đổi hạn mức: sửa đồng thời `android.yml`, mặc định trong `tools/build.py`, `src/premium.js` (`CFG`) và – nếu bật lại giới hạn lượt có máy chủ – `tools/pro-quota-worker/wrangler.toml`; `tools/test_commercial_config.py` báo lỗi nếu lệch. `wrangler.toml` giữ 5/2/30 cho chế độ có giới hạn; khi `PRO_FREE_LIMIT`/`PRO_FREE_INTERP` = 0 app không gửi lượt lên Worker.

### 1.3 Bật thanh toán (checklist)

1. **Play Console → Kiếm tiền → Gói thuê bao:** giữ nguyên các gói cũ (1 tháng, 6 tháng – không xóa, không đổi ID); bảo đảm có gói 3 tháng (199.000đ) và 12 tháng (599.000đ), mỗi gói một base plan tự gia hạn; ưu đãi dùng thử 7 ngày cho gói 12 tháng là tùy chọn (điều kiện "chưa từng mua gói thuê bao nào của app") – app chỉ hiện dùng thử khi ưu đãi này tồn tại.
   **Play Console → Kiếm tiền → Sản phẩm trong ứng dụng:** tạo sản phẩm **một lần, không tiêu hao** (non-consumable) ID đề xuất `pro_lifetime` (kiểm tra không trùng ID đã có), giá 1.490.000đ cho Việt Nam. Không cấu hình Trọn đời thành thuê bao.
2. **RevenueCat:** nối Google Play bằng service account JSON → nhập sản phẩm `pro_lifetime` → gắn vào **cùng** entitlement `pro` (entitlement phải gắn đủ: 3 tháng, 12 tháng, Trọn đời và các sản phẩm cũ 1 tháng, 6 tháng) → Offering "default" (current): `$rc_three_month` → gói 3 tháng, `$rc_annual` → gói 12 tháng, `$rc_lifetime` → `pro_lifetime` (giữ `$rc_monthly`/`$rc_six_month` nếu muốn, app không bán chúng). Bật *Real-time developer notifications* để hoàn tiền/thu hồi cập nhật quyền.
3. Plugin `@revenuecat/purchases-capacitor` đã có trong `package.json`; CI tự cài và bước "Check payment plugin is installed" báo ✅/❌. `AndroidManifest.xml` dùng `launchMode="singleTop"` (RevenueCat yêu cầu; `singleTask` có thể hủy giao dịch khi người mua xác nhận qua app ngân hàng).
4. Đặt biến CI ở 1.2.
5. Thử bằng tài khoản *License testing* (không dùng thẻ thật), cài từ kênh thử nghiệm nội bộ: mua 3 tháng, 12 tháng, Trọn đời; mua Trọn đời khi đang có thuê bao; hủy thuê bao; để thuê bao thử hết hạn (gia hạn rút ngắn) và xác nhận quảng cáo bật lại; hoàn tiền Trọn đời trong Play Console và xác nhận quyền bị thu hồi; "Khôi phục giao dịch" trên máy thứ hai.
6. Pháp lý: chính sách quyền riêng tư (`src/privacy.html` tự thêm dòng RevenueCat/máy chủ đếm lượt khi build; bản web `docs/play/website/privacy-policy.html` phải tự cập nhật) và An toàn dữ liệu trên Play Console (xem `docs/play/HUONG_DAN_CH_PLAY.md`).

### 1.4 Chống lách lượt miễn phí

| Mẹo lách | Cách chặn | Cần máy chủ? |
|---|---|---|
| Gỡ cài lại / Xóa dữ liệu app | Bộ đếm ở máy chủ theo SHA-256 của Android ID (`DeviceIdentityPlugin`, không đổi khi cài lại). Khi chưa có máy chủ: bản sao bộ đếm trong `eat_persist/` do Google Auto Backup khôi phục (người dùng tắt sao lưu Google thì không có tác dụng) | Có (chặn hẳn) |
| Chỉnh đồng hồ lùi | Đồng hồ một chiều: thời gian app thấy không bao giờ lùi | Không |
| Chỉnh đồng hồ tiến qua chu kỳ | Có máy chủ: dùng giờ máy chủ. Không: chu kỳ sau bị đẩy ra tương lai, không lặp được | Có (chặn hẳn) |
| Chặn tên miền máy chủ rồi cài lại | Lần cài chưa đối chiếu được → chưa cho buổi miễn phí; đã đối chiếu rồi mất mạng → dùng số trên máy tối đa 2 ngày, gửi bù sau | Có |
| Sửa bộ nhớ thành "PRO" | Trên Android chỉ tin PRO do Google Play/RevenueCat xác nhận trong 3 ngày gần nhất; trạng thái "dev" bị bỏ qua | Không |
| Gói hết hạn + chỉnh giờ lùi | Hạn gói so với đồng hồ một chiều; RevenueCat xác nhận lại mỗi lần mở app | Không |
| Một lượt nói cả ngày | Giới hạn 4 phút bằng bộ hẹn giờ ở app (`SessionTimer`, đếm thời gian trôi thật bằng `setTimeout`, không phụ thuộc giờ hệ thống), kiểm tra lại khi quay về app | Không (xem ghi chú dưới) |
| Bắt đầu rồi thoát liên tục để hoàn lượt | Tối đa 3 lần hoàn/chu kỳ, chỉ buổi < 60 giây chưa nói câu nào | Không (máy chủ kiểm tra lại) |
| Khôi phục bản sao lưu cũ lấy lại lượt | Bản sao lưu không chứa `app_pro_*` | Không |
| Gửi trùng / nhiều buổi cùng lúc | Máy chủ trừ có điều kiện trong một câu lệnh, cùng mã buổi không trừ hai lần | Có |
| Dùng thử 7 ngày nhiều lần | Google Play chỉ cho một lần mỗi tài khoản; đặt điều kiện ưu đãi ở Play Console | Cấu hình Play |
| Hoàn tiền nhưng vẫn giữ PRO | RevenueCat thu hồi quyền khi nhận thông báo hoàn tiền | Cấu hình RevenueCat |
| Gọi thẳng API máy chủ với mã máy giả | `APP_KEY`, kiểm tra định dạng, 60 yêu cầu/10 phút/máy | Có |

**Giới hạn của Worker:** Worker chỉ đếm lượt theo mã máy và ghi giờ bắt đầu buổi (`pro_sessions.created_at`, giờ máy chủ). Buổi Live chạy thẳng từ điện thoại tới AI của Google bằng API key của người dùng, nằm ngoài quyền điều khiển của Worker, nên **Worker không cưỡng chế dừng buổi 3 phút**; việc kết thúc buổi do app thực hiện. APK bị sửa có thể bỏ hẹn giờ (xem "Không chặn hoàn toàn được").

Chặn các mục cần máy chủ phải triển khai `tools/pro-quota-worker` (Cloudflare Worker + D1, xem `tools/pro-quota-worker/README.md`; cần cột `interp` và `CYCLE_DAYS=30`). Chưa triển khai thì app vẫn chạy với số đếm trên máy.

**Không chặn hoàn toàn được:** sửa và đóng gói lại APK (mọi kiểm tra trong app đều gỡ được; vì buổi Live dùng API key của người dùng nên nhà phát triển không mất chi phí AI, chỉ mất doanh thu của số rất ít người; muốn chặn tiếp dùng Play Integrity API ở Worker); khôi phục cài đặt gốc, nhiều điện thoại hoặc máy ảo (mỗi máy một lượt riêng, chấp nhận). Lượt miễn phí lúc mất kết nối máy chủ ghi trên máy rồi gửi bù; gỡ app trong lúc đó thì các lượt chưa gửi bị mất.

**Rủi ro khác:** máy chủ sập hoặc sai `PRO_QUOTA_KEY` → người đã đối chiếu trong 2 ngày vẫn học được, người mới cài thấy "chưa kiểm tra được lượt miễn phí" (thử kỹ trên kênh thử nghiệm). Máy chủ nhận mã máy đã mã hóa → khai báo An toàn dữ liệu (*Mã thiết bị*, chống gian lận, không chia sẻ). Lời khuyên nạp nhiều key từ nhiều Gmail có thể vi phạm Điều khoản API của Google (mục 2(d)); rủi ro thuộc tài khoản của người dùng, nên đổi câu thành "mỗi key ở một dự án khác nhau" nếu muốn an toàn hơn.

**Test:** `node tools/test_pro_billing.mjs` (RevenueCat giả: mua 3/12 tháng, Trọn đời, hết hạn, mất mạng, hoàn tiền, khôi phục, gói cũ, Paywall), `python3 tools/test_commercial_config.py` (đồng bộ cấu hình), `python3 tools/e2e_ads_pro_cycle.py` (FREE → PRO → FREE → PRO trên trình duyệt), `python3 tools/e2e_pro_exploits.py`, `node tools/test_pro_worker.mjs`, `python3 tools/e2e_live_pro.py`, `node tools/test_live_wakelock.mjs`. Chưa xác minh trên điện thoại thật: plugin RevenueCat và `DeviceIdentity`.

**Nên theo dõi:** tỉ lệ chạm hết lượt, mở trang PRO → đăng ký → mua thành công theo gói, dùng thử → trả tiền, hủy sau tháng đầu, số buổi Live/người/tuần, tỉ lệ gỡ app và điểm đánh giá CH Play. Ý tưởng dài hạn: gói "PRO+" không cần API key (AI qua máy chủ trung gian), đổi lại phải trả chi phí AI theo lượt.

---

## Phần 2. Quảng cáo AdMob

### 2.1 Thiết kế đặt quảng cáo

Mục tiêu: kiếm thu nhập mà không phá trải nghiệm học, tuân thủ chính sách AdMob/Google Play (chỉ đặt ở điểm chuyển tiếp tự nhiên, không bật bất ngờ, không hiện ngay sau một quảng cáo khác).

| Định dạng | Vị trí | Quy tắc |
|---|---|---|
| Banner thích ứng | Đáy khung chat | Hiện sau 20 giây đầu. Ẩn khi gõ, ghi âm, mở bảng/trang PRO, trong mọi WebApp (giáo viên, Live, Phiên dịch), trong lúc quảng cáo toàn màn hình, khi đang PRO. **Trang chủ đang có Native thì không hiện banner**; Native không tải được thì banner hiện |
| Xen kẽ (interstitial) | Điểm dừng tự nhiên khi người học bấm sang việc tiếp theo | Điểm dừng: hết bài nghe, có kết quả bài viết/nói, xong phiên ôn tập, đạt mục tiêu 6000 từ, báo cáo tuần, **mỗi 15 câu quiz**, rời WebApp sau phiên ≥ 3 phút. Không bao giờ khi đang trả lời, nghe audio, ghi âm, trong WebApp/Live/dịch. Có thông báo "Quảng cáo ngắn" trước; **lần đầu sau 5 phút, cách nhau ≥ 8 phút, tối đa 4 lần/ngày** |
| Video thưởng (Rewarded) | Bấm bắt đầu buổi Gặp giáo viên (sau khi chọn bài) và bấm Hội thoại Live (trước khi vào màn Live) | Tự nguyện, hỏi trước và nêu rõ phần thưởng: **1 buổi** của đúng tính năng đó; chỉ cấp khi AdMob xác nhận phần thưởng và quảng cáo đã đóng; vẫn tính 1 lượt miễn phí; không có khi PRO hoặc hết lượt (mở trang PRO). Xem mục 1.1b |
| Mở ứng dụng (App Open) | Khi quay lại app sau **≥ 10 phút** ở ngoài | Không ở lần mở đầu/phiên đầu sau cài (cần ≥ 2 phiên), khi vừa rời app lấy API key/mở link/chọn file (15 phút), ở màn học, trong Live/phiên dịch/ghi âm/phát audio, ngay sau trang PRO; **cách quảng cáo toàn màn hình gần nhất ≥ 10 phút, tối đa 1 lần/ngày** |
| Quảng cáo gốc (Native) | Một thẻ nhỏ ở Trang chủ, nhãn "Quảng cáo" | Tạm ẩn khi sang tab khác, mở bảng, mở màn học, đang gõ; không có quảng cáo thì tự ẩn |

**Bộ giới hạn toàn màn hình chung:** xen kẽ, App Open và video thưởng dùng chung khóa `fsBusy()` (không bao giờ hai quảng cáo cùng lúc) và mốc `lastFsAt()` = mới nhất trong thời điểm bắt đầu xen kẽ (`ads_last_inter`), bắt đầu App Open (`ads_last_appopen`) và thời điểm **kết thúc** thực sự của bất kỳ quảng cáo toàn màn hình nào (`ads_last_fs_end`, lưu bền). Xen kẽ cần cách mốc này ≥ 8 phút, App Open ≥ 10 phút. Đóng trang PRO → 120 giây không có quảng cáo toàn màn hình (`paywallQuietSec`). Banner/Native được khôi phục sau khi quảng cáo toàn màn hình đóng.

**Cấu hình build (`tools/build.py` → `www/ads.config.json`, CI ghi cố định trong `android.yml`):** `ADS_INTERSTITIAL_GAP_SEC=480`, `ADS_INTERSTITIAL_FIRST_SEC=300`, `ADS_MAX_PER_DAY=4`, `ADS_QUIZ_EVERY=15`, `ADS_APP_OPEN_AWAY_SEC=600`, `ADS_APP_OPEN_MAX_PER_DAY=1`, `ADS_APP_OPEN_GAP_SEC=600`, `ADS_BANNER_DELAY_SEC=20`. Build luôn ghi đủ các giá trị này vào `ads.config.json` (không phụ thuộc `DEFAULTS` trong `ads.js`).

Người học đọc trọn kết quả trước; quảng cáo chỉ hiện khi họ bấm chuyển tiếp. **Đồng ý quyền riêng tư (UMP):** trước mọi yêu cầu quảng cáo, app chạy biểu mẫu đồng ý của Google (bắt buộc EEA/Anh/Thụy Sĩ); menu có "🔒 Tùy chọn quyền riêng tư quảng cáo" khi quy định yêu cầu. **Mức nội dung:** mặc định `ParentalGuidance`, chỉnh bằng `ADS_MAX_RATING` (`General`, `ParentalGuidance`, `Teen`, `MatureAudience`). Người dùng PRO: `Ads.setPremium(true)` tắt mọi quảng cáo.

Test: `node tools/test_rewarded_sessions.mjs` (trong `npm test`: video thưởng, ticket, chống cấp trùng, bỏ thưởng 2 giờ), `python3 tools/e2e_rewarded_sessions.py` (luồng Gặp giáo viên / Hội thoại Live trên trình duyệt với `__ADS_MOCK__`), `python3 tools/e2e_ads.py`, `python3 tools/e2e_ads_open.py` (mở ứng dụng + quảng cáo gốc), `python3 tools/e2e_ads_pro_cycle.py` (chu kỳ FREE → PRO → FREE → PRO, cả 4 định dạng, `ads_premium` cũ, video thưởng → ticket sau khi PRO hết hạn), `python3 tools/e2e_contrast.py` khi đổi layout.

### 2.2 Thiết lập để có thu nhập

1. Tạo tài khoản AdMob (admob.google.com), điền thanh toán và thuế.
2. Apps → Add app → Android; ghi **App ID** (`ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY`).
3. Tạo ad unit: Banner, Interstitial, Rewarded (phần thưởng `session` × 1 – app không đọc tên phần thưởng, chỉ cần AdMob xác nhận đã nhận thưởng), App open, Native advanced; ghi các Ad unit ID.
4. Đặt biến CI: `ADMOB_APP_ID`, `ADMOB_BANNER_ID`, `ADMOB_INTERSTITIAL_ID`, `ADMOB_REWARDED_ID`, `ADMOB_APP_OPEN_ID`, `ADMOB_NATIVE_ID` (`ADMOB_COLLAPSIBLE_ID` không bắt buộc). Tắt từng loại: `ADS_APP_OPEN=false`, `ADS_NATIVE=false`; tắt tất cả: `ADS_ENABLED=false`. Thử trên máy của bạn: `ADMOB_TEST_DEVICES` (lấy trong Logcat "setTestDeviceIds"). Không đặt biến nào thì APK dùng mã quảng cáo thử nghiệm của Google ("Test Ad", không có tiền).
5. **Tuyệt đối không tự bấm quảng cáo thật** (Google có thể khóa tài khoản); thử APK có ID thật thì khai báo máy là thiết bị thử.
6. Đăng `docs/privacy-policy.md` lên địa chỉ công khai (Play bắt buộc với app có quảng cáo).
7. **app-ads.txt:** điền mã nhà xuất bản (`pub-…`) vào `docs/app-ads.txt` và đặt ở gốc website nhà phát triển, trùng "Website" khai báo trên Google Play (bản mẫu cho website: `docs/play/website/app-ads.txt`).
8. **Play Console:** App content → Ads = "Yes"; Data safety khai Advertising ID và dữ liệu thiết bị AdMob thu thập; Target audience nên 13+ hoặc 18+ (chọn có trẻ dưới 13 thì phải theo Families Policy: `childDirected`, nội dung `General`, doanh thu thấp hơn nhiều); liên kết app Play với app AdMob.
9. Theo dõi eCPM, số lần hiển thị, tỷ lệ khớp trong báo cáo AdMob. Doanh thu ≈ Σ (lượt hiển thị ÷ 1000 × eCPM) theo định dạng; video thưởng và xen kẽ có eCPM cao hơn banner nhiều lần, người dùng Việt Nam thấp hơn Mỹ/châu Âu. Tần suất đã chốt ở mục 2.1; không tăng tần suất. Bật mediation khi lượng người dùng đủ lớn.
