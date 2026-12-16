# ENGLISH AI TUTOR — AI CONTEXT CORE

> Tài liệu định hướng đọc mã cho AI/Claude Code, phản ánh trạng thái hiện tại của source.
> Mục tiêu: khi sửa một tính năng, đọc tài liệu này + đúng các file phụ thuộc; không nạp toàn bộ repository vào context.

## 1. Quy tắc sử dụng tài liệu này

1. Đọc file này đầu tiên trong mọi yêu cầu nâng cấp/sửa lỗi.
2. Xác định khu vực chức năng trong mục 6; chỉ đọc các file nguồn tương ứng và những dependency được gọi trực tiếp.
3. Không sửa file chỉ vì AI chưa hiểu. Trước khi sửa, phải truy vết nơi định nghĩa, nơi gọi, nơi build/copy và nơi kiểm thử.
4. Không coi tài liệu này là mô tả bất biến tuyệt đối. Chỉ cập nhật tài liệu khi kiến trúc, hợp đồng tích hợp, nguồn dữ liệu hoặc quy trình build thực sự thay đổi.
5. Source code luôn là sự thật cuối cùng. Nếu source khác tài liệu, ghi nhận sai lệch, xác minh luồng thực tế rồi mới sửa tài liệu.

## 2. Kiến trúc thực tế

Đây là Android app độc lập, kiến trúc chính:

```text
Android native shell (Capacitor)
  └─ WebView: src/index.html + app.js + CSS + plugin JS
       ├─ app.js: giao diện chính, điều hướng 5 tab, trạng thái, host WebApp/iframe
       ├─ worker.js: Web Worker chạy Pyodide + SQLite; lưu bền SQLite qua IDBFS
       │    └─ bot.zip được tools/build.py đóng từ bot/ + pyshims/
       │         ├─ pyshims/app_runtime.py: entrypoint/runtime adapter của app
       │         ├─ pyshims/appchat/: Router/Dispatcher/message compatibility layer
       │         └─ bot/commands + bot/system: tính năng và nghiệp vụ Python
       ├─ WebApp iframe: HTML/JS/CSS từ bot/webapp/ (không còn lớp override)
       │    ├─ src/inpage.js: tạo window.AppWebView; chuyển fetch('/api/...') về app
       │    └─ app.js/AppHost: nhận request iframe, gửi tới worker/app_runtime.handle_http
       └─ Capacitor plugins: AdMob, TTS, Speech Recognition, Filesystem, Notifications, Share

Build:
  tools/build.py → tạo www/ (đầu ra sinh tự động)
  npx cap sync android → đồng bộ www + plugin vào Android
  Gradle/GitHub Actions → APK/AAB
```

### Các lớp dữ liệu/lưu trữ không được nhầm lẫn

- SQLite của gia sư: nằm trong `/app/bot/data` bên Pyodide; worker mount IDBFS để lưu qua lần mở app.
- Lịch sử tin nhắn/kho bài của vỏ app: IndexedDB `english_ai_tutor_chat`, object store `msgs` trong `src/app.js`.
- Luyện thi: IndexedDB `english_coach_exam` (store `reviews`) + localStorage `exam_*`; Ngữ pháp: localStorage `grammar_*`.
- Learning Hub: bảng SQLite `learning_*` (event học chung, ảnh chụp tiến độ WebApp, kế hoạch hôm nay); hàng chờ gửi lại event của WebApp: localStorage `learning_events_pending_v1` (không chứa key/audio/transcript).
- Bài học AI của WebApp: IndexedDB `english_coach_vip_audio` (v3; store `audio` và `lessons`, keyPath `jobId`; audio bài một file `audioBlob` + `audioTimeline`, bài cũ `viBlob/enBlob`). Dữ liệu 6000 từ phía WebApp: IndexedDB `vocab6000` (store `kv`).
- Giữ qua gỡ/cài lại app: `src/persist.js` (`window.AppPersist`) ghi bản chụp vào `eat_persist/` trong thư mục dữ liệu app: `keys.json` (key Gemini ≤ 3, Groq, Cloudflare – ghi lại mỗi khi `pushKeys()` thấy đổi, xóa key trong app thì ghi danh sách rỗng), `quota.json` (bản sao `app_pro_quota_v1`), `content.eatbackup` (gói `.eatbackup` KHÔNG audio, dựng bằng `buildFullPack(false)`, tối đa 18 MB, ≥ 20 phút/lần, khi ẩn app và 2 phút sau khi mở). Manifest bật `allowBackup` nhưng `backup_rules.xml`/`data_extraction_rules.xml` chỉ cho phép đúng thư mục `eat_persist` (giới hạn Google 25 MB, chạy ~1 lần/ngày khi máy rảnh + Wi-Fi). Lần mở đầu sau cài lại (chưa `app_onboarded`) `restorePersisted()` nạp key, `AppPro.adoptQuota()` (lấy số lớn hơn trong cùng chu kỳ) và gói nội dung rồi tải lại; chỉ sau bước này mới `AppPersist.arm()`. Key và bộ đếm còn được ghi vào Google Block Store (plugin native `PersistStore` = `android/app/src/main/java/vn/englishcoach/aitutor/PersistStorePlugin.java`, đăng ký ở `MainActivity.java`, thư viện `play-services-auth-blockstore` trong `android/app/build.gradle`; mỗi mục ≤ 4 KB) để sống sót khi gỡ rồi cài lại ngay, không phải chờ Auto Backup; `loadKeys()/loadQuota()` lấy bản mới hơn giữa file và Block Store. Không có audio trong bản chụp (tạo lại được). Chưa kiểm thử trên thiết bị thật: CHƯA XÁC MINH restore trên máy thật.
- Cài đặt và API key trên máy: localStorage do `src/app.js` quản lý (ví dụ các key Gemini, Cloudflare, tên người học; `app_models_snapshot`, `app_ai_usage_js`).
- Dữ liệu 6000 từ: các JSON trong `bot/webapp/vocab6000/data/`; không phải source logic Python. Trong app chúng nằm ở `www/webapp/vocab6000/data/` (không trong bot.zip) và Python đọc qua HTTP.
- Không phải app chạy backend VPS. Python chạy trên thiết bị qua Pyodide; các dịch vụ AI bên ngoài được gọi qua Internet bằng API key người dùng.

## 3. File duy nhất cần đọc trong mọi yêu cầu

**`context/AI_CONTEXT_CORE.md` — file này.**

Không có source-code file nào vừa phải được đọc cho mọi thay đổi, vừa có thể cam kết không bao giờ cần sửa. Các file nền tảng như `src/app.js`, `pyshims/app_runtime.py`, `tools/build.py` đều là code đang chạy và có thể cần nâng cấp khi thay đổi kiến trúc hoặc tích hợp.

## 4. Những hợp đồng kiến trúc quan trọng

### 4.1 Nguồn gốc và build artifact

- `bot/` là nguồn Python và WebApp gốc được build đưa vào ứng dụng.
- `src/` là nguồn vỏ app, cầu nối, CSS, worker, guide, quảng cáo và token màu (`src/tokens.css`). Không còn thư mục `src/webapp_overrides/`.
- `pyshims/` là lớp tương thích/runtime để mã Python bot chạy trong Pyodide.
- `vendor/pyodide/` là runtime và wheel đã đóng gói; không sửa thủ công nếu không thay phiên bản/runtime/thư viện.
- `www/`, `bot.zip`, APK/AAB, `node_modules/`, thư mục Gradle build và cache là đầu ra/phụ thuộc sinh tự động; không sửa trực tiếp. Sửa nguồn rồi build lại.

### 4.2 Luồng khởi động Python

- `src/app.js` tạo Worker `worker.js` và gửi `boot`.
- `src/worker.js` tải `bot.zip` song song với `loadPyodide`, nạp package `sqlite3` + `requests` song song với mount IDBFS/`syncfs(true)`, đăng ký module JS `appbridge`, import `app_runtime` và gọi `boot()` (meta: `tz_offset`, `build`, `www`). Pillow nạp lười (`app_runtime.ensure_pillow()`), `ssl`/`libopenssl` không nạp. Vòng nền `start_background()` chạy sau ready + 8 s.
- `pyshims/app_runtime.py` thiết lập môi trường, khởi tạo database, learner/billing/teacher memory/vocab6000, dựng dispatcher và đăng ký API routes.
- Không tự ý đổi tên message types hoặc payload giữa `app.js` ↔ `worker.js` ↔ `app_runtime.py`; phải kiểm tra cả ba đầu.

### 4.3 Luồng API của WebApp

- WebApp được nhúng bằng iframe trong `src/app.js`.
- `src/inpage.js` cung cấp `window.AppWebView` và chuyển `fetch('/api/...')` từ iframe thành request nội bộ qua host app.
- `src/app.js` nhận request từ iframe, chuyển thành `Server.http(...)`.
- Worker gọi `app_runtime.handle_http(...)`; route được dựng từ `live_webapp.add_routes(app)` (trong đó có tích hợp route 6000 từ).
- Cầu nối có thêm `AppHost.keyCount()` → `AppWebView.keys.count()/has()` (chỉ số lượng key, không bao giờ trả key) – dùng cho banner "Chưa có API key" (`keyBanner()` trong `src/inpage.js`, chọn nội dung theo đường dẫn trang).
- `AppHost.apiFetch` gọi `AppPro.beforeApi(req, ctx)` trước khi chuyển request: `POST /api/vip/teacher/live/setup` khi hết lượt miễn phí và chưa PRO → trả **402** JSON `{ok:false, pro_required:true, feature, message}` ngay ở vỏ app (không tới Python) và mở trang PRO; sau response 200 có `session_id` → `AppPro.afterApi` trừ một lượt. `POST /api/vip/teacher/live/end` chỉ được đọc (hoàn lượt khi `learner_turns` = 0 và `duration_sec` < 60), vẫn đi tiếp tới Python. Người dùng FREE trên Android có quảng cáo Rewarded: còn lượt nhưng không có ticket video thưởng của đúng kênh → **403** `{ok:false, reward_required:true, feature}`; có ticket → đặt chỗ, `afterApi` (chạy trong `finally`, một lần) dùng ticket khi có `session_id`, trả ticket khi lỗi. Xem 4.16 và 4.16b.
- `/api/learning/*` (`learning_hub_web.py`) dùng cho mọi người học – KHÔNG qua `billing.is_vip`. Vỏ app gọi trực tiếp bằng `Server.http` (không thêm RPC worker); WebApp gọi bằng `fetch` qua inpage.
- Khi thêm/sửa API, kiểm tra đủ: JS/HTML gọi API → inpage bridge → AppHost/Server → worker → app_runtime → handler Python → định dạng response.

### 4.3b Nút Back của Android trong WebApp

- Vỏ app (`src/app.js`): hàm `hardwareBack()` gắn vào `App.addListener('backButton')` (lộ ra `window.__appHardwareBack` cho test). Khi WebApp đang mở → `WebApp.back()`: (1) hỏi trang `waFrame.contentWindow.AppBack.handle()` – trang tự lùi một bước thì dừng; (2) còn trang trước trong khung (`WebApp.hist`) thì `location.replace` về trang đó; (3) hết mới `WebApp.close()`.
- `WebApp.hist` ghi mỗi lần khung tải xong một trang (`onLoad`, sự kiện `load` của `#waFrame`): trang mới → thêm; trùng trang ngay trước → coi như quay lại (bỏ mục cuối); tải lại → giữ. So khớp bằng `pathname + search` bỏ tham số `v`; `hashchange` cập nhật `href` để quay lại đúng màn. Tiêu đề `#waTitle` đổi theo trang (`frameTitle()` dò `ROUTES`, kể cả file `.html` đã build). Mở WebApp từ app (đang đóng) → xóa `hist`.
- Trang (`src/inpage.js`): `window.AppBack = { handle, click, shown }`; trang đăng ký `AppWebView.onBack(fn)` (fn trả `true` nếu đã lùi; đăng ký sau được hỏi trước). `AppWebView.BackButton` kiểu Telegram (`show()` + `onClick(fn)`) cũng được gọi khi đang hiện. Trang không đăng ký → vỏ app lùi trang / đóng như (2)(3).
- Nút ‹ `#waClose` trên thanh khung WebApp **đóng** khung = về lại màn của app (như ‹ của các màn con); chỉ nút Back Android đi qua `WebApp.back()`. Thanh: ‹ · tiêu đề (bỏ emoji đầu) · 🚩 `#waReport` (luôn hiện trên trang AI – yêu cầu CH Play) · ⋮ `#waMore` (bảng Tùy chọn: tải lại, báo cáo, đóng). Không còn `#waReload`.
- **Đợt 24:** Luyện nói / nghe / viết / Kiểm tra là trang WebApp (không còn menu chat); `PX.onBack` (`bot/webapp/practice_core.js`) đăng ký MỘT handler `AppWebView.onBack`: bảng trượt → bận (đang gọi AI) → màn đầu trả `false` (vỏ đóng WebApp về đúng tab, vd. Học tập) → còn lại lùi một bước (`leave()` của từng trang; hỏi xác nhận khi đang ghi âm / làm dở). Test: `tools/e2e_practice.py`.
- Mỗi trang lùi đúng một bước như nút ‹ / ✕ của chính nó: bảng trượt → màn con → màn cha; đang gọi Live (phòng giáo viên, Hội thoại Live) thì hỏi trước khi kết thúc. Chi tiết từng trang: `context/APP_CODE_MAP.md`. Test: `tools/e2e_back_button.py`.

### 4.3c Bảng trượt thay trang web ở Cá nhân

- Quản lý API key (`KeySheet`), Chính sách quyền riêng tư (`PrivacySheet`), Lộ trình 6000 từ (`V6Sheet`), Giờ nhận từ mới (`RemindSheet`) vẽ bằng `sheet()` của vỏ app, không mở iframe. Nơi lưu dữ liệu KHÔNG đổi: key ở `localStorage['english_coach_gemini_keys']`; 6000 từ qua `/api/v6/settings`, `/api/v6/s/settings` (gọi `LearnHub.api` = `Server.http`) hoặc IndexedDB `vocab6000` khi `v6_consent === false`; tốc độ đọc `localStorage['v6_prefs']`; giờ nhận từ ở bảng `v6_push`. **Nhắc nhở mặc định bật (từ 15/12/2026):** `vocab6000.ensure_push_default(LOCAL_USER_ID)` chạy ở `boot` và sau khi nhập sao lưu, chỉ tạo dòng `v6_push` (bật, 20:00) khi chưa có dòng nào nên không ghi đè lựa chọn người dùng đã lưu; `get_push` khi chưa có dòng vẫn trả tắt (đường Telegram không đổi). Nhắc ôn tập buổi tối (`user_settings.notifications_enabled`), tự phát audio và hiện bản dịch vốn mặc định 1. `Notify.refresh()` xin quyền thông báo Android khi chưa cấp và nạp `RemindSheet.cache` từ `notification_plan` để dòng cài đặt hiện đúng trạng thái.
- `sheet(html, onMount, {cls, kind, onClose})`: chỉ một bảng; mở bảng mới gọi `onClose` của bảng cũ. Kiểm tra bảng đang mở bằng `#sheetCard[data-kind]` (`keys|privacy|v6set|remind|wa-more`).
- Không thêm route/API Python mới. Trang `api-key.html`, `privacy.html`, `vocab6000 #/settings` vẫn giữ (dự phòng, trang công khai, cài đặt nâng cao).

### 4.3d Chế độ Sáng / Tối / Tự động và giao diện đồng nhất

- Một nguồn: `localStorage['app_theme']` ("auto"|"light"|"dark", chuỗi JSON). Vỏ app: `src/theme.js` (`window.AppTheme`, nạp trong `<head>`); trang WebApp: `src/inpage.js` (`applyTheme`, `AppWebView.theme`). Cả hai luôn đặt `<html data-theme>` đã quy đổi light|dark – mọi CSS phải lấy màu từ biến `tokens.css` (hoặc `color-mix` với chúng), KHÔNG dùng `@media (prefers-color-scheme)` hay mã màu tối/sáng cố định cho nền/chữ.
- Đổi chế độ: `AppTheme.set(m)` (Cá nhân → Giao diện, hoặc trang gọi `AppWebView.theme.set` → `AppHost.setTheme`) → vỏ app đổi ngay, gọi `__appApplyTheme` của khung đang mở; trang khác nhận qua sự kiện `storage`.
- Không còn trang nào ép nền tối: vip/voice/translator dùng `bot/webapp/app-theme-live.css`; `teacher_room.css` dùng biến. Khối gradient nổi bật (thẻ cô Lily, Buổi học 1–1, nút gọi) giữ chữ trắng ở cả hai chế độ, giống thẻ gradient của app.
- `bot/webapp/app-ui.css` chèn vào mọi trang: phông `var(--font)`, ẩn tiêu đề trùng thanh trên, hộp thoại trong trang là bảng trượt kiểu `.sheet-card` của app. Hỏi người học trong trang dùng `AppWebView.showConfirm/showPopup` (bảng trượt của app), không dùng `confirm()/prompt()` của trình duyệt.
- Kiểm tra: `tools/e2e_contrast.py` (mọi trang × sáng/tối, ngưỡng 3:1), `tools/e2e_sheets.py` (chọn chế độ, trang đổi ngay).
- Đa ngôn ngữ (GĐ8): `Lang.sync()` (`src/app.js`) gọi `Server.call('set_locale', null, state)`; tham số thứ 3 là dữ liệu, không đưa vào `bytes`. `e2e_contrast.py` chạy thêm de/ru/ar/th/hi/ja/ko/zh (không tràn ngang, `dir` đúng), `e2e_offline.py` chặn mọi yêu cầu ngoài 127.0.0.1, `e2e_backup.py` kiểm ngôn ngữ trong `englishbot.db`/`localStorage.json` và khóa API không có trong tệp. Tên tình huống trong `bot/system/situations.py` là dữ liệu tiếng Việt chưa dịch. Nhóm e2e chỉ chạy khi `RUN_E2E=1`.

### 4.3e Chọn giáo viên (Cô Lily / Thầy Leo) và giọng đọc

- Lưu: `localStorage['english_coach_teacher']` = `{t:'lily'|'leo', v:{lily:'<giọng>', leo:'<giọng>'}}`. API trong trang: `AppWebView.teacher` (`TEACHERS`, `VOICES`, `get()` → `{id,title,img,voice}`, `voiceOf(id)`, `save(id,voice)`) ở `src/inpage.js`; `save()` gọi `AppHost.teacherChanged()` (vỏ app: `Teacher.apply()` trong `src/app.js`) và phát sự kiện `app-teacher`.
- Giọng Gemini Live: 30 giọng dựng sẵn. Nữ (Lily, 14): Aoede (mặc định, `LIVE_VOICE`), Achernar, Autonoe, Callirrhoe, Despina, Erinome, Gacrux, Kore, Laomedeia, Leda, Pulcherrima, Sulafat, Vindemiatrix, Zephyr. Nam (Leo, 16): Charon (mặc định, `LIVE_TEACHER_VOICE_MALE`), Achird, Algenib, Algieba, Alnilam, Enceladus, Fenrir, Iapetus, Orus, Puck, Rasalgethi, Sadachbia, Sadaltager, Schedar, Umbriel, Zubenelgenubi.
- Server là nơi quyết định: `bot/system/live_teacher.py` `persona(client_context)` kiểm tra giọng thuộc đúng danh sách của giáo viên (không phân biệt hoa thường), sai thì dùng giọng mặc định của giáo viên đó; `build_system_instruction` dùng tên/giới tính/xưng "cô"/"thầy"; `build_live_setup` đặt `speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName` và trả thêm `teacher`, `voice`.
- Truyền lựa chọn: Live gửi `client_context.teacher/voice` (`live_teacher.js start()`); bài học bằng chữ gửi header `X-App-Teacher: <id>:<giọng>` (`inpage.js localFetch`), `live_webapp._with_teacher()` chỉ điền khi `client_context` chưa có. Đọc to (`vip.html tts()`) dùng giọng của giáo viên đang chọn.
- Giao diện (`teacher_room.js`): ở Chọn chủ đề / Ngữ pháp, hai dòng mô tả trình độ đã bỏ, thay bằng hàng `.tr-teach[data-teacher-open]` → bảng `#trVoiceSheet` (2 thẻ giáo viên + danh sách giọng; hàm `ensureVoiceSheet/renderVoiceSheet/openVoiceSheet/closeVoiceSheet` phải giữ – test tĩnh kiểm tra). Đổi giáo viên → tải lại trang; chỉ đổi giọng → không tải lại. **Hội thoại Live (`voice.html`)**: dòng mô tả trình độ `#lvlHint` đã bỏ, thay bằng hàng `.tch` (ảnh + "Cô Lily · giọng …" + nút Đổi ›) mở bảng `.ts-*` (2 thẻ giáo viên + danh sách giọng) – cùng `AppWebView.teacher.save(id, voice)` nên lưu chung với Gặp giáo viên; đổi giáo viên trong trang **không tải lại** (hàng/ảnh/tên tự vẽ lại; trang có `[data-no-swap]` để không bị đổi chữ Lily↔Leo). CSS theo token `--c-*` ở `bot/webapp/app-theme-live.css` (`.tch*`, `.ts-*`).
- **Đã bỏ nghe thử giọng**: nút ▶ trong bảng chọn giọng không chạy ổn nên xóa hẳn – `teacher_room.js` (`previewVoice`, `liveGreeting`, `greetParts`, `LEARNER_GREET`, `previewCache`, `#trVoiceTip`), `live_teacher.js` (`LiveTeacherClient.speakPreview`, `previewOnce`, `previewSpokeText`, `pcm16ToWavBlob`), CSS `.tr-v-play`. Giọng chỉ được nghe khi bắt đầu buổi học thật (Gemini Live). Test tĩnh `tools/test_teacher_persona.py` kiểm tra các tên trên **không còn**; `tools/e2e_teacher_voice.py` kiểm tra không có ▶ và 0 yêu cầu TTS.
- Giới hạn thời gian cuộc gọi (từ 14/12/2026 mọi chữ tiếng Việt về Gặp giáo viên / Hội thoại Live / Phiên dịch Live dùng "cuộc gọi", không dùng "buổi": "4 phút/cuộc gọi", "Nhận 1 cuộc gọi với giáo viên", "Tổng kết cuộc gọi", "Cuộc gọi 1–1 theo lộ trình", tab "Gọi 1–1"; "buổi" chỉ còn cho buổi sáng/tối, ví dụ ngữ pháp và tính năng lịch học "Buổi học trọn gói/hôm nay"; cột PRO của bảng so sánh: `premium.wall.khong_gioi_han_thoi_gian_goi` "Không giới hạn thời gian cuộc gọi"): bản miễn phí – buổi với giáo viên (`teacher_live`: trò chuyện theo chủ đề, học ngữ pháp, 1–1) **và buổi Hội thoại Live (`voice_live`)** và Phiên dịch Live (`interp`) đều tối đa **4 phút** (`CFG.freeTeacherMin` / `PRO_FREE_TEACHER_MIN`, `CFG.freeSessionMin` / `PRO_FREE_SESSION_MIN`, `CFG.freeInterpMin` / `PRO_FREE_INTERP_MIN`, cùng mặc định 4); `0` = không giới hạn. Hàm `freeMin(feature)` trong `src/premium.js`; `SessionTimer` nhắc còn 1 phút, hết giờ gửi `app-pro-timeup` → `live_teacher.js` kết thúc buổi có tổng kết (`translator.html` cũng nghe sự kiện này), 20 giây sau chưa xong thì đóng trang. **Gói PRO: không hẹn giờ** (`SessionTimer.start` bỏ qua khi `isPro()`); `live_teacher.js` tự nối lại khi Live ngắt kết nối định kỳ và **giữ màn hình sáng** (Screen Wake Lock, `syncWakeLock()`). Test: `tools/e2e_pro_exploits.py` (mục 8b), `tools/e2e_live_pro.py`, `tools/test_live_wakelock.mjs`.
- Tên hai nút ở "① Chọn cách học": `vip.html` đặt sẵn "Trò chuyện với cô Lily theo chủ đề" / "Học ngữ pháp với cô Lily" (`#trOpenTopics > b`, `#trOpenGrammar > b`); `teacher_room.js renderTeacherLabels()` (gọi trong `renderHome()`) ghi lại từ `PERSONA.lower` nên chọn Thầy Leo → "thầy Leo" kể cả khi bộ đổi chữ của `inpage.js` chưa chạy. `aria-label` của `#trGrammar`, banner thiếu key (`inpage.js keyBanner`) và Hướng dẫn dùng cùng cách gọi.
- Đổi chữ "Lily" → "Leo" khi chọn Leo: `inpage.js` và `app.js` duyệt chữ + thuộc tính (placeholder/title/aria-label/alt) và theo dõi bằng MutationObserver; phần tử có `[data-no-swap]` được bỏ qua (`#trVoiceSheet`, `#vGuide`). Ảnh: `lily_*` → `leo_*` (`img`, `source srcset`).
- Ảnh Leo: `bot/webapp/leo_avatar.webp` (ảnh tĩnh), `leo_idle.webp` (chỉ chớp mắt, miệng khóa – khi nghe), `leo_talk.webp` (miệng mấp máy – khi nói). Sinh bằng `python3 tools/make_icons.py leo`: ảnh tĩnh từ `tools/brand/leo-bust.png` (Thầy Leo chính diện 1024×1024 nền trong suốt – tương đương `lily-bust.png`; thiếu thì dùng khung đầu của ảnh động); hai ảnh động từ `tools/brand/leo-talk.webp` (file nguồn KHÔNG nằm trong repo – cần chép vào trước khi sinh lại, thiếu thì giữ nguyên file đã sinh).
- Màn Buổi học 1–1 thiết kế lại: ảnh giáo viên luôn ở khung tròn cỡ cố định (luật chung `[data-ava] img` trong `teacher_room.css`; lỗi cũ: ảnh 440 px giãn đè lên bài học vì `.tr-say-ava`/`.tr-mini-ava` nằm ngoài `.tr-ava`). Bố cục: thanh đầu dính (‹ · chủ đề · Bước N) → dải 3 ô số liệu → thẻ Nhận xét (vòng điểm, sai → đúng) → bong bóng lời giáo viên → thẻ Bài học (trọng tâm + ví dụ chạm để nghe) → thẻ Nhiệm vụ (đáp án A/B/C hoặc ô viết, nút Gửi to, 🎙️, Bỏ qua) → ghi chú lưu hồ sơ. Hợp đồng DOM/ID với `vip.html` giữ nguyên; chi tiết ở APP_CODE_MAP mục "Thiết kế lại màn Buổi học 1–1".
- Test: `tools/test_teacher_persona.py` (trong `npm test`; kiểm tĩnh nhãn nút + lời chào 2 thứ tiếng + ảnh gốc Leo), `tools/e2e_teacher_voice.py` (kiểm nhãn nút Lily/Leo, 2 yêu cầu TTS en-US + vi-VN đúng giọng/tên/cách xưng, dùng cache khi nghe lại); `e2e_teacher_lesson.py`/`e2e_teacher_grammar.py` kiểm hàng `.tr-teach`.

### 4.4 Route WebApp và build

- `bot/system/live_webapp.py` đăng ký các route `/webapp/...` và `/api/...`; file này còn gọi đăng ký route 6000 từ.
- `tools/build.py` có `ROUTE_MAP` để đổi URL `/webapp/...` sang file tĩnh trong `www/webapp` khi build; đây không phải route API của Python.
- Thêm WebApp mới thường cần rà `bot/system/live_webapp.py`, `tools/build.py:ROUTE_MAP`, link/điểm mở trong `src/app.js` hoặc nơi gọi, và test tương ứng.
- `tools/build.py` copy `bot/webapp/` sang `www/webapp/`, chèn `inpage.js`, áp CSS theme (`bot/webapp/app-theme-{dark,light}.css`, `src/tokens.css`) và các patch JS. Không còn bước chép đè: file trong `bot/webapp/` chính là file được đóng vào APK.
- Với 6000 từ, nguồn duy nhất là `bot/webapp/vocab6000/` (trước đây `src/webapp_overrides/vocab6000/` ghi đè `index.html`, `modules/app.js` và thêm `home.js`, `learn.js`, `assets/css/skin.css`; các file đó đã được chuyển hẳn vào `bot/webapp/vocab6000/` và thư mục override đã xóa). Trang `/webapp/tu6000` là file tĩnh `www/webapp/vocab6000/index.html`; `bot/system/vocab6000_web.py` chỉ còn API `/api/v6/*`.

### 4.5 Giao diện chính

- `src/index.html` chứa DOM/shell và các ID mà `src/app.js`, CSS và E2E tests phụ thuộc.
- `src/app.js` điều khiển điều hướng 5 khu vực (Trang chủ, Học tập, Gia sư AI, Tiến độ, Cá nhân), màn con, kho bài, WebApp iframe, cài đặt và bridge.
- `src/tokens.css` là Design System tokens; `src/app.css` định nghĩa component/layout vỏ app. Quy ước: **không đổi giá trị token cũ** (6000 từ và WebApp dùng chung) – muốn đổi giao diện app chính thì thêm biến mới (`--g-hero`, `--g-night`, `--sh-soft`…) và dùng trong `app.css`.
- Bố cục app chính: mỗi màn một khối nổi bật (gradient) cho việc chính, nhóm chức năng đánh số/lưới ô; Vuốt NGANG giữa 5 tab gốc (`setupSwipeNav()`; trang ngang bên trong như Học tập/Cá nhân được ưu tiên, tới đầu/cuối mới sang tab kề); Học tập vuốt ngang giữa 2 trang (`#learnPager`, tab `[data-slide]`); Cá nhân vuốt ngang giữa 6 trang Hồ sơ · Học tập · Giao diện · Dịch vụ AI · Dữ liệu · Trợ giúp (`#setPager`, tab `#setTabs [data-slide]`, mỗi trang cuộn dọc riêng), cùng `wirePager()`. Trang chủ chỉ có khối chào + trình độ (không còn chuỗi ngày/từ đã học/nút Bắt đầu học), thẻ ngữ cảnh khi có, Luyện nhanh, giáo viên, 2 bài gần đây – không còn kế hoạch/việc hôm nay hay lối vào 6000 từ (6000 từ ở Học tập). Chi tiết DOM: `context/APP_CODE_MAP.md` Mục 3.1.
- Học tập: vuốt ngang 2 trang **Luyện kỹ năng `#lSkills` · Bài học AI `#lAi`** (2 tab `[data-slide]`); Bài học AI chỉ còn ô Bài học của tôi + Tạo bài mới; đã bỏ mục Kho bài `#lLib`, Thư viện bài và lối vào Xưởng tạo bài. Đã bỏ "Lộ trình mỗi ngày" `#lPath` (Bài theo trình độ, `#lPlan`/`#lReview`, thẻ **Từ vựng mỗi ngày** `#lVocab`, `.v6card`, `#lv6*`). Bảng Từ vựng (`Hubs.vocabSheet()`) mở từ ô Từ vựng `[data-vhub]` ở Trang chủ; Kế hoạch hôm nay/Ôn tập tổng hợp mở từ Tiến độ (`#pgHub [data-lp]`) và Trang chủ (`#ctaReview`). Luyện kỹ năng còn 5 ô (không còn `menu:vocab`).
- Chưa có key: phần tử `[data-keyban]` ở Trang chủ/Học tập/Gia sư AI/màn bài học do `renderKeyBanners()` (`src/app.js`) vẽ và tự ẩn khi có key. Đừng đổi các ID `#keyWarn #learnKeyWarn #tutorKeyWarn #lessonKeyWarn` khi chưa rà `app.js`.
- `src/pretty.js` hiển thị nội dung tin nhắn/học liệu từ bot; `src/guide.js` là nguồn nội dung hướng dẫn; `src/ads.js` là logic AdMob phía frontend.
- Trước khi đổi DOM ID, `data-view`, `data-tile`, `data-cmd`, `data-webapp`, `data-guide`, `data-slide` (thanh tab trang ngang), kiểm tra code và tests dùng chúng.

### 4.6 Dữ liệu cũ và tính tương thích

- SQLite, backup và các dữ liệu học đã tạo là dữ liệu người dùng; không thay schema/column/enum tùy tiện.
- README ghi rõ một số tên cũ như `users.telegram_id`, `vip_lessons.telegram_sent_at`, `telegram_voice`, `telegram_review` vẫn cần giữ để dữ liệu/backup cũ đọc được.
- Trước khi đổi schema: đọc `bot/system/learner.py`, `bot/system/backup.py`, các nơi query/insert/update liên quan và thiết kế migration có thể chạy trên database đã tồn tại.
- IDBFS, IndexedDB, localStorage là ba vùng lưu độc lập; xác định đúng vùng trước khi sửa backup/restore/xóa dữ liệu.

### 4.6b Trình độ khi nói chuyện với giáo viên Live (A1 → C2)

- Hợp đồng: `POST /api/vip/teacher/live/setup` nhận thêm `client_context.live_level` ∈ `A1|A2|B1|B2|C1|C2` (tùy chọn). Không có chế độ "Tự động": WebApp luôn gửi một mức (lựa chọn riêng hoặc trình độ hồ sơ); giá trị khác/rỗng → `build_live_setup()` dùng trình độ hồ sơ (`profile_live_level`, mặc định A1).
- Thang ngôn ngữ: **ngôn ngữ giải thích** (support, xem 4.20) chiếm ≈ A1 85 % → A2 65 → B1 40 → B2 20 → C1 5 → C2 0 % lời giáo viên. Số liệu nằm ở `language.SUPPORT_SHARE` (máy chủ; `live_teacher.LIVE_VI_SHARE` là tên cũ trỏ cùng dict) và `LiveLevel.LEVELS[].vi` (WebApp, giữ tên khóa cũ) – sửa một nơi phải sửa nơi kia. Ngôn ngữ giải thích là English → cả buổi bằng tiếng Anh dễ hiểu, không có tỉ lệ.
- Nguồn giá trị: `window.LiveLevel` trong `bot/webapp/live_teacher.js` – localStorage `english_coach_live_level` (lựa chọn riêng) và `english_coach_user_level` (bản sao `students.level` đọc từ `/api/vip/access` / `profile_settings`); không ghi vào SQLite, không đổi `students.level`, không ảnh hưởng backup/restore.
- `live_teacher.level_rule()` tạo khối "LEVEL AND LANGUAGE" (tỉ lệ, phân công ngôn ngữ giải thích/tiếng Anh, độ dài câu, lượt nói mẫu lấy từ `level_examples` của hồ sơ L1; A1: ngôn ngữ giải thích là ngôn ngữ dạy chính; support = en → khối "whole session is in English") đặt ở **cuối** system instruction, ưu tiên hơn mục 4 Master prompt, khối chủ đề/ngữ pháp và tùy chọn hỗ trợ ngôn ngữ đã lưu. `opening_text(level)` thêm lời nhắc tỉ lệ vào câu "[APP] SESSION START". Chỉ áp dụng kênh Live.
- Master prompt (`bot/system/prompts/live_teacher_master.txt`) mục 4 "Language selection" dùng cùng thang A1 → C2 cho kênh không có khối LEVEL AND LANGUAGE (kênh chữ; kênh Live luôn có khối này).
- `APP_LEVELS` (A1–C1, tool `set_learning_level`, đánh giá) không đổi; C2 chỉ có trong `LIVE_LEVELS` và `GRAMMAR_LEVELS`.

### 4.6c Học ngữ pháp với giáo viên A1–C2

- Dữ liệu: `bot/webapp/teacher_grammar.js` (`window.TEACHER_GRAMMAR`, 64 chủ điểm, id `g-<lv>-…` cố định – đừng đổi vì nằm trong localStorage `tr_gram_recent_v1`).
- Hợp đồng: `client_context.conversation_topic.kind` nhận thêm `'grammar'` với `structure` (chuỗi một dòng, ngăn " | ") và `mistakes[]` ("sai → đúng"); `level` có thể là `C2`. `kind` lạ → `'talk'` như cũ. Kind `talk`/`roleplay` cho ra instruction y hệt trước (đã so sánh với bản trước khi sửa).
- `live_teacher.topic_rule()` → khối "GRAMMAR LESSON" 7 bước; dữ liệu app luôn qua `_q()` (ngoặc kép, cắt ngắn) – không bao giờ ghép thẳng thành chỉ dẫn. `APP_LEVELS` (A1–C1, dùng cho tool `level` và đánh giá) **không đổi**; C2 chỉ có trong `GRAMMAR_LEVELS`.

### 4.6d Giao diện phòng giáo viên / Buổi học 1–1

- Mục ① Chọn cách học = hàng ["Trò chuyện với giáo viên theo chủ đề" `#trOpenTopics` · "Học ngữ pháp với giáo viên" `#trOpenGrammar`] rồi Buổi học 1–1 `#teacherStart` bên dưới (ID không đổi).
- Chỉ đổi trình bày phía WebApp (`vip.html` markup + `teacher_room.js/css`); logic học `teacherRun()`/`teacherStart()`/`teacherUpgrade()` trong `vip.html`, API `/api/vip/teacher/*`, `teacherState` (localStorage `english_vip_teacher_v3`) và SQLite **không đổi**.
- Ranh giới: `vip.html` tạo dữ liệu bước học rồi gọi `TeacherRoom.onLessonData(d, kind, input)` / `TeacherRoom.onLessonError(kind, e)`; `teacher_room.js` chịu trách nhiệm bố cục (nhận xét → bài học → nhiệm vụ). Ô trả lời `#trTaskBox` do `teacher_room.js` mở, nên `teacher_room.js` (và `teacher_topics.js` nó cần) phải nạp được. Chi tiết DOM: `context/APP_CODE_MAP.md` Mục 5.2.

### 4.7 Model Gemini / TTS

- **Model được chọn tự động** bởi `bot/system/model_registry.py` (xem 4.10). `bot/models.json` là hạt giống/dự phòng offline (seeds, family_rank, routed, deprecated, `legacy_until`, `features` → hồ sơ newest/lite, `thinking`, voices); `bot/env.example` chỉ còn là gợi ý.
- App vẫn giữ `_tune_gemini_models`, `GEMINI_ROUTED_TEXT`, `GEMINI_TTS_PREFERRED`, `GEMINI_TTS_LEGACY_UNTIL` trong `pyshims/app_runtime.py` làm lớp bảo vệ thứ hai; `tools/build.py` sinh `appTtsOrder` (danh sách dự phòng có cổng ngày) cho `vip.html` từ `models.json`.
- WebApp lấy model qua `window.AppWebView.models.pick(category, profile)`; danh sách cứng trong `vip.html`, `vip_lesson_core.js`, `live_translator.js`, `live_interpreter.js` chỉ là dự phòng khi chạy ngoài app.
- Khi thay model: kiểm tra `bot/models.json`, `bot/system/model_registry.py`, `ai.py`, `tts.py`, `live_model_registry.py`, `live_audio.py`, `pyshims/app_runtime.py`, `tools/build.py` và `tools/test_model_registry.py`, `tools/test_models.py`.

### 4.7b Không hiện thông tin kỹ thuật cho người dùng

- Văn bản người dùng thấy không được chứa tên model, mã HTTP, số lần thử (`#n`), "lần trước: …", nội dung lỗi thô của Google/máy chủ, hay thuật ngữ nội bộ (TTS, JSON, Transcribe, Files API, WebView/CORS, job, WebSocket). Chi tiết kỹ thuật chỉ ghi `console`/log.
- Bước "AI đang tạo bài học" (`vip_lesson_core.js` `genShow`) chỉ hiện ghi chú ngắn (nếu có) cộng `vc.seconds`; `createLesson` không còn `onAttempt`/`genInfo`.
- Chặn ở nơi hiển thị lỗi, không sửa từng `catch`: `explain()` (lỗi đã phân loại → `vc.kind.*`; `LessonError` chưa phân loại → câu app soạn; còn lại → `vc.unknown`), `apiErrorVi()`, `friendlyGeminiError` (`src/app.js`), `EX.friendly` (`exam_core.js`, `TECH_RX`), `quotaMessage` (`live_translator.js`), `friendlyError` (`live_interpreter.js`), `friendlyError` trong `vip.html`.
- Khóa i18n mới cho lỗi kỹ thuật không được dịch riêng: dùng lại câu chung cùng ngôn ngữ (`vc.kind.budget`/`overloaded`/`network`, `wp.error`, `wp.ai_fail`).
- Phía Python cũng theo quy tắc này: câu trả về WebApp và Luyện nghe nằm trong `bot/i18n/*/bot.json` (`bot.lesson_web.*`, `bot.live_web.*`, `bot.audio.*`, `bot.listening.*`, `check_import_file`/`import_db`) không chứa tên model, mã HTTP, `{e}`/`{msg}`, tên bảng hay thuật ngữ nội bộ; route lỗi bất ngờ của `app_runtime.handle_http` trả `bot.lesson_web.unexpected`, chi tiết ghi `print`/`_log`. Khi thêm câu báo lỗi mới, dùng lại câu chung cùng ngôn ngữ thay vì dịch lại câu kỹ thuật.
- Ngoại lệ có chủ đích: bảng/nhật ký chẩn đoán do người dùng tự bấm mở (`translator.html`), kết quả "Kiểm tra key", "Thử tạo ảnh" (`bot.app_runtime.cf_error.*`), thông báo cấu hình `WEBAPP_BASE_URL` của bot Telegram. Test: `node tools/test_lesson_progress.js`, `python3 tools/test_user_text.py`.

### 4.8 Hợp đồng RPC worker và phục hồi

- `Server.rpc(type, payload, transfer, timeoutMs)` (`src/app.js`): mặc định `call` 60 s, `http` 180 s, `update` 300 s, API AI 300 s, `import_db` 180 s, `export_db`/`models_refresh` 120 s, `test_image` 180 s. Hết giờ → reject "Gia sư chưa trả lời sau N giây…", phản hồi muộn bị bỏ qua.
- `worker.js` `mainThreadRequest` hết giờ `meta.timeout_ms + 15 s` (mặc định 180 s) → `{error:'timeout'}`.
- Worker chết sau ready (`onerror`/`fatal`) → reject mọi lời chờ, tự tạo Worker mới tối đa 2 lần/10 phút; lần 3 hiện sheet "Gia sư gặp lỗi — Khởi động lại". `onReady` có cờ `readyOnce` để không gắn lại listener/không chạy lại `/start`.
- Lưu bền: interval 15 s chỉ `syncfs` khi chữ ký mtime/size trong `/app/bot/data` đổi; flush khi `pause`/`pagehide`/ẩn app; `import_db` luôn `syncfs`.

### 4.9 Sao lưu và khôi phục

- `.eatbackup` = ZIP chuẩn (`src/backup_pack.js`, không dependency): `manifest.json` (`format: eatbackup`, `format_version: 1`, build, số bản ghi, `include_audio`), `englishbot.db`, `idb/<tên DB>.json` + `blobs/…` cho Blob/TypedArray, `localStorage.json` **trừ** key/token/secret (lọc cả khi xuất lẫn khi nhập). Định dạng mới hơn → yêu cầu cập nhật app.
- Nhập: `.db` → đường cũ; ZIP → `import_db` trước (lỗi thì dừng, chưa đụng IndexedDB) → IndexedDB `put` gộp (không xóa bản ghi không có trong file; DB trên máy mới hơn → bỏ qua phần đó) → localStorage gộp → khởi động lại.
- `app_runtime.import_db`: `PRAGMA integrity_check`, bắt buộc bảng `students`/`vocab`, `backup.backup_now('preimport')`, ghi đè, reset cờ schema của mọi `system.*`, chạy lại các `init_db`; lỗi → khôi phục bản `preimport`.
- Cá nhân → "Dung lượng & dữ liệu": chỉ đọc kích thước (`storage_info`, `navigator.storage.estimate`, `EatBackup.idbUsage`); "Dọn audio bài cũ" chỉ xóa store `audio` của `english_coach_vip_audio` sau xác nhận 2 bước, nội dung bài giữ nguyên, mở lại bài hiện "Tạo lại audio".
- Cá nhân → Hồ sơ/Học tập: đổi trình độ, mục tiêu, giáo viên, cách sửa lỗi, hỗ trợ tiếng Việt, mục tiêu mỗi ngày, nhắc ôn, tự phát audio, bản dịch qua RPC worker `set_profile` (đọc: `profile_settings`). Chỉ nhận mã trong `PROFILE_CHOICES` (`pyshims/app_runtime.py`) và ghi CÙNG giá trị/bảng như callback `setlevel/setgoal/setcorrection/setsupport/setteacher/setdaily/setnotify/setaudio/settranslation` của `bot/commands/settings.py`; đổi một bên phải đổi cả bên kia. Trình độ mới ≥ mục tiêu → `set_profile` tự nâng mục tiêu một bậc. Trang `api-key.html` chỉ ghi localStorage `english_coach_gemini_keys` (tự kiểm tra key bằng ListModels, không tốn token); `?back=` nhận khóa cũ hoặc đường dẫn `/webapp/…` cùng gốc + `from=` để quay lại đúng trang sau khi nạp key.

### 4.10 Model registry

- `model_registry.py`: ListModels (≤ 5 key, phân trang), phân loại text/tts/live/live_translate/transcribe/transcribe_live/image/embedding, xếp hạng mới nhất trước, hồ sơ `newest`/`lite` theo tính năng, Search ≤ 1 request/24 giờ, ID phải qua `models.get`, cache bảng SQLite `app_model_registry` (TTL 12 giờ), offline → cache → seeds, `GEMINI_MODEL_PIN_<LOAI>`, đánh dấu không khả dụng 6 giờ, `apply_to_config()`.
- Worker `call`: `models`, `models_refresh`, `models_report`; message ra `models`. `AppHost.models` / `AppWebView.models` (`pick/first/info/report/ready`).
- Audio bài học: dò model chỉ bằng ListModels/models.get; TTS bài học đúng 1 request với model đứng đầu `newest`; lỗi không lùi model/key.
- **Gói miễn phí (từ 15/12/2026):** tạo bài/TTS/transcribe chỉ dùng model còn miễn phí – model mới nhất TRONG các model miễn phí, rồi tới model cũ hơn còn miễn phí. ListModels không cho biết gói, nên registry học từ lỗi thật: `is_no_free_error(status, message)` (429/0 có `limit: 0` hoặc "no/not available on free tier"; 400/403 có "billed users"/billing; 429 `limit: 20` KHÔNG tính) → `report()` gọi `mark_not_free` (TTL `NOT_FREE_TTL` = 3 ngày, lưu `app_model_registry`, xóa khi gọi thành công hoặc `refresh(force=True)`), `pick()` đi qua `free_first` (loại model đã chứng minh không miễn phí, chỉ trả lại khi không còn gì khác). Gợi ý mềm trước khi gặp lỗi chỉ hạ thứ tự, không xóa: `bot/models.json` `free_tier.paid_only/paid_only_patterns` (theo trang giá chính thức, cần cập nhật khi Google đổi) và hai khóa `free`/`paid_only` trong lần hỏi Search hằng ngày.
- **Model quá tải (từ 15/12/2026):** 503/"high demand" (hoặc timeout phía JS) không phải lỗi gói miễn phí: `report()` gọi `mark_busy` (TTL `BUSY_TTL` = 10 phút, chỉ trong bộ nhớ, xóa khi gọi thành công, `refresh(force=True)` hoặc `reset_state`), `pick()` xếp các model đang quá tải CUỐI danh sách (không xóa; mọi model đều quá tải thì giữ nguyên thứ tự). JS `rotateCalls`: sau khi bỏ một model vì `server`/`overloaded`/`timeout` thì `markBusy` (`state.busy` 10 phút + `reportBusy` → `models.report(…, 503, …)`), xếp model đang quá tải xuống cuối vòng thử (cả vòng viết lại dùng chung `state`), và KHÔNG thử lại cùng model nếu lần lỗi trước đã chờ ≥ `SLOW_FAIL_MS` (20 giây). `ai.py` báo mọi lỗi về registry nên đường Python cũng nhớ; vòng thử của `ai.py` bỏ model không miễn phí mà không tính vào trần số lần thử.
- **Bài VIP không còn phần giới thiệu và Lộ trình (từ 15/12/2026):** hai phần này không hiển thị trong `lesson_view.js` và không được đọc trong audio bài mới, nên prompt VIP không yêu cầu `introduction_vi`/`introduction_en` (`lesson_factory._prompt(d, memory, with_intro=False)`) cũng không yêu cầu `study_guide_vi`; `vip_lesson.repair_and_validate` không còn loại bài vì thiếu giới thiệu (hết lý do `missing_introduction`/`missing_vietnamese_support:introduction_vi` cho bài VIP), có thì giữ nguyên (chuẩn hóa thành chuỗi). Kho bài/Telegram (`lesson_factory._prompt` mặc định, `_validate`, `learner._lesson_text_complete`, `commands/lesson.py`) vẫn dùng phần giới thiệu. Thư viện cộng đồng: `summary` lấy `introduction_en` rồi `situation_context`; `estimate_quality` tính `learning_objectives` thay `introduction_en`. Bài cũ đã có hai phần này thì dữ liệu giữ nguyên; `lessonGuide`/`ensure_study_guide`/`voice_coach.lesson_guide_parts` vẫn tự tạo hướng dẫn khi cần.
- JS: `classifyHttp` → `no_free_tier` (`isNoFree`); `rotateCalls` chuyển (model, key) kế tiếp, không trừ ngân sách lượt; `synthesizeOnce` bỏ qua TTS không miễn phí và thử TTS kế tiếp (request bị từ chối ngay trước khi sinh nên không tính vào quy tắc "đúng 1 request" – `info.freeTierSkipped`, `httpRequestCount` chỉ đếm request thật), mọi lỗi khác vẫn không lùi; `transcribeLessonAudio` lùi qua danh sách `transcribe`; `markNoFree` chỉ báo registry khi MỌI key hiện có đều bị từ chối. Python: `tts.synthesize_lesson` lùi tối đa 4 model. Hạn chế đã biết: báo từ phía Python (`tts._rotate_plan`) áp dụng cho toàn app, nên người có cả key miễn phí lẫn key trả phí có thể bị ẩn model tối đa 3 ngày (làm mới model để thử lại).
- Sinh JSON bài học AI (WebApp): mỗi request text chờ tối đa `VIP_LESSON_TEXT_TIMEOUT_MS` (mặc định 240000 ms, trước là 150000; JS mặc định cùng giá trị). Trong lúc chờ, bước 3 cập nhật mỗi giây và chỉ hiện số giây đã chờ (model, lượt thử và lỗi lần trước không hiện cho người dùng, xem 4.7b).
- Audio bài học – nhân vật và giọng đọc (từ 14/12/2026, thay cách đoán giới tính/gán giọng theo cảnh của 10/12): **một bài = một script = một request TTS = một file**. Hai pipeline dùng cùng nguyên tắc: Kho bài `lesson_factory._write_audio_assets` → `lesson_audio` + `voice_catalog` + `tts.synthesize_lesson`; bài VIP `vip_lesson_core.js makeLessonAudio` → `buildLessonAudioScript` → `fitScript` → `selectVoicePair` → `voicePlan` → `synthesizeOnce`. (1) **Registry nhân vật toàn bài** (`lesson_audio.character_registry` = JS `characterRegistry`, giống hệt): quét mọi tình huống, mỗi nhân vật `character_id`, `name`, `gender` (`male`/`female`), `personality`, `speaking_style`, `voice_channel`; giới tính chỉ lấy từ metadata khai báo (lượt thoại hoặc `characters[]`), **không đoán theo tên hay thứ tự lượt**; tên có vẻ khác giới chỉ thành `warnings`. Lỗi (chặn TTS): `missing_speaker`, `missing_gender`, `gender_conflict`, `id_name_conflict`, `undeclared_speaker`, `ambiguous_name`, `narrator_in_dialogue`, `participants:<tình huống>:<n>` (mỗi tình huống đúng 2 người, cùng hay khác giới đều được). (2) **Kênh toàn cục bất biến**: nam → `S1`, nữ → `S2` (`CHANNEL_OF`); lời giáo viên + ngữ cảnh dùng kênh theo giới giáo viên thật (`resolve_teacher`/`resolveTeacher`: lily = nữ, leo = nam; WebApp lấy `AppWebView.teacher.get().id`, Kho bài tham số `teacher` của `generate_one`, mặc định Lily) – không phải người nói thứ ba; `teacher.voice` KHÔNG ghi đè cặp giọng. Chỉ một giới xuất hiện → 1 giọng (`mode='single'`), đủ hai giới → đúng 2 giọng. (3) **Danh mục giọng** (`bot/system/voice_catalog.py`): `GET /v1beta/voices?type=prebuilt&page_size=1000` (+`page_token`), cache `data/voice_catalog.json` 7 ngày (thử lại sau 6 giờ nếu lỗi, lỗi thì dùng cache/registry); chỉ nhận giọng thuộc 30 giọng dựng sẵn được tài liệu Gemini cho phép trong multi-speaker (`MULTI_SPEAKER_VOICES`: 16 nam, 14 nữ) **và** `gender` từ metadata khớp – giọng mở rộng/tùy chỉnh/thiếu giới bị loại. WebApp nhận `tts_voice_catalog` (`public_catalog()`: chỉ danh sách id) qua `/api/vip/lesson/context|config` → `createGemini({ttsVoiceCatalog})`; thiếu thì dùng registry giống hệt trong JS. (4) **Chọn ngẫu nhiên mỗi lần tạo audio mới** (`select_pair` dùng `random.SystemRandom`; JS `selectVoicePair` dùng `crypto.getRandomValues`), tránh 6 cặp gần nhất; cặp được đóng băng cho cả bài và lưu: Kho bài trong `audio_timeline_json.voice_profile` (`male_voice_id`, `female_voice_id`, `*_voice_gender`, `catalog_version`, `catalog_source`, `selected_at`, `tts_model`) + `teacher`, `characters`, `channel_map`, `voice_identities`, `tts_mode`, `tts_synthesis_requests`, `condensed`; WebApp trong bản ghi IndexedDB `audio` (`voiceProfile`, `characterRegistry`, `channelMap`, `teacher`, `ttsMode`, `ttsRetry`, `condensed`). Lỗi lần đầu → `pendingVoiceProfile`; lần thử lại khi chưa có audio dùng lại đúng cặp đó; "Tạo lại audio" khi đã có audio chọn cặp mới; lỗi khi tạo lại chỉ ghi `lastTtsStatus/lastTtsError`, giữ `audioBlob` + `voiceProfile` + `ttsStatus` cũ (trang hiện lại audio cũ kèm cảnh báo). Phát bài không bao giờ chọn giọng. (5) **Request** (chỉ model hỗ trợ speech_metadata theo lượt: Gemini ≥ 3.8 TTS, `tts._is_style_model`/JS `isSpeechMetadataModel`; không có → lỗi trước khi gửi): Kho bài dùng Interactions API – `input[0].content[]` mỗi đoạn một `text` + `annotations:[{type:'speech_metadata', speaker:'S1'|'S2', style}]`, `generation_config.speech_config = {speakers:[{speaker,voice}×2]}` (một giọng: mảng `[{voice}]`, annotation chỉ có `style`), `response_format {type:'audio'}`; WebApp dùng generateContent – `parts[]` mỗi đoạn `{text, speech_metadata:{speaker, style}}`, `speechConfig.multiSpeakerVoiceConfig.speakerVoiceConfigs[].voiceConfig.prebuiltVoiceConfig.voiceName` (một giọng: `voiceConfig.voice`). Không còn nhãn `S1:`/`S2:`, `DIRECTOR_NOTE`, `[cue]` trong lời đọc, không đổi dạng payload, không lùi về một giọng, không gửi lại: mọi lỗi (kể cả HTTP 400) = 1 request, status `failed`, timeout/mất mạng = `unknown`. Không ép `language_code` (model tự nhận ngôn ngữ từng lượt). (6) **Style theo lượt** = `cue` (emotion + delivery của câu) + `speaking_style` nhân vật, ≤ 90 ký tự (`turn_style`/`turnStyle`); lời dẫn bối cảnh `calm, clear storytelling`. **Từ 15/12/2026 script không còn đoạn Lộ trình** (`guide-intro/hook/step/coach/challenge`): bài mới chỉ gồm lời dẫn bối cảnh (`dialogue_context`, giọng giáo viên, ngôn ngữ giải thích) + câu thoại tiếng Anh, nên file ngắn hơn và ít token TTS hơn; `study_guide_vi` vẫn nằm trong nội dung bài nhưng không được đọc. File cũ còn lời Lộ trình vẫn phát được (`lessonStartSec` bỏ qua đoạn `guide-*`). (7) **Kích thước**: `fit_script`/`fitScript` bỏ dần `dialogue_context` (từ cuối) cho tới khi ≤ `single_tts_max_chars` (9000) và ước lượng token ≤ 8192 (giới hạn đầu vào theo tài liệu gemini-3.8-flash-tts; ước lượng = byte UTF-8/3 + style/4 + 6 mỗi đoạn); vẫn vượt → preflight dừng (`bot.audio.too_long`/`too_many_tokens`, `vc.too_long_chars`/`vc.too_many_tokens`), không cắt hội thoại, không chia request. Script đã rút gọn là bản dùng chung cho TTS, timeline, căn thời gian. Python = JS được test bằng cách so nguyên đoạn + registry + plan (`tools/test_single_audio.js` "Test 16"). Gemini thật, chất lượng nghe và việc Gemini đọc đúng giới tính: CHƯA XÁC MINH (môi trường phát triển không có key/mạng).
- Biểu cảm hội thoại: prompt bài học (từ 14/12/2026) đòi `characters[]` (character_id, name, gender, personality, speaking_style) và mỗi câu thoại `character_id, speaker, gender, emotion, delivery, text`; hội thoại như đời thật (mục tiêu thực tế, mở đầu tự nhiên, phản ứng đúng câu trước, hỏi–đáp, làm rõ, cảm xúc thay đổi, kết thúc tự nhiên, độ khó theo CEFR); bỏ luật cũ "ưu tiên 1 nam 1 nữ". `line_cue`/`lineCue` gộp emotion + delivery thành `cue` (≤ 48 ký tự), `lesson_view.js` hiện `cue` cạnh tên (`.lv-cue`). Chỉ dẫn sân khấu `[...]` trong lời thoại bị bỏ khi kiểm tra bài (`lesson_audio.clean_line`). Kho bài: `_validate` bắt buộc gender + emotion + delivery mỗi câu, `characters` đủ personality/speaking_style, registry không lỗi; `dialogue[]` được dựng lại từ `situations[].dialogue` (đồng bộ character_id/gender/emotion/delivery). Bài VIP: `repair_and_validate` không còn thay tên thiếu bằng A/B; sửa có giới hạn theo `characters[]` (tên/giới tính lấy từ `character_id`, thiếu delivery lấy `speaking_style`), còn lỗi → `bad_characters:<...>` (mã lý do `r_bad_characters`, được viết lại 1 lần như các lỗi khác).

### 4.11 AI async và quota

- `bot/system/plan_driver.py` chạy "kế hoạch thử" dùng chung cho bản đồng bộ (`requests`) và async (`pyodide.http.pyfetch`, `app_runtime._install_async_ai`, tắt bằng `APP_ASYNC_AI=0`). Chuỗi lỗi của hai bản giống nhau (`Gemini HTTP <mã>: …`).
- `_attempt_loop`: 429 nghỉ cặp (model, key) hoặc cả key, key sai bỏ ngay, trần `min(số key × 2, 6)` lần (`GEMINI_MAX_ATTEMPTS`), 404 lùi model không tính trần; `thinkingLevel=low` chỉ cho model hỗ trợ; `maxOutputTokens` 4096 cho tác vụ ngắn.
- Đếm lượt: bảng `app_ai_usage(day, feature, model, ok, fail)` (60 ngày, chỉ số đếm) + localStorage `app_ai_usage_js` cho WebApp; worker `call` `ai_usage`.

### 4.12 Schema mới (chỉ thêm, idempotent)

- Bảng mới: `app_model_registry`, `app_ai_usage` (`CREATE TABLE IF NOT EXISTS`).
- `shared_lessons` thêm cột nullable `audio_main_path`, `audio_timeline_json`, `audio_format` (`ALTER TABLE … ADD COLUMN` có kiểm tra `PRAGMA table_info`). Bài kho hợp lệ khi có ảnh + (audio en+vi **hoặc** `lesson_main.wav`). Timeline do WebApp căn rồi lưu qua `POST /api/lesson/{id}/timeline`.
- Learning Hub: `learning_activity_events` (UNIQUE(chat_id,event_id) + chỉ mục duy nhất từng phần (chat_id,source_module,source_ref) khi source_ref ≠ ''), `learning_module_state`, `learning_plans` (UNIQUE(chat_id,plan_date)), `learning_plan_tasks` (UNIQUE(plan_id,task_key)), `learning_plan_settings`. Tạo trong `learner.init_db()` qua `learning_hub.ensure_schema(c)`; cờ `_SCHEMA_READY` được `app_runtime._reset_schema_flags()` đặt lại khi nhập DB.
- Không đổi tên/xóa bảng, cột, enum, object store, key localStorage nào.

### 4.13 Bảo mật vỏ app

- CSP trong `src/index.html` và 7 trang WebApp (xem `APP_CODE_MAP.md` 10.6); `frame-src` của vỏ app chỉ `'self'` + `https://www.youtube.com` (video hướng dẫn API key). `nativeHttp` chỉ cho `https://api.cloudflare.com`, `https://docs.google.com`.
- Log `[py]`, `Chat.noteError`, báo cáo lỗi đi qua `redactSecrets()` (AIza…, `?key=`, `access_token=`, `token=`, `Bearer`). Kiểm tra key dùng header `x-goog-api-key`, không đặt key trên URL.

### 4.14 Gói Pyodide và tài nguyên Android

- `tools/build.py` `PYODIDE_FILES` quyết định file Pyodide nào vào APK; mỗi gói `loadPackage` (kể cả phụ thuộc trong `pyodide-lock.json`) phải có file trong danh sách (`tools/test_packaging.py` kiểm tra). `ssl`/`libopenssl` đã bỏ: requests/urllib3 trên Pyodide gửi HTTPS qua fetch của trình duyệt; không thêm `import ssl` vào mã Python.
- Splash: `Theme.SplashScreen` (core-splashscreen) với nền màu + `@mipmap/ic_launcher_foreground`; icon mipmap là WebP lossless. Build Gradle sau thay đổi này **CHƯA XÁC MINH** (container không có Android SDK).

## 5. Các tài liệu hiện có: mức độ tin cậy và cách dùng

| File | Cách dùng |
|---|---|
| `README.md` | Tổng quan kiến trúc, cấu trúc thư mục, build, kiểm thử, giới hạn. Đọc khi bắt đầu dự án. |
| `docs/UI_DESIGN.md` | Điều hướng 5 khu vực, Design System, danh sách ID/hợp đồng giao diện không được làm hỏng. |
| `docs/AI_LEARNING_BRAIN.md` | Thiết kế đã triển khai của Learning Hub: event, Ôn tập tổng hợp, Kế hoạch hôm nay, hồ sơ năng lực, báo cáo. |
| `docs/PRO_VA_QUANG_CAO.md` | Gói PRO (hạn mức, giá, bật thanh toán, chống lách) và AdMob. Chỉ đọc khi sửa PRO/quảng cáo/kiếm tiền. |
| `docs/CHANGELOG.md` | Tóm tắt các đợt nâng cấp, công tắc quay lui, nội dung CHƯA XÁC MINH và kiểm tra thủ công trên điện thoại. |
| `docs/HUONG_DAN_SU_DUNG.md` | Hướng dẫn người dùng bản tiếng Việt, sinh từ `src/guide.js` + catalog `vi` bằng `node tools/gen_guide.mjs`; không sửa tay. |
| `docs/MULTILINGUAL_ARCHITECTURE.md` | Tổng quan đa ngôn ngữ cho người bảo trì (tóm tắt; chi tiết ở mục 4.20). |
| `docs/play/HUONG_DAN_CH_PLAY.md`, `docs/play/NOI_DUNG_TRANG_CUA_HANG.md` | Chỉ đọc khi phát hành Google Play / sửa listing (17 ngôn ngữ) / Data Safety. |
| `docs/privacy-policy.md`, `src/privacy.html`, `docs/play/website/privacy-policy.html` | Đối chiếu riêng từng bản chính sách quyền riêng tư khi thay đổi xử lý dữ liệu. |
| `tools/pro-quota-worker/README.md` | Cài máy chủ đếm lượt PRO (Cloudflare Worker + D1). |

## 6. Bản đồ file cần đọc theo loại thay đổi

### A. Khởi động, runtime, lỗi app không chạy

Đọc:
- `src/app.js` (Server.start, RPC, xử lý worker messages, onReady)
- `src/worker.js` (boot, queue, message protocol, IDBFS, appbridge)
- `pyshims/app_runtime.py` (boot, dispatcher, route registration, handle_update, handle_http)
- `tools/build.py` (tạo bot.zip và www)
- `bot/requirements.txt`, `vendor/pyodide/package.json`, `tools/node_harness.mjs` nếu lỗi liên quan dependency/Pyodide.

### B. Sửa màn hình chính, điều hướng, dashboard, kho bài, settings

Đọc:
- `src/index.html`, `src/app.js`, `src/app.css`, `src/tokens.css`
- `src/pretty.js` nếu liên quan render câu trả lời/bài học
- `src/guide.js` nếu liên quan hướng dẫn
- `docs/UI_DESIGN.md`
- `tools/e2e.py`, `tools/e2e_contrast.py` (và `tools/e2e_ads.py` nếu liên quan quảng cáo).

### C. Sửa một kỹ năng hội thoại (từ vựng/ngữ pháp/nghe/nói/viết/quiz/chat/ôn tập)

**Luyện nói / nghe / viết / Kiểm tra là trang WebApp riêng** (mục 4.19): sửa giao diện/luồng ở `bot/webapp/<kỹ năng>.js` + `practice_core.js`, sửa chấm điểm/API ở `bot/system/practice_web.py`; `bot/commands/*.py` chỉ còn là nguồn đề (`_new_challenge`, `_generate`) và đường chat cũ (vỏ app không còn đi vào).

Đọc file tương ứng trong `bot/commands/` trước; sau đó lần theo import sang `bot/system/`.
- Dùng `bot/commands/common.py` khi luồng dùng helper chung.
- Dùng `bot/system/learner.py` khi đọc/ghi tiến độ, hồ sơ, kết quả học, lịch sử hoặc database.
- Dùng `bot/system/ai.py`, `bot/system/teacher.py`, `bot/system/situations.py`, `bot/system/review_coach.py`, `bot/system/srs.py` khi tính năng thực sự gọi các module đó.
- Dùng `pyshims/appchat/` khi thay đổi Router/Dispatcher/message/filter compatibility; không nạp cả thư mục nếu chỉ sửa nội dung một màn.

### D. Giáo viên AI / Live / bộ nhớ giáo viên

Đọc tùy phần:
- `bot/system/live_teacher.py`, `live_audio.py`, `live_model_registry.py`
- `bot/system/teacher.py`, `teacher_memory.py`, `transcript_analysis.py`, `voice_coach.py`
- `bot/system/live_webapp.py` (API và trang WebApp)
- `bot/webapp/vip.html`, `live_teacher.js`, `teacher_room.js`, `teacher_topics.js`, `teacher_grammar.js`, `teacher_room.css`
- `bot/system/prompts/live_teacher_master.txt` nếu thay hành vi/role/prompt của giáo viên.

### E. Phiên dịch / live interpreter / lịch sử dịch

Đọc:
- `bot/webapp/translator.html`, `live_translator.js`, `live_interpreter.js`
- `bot/system/live_webapp.py`, `bot/system/translator_history.py`, `bot/system/live_model_registry.py`
- `src/inpage.js`, `src/app.js`, `pyshims/app_runtime.py` nếu có đổi bridge/audio/native HTTP.

### F. TTS, ghi âm, nhận dạng giọng, audio playback

Đọc:
- `bot/system/tts.py`, `bot/system/live_audio.py`, `bot/system/voice_coach.py`
- `src/app.js` (recording/audio player/native plugins), `src/worker.js` nếu đi qua worker
- `bot/webapp/voice.html`, các file `live_*.js` tương ứng
- `android/app/src/main/AndroidManifest.xml`, `package.json`, `android/app/build.gradle` nếu đổi plugin/quyền native
- `pyshims/app_runtime.py`, `tools/build.py`, `tools/test_models.py` nếu đổi model/format TTS.

### G. Hệ thống 6000 từ / Mindmap / dữ liệu từ vựng

Đọc theo phạm vi:
- Python: `bot/system/vocab6000.py`, `vocab6000_smart.py`, `vocab6000_ai.py`, `vocab6000_pron.py`, `vocab6000_web.py` (chỉ API `/api/v6/*`), `vocab6000_smart_web.py`, `bot/commands/vocab6000.py`
- Frontend: `bot/webapp/vocab6000/` (chỉ các module/page liên quan)
- Vỏ giao diện: `bot/webapp/vocab6000/modules/app.js` (router, thanh tab, Luyện tập, Cài đặt), `modules/home.js`, `modules/learn.js`, `assets/css/skin.css` (lớp giao diện phủ trên `app.css`)
- Data: `bot/webapp/vocab6000/data/` (chỉ JSON/topic cụ thể, không nạp toàn bộ data vào context)
- Integration: `bot/system/live_webapp.py`, `tools/build.py`, `src/inpage.js` nếu API/route/build thay đổi.

### H. Bài học AI / tạo bài / hình ảnh / thư viện bài VIP

Đọc:
- `bot/system/lesson_factory.py`, `vip_lesson.py`, `lesson_engine.py`, `lesson_audio.py`, `voice_catalog.py`, `tts.py`, `image.py`
- `bot/system/live_webapp.py`
- `bot/webapp/hoc_homnay.html`, `taobai.html`, `vip.html`, `vip_lesson_core.js`, `lesson_view.js`, `lesson_view.css`
- `pyshims/app_runtime.py`, `src/inpage.js`, `tools/build.py` nếu đổi API, Cloudflare native HTTP, route hoặc quá trình build.
- Thư viện bài học cộng đồng: `bot/system/community_library.py`, `community_web.py`, `bot/webapp/community_lib.js`, `src/community.js`, `tools/community-library-worker/` (xem 4.21).
- Giao diện đọc bài là **trang ngang** (`LessonView`: một mục = một trang `#lv-s-<id>` trong `#lvPager` scroll-snap, thanh mục `.lv-nav`, `#lvPrev/#lvPos/#lvNext`, vị trí `lv_pos_<key>`); `hoc_homnay.html` và `taobai.html` dùng chung renderer. Từ 15/12/2026: ảnh minh họa cố định trên cùng màn hình bài học (không thu/phóng khi cuộn), bài bắt đầu ở **Hội thoại** – đã bỏ trang Lộ trình (`guide`) và khối Tiến độ; player audio chung nằm đầu Hội thoại và bỏ qua lời dẫn Lộ trình còn trong file audio (việc sinh audio JS/Python chưa đổi). Hướng dẫn sử dụng (`guide.sections.moi_bai_duoc_chia_thanh_lo`, 17 ngôn ngữ) đã bỏ bước "Cách học bài này". Chi tiết: `APP_CODE_MAP.md` mục 7.13.

### I. AdMob, freemium, thông báo quảng cáo

Đọc:
- `src/ads.js`, `docs/PRO_VA_QUANG_CAO.md`
- `src/app.js` (điểm gọi/điều kiện chặn quảng cáo, `SessionGate`), `src/premium.js` (`Tickets`, `beforeApi/afterApi`) nếu đụng tới video thưởng (4.16b)
- `package.json`, `package-lock.json`, `capacitor.config.json`
- `android/app/src/main/AndroidManifest.xml`, `android/app/build.gradle`
- `.github/workflows/android.yml` nếu giá trị cấu hình/secret đi từ CI.

### J. Android native, Capacitor plugin, quyền, icon, splash

Đọc:
- `capacitor.config.json`, `package.json`, `package-lock.json`
- `android/app/build.gradle`, `android/app/src/main/AndroidManifest.xml`
- `android/app/src/main/java/vn/englishcoach/aitutor/MainActivity.java` nếu có logic native riêng
- resource liên quan trong `android/app/src/main/res/`
- `.github/workflows/android.yml` và `android/variables.gradle` nếu đổi build.

### K. CI/CD, APK/AAB, ký ứng dụng

Đọc:
- `.github/workflows/android.yml`, `.github/workflows/keystore.yml`
- `android/app/build.gradle`, `android/app/proguard-rules.pro`, `android/gradle.properties`, `android/variables.gradle`
- Bản release bật R8 (`minifyEnabled true`); plugin/lớp native mới gọi bằng tên (reflection) phải thêm luật giữ vào `proguard-rules.pro`; không bật `shrinkResources` nếu chưa kiểm tra tài nguyên chỉ gọi bằng tên (`ic_stat_notify`)
- `package.json`, `package-lock.json`, `capacitor.config.json`, `tools/build.py`
- `docs/play/HUONG_DAN_CH_PLAY.md`.

Hợp đồng CI (`android.yml`): có khóa ký thì chỉ build `assembleRelease bundleRelease` (APK + AAB), không có khóa ký thì chỉ build `assembleDebug`. Không dùng Actions artifact: mỗi lần build tạo GitHub Release kèm file trong `dist/`, tag `v<phiên bản>` (build theo tag `v*` thì dùng chính tag đó, phiên bản bỏ chữ `v`). Bước `Set version` đặt `APP_VERSION_NAME` = `VERSION_SERIES` + (số lớn nhất trong tag/Release cùng dải + 1, bắt đầu từ 0); `APP_VERSION_CODE` = `github.run_number`. Các lần build cùng nhánh chạy lần lượt (`concurrency`). `keystore.yml` vẫn dùng artifact vì file chứa khóa ký, không được đưa lên Release.

### L. Hướng dẫn người dùng / chính sách / nội dung Play Store

- Nội dung hướng dẫn: sửa `src/guide.js` (chuỗi dạng `'@@guide.sections.*'`, bản dịch trong `bot/i18n/<locale>/app.json` đủ 17 ngôn ngữ), sau đó `node tools/gen_guide.mjs` để sinh `docs/HUONG_DAN_SU_DUNG.md` (bản `vi`).
- Privacy: đọc cả `src/privacy.html` và `docs/play/website/privacy-policy.html`; build tạo `www/privacy.html` từ template.
- Play Store: `docs/play/HUONG_DAN_CH_PLAY.md`, `docs/play/NOI_DUNG_TRANG_CUA_HANG.md`, `tools/make_store_assets.py` nếu thay asset.

### M. Career English / Tiếng Anh chuyên ngành

Đọc:
- `docs/CAREER_ENGLISH.md`, mục 4.22 ở đây.
- `bot/system/career_english_web.py` → `career_english.py` → `career_english_ai.py` / `career_english_audio.py` / `career_catalog.py`; `bot/models.json` (`career_*`).
- `bot/webapp/career_english.html`, `career_english.js`, `career_english_lesson.js`, `career_english.css` + `exam_core.js`, `practice_core.js`, `exam.css`, `practice.css`.
- Khóa PRO: `src/premium.js` (`careerApi`, `beforeApi`, `LOCKED`), `src/app.js` (`careerBlocked`, `ROUTES`, `AppHost.apiFetch`), `src/inpage.js`, `src/index.html`.
- Audio trong Pyodide: `pyshims/app_runtime.py` (`synthesize_lesson` async), `bot/system/tts.py`, `voice_catalog.py`.
- Chuỗi giao diện: `bot/i18n/<locale>/app.json` khóa `ce.*`; `tools/build.py` (`PY_APP_PREFIXES`, `ROUTE_MAP`).
- Test: `tools/test_career_english.py`, `tools/test_career_pro.mjs`.

## 7. Những file/folder không nên đưa vào context thường xuyên

- `vendor/pyodide/**`: runtime compiled lớn; chỉ đọc metadata/package manifest khi nâng cấp Pyodide hoặc wheel.
- `bot/webapp/vocab6000/data/**`: dữ liệu lớn; chỉ mở dữ liệu topic/item cần thiết.
- `android/gradle/wrapper/gradle-wrapper.jar`, binary `.png`, `.wasm`, `.whl`, `.zip`: không hữu ích khi đọc context văn bản.
- `package-lock.json`: chỉ đọc/đổi khi dependency thay đổi; không cần nạp cho sửa UI/logic.
- `tools/e2e*.py`: chỉ nạp test tương ứng với khu vực sửa; không cần nạp hết.
- `docs/play/assets/**`, `src/assets/**`: chỉ mở khi chỉnh hình/branding.

## 8. Các lệnh kiểm tra sau khi sửa

Chạy bộ kiểm tra nhỏ nhất theo phạm vi, rồi mở rộng trước khi phát hành:

```bash
# Build web bundle / bot.zip
python3 tools/build.py bot

# Luồng học, điều hướng, màn chính
python3 tools/e2e.py

# WebApp + các màn 6000 từ
python3 tools/webcheck.py

# Tạo bài / ảnh
python3 tools/e2e_lesson.py
python3 tools/e2e_image.py

# Ads / tương phản / không cần Telegram auth
python3 tools/e2e_ads.py
python3 tools/e2e_ads_open.py
python3 tools/e2e_contrast.py
python3 tools/e2e_noauth.py

# Model Gemini/TTS
python3 tools/test_models.py

# Trang Luyện nói / nghe / viết / Kiểm tra + nút Back (cần `python3 tools/build.py bot` trước)
python3 tools/e2e_practice.py
python3 tools/e2e_speaking_menu.py
python3 tools/e2e_back_button.py
python3 tools/e2e_swipe_nav.py

# Bộ test nhanh không cần trình duyệt (py_compile, node --check, runtime Pyodide, registry, quota,
# timeout RPC, sao lưu, audio, bảo mật, UX, đóng gói) — CI chạy trước Capacitor sync
npm test            # = bash tools/test_all.sh

# Career English (có trong npm test)
python3 tools/test_career_english.py
node --no-warnings tools/test_career_pro.mjs

# Thư viện bài học cộng đồng (có trong npm test)
node --no-warnings tools/test_community_worker.mjs
node --no-warnings tools/test_community_client.mjs
python3 tools/test_community_library.py
node tools/browser_test_listening_cloud.js   # Luyện nghe lấy bài cộng đồng (cần Playwright)

# Trình duyệt (Playwright): sao lưu, audio bài kho, UX
python3 tools/e2e_backup.py
python3 tools/e2e_warehouse_audio.py
python3 tools/e2e_ux.py

# Đồng bộ Capacitor và build Android (môi trường có SDK/JDK)
npm ci
npx cap sync android
cd android && ./gradlew assembleDebug
```


## 9. Danh sách “đọc nhưng không sửa nếu không có lý do kiến trúc”

Đây là các file hợp đồng cần được đọc khi đụng vào vùng tương ứng. Chúng **không phải bất biến tuyệt đối**:

| File | Mức bảo vệ khuyến nghị |
|---|---|
| `src/worker.js` | Không đổi protocol/IDBFS/appbridge nếu không hiểu tác động tới `app.js` và `app_runtime.py`. |
| `src/inpage.js` | Không thay cơ chế monkey-patch fetch/AppWebView nếu chưa kiểm tra mọi WebApp. |
| `pyshims/app_runtime.py` | File tích hợp trọng yếu; chỉ sửa đúng phần cần thiết, phải kiểm tra boot, API, dispatcher, DB và bridge. |
| `tools/build.py` | File build trọng yếu; mọi thay đổi cần kiểm tra ROUTE_MAP, patch, theme, đóng gói, env scrubbing. |
| `src/index.html` | Không tùy tiện đổi ID/data-* hooks; có thể thay giao diện khi đồng bộ `app.js` và tests. |
| `src/tokens.css` | Design tokens chung; thay đổi có thể ảnh hưởng toàn app và WebApp theme. |
| `bot/system/learner.py` + schema DB | Bảo vệ dữ liệu học; migration bắt buộc khi schema thay đổi. |
| `capacitor.config.json` + Gradle/Manifest | Bảo vệ app ID, scheme, plugin, permission và build configuration. |

## 10. Hướng dẫn giao việc cho AI khi sửa code

Dán nguyên chỉ thị sau vào đầu yêu cầu sửa app:

> Đọc `context/AI_CONTEXT_CORE.md` trước. Chỉ đọc các file thuộc đúng nhóm chức năng và dependency trực tiếp được chỉ ra trong tài liệu; không nạp toàn bộ repository. Trước khi sửa, hãy truy vết definition → call sites → API/bridge → build → tests. Phân biệt source thật với file sinh tự động. Không sửa `www/`, bot.zip, APK/AAB hoặc output build trực tiếp. Bảo toàn các hợp đồng Worker/App Runtime/WebApp bridge, database cũ, route và DOM hooks. Không thay đổi file ngoài phạm vi trừ khi có dependency được chứng minh. Sau sửa, chạy test nhỏ nhất phù hợp và báo rõ file đã đọc, file đã sửa, test đã chạy, test chưa chạy và rủi ro còn lại.

---

### 4.15 Chữ "Gemini" trên giao diện

- Văn bản người dùng nhìn thấy (tiêu đề, thông báo, lỗi tiếng Việt, Hướng dẫn) dùng "API key", "AI", "AI của Google", "giọng đọc AI" thay cho "Gemini".
- **Giữ "Gemini"** ở: chính sách quyền riêng tư (`src/privacy.html`, `docs/privacy-policy.md`, trang Play), mục quyền riêng tư của `src/guide.js`, hình mô phỏng màn Google AI Studio trong `guide.js` (đúng chữ Google hiển thị), tên model/ID, URL, khóa localStorage (`english_coach_gemini_keys`), tên hàm (`friendlyGeminiError`, `checkGeminiKey`…), log, prompt gửi model và chuỗi lỗi kỹ thuật mà logic/test so khớp (`Gemini HTTP <mã>`, `Gemini thất bại`/`Gemini JSON thất bại` trong `ai.py` ↔ `app_runtime.py`).

### 4.16 Gói PRO

- Chỉ ở vỏ app: `src/premium.js` → `window.AppPro` (nạp trước `app.js`). Python/`billing.py`/SQLite **không đổi** (app_runtime vẫn cấp VIP nội bộ).
- Số buổi: 3 tính năng – `teacher` (kênh Live `teacher_live`), `voice` (`voice_live`, Hội thoại Live) theo `freeLimit`, và `interp` (Phiên dịch Live độc lập, `translator.html` → `/api/vip/translator/start|end`) theo `freeInterp`. **Mặc định `freeLimit` = `freeInterp` = 0 = không giới hạn số buổi** (`unlimited(feature)`, `allUnlimited()`): `quotaOf` trả `{unlimited: true, left: Infinity, limit: 0, mins}`, `consume` chỉ ghi `sessions` (để hẹn giờ/trả ticket) và báo "tối đa N phút", `refund` không hoàn gì, `beforeApi` không đồng bộ Worker, `afterApi` không gửi `consume`; trang PRO thay thanh đếm bằng dòng `premium.wall.ban_mien_phi_khong_gioi_han`, bảng so sánh ghi `premium.wall.khong_gioi_han_x_phut`, huy hiệu `premium.badge_text.mien_phi_phut`, thẻ Cá nhân `app.pro_card_html.mien_phi_khong_gioi_han`, dòng Hội thoại Live `vl.quota_unl`, hộp thoại video thưởng `rw.free_min`. Đặt > 0 thì trở lại chế độ đếm lượt theo chu kỳ `cycleDays` (30 ngày, từ lượt đầu tiên) như trước. Thêm kênh Live mới → thêm vào `CHANNEL_FEATURE` (kênh lạ bị tính là `teacher`). Phụ đề song ngữ bật trong buổi Hội thoại Live KHÔNG tính là Phiên dịch. Số lượt còn lại: `AppPro.quota(feature)` → `{used, limit, left, resetAt}` (hàm nội bộ `quotaOf`; `limit` theo `limitOf(feature)`) → hiện trên thẻ giáo viên, ô Hội thoại Live, ô Phiên dịch và tab Cá nhân.
- **Luyện thi IELTS & SAT chỉ dành cho PRO**: `LOCKED.exam` + `AppPro.isLocked('exam')` + `AppPro.requirePro('exam')`; chặn ở vỏ (`src/app.js` `examBlocked(url)` trong `WebApp.open`/`mapWebAppUrl`, huy hiệu 👑 ở `src/index.html`) **và** ở trang (`bot/webapp/exam.js` hiện màn khóa + `exam.css`, gọi `AppWebView.pro` của `src/inpage.js`). Không có lượt dùng thử. Van an toàn: biến build `PRO_LOCK_EXAM=0` (→ `app.config.json.pro.lockExam=false`) mở lại cho mọi người. Lưu ý: bản build chưa có `REVENUECAT_ANDROID_KEY`/Google Play thì không ai là PRO → Luyện thi bị khóa với tất cả.
- **Tiếng Anh chuyên ngành (Career English) chỉ dành cho PRO**: `LOCKED.career_english` + `AppPro.isLocked('career_english')` / `requirePro` / `status().careerLocked`; cổng API trong `beforeApi` (`careerApi(url)` so khớp theo đoạn đường dẫn sau khi giải mã, mọi phương thức, đặt TRƯỚC `if (method !== 'POST') return null;`) trả 402 `{ok:false, pro_required:true, feature:'career_english'}`; vỏ app: `src/app.js` `careerBlocked(path)` (`WebApp.open`, `WebApp.onLoad`, `mapWebAppUrl`) và lớp dự phòng ở `AppHost.apiFetch`; trang `career_english.js` tự kiểm tra `AppWebView.pro`. Không có đường FREE; không dùng `billing.is_vip()` làm nguồn PRO. Chi tiết: 4.22.
- Chống reset khi gỡ/cài lại: có máy chủ → đếm theo Android ID; chưa có máy chủ → bản sao `quota.json` trong `eat_persist/` được Google Auto Backup khôi phục (không chặn hẳn nếu người dùng tắt sao lưu Google hoặc xóa dữ liệu app: cần `PRO_QUOTA_URL`).
- Lưu: localStorage `app_pro_quota_v1`, `app_pro_state_v1`; `backup_pack.js` coi `^app_pro_` như khóa bí mật (không xuất/nhập).
- Cấu hình: `tools/build.py write_app_config()` → `app.config.json.pro = {rcKey, entitlement, freeLimit, freeInterp, cycleDays, freeTeacherMin, freeSessionMin, freeInterpMin, lockExam}` từ biến build `REVENUECAT_ANDROID_KEY`, `PRO_ENTITLEMENT`, `PRO_FREE_LIMIT` (0 = không giới hạn), `PRO_FREE_INTERP` (0), `PRO_CYCLE_DAYS` (30), `PRO_FREE_TEACHER_MIN` (4), `PRO_FREE_SESSION_MIN` (4), `PRO_FREE_INTERP_MIN` (4), `PRO_LOCK_EXAM` (1) (workflow Android đã khai báo).
- Máy chủ đếm lượt (`tools/pro-quota-worker`): thêm cột `interp` (DB cũ chạy `ALTER TABLE pro_quota ADD COLUMN interp INTEGER NOT NULL DEFAULT 0;`), `FREE_INTERP=2`, `CYCLE_DAYS=30`; `view` trả `limits`; app gọi `/api/vip/translator/start|end` qua `premium.js` (`TR_START`/`TR_END`) – API cục bộ `translator_start_api`/`translator_end_api` trong `bot/system/live_webapp.py` chỉ trả `{ok:true, session_id}` để vỏ app đếm lượt. Server cũ không biết `interp` → số đếm Phiên dịch trên máy bị reset mỗi lần đồng bộ: nên cập nhật máy chủ cùng lúc.
- Thanh toán: plugin Capacitor `Purchases` (RevenueCat, `@revenuecat/purchases-capacitor` 15.1.0 trong `package.json`) – chỉ dùng khi `Capacitor.isPluginAvailable('Purchases')` và có `rcKey`; quyền PRO = entitlement `pro` đang active. `PLANS` (thứ tự Paywall): `m12` `$rc_annual` 599.000đ (chọn sẵn) → `m3` `$rc_three_month` 199.000đ → `life` `$rc_lifetime` 1.490.000đ (`lifetime: true`; fallback package có `packageType` `LIFETIME`). Mua mọi gói bằng `purchasePackage({ aPackage })`. Gói cũ 1 tháng/6 tháng không còn trong `PLANS` nhưng `PRODUCT_NAMES` vẫn nhận diện để khách cũ thấy đúng tên; entitlement phải giữ các sản phẩm cũ. Entitlement active không có `expirationDate` → `state.lifetime = true`. Dùng thử chỉ hiện khi sản phẩm Google Play có ưu đãi miễn phí (`trialOf` không có giá trị mặc định).
- Hết hạn: `scheduleExpiry()` (gọi trong `emit()`) hẹn giờ theo `state.expires` → `onExpiry()` gọi `Billing.refresh()` rồi `emit()`; lỗi mạng vẫn coi là hết hạn (không tự gia hạn). `AppPro.recheck()` khi về foreground (`visibilitychange` và `Ads.watchAppState`), refresh tối đa 1 lần/5 giây. `AppPro.ready` = đã đọc `app.config.json`.
- `emit()` đồng bộ `Ads.setPremium(isPro())` khi khác. `setPremium(true)` → `Ads.teardown()` (`removeBanner` + `bannerShown=false`, hủy Native); `setPremium(false)` → `Ads.boot()` nếu AdMob chưa khởi tạo (một lần), rồi `Ads.activate()` chuẩn bị lại mọi định dạng. `Ads.start()` lấy `AppPro.isPro()` khi `AppPro.ready`, `ads_premium` chỉ là giá trị tạm khi AppPro chưa sẵn sàng. `AppPro.devGrant/devResetQuota` chỉ chạy ngoài app Android (thử trên trình duyệt).
- Bảng giá, checklist bật thanh toán, chống lách: `docs/PRO_VA_QUANG_CAO.md`.
- Chống lách: đồng hồ một chiều `clock()` (lastSeen, giờ máy chủ khi vừa đồng bộ), `isPro()` trên Android chỉ tin `source ∈ {refresh,purchase,restore,listener}` + `checkedAt` ≤ 3 ngày + có `rcKey`; hoàn lượt ≤ 3/chu kỳ; `SessionTimer` giới hạn buổi miễn phí `freeMin(feature)` phút (postMessage `{type:'app-pro-timeup'}` tới `#waFrame`, `live_teacher.js` lắng nghe và gọi `end()`, 20 s sau `AppHost.closeWebApp()`); `beforeApi` là **async** (app.js `await`).
- Máy chủ đếm lượt tùy chọn: `tools/pro-quota-worker/` (Worker + D1, `POST /v1/quota` action status/consume/refund, `X-App-Key`), cấu hình `pro.quotaUrl/quotaKey` từ `PRO_QUOTA_URL`/`PRO_QUOTA_KEY`; mã máy = SHA-256(`eat-pro-v1|vn.englishcoach.aitutor|` + ANDROID_ID) từ plugin gốc `DeviceIdentity` (`android/.../DeviceIdentityPlugin.java`, đăng ký trong `MainActivity`). Chưa đối chiếu được máy chủ ở lần cài này (hoặc > 2 ngày) → 503 `pro_unverified`. CSP `connect-src` có `https://*.workers.dev`; tên miền khác do `build.py csp_allow_quota()` thêm. `render_privacy()` thêm dòng RevenueCat/máy chủ đếm lượt khi bật. Test: `tools/test_pro_worker.mjs` (trong test_all), `tools/e2e_pro_exploits.py`.

### 4.16b Video thưởng → 1 buổi Gặp giáo viên / Hội thoại Live (thay "tắt quảng cáo 2 giờ")

- Đã bỏ hẳn video thưởng đổi 2 giờ không quảng cáo: không còn `watchForAdFree`, `adFreeLabel`, `armAdFreeEnd`, `rewardAdFreeHours`/`ADS_REWARD_HOURS`, nút `#fAdFree`; `Ads.adFree()` = PRO; `Ads.start()` xóa `ads_free_until` cũ.
- Quảng cáo (`src/ads.js`): `showRewarded(purpose)` → `{status, token}`; chỉ `rewarded` khi có xác nhận phần thưởng (sự kiện Reward hoặc Promise có `amount>0`) **và** quảng cáo đã đóng; `redeem(token)` một lần; `rewardSupported()` = bật quảng cáo + có ad unit Rewarded + Android (hoặc `__ADS_MOCK__`). Dùng khóa toàn màn hình chung (`fullscreen`, `rewardBusy`).
- Quyền (`src/premium.js`): `Tickets` lưu `app_pro_tickets_v1` (khóa `app_pro_*` – không sao lưu), hai loại độc lập `teacher`/`voice`, trạng thái `ready → reserved → used`, tối đa 1 ticket chưa dùng/loại, `reserved` trở về `ready` khi mở lại app, hoàn ticket khi buổi hỏng ngay đầu (cùng điều kiện hoàn lượt). API: `AppPro.tickets.{required, available, grant(feature, token)}` – `grant` chỉ nhận mã do `Ads` phát. Ticket chỉ là điều kiện để bắt đầu một buổi; số buổi (mặc định không giới hạn) và thời lượng (4 phút) do `freeLimit`/`freeInterp`/`free*Min` quyết định (4.16).
- Cổng (`src/app.js` `SessionGate.ensure(feature)`): PRO/không yêu cầu → qua; hết lượt (chỉ khi `freeLimit` > 0) → trang PRO (không phát quảng cáo); còn ticket → qua; còn lại hộp thoại nêu phần thưởng → `Ads.showRewarded` → `AppPro.tickets.grant`. Bridge cho trang: `AppHost.ensureSession/sessionStatus` → `AppWebView.session.ensure/status`.
- Điểm kích hoạt: Gặp giáo viên – chỉ `startCall(t)` trong `teacher_room.js` (khám phá/chọn bài miễn phí, không quảng cáo); Hội thoại Live – `WebApp.open` chặn `voice.html` cho tới khi qua cổng (`voicePass`, `onLoad` chặn điều hướng nội bộ), không chạy xen kẽ trước đó (`navAd`); Start/Ôn tập trong `voice.html` chỉ kiểm tra ticket (phiên mới sau khi ticket đã dùng phải nhận quyền mới).
- Chưa có Server-Side Verification (dự án không có backend nhận callback AdMob) – ticket là dữ liệu cục bộ, cùng mức tin cậy với bộ đếm lượt trên máy.

### 4.17 Luyện thi & Ngữ pháp

- Trang tĩnh độc lập, không có route API mới: `bot/webapp/exam.html` (`/webapp/exam`) và `grammar.html` (`/webapp/grammar`), đăng ký ở `tools/build.py:ROUTE_MAP`, `src/app.js:ROUTES`, `bot/system/live_webapp.py` (trả file). AI gọi thẳng Gemini bằng key trên máy qua `exam_core.js` (`window.EX`), giống `vip.html`.
- Audio TTS gọi thẳng Gemini (`exam_core.js` `ttsCall`, `vip.html` `tts`): **không ghép câu chỉ dẫn vào văn bản cần đọc** (model TTS đọc luôn cả chỉ dẫn). Văn bản chỉ là lời đọc; phong cách là cụm ngắn trong `speech_metadata.style` cho model ≥ 3.8, model cũ không gửi phong cách; model 3.8 từ chối (HTTP 400) thì gửi lại chỉ văn bản. Hội thoại 2 người: model ≥ 3.8 mỗi lượt 1 part có `speech_metadata.speaker`, model cũ dùng dạng `TTS the following conversation between S1 and S2:` + `S1: …`. Audio chữa bài IELTS/SAT đi qua `EX.speakable` (bỏ `**`, `#`, LaTeX → ký hiệu). Test: `tools/e2e_exam_audio.py`.
- `vip.html` chỉ còn phòng giáo viên: không có `teacher=1`/`mode=teacher` → chuyển sang `exam.html`; `mapWebAppUrl` trong `src/app.js` cũng chuyển link cũ.
- API key: tối đa 3 (`KEY_MAX` của bảng `KeySheet` trong `src/app.js` và `MAX_KEYS` trong `api-key.html` – giữ hai số khớp nhau; `appKeys()` và `EX.keys()` cắt `slice(0, 3)`). Không tự xóa key thừa của người dùng cũ – bảng/trang API key cảnh báo.
- Quản lý API key là **bảng trượt của vỏ app** (`KeySheet`; khi chưa có key có nút "🎬 Xem video hướng dẫn" → `KeyVideo`, iframe YouTube `6M6V8qOvMVM` khung 9:16, chỉ tạo khi bấm, đóng là gỡ iframe; `api-key.html` gọi cùng bảng qua `AppWebView.openKeyVideo()`). Trang WebApp mở bảng này bằng `AppWebView.openKeys(tên trang)` → `AppHost.openKeys({from})`; trả `false` (ngoài app) thì trang tự chuyển `/webapp/api-key.html?back=…` như cũ. Bảng đóng sau khi đổi key → vỏ app tải lại trang trong khung.
- `AppHost.openTile('menu:<tên>')` (mới): WebApp mở một mục chat của gia sư (đóng WebApp rồi `Chat.tile`). Chỉ nhận mã khớp `^menu:[a-z_]+$`.
- Chi tiết file/khóa lưu trữ: `context/APP_CODE_MAP.md` Mục 5.4–5.5.

### 4.18 AI Learning Brain – Learning Hub

- Lõi: `bot/system/learning_hub.py` (không import UI, không gọi AI) + `bot/system/learning_hub_web.py` (route `/api/learning/{activity,state,overview,review,report,plan,plan/task,plan/explain,settings}`, đăng ký cuối `live_webapp.add_routes`). Người học luôn là `config.LOCAL_USER_ID`; `chat_id`/`user_id` client gửi bị bỏ qua (trả `ignored_fields`).
- Event chung (`record_activity`): whitelist `source_module/activity_type/skill/outcome/target_type`, điểm giữ thang gốc (`score` bắt buộc kèm `max_score`), `occurred_at` giây (mili giây tự đổi, chỉ nhận 30 ngày qua), metadata whitelist ≤ 2 KB (bỏ khóa audio/token/transcript…). Trùng `event_id` hoặc `(source_module, source_ref)` → `ok + duplicate`, không ghi thêm. Lỗi dữ liệu → 400 `{ok:false,error,message,field}`.
- Nguồn event: chỉ module KHÔNG có bảng SQLite riêng – Ngữ pháp WebApp (`grammar.js record()` + placement, ảnh chụp `grammar_progress_v1` qua `/api/learning/state`), Luyện thi (`exam.js finishExam()` → `EX.learning()` trong `exam_core.js`, sau khi history + review đã lưu; SAT R&W = skill `reading`, Math = skill `math` không phải kỹ năng tiếng Anh). Các module có bảng kết quả sẵn (vocab/grammar chat, nghe, nói, viết, bài học, Teacher Live, 6000 từ `v6_daily`/`v6_progress`) được đọc bằng ADAPTER – không phát event thêm để tránh đếm đôi; không ghi `skill_evidence`/`skill_profile`.
- Client: `bot/webapp/learning_events.js` (`window.LearningEvents`: lưu hàng chờ trước rồi gửi, retry cùng event_id, tối đa 8 lần, 400 → bỏ). Nạp trong `grammar.html`, `exam.html` trước `exam_core.js`.
- Ôn tập tổng hợp (`get_review_queue`): `review_coach.due_counts` (/ontap), `v6_progress` đến hạn, ảnh chụp Ngữ pháp, lỗi/khái niệm teacher_memory mà /ontap không xử lý (→ Gặp giáo viên), `lesson_review_queue` 14 ngày, kỹ năng yếu (`skill_profile` ≥ 3 lần chấm, < 55), IELTS phần band thấp nhất (đề xuất). Mỗi nguồn cô lập lỗi; không đổi lịch SRS/FSRS; deep link chỉ là route đã xác minh: `/webapp/...`, `cmd:/ontap`, `tile:menu:<x>`.
- Kế hoạch hôm nay (`build_daily_plan`): xác định, không cần Gemini; trọng số `PLANNER_WEIGHTS` review 40/weak 30/goal 20/new 10; 3–5 task, dung sai max(2 phút, 10 %); một plan/ngày; gọi lại không trùng; mục mới đến hạn được thêm nếu còn thời lượng, nếu không trả `missing_due`; "Tạo lại" giữ task completed/skipped; task completed không bị đặt lại. Hoàn thành = event của module, bằng chứng adapter (lượt nói/nghe/viết/bài học/ôn 6000 từ/phiên /ontap sau khi tạo task) hoặc người dùng tự đánh dấu (`completed_event_id='manual'`). Mở task chỉ chuyển `in_progress`. Thời lượng/ngày lưu ở `learning_plan_settings` (mặc định đọc `students.daily_minutes` nếu thuộc 10/15/20/30/45/60) – không ghi `students.daily_minutes` hay `user_settings.daily_goal`.
- "Vì sao kế hoạch này?" (`POST /api/learning/plan/explain`): tùy chọn, `ai.generate` với dữ liệu kế hoạch; câu trả lời chứa mã CEFR/con số không có trong dữ liệu → bỏ, dùng câu xác định. Thiếu key/hết quota/offline → câu xác định.
- Hồ sơ năng lực: `skill_profile.score` (0–100, trung bình trượt outcome 85/60/30) – không phải CEFR; confidence `insufficient <2 · low 2–3 · medium ≥4 & ≥2 ngày · high ≥8 & ≥3 ngày`; ẩn điểm khi insufficient; `assessed_level` luôn null (app chưa có placement tổng thể), kết quả kiểm tra ngữ pháp ghi riêng ở `assessments` (phạm vi ngữ pháp).
- Tương thích: `dashboard()` không đổi; `insights()` thêm field `learning` (chỉ đọc). Vỏ app: `LearnHub` trong `src/app.js` (sheet Kế hoạch/Ôn tập/Báo cáo, `#pgHub` ở Tiến độ (`#lPlan/#lReview` ở Học tập đã bỏ), `#ctaToday` mở hoạt động tiếp theo của kế hoạch – không có kế hoạch thì vẫn `menu:lesson`; `#ctaReview` mở Ôn tập tổng hợp). Listener `data-lp`/`data-lp-task` riêng (capture), không đổi bộ delegation chính.
- Test: `tools/test_learning_hub.py` (trong `npm test`), mục cuối `tools/test_pyodide.mjs`, `tools/e2e_learning_hub.py` (trình duyệt). Thiết kế: `docs/AI_LEARNING_BRAIN.md`.

### 4.19 Trang Luyện nói / nghe / viết / Kiểm tra

- Mỗi kỹ năng là một trang WebApp: `bot/webapp/{speaking,listening,writing,quiz}.html|js`, dùng chung `practice_core.js` (`window.PX`), `practice.css`, `exam_core.js` (`EX`), `exam.css`, `learning_events.js`. Mở bằng `SKILL_PAGES` trong `src/app.js` (đường vào: thẻ Học tập `data-tile`, ô Trang chủ, `tile:menu:*` của kế hoạch hôm nay, `AppHost.openTile`, nút trong tin cũ) + `ROUTES` (`src/app.js`) + `ROUTE_MAP` (`tools/build.py`).
- API Python `bot/system/practice_web.py` (đăng ký trong `live_webapp.add_routes`, không VIP): `GET /api/practice/overview`, `POST /tts`, `/speaking/new|evaluate`, `/listening/new|answer`, `GET /listening/history`, `/writing/new|submit`, `/quiz/start|progress|finish`, và `GET /library?skill=`, `POST /open {skill,id,mode}`, `GET /review?skill=&id=`. Đáp án câu nghe chỉ trả sau khi trả lời; đáp án Kiểm tra có trong dữ liệu (tự luyện). Lỗi: `{ok:false,error,message}` theo ngôn ngữ giao diện, không lộ lỗi thô.
- Dữ liệu vẫn nằm ở các bảng cũ (`speaking_turns`, `listening_attempts`, `writing_attempts`, sessions `quiz`), nên Learning Hub dò hoàn thành như trước. **Kho bài không còn nhận mục mới** từ 4 kỹ năng này.
- Không còn ô "Chat với gia sư" / "Đóng vai" ở vỏ app; handler Python (`menu:chat`, `menu:roleplay`, `/chat`, `/roleplay`) giữ nguyên để tin cũ không vỡ, nhưng vỏ app chuyển `menu:chat|roleplay` sang `/webapp/vip?teacher=1&tab=chat|roleplay`.
- **Kho bài**: đề/bài do AI tạo luôn được giữ — nói/nghe/viết ở bảng DB sẵn có (`speaking_challenges`, `listening_lessons`, `writing_challenges` + bảng lượt), bộ Kiểm tra ở JSON `DATA_DIR/practice_state/quiz_sets.json` (24 bộ gần nhất, nhóm theo `base`), ảnh Mô tả hình ảnh ở `DATA_DIR/practice_images/speaking_<id>.bin`; tất cả dưới `DATA_DIR` nên được `worker.js` đồng bộ IDBFS. `open` với `mode=resume|redo`: làm lại KHÔNG gọi AI (dùng lại đề/audio/ảnh); nghe tiếp tục không được gọi `start_listening_attempt` trên lượt đang `active` (nó đặt lại `current_index`). Lượt làm lại chưa làm gì không đổi trạng thái `done` của bài. Back không hỏi xác nhận: tự lưu rồi thoát.
- Test: `tools/test_practice_web.py` (165), `tools/e2e_practice.py` (74), `tools/e2e_speaking_menu.py` (31), `tools/e2e_back_button.py`. Chi tiết DOM/luồng: `APP_CODE_MAP.md` mục 5.6.

### 4.20 Đa ngôn ngữ (i18n) – giao diện tách khỏi ngôn ngữ giải thích

- Ba khái niệm tách riêng: **ngôn ngữ giao diện** (`ui`), **ngôn ngữ giải thích** của gia sư (`support`, mặc định = `ui`), **ngôn ngữ đích** luôn là English (`registry.json → target`). Đổi giao diện không đổi nội dung tiếng Anh của bài học.
- Nguồn chuỗi: `bot/i18n/registry.json` (40 locale: `code, native, english, script, dir, status, fallback, voice, aliases`; `default: en`) + `bot/i18n/<locale>/app.json` (vỏ app, hướng dẫn, `inpage`) và `bot.json` (Python). `vi` là bản gốc; khóa dạng `ns.hàm.slug` sinh từ câu tiếng Việt. Một giá trị có thể là object số nhiều `{one, few, many, other…}` (CLDR).
- Trạng thái thật: 17 locale `full` (vi, en, es, pt-BR, fr, de, it, ja, ko, zh-Hans, zh-Hant, id, th, tr, ru, ar, hi) đủ mọi khóa; 23 locale `partial` chỉ có bộ lõi 55 chuỗi `app.json` (chọn ngôn ngữ, thanh điều hướng, Trang chủ), phần còn lại theo `fallback` (pt-PT → pt-BR → en, còn lại → en). Bảng chọn ngôn ngữ ghi "dịch một phần" cho locale không `full`. Không bao giờ fallback về tiếng Việt.
- JS: `src/i18n.js` → `window.AppI18n` (`t, fmt, plural, dir, chain, match, setUi, setSupport, reset, onChange`). Lưu lựa chọn ở localStorage `app_lang` `{ui, support, v, seen}`; `auto` = theo `navigator.languages` (zh-TW/HK/MO → zh-Hant, iw → he, nb/nn → no). Mỗi file JS có `const Lx = (k, v) => window.AppI18n.t(k, v)`; mảng/object hằng dùng `Lx.map(...)` với chuỗi `'@@khóa'` (dịch lười). `{support_lang}`/`{ui_lang}` tự điền. `<html lang/dir>` cập nhật theo ngôn ngữ (RTL: ar, he, fa, ur). `index.html` có chữ mặc định tiếng Anh + `data-i18n` / `data-i18n-attr`.
- Lưu trữ: SQLite `user_settings.language` = ngôn ngữ giao diện, `user_profiles.native_language` = ngôn ngữ giải thích (ghi bởi `app_runtime.set_locale`); `students.explanation_language` chỉ giữ `vi`/`en` cho tương thích; `students.language_support` là chế độ Support/Balanced/Immersion, không phải ngôn ngữ; `set_profile()` không ghi các trường ngôn ngữ. Không coi mặc định `'vi'` cũ trong SQLite là lựa chọn của người dùng.
- Nâng cấp từ bản cũ: không onboarding lại; chưa có `app_lang` = chưa chọn → theo điện thoại; `LangSheet.upgradeNotice()` (`src/app.js`) hiện hộp báo một lần khi ngôn ngữ nhận được khác `vi`. Tổng quan cho người bảo trì: `docs/MULTILINGUAL_ARCHITECTURE.md`.
- WebApp: `src/inpage.js` dùng `window.parent.AppI18n` của vỏ app, đặt `lang/dir` cho trang và phát `app-lang` khi đổi ngôn ngữ.
- Trang WebApp đã dịch (GĐ7 đợt 1–2): `quiz`, `listening`, `speaking`, `writing`, `api-key`, phần dùng chung `exam_core.js` + `practice_core.js` (khóa `wp.*`, `qz.*`, `ls.*`, `sp.*`, `wr.*`, `ak.*`); trang vẽ lại màn đầu khi nhận `app-lang`. Tên chủ đề Kiểm tra dịch lúc hiển thị theo `topic`, CSDL vẫn lưu `label` tiếng Việt. Thông báo và tiêu đề mặc định của `practice_web.py` lấy qua `_t()` (namespace `app`); CSDL vẫn lưu tiêu đề tiếng Việt của đề Mô tả hình ảnh, chỉ dịch khi trả về. Luyện thi (`exam.js`, `exam_ielts.js`, `exam_sat.js`, `exam.html`, khóa `ex.*`) đã dịch ở đợt 12; prompt gửi AI của trang vốn là tiếng Anh, các trường `_vi` trong JSON AI chỉ là tên lịch sử, giọng đọc `V.vi` giữ nguyên. Tiêu đề/chi tiết lịch sử Luyện thi lưu theo ngôn ngữ lúc tạo. Ngữ pháp (`grammar.js`, `grammar.html`, khóa `gr.*`) và dữ liệu `teacher_grammar.js` (khóa `gd.*`, trường là getter; `teacher_room.js` dựng chỉ mục tìm kiếm `GINDEX` theo ngôn ngữ lúc nạp) đã dịch ở đợt 13. Dữ liệu chủ đề giáo viên `teacher_topics.js` (116 chủ đề, 12 nhóm, 4 mục đặc biệt; khóa `td.*`, trường `vi/d/g/p` là getter, thiếu khóa thì giữ chuỗi tiếng Việt gốc; vai `r` gửi AI giữ tiếng Anh; `teacher_room.js` dựng chỉ mục tìm kiếm theo ngôn ngữ lúc nạp) đã dịch ở đợt 14, hoàn tất bước 3.4. `Chưa có key`/lỗi AI trong `exam_core.js` ném mã (`no key`, `AI_*`), chỉ `EX.friendly` đổi ra câu hiển thị.
- CSS các trang WebApp và 6000 từ dùng thuộc tính logical (`margin-inline`, `inset-inline`, `text-align:start`); riêng phần tử căn giữa bằng `left:50%` giữ nguyên.
- Python: `bot/system/i18n.py` – `tr(key, **vars)`, `ltr()` (LazyText, dùng cho hằng cấp module, phải `str()` trước khi ghi SQLite/JSON), `set_locale(ui, support)` (vỏ app gọi RPC `set_locale` khi boot và khi đổi), `enum_label/stored_enum` (CSDL vẫn lưu giá trị tiếng Việt cũ của `goal`, `correction_mode` – chỉ dịch khi hiển thị), `packed/unpack` (task kế hoạch lưu khóa + biến trong `target_json['i18n']`, dựng lại theo ngôn ngữ lúc đọc). Không có `set_locale` thì Python mặc định `vi` (giữ tương thích test cũ).
- Build: `tools/build.py build_i18n()` chép `bot/i18n/**` sang `www/i18n/` và đưa vào `bot.zip` (`bot/i18n/`). `app.json` trong `bot.zip` chỉ giữ các khóa có tiền tố `PY_APP_PREFIXES`: Python dùng khóa `app` mới ngoài các tiền tố này thì phải thêm tiền tố (`test_i18n.py` kiểm tra). Ngược lại, `bot.json` không chép sang `www/i18n/`; riêng các khóa có tiền tố `WEB_BOT_PREFIXES` (hiện chỉ `bot.situations.*` – tên 200 tình huống của danh mục `situations.py`) được **gộp vào `www/i18n/<locale>/app.json` lúc build** để WebApp dịch được (nguồn duy nhất vẫn là `bot.json`, không chép tay sang `app.json`).
- Tình huống bài học (`lesson.situation`): bài dùng danh mục lưu chữ tiếng Việt gốc (dữ liệu, giữ nguyên để khớp `situation_id`, Kho bài `_validate` và độ phủ); **không hiển thị trực tiếp**. Khóa dịch suy ra từ `situation_id` (`<3 chữ nhóm>_<NN>_<slug>_s<NN>` → `bot.situations.<nhóm>.<NN>`; JS `lesson_view.situationKey`, Python `situations.situation_key/situation_english`). Bài AI tự chọn bối cảnh (`open_context`) viết `place/situation/situation_context` bằng tiếng Anh + `situation_label` bằng ngôn ngữ giải thích (`vip_lesson.repair_and_validate` giữ ≤ 120 ký tự, bỏ khi bài dùng danh mục). Prompt bài dùng danh mục kèm dòng nghĩa tiếng Anh của tình huống và `Situation context` tiếng Anh để AI không bị kéo sang tiếng Việt.
- Hội thoại AI Live: `voice.html` dùng khóa `vl.*`; lỗi mở micro từ `live_teacher.js` mang `err.mic=true` (không dò chữ trong thông báo). thông báo của `live_translator.js` (phụ đề trong màn này) dùng khóa `lc.*` (một số dùng chung `tl.e_*`); prompt dịch gửi AI giữ nguyên.
- Phiên dịch Live: `translator.html` và thông báo của `live_interpreter.js` dùng khóa `tl.*`; tên ngôn ngữ hiển thị bằng `Intl.DisplayNames` theo ngôn ngữ giao diện (vi dùng bảng `LANGUAGES`). Trạng thái micro/phiên lưu dạng mã, chỉ dịch lúc vẽ. Thông báo lỗi của `live_webapp.py` dùng khóa `bot.live_web.*`; giá trị lưu và chỉ dẫn gửi AI giữ nguyên.
- Gặp giáo viên: `vip.html?teacher=1` dùng khóa `tc.*`, `teacher_room.js` dùng `rm.*` (cần `window.AppI18n`; tên giai đoạn `rm.phase_<mã>`). `/api/vip/access` trả thêm `goal_label`, `correction_label` để hiển thị; prompt vẫn dùng giá trị gốc. `live_teacher.js` dùng `lt.*` (`LiveLevel.LEVELS[].name/short/hint` là getter, `vi` vẫn là khóa % ngôn ngữ giải thích); `teacher.py` dùng `bot.teacher.*`, gọi `i18n.tr` lúc tạo câu. Nội dung chủ đề/ngữ pháp (`teacher_topics.js`, `teacher_grammar.js`) đã dịch ở đợt 13–14.
- `hoc_homnay.html` dùng khóa `hh.*`; tên tab/nút phải trùng nhãn `[[...]]` trong `guide.sections`. `lesson_view.js` dùng khóa `lv.*` (cần `window.AppI18n`; tên phần trùng chuỗi lộ trình trong `guide.sections`). `taobai.html` dùng `hh.*` + `tb.*`. `vip_lesson_core.js` dùng khóa `vc.*` (bắt buộc có `window.AppI18n`; `KIND_VI`, `STEPS[].label` là getter theo ngôn ngữ hiện tại); lời hướng dẫn tự động tiếng Việt là dữ liệu bài `vi`, không dịch. Thông báo máy chủ của bài học AI và Kho bài học dùng `i18n.tr('bot.lesson_web.*')`, gọi lúc xử lý yêu cầu (không đặt ở cấp module); `image_error` được lưu theo ngôn ngữ giao diện lúc lỗi.
- Khóa gắn bằng `data-i18n` / `data-i18n-attr` hiển thị dạng chữ thuần: không viết `&amp;` hay thẻ HTML trong bản dịch (chỉ `data-i18n-html` hoặc `innerHTML` mới được). `AppI18n.lazy()` dịch cả object tạo trong iframe WebApp (khác realm).
- Quy tắc dịch: giữ nguyên placeholder `{x}`, thẻ HTML, số `**`, nhãn nút `[[...]]` trong hướng dẫn phải trùng nhãn giao diện của chính ngôn ngữ đó; tên riêng giữ Latin (English AI Tutor, English Coach AI, Lily, Leo, AI Live, Speaking Coach); câu thoại tiếng Anh của bot giữ English. Dịch do Claude làm, không gửi nội dung ra dịch vụ dịch máy.
- **Prompt AI theo ngôn ngữ giải thích (GĐ4, đã làm):** mọi prompt lấy ngôn ngữ từ MỘT hàm `language.language_context(student)` → `{ui, ui_name_en, support, support_name_en, support_native, support_dir, support_voice, target:'en', mode, l1_profile}` (`support` = `i18n.support()` do vỏ app đặt qua `set_locale`). Không còn "Vietnamese learner"/"explain in Vietnamese" cứng trong prompt; câu tiếng Việt chỉ còn ở hồ sơ L1 `vi` và chuỗi giao diện.
  - Khối chung `language.prompt_block(student, ctx)` ("LANGUAGES …": đích English, giải thích bằng `support_name_en`, field `*_vi` là tên lịch sử, giọng điệu/xưng hô, ghi chú khi giao diện ≠ giải thích, chế độ hỗ trợ, không phiên âm bằng chữ bản ngữ, khó khăn điển hình của người nói L1 – chỉ là xu hướng). Hàm phụ: `learner_phrase`, `mode_line`, `l1_style`, `cause(key)`, `goal_en`/`correction_en` (CSDL vẫn lưu giá trị tiếng Việt cũ, prompt gửi tiếng Anh), `lesson_prompt/feedback_prompt/roleplay_prompt/quiz_prompt/vocab_prompt` (có bản English-only khi support = en).
  - Hồ sơ L1: `bot/i18n/l1/<code>.json` cho 17 ngôn ngữ nhóm 1 (`language_en, register, persona, grammar[], pronunciation[], vocabulary[], teaching[], causes{}, level_examples{}`); `en` = "chưa biết L1" (không có ghi chú L1). Biến thể vùng (pt-PT…) dùng ghi chú của gốc nhưng bỏ register/persona/ví dụ; ngôn ngữ nhóm 2 → hồ sơ chung (`generic: true`), không bao giờ mượn hồ sơ `vi`. Thư mục `l1` vào `bot.zip`, không chép sang `www/i18n` (JS không dùng).
  - Hợp đồng dữ liệu giữ nguyên: tên field JSON `*_vi` (`teacher_message_vi`, `explanation_vi`, `meaning_vi`, `prompt_vi`, `study_guide_vi`…) không đổi, nội dung viết bằng ngôn ngữ giải thích; bài sinh mới có thêm `support_lang` (`lesson_factory`, `vip_lesson`, phản hồi `practice_web`, `teacherPrompt` của `vip.html`). Bài cũ không có trường này = `vi`. `learner.claim_random_shared_lesson(..., support_lang=)` ưu tiên bài kho cùng ngôn ngữ, hết thì lấy bài khác. Kho câu hỏi Kiểm tra theo ngôn ngữ: `language.bank_key(key)` (`vi` giữ khóa cũ, khác → `key@<code>`).
  - Loại lỗi: prompt yêu cầu `l1_interference`; `teacher_memory.ERROR_ALIASES` đổi về giá trị đã lưu `vietnamese_interference` (enum CSDL không đổi).
  - WebApp: `vip.html` (`SUP()/SL()/LP()` đọc `AppI18n.support()`), `exam_core.js` (`EX.lang()`, `EX.langNote()`), `grammar.js` (giải thích AI lưu `grammar_why_<id>` cho `vi`, `grammar_why_<id>@<code>` cho ngôn ngữ khác), `vip_lesson_core.js` (bài không phải `vi` thiếu hướng dẫn AI → không chèn câu hướng dẫn tiếng Việt), `live_teacher.js` (`levelMix` theo ngôn ngữ giải thích).
- Giọng đọc (GĐ6): `registry.json` có `voice` và `spoken` (nhãn đọc "Bước n", "Thử thách cuối bài"). Lời giải thích của bài học đọc theo `lesson.support_lang` (thiếu = `vi`), hội thoại giữ `en-US`; vẫn 1 request TTS/bài (hội thoại 2 người: giọng nam/nữ riêng, xem 4.10). `tts.synthesize_support` (tên cũ `synthesize_vietnamese` là bí danh). Gợi ý căn timeline = ngôn ngữ các đoạn + `en-US`. `inpage.js` lùi giọng khi máy thiếu (đúng mã → ngôn ngữ chính → `en-US`).
- Phiên dịch Live: cặp mặc định `{support_lang}` ⇄ English (`config.live_interpreter_pair`; `LIVE_INTERPRETER_LANG_A/B` ghi đè). Phụ đề chữ (`live_translator.js`) cũng theo ngôn ngữ giải thích; chiều nói đoán theo hệ chữ/dấu/từ tiếng Anh thông dụng. Ngôn ngữ giải thích là English thì giữ Anh ⇄ Việt.
- Tình huống nhập vai: `situations.py` giữ tiêu đề tiếng Việt làm dữ liệu (kho bài `lesson_factory`, khóa `place_id`/`situation_id` không đổi); mỗi tình huống có `title_key` (`bot.situations.<nhóm>.<nn>`), hiển thị qua `situation_title(item, lang)` và `group_name(key, lang)` (`bot.situations.g.<nhóm>`). `roleplay.py` hiện theo ngôn ngữ giao diện, prompt gửi AI dùng bản `en`, lời dẫn đọc theo ngôn ngữ giải thích.
- Mô tả hình ảnh: 16 cảnh trong `practice_web.PICTURE_SCENES`; `_scene_text()` trả cảnh và nghĩa từ gợi ý theo ngôn ngữ giải thích từ khóa `bot.picture.sNN` / `bot.picture.sNN.wM` (`vi` dùng dữ liệu gốc; ngôn ngữ nhóm 2 lùi về `en`: mô tả và giải nghĩa tiếng Anh). Cảnh không nằm trong danh sách (đề cũ) vẫn hiện tiếng Anh, nghĩa trống.
- Hồ sơ học viên: CSDL vẫn lưu `goal`/`correction_mode` tiếng Việt (kể cả mặc định `Giao tiếp tiếng Anh`, đã có trong `i18n.LEGACY_ENUMS`). `app_runtime.profile_settings()` trả thêm `keys: {goal, correction}` (mã trung lập); màn Cá nhân (`renderSettings` trong `src/app.js`) hiển thị và chọn theo `keys`, không so chuỗi tiếng Việt với nhãn đã dịch. Thông báo của `learning_hub_web.py` (`bot.hub.*`), lỗi audio bài học (`bot.audio.*`), câu hỏi ôn từ giáo viên Live tạo (`bot.memory.*`, theo ngôn ngữ giải thích) và lỗi thiếu model Live (`bot.live.no_model`) đi qua catalog.
- Giá PRO: trên máy thật giá lấy từ Google Play (`priceString`, đúng tiền tệ vùng); khi chưa có dữ liệu cửa hàng hiện giá gốc VND định dạng theo ngôn ngữ giao diện (`AppI18n.fmt.number`). Ngày giờ ở `premium.js`, `ads.js` dùng `AppI18n.fmt.date/time`, không còn `'vi-VN'` cứng.
- **6000 từ theo ngôn ngữ (GĐ5, đã làm):**
  - Giao diện 6000 từ (WebApp `modules/*` + chat `commands/vocab6000.py` + thông báo của `system/vocab6000*.py`) dùng khóa `v6.*` (`app.json`) và `bot.*` (`bot.json`).
  - `vi` dùng thẳng dữ liệu sẵn (`meaning_vi`, `example_vi`, `name_vi`…), không gọi AI, không ghi đè. Ngôn ngữ khác: `bot/system/vocab6000_l10n.py` tạo bằng Gemini khi cần, tối đa 20 mục/lượt, cache SQLite bảng `v6_l10n(lang, item, version, data, created_at)`; `item` = mã từ hoặc `t:<sha1>` cho tên chủ đề/câu/ghi chú, `version` = `topics.json.version`. Không đụng `v6_progress`/SRS/ID. Giới hạn `VOCAB6000_L10N_PER_HOUR` (120), tính vào lượt AI của người dùng.
  - API `/api/v6/l10n` (GET: cache + `sounds` khó theo hồ sơ L1; POST `{words, texts, lang}` tạo thêm; POST `{clear: true, lang}` xóa cache). WebApp `modules/l10n.js` (`L10n.meaning/label/name/line/note/ensure/gloss/clear`).
  - Fallback khi chưa có cache/không có key/offline: tên chủ đề – nhánh hiện tiếng Anh; nghĩa hiện "chưa có nghĩa"; bài tập cần nghĩa đổi sang nghe/chép; không hiện tiếng Việt thay thế. Từ, IPA, ví dụ tiếng Anh giữ nguyên; không phiên âm bằng chữ bản ngữ.
  - Giới hạn: tìm theo nghĩa chỉ quét nghĩa đã cache; chuỗi đã lưu trong lịch sử (tên nhánh ở Tái tạo Mindmap, báo cáo tuần/giải thích lỗi đã lưu) giữ ngôn ngữ lúc tạo.
  - Test: `tools/test_v6_l10n.py` (test 6: fr → ja → fr dùng lại cache, tiến độ không đổi; test 8: offline; `l10n.js` chạy thật qua node).
- Test GĐ4: `tools/test_language_context.py` (trong `npm test`) – `language_context`, hồ sơ L1, prompt fr/fr, ja/en, vi/fr/ja/ko/es khác nhau thực chất (không chỉ lời chào), `build_context`, `levelMix`/`EX.lang` chạy JS thật.
- Test: `tools/test_i18n.py` (registry, catalog đủ khóa/placeholder/thẻ, không lẫn tiếng Việt, tr/fallback/enum/LazyText/số nhiều), `tools/test_i18n.mjs` (chạy `src/i18n.js` thật: nhận ngôn ngữ máy, chọn tay được giữ khi mở lại, fallback, RTL, định dạng số). JS test cắt đoạn mã từ `app.js` dùng `tools/i18n_stub.mjs` để có `Lx`/`AppI18n` tiếng Việt.

### 4.21 Thư viện bài học cộng đồng (Cloudflare R2 + D1 + Worker)

- Mục đích: nội dung học do AI tạo được đưa vào thư viện của **đúng ngôn ngữ giải thích** để người học cùng ngôn ngữ dùng lại, không phải tạo lại bằng AI. Tùy chọn: build không có `COMMUNITY_LIBRARY_URL` → `AppCommunity.enabled()` = false, tab Cộng đồng báo "chưa bật", mọi bài chỉ lưu trên máy (local-first, không đổi hành vi cũ).
- Máy chủ: `tools/community-library-worker/` (Worker riêng, không đụng `tools/pro-quota-worker/`). **Mỗi ngôn ngữ một thư viện riêng (từ 15/12/2026):** mỗi bài (`master_lessons`, ảnh `master_assets`, audio `localized_audio`) thuộc đúng thư viện `source_support_lang` lúc tạo; search/lesson/manifest/audio/`POST /v1/library/{locale}/random` chỉ trả bài của thư viện đó (thư viện khác → `not_found`); không còn bản dịch giữa các ngôn ngữ (API `…/localization` đã bỏ, `localized_lessons` chỉ còn dữ liệu cũ đã gỡ); trùng nội dung (hash/simhash) chỉ xét trong cùng thư viện. Nghĩa 6000 từ `localized_vocab` ≤ 6.000/locale. Locale lấy từ `bot/i18n/registry.json` (`gen_locales.mjs` → `src/locales.js`). Migration `0002_locale_libraries.sql` giữ dữ liệu cũ: bài cũ vào thư viện của người tạo, bản dịch + audio của bản dịch bị gỡ, tính lại quota. Chi tiết, khóa R2, mã lỗi, ngân sách, triển khai: `tools/community-library-worker/README.md`.
- Ngân sách: `MIN(R2_LIBRARY_BUDGET_BYTES=8 GB, 10 GB − OTHER_R2_USAGE_BYTES − 2 GB)`; chia ngăn theo ngôn ngữ (khóa `locale:{code}`, chứa mọi thứ của thư viện đó): vi 1 GB, 16 ngôn ngữ `full` khác 350 MB, 23 ngôn ngữ `partial` 50 MB (tổng 7,75 GB; `LOCALE_BUDGET_*`, `LOCALE_CAPS` `{locale: bytes}`); quota CEFR tính riêng từng thư viện (`count:{locale}:{type}:{cefr}`, `src/config.js`); D1 dừng ghi ở 350 MB hoặc 80.000 lượt ghi/ngày. Đặt chỗ nguyên tử trong D1 (`library_reservations`, trigger `library_quota_guard`), upload qua `PUT /v1/library/upload/{id}` kiểm SHA-256 + magic bytes; cron 30 phút đối soát (đặt chỗ hết hạn, object mồ côi, số byte đo được). Không retry khi hết quota.
- Dedup: `content_hash` (SHA-256 JSON chuẩn hóa) + simhash 64-bit trên nội dung tiếng Anh (hamming ≤ 3); thuật toán giống hệt ở `src/util.js` (Worker) và `community_library.py` (`test_community_library.py` so sánh).
- Bí mật: chỉ trên Cloudflare (`INSTALL_SALT`, `ADMIN_TOKEN`, tùy chọn `CF_ACCOUNT_ID`/`CF_API_TOKEN` chỉ đọc Analytics). App chỉ có URL; nhận diện bằng mã cài đặt ngẫu nhiên `app_cl_install_v1` (Worker lưu SHA-256 có muối). `/v1/admin/*` chỉ xác thực phía máy chủ bằng `ADMIN_TOKEN`. `backup_pack.isSecretKey` loại `app_cl_*` khỏi bản sao lưu.
- Chia sẻ: **luôn bật, không hỏi** (quyết định 15/12/2026). `AppCommunity.consent()` và `community_library.consent()` luôn `granted`; đã bỏ `setConsent`, `CommunitySheet`, công tắc `#fCommunity`, `/api/community/consent`; Cá nhân → Dữ liệu & quyền riêng tư chỉ còn dòng thông tin. Mục `local_only` cũ được đưa vào hàng chờ một lần (`community_meta.always_share_v1`). Chính sách quyền riêng tư (`render_privacy`, `docs/privacy-policy.md`, website) và khai báo An toàn dữ liệu trên Play Console phải nói rõ nội dung AI luôn được gửi.
- Không bao giờ gửi: lịch sử chat, Live, ghi âm/giọng/transcript của người học, bài viết của người học, sửa lỗi, điểm, nhận xét, tiến độ, hồ sơ, API key, credentials, dữ liệu nhận dạng. `community_library.strip_personal` (`DROP_KEYS`), `redact_mail` (email trong nội dung AI – thường là email bịa trong bài, ví dụ bài báo cáo sự cố – được thay bằng `contact@example.com` thay vì chặn cả bài), `private_hits` (email thật, key Gemini/OpenAI/Groq, token, tên người học từ CSDL – bỏ qua tên mặc định khi người học chưa đặt tên, lấy từ `app.app_keys.ban` của mọi catalog qua `placeholder_names()`, vì "Bạn"/"You" xuất hiện trong mọi bài; `personal_plan` bị bỏ khỏi bài chia sẻ) và `practice_doc` (chỉ đề bài/câu hỏi AI) chặn ở app; Worker kiểm lại `privateHits`.
- Python (`bot/system/community_library.py`, `community_web.py`): bảng `community_items` (hàng chờ local-first: `sync_pending`, `published`, `duplicate`, `rejected`, `quota_full`, `failed`, `not_eligible` (`local_only` chỉ còn ở dữ liệu cũ); backoff 1 phút → 1 ngày, tối đa 6 lần; `rate_limited` +1 giờ, `daily_limit` → sang ngày UTC, `paused` +6 giờ; cột `audio_status/audio_attempts/audio_next_retry` cho hàng chờ audio nghe) và `community_meta`; cột `shared_lessons.cloud_master_id/cloud_sync_status/content_version/library_locale/asset_manifest_version` (chỉ thêm). Điểm đưa nội dung vào hàng chờ: `lesson_factory` (bài kho), `practice_web` (nói/nghe/viết/quiz), `vocab6000_l10n.ensure`, WebApp `CommunityLib.offerLesson` (bài học AI, Xưởng tạo bài; gửi kèm `lesson.support_lang` để bài vào đúng thư viện) và `CommunityLib.offerMissing` (bài cũ chưa chia sẻ). API `/api/community/{state,outbox,outbox/result,audio_outbox,audio_outbox/result,enqueue,retry,downloaded,items,check,vocab/import,image}`; thông báo `i18n.tr('cl.*', _ns='app')` (tiền tố `cl.` trong `PY_APP_PREFIXES`). `ensure_schema` nhớ theo đường dẫn DB (đổi DB trong test vẫn tạo bảng).
- Vỏ app: `src/community.js` → `window.AppCommunity` (client mạng duy nhất tới Worker: `api.search/lesson/manifest/master/publishMaster/random/vocabGet/vocabPublish/report/quota/contributeImage/publishAudio/countDownload/blob`; đồng bộ 25 giây sau khi sẵn sàng rồi 10 phút/lần và khi có mạng lại: hàng chờ bài trước, rồi hàng chờ audio nghe (mp3 base64 từ Python → `publishAudio`); ảnh vẽ lại qua canvas để bỏ EXIF, ≤ 1280 px WebP/JPEG; WAV gọn về 16 kHz mono vì WebView không có bộ mã hóa Opus). `AppHost.community` (`state`, `call(name)` chỉ cho tên trong `AppCommunity.api`, `sync`) ⇄ `src/inpage.js` `AppWebView.community`. `app.config.json → community.url` do `tools/build.py` ghi từ `COMMUNITY_LIBRARY_URL` (chỉ https), CSP tự thêm tên miền riêng, `render_privacy()` thêm dòng thư viện cộng đồng.
- WebApp: tab "🌍 Cộng đồng" trong Kho bài (`hoc_homnay.html`, `bot/webapp/community_lib.js` → `window.CommunityLib`): chỉ hiện thư viện của ngôn ngữ giải thích hiện tại (`AppI18n.support()`), tìm kiếm FTS + lọc loại/CEFR/có audio/có ảnh/thiếu tài nguyên; thẻ bài hiện ảnh thật qua `cover_url` của kết quả tìm kiếm (tải lười, IntersectionObserver); xem, tải về (lưu vào IndexedDB như bài `cl_{master_id}_{locale}`, học được ngoại tuyến), bổ sung ảnh theo ô (`already_filled`, không ghi đè), báo cáo. Bài tải về dùng nguyên nội dung của thư viện (không dịch); audio máy tạo cho bài tải về được đăng lại cho cùng thư viện. Bài tải từ thư viện (`cl_…`) không có job VIP trong Python, nên "Tạo lại ảnh" gọi `POST /api/community/image` (`community_web.image_api`: prompt từ `vip_lesson.fallback_image_prompt`, Cloudflare Workers AI như ảnh bài thường, trả base64) thay cho `/api/vip/lesson/image`. Bài của chính người tạo: khi mục `vip:<jobId>` đã `published`, `CommunityLib.pushOwnAssets` (không hỏi) (gọi lúc hiện "Bài học của tôi", sau khi tạo ảnh hoặc audio xong) đưa ảnh của họ lên ô `cover_image` và audio lên kho audio của `support_lang` gốc; đánh dấu `lesson.community.own_image` và `communityAudioId` để không gửi lại. "Bài học của tôi" có huy hiệu trạng thái + nút Chia sẻ / Đồng bộ lại; huy hiệu "Riêng tư ⓘ" (`not_eligible`) bấm được để hiện lý do (`CommunityLib.whyText`: `cl.why_personal/secret/email/other`) kèm nút "Kiểm tra lại" (`cl.recheck`); bài tạo trước bản có thư viện (chưa có dòng `community_items`) được `CommunityLib.offerMissing` tự đưa vào hàng chờ khi mở "Bài học của tôi" (nút "Chia sẻ bài này" vẫn còn để làm tay). `/api/community/enqueue` trả 200 với `eligible` + `reason` khi bài không đủ điều kiện; `enqueue` thay dòng `not_eligible` cũ khi bài đã hợp lệ. Kho bài: thiếu ảnh không chặn xuất bản (`staged_asset_kind` = `main_noimage`, `shared_lesson_assets_ready` chỉ cần audio main).
- Luyện nghe ↔ thư viện: bấm "Nghe bài mới" → `GET /api/practice/listening/cloud` (ngôn ngữ giải thích + id cộng đồng đã có trên máy, `learner.listening_cloud_ids`) → Worker `random` (bài chưa luyện của đúng thư viện + trình độ, ưu tiên bài có audio) → tải mp3 → `POST /api/practice/listening/import` lưu vào `listening_lessons` (`cloud_master_id`, `support_lang`, file mp3 + `.profile` để không tạo lại giọng) và mở luyện ngay. Không còn bài/lỗi → AI tạo (`/listening/new`), bài mới vào hàng chờ, audio mp3 gửi sau khi bài được xuất bản (`audio_due`); bài tải về thiếu audio thì máy tạo giọng rồi góp lại. Gửi audio không bao giờ bị bỏ vĩnh viễn vì lỗi tạm: `rate_limited`/`paused`/`daily_limit` chỉ hẹn lại, `pending_review`/`not_found` thử lại theo backoff, chỉ lỗi nội dung/quota mới dừng; migration `audio_retry_v2` đặt lại bài cũ; `syncOnce` chạy bước audio riêng sau hàng chờ bài. Bài nghe trên máy cũng tách theo ngôn ngữ (`claim_unseen_listening_lesson`/`find_similar_listening_lesson` lọc `support_lang`; bài cũ chưa có nhãn được gán ngôn ngữ hiện tại một lần) và bài nghe cũ chưa chia sẻ được đưa lên một lần (`offer_existing_listening`).
- Trạng thái xác minh: test cục bộ đạt (`test_community_worker.mjs` với D1 = `node:sqlite`, R2 trong bộ nhớ; `test_community_client.mjs`; `test_community_library.py`; ca thiếu ảnh trong `test_lesson_single_audio.py`; `e2e_community.py` trên Chromium headless với Worker cục bộ, trang `hoc_homnay.html` nạp riêng – CSP của trang được bỏ qua vì trong app thật `community.js` chạy ở vỏ app; `test_practice_web.py` + `browser_test_listening_cloud.js` cho luồng Luyện nghe; migration 0002 chạy thử trên SQLite với dữ liệu kiểu cũ). Worker đã được chủ tài khoản deploy và có dữ liệu thật; **migration 0002 CHƯA chạy trên D1 thật, bản thư viện theo ngôn ngữ CHƯA thử trên APK/máy thật**, GraphQL `r2StorageAdaptiveGroups` CHƯA XÁC MINH, bản dịch `cl.*` chưa được người bản ngữ duyệt.

### 4.22 Career English – Tiếng Anh chuyên ngành (chỉ PRO)

- Mục đích: học tiếng Anh theo nghề (16 ngành + nghề tự nhập) bên trong app; không đăng nhập mới, không thanh toán mới, không máy chủ riêng. Tài liệu đầy đủ: `docs/CAREER_ENGLISH.md`.
- Python (`bot/system/`): `career_catalog.py` (danh mục ngành/chuyên môn/vai trò/tình huống, `CATALOG_VERSION`, mở rộng bằng `DATA_DIR/career_catalog_extra.json`), `career_english_ai.py` (prompt + validator + `ask` có sửa lỗi tối đa 2 lần, `ai_usage`, 9 tiêu chí, `SCOPE_RULES`/`SCOPE_FORBIDDEN`), `career_english.py` (lưu trữ + nghiệp vụ), `career_english_audio.py` (chọn giọng theo giới tính, nhóm ≤ 2 người nói, nối WAV, `audioTimeline`), `career_english_web.py` (route; đăng ký trong `live_webapp.add_routes`; người dùng luôn là `_current_user()`).
- SQLite chính (`learner.db()`): bảng `career_english_{meta,profiles,courses,modules,lessons,progress,attempts,terms,reviews,localizations,daily,sessions}`, `CREATE … IF NOT EXISTS` idempotent, đi theo sao lưu `.db`/`.eatbackup`; audio bài là cache `DATA_DIR/career_audio/<lesson_id>.wav`. Không lưu API key. Hết hạn PRO không xóa/reset dữ liệu.
- Luồng: hồ sơ nghề → kiểm tra đầu vào (tùy chọn, `official:false`) → outline lộ trình (chỉ khung module/bài) → nội dung **một bài** chỉ tạo khi mở bài → nói/viết/nhập vai chấm 9 tiêu chí → hoàn thành khi quiz ≥ 60% và có ≥ 1 lượt luyện → từ vựng vào hàng ôn riêng → báo cáo. Tạo dở được nhận lại sau `STALE_SECONDS = 600`; mọi ghi dùng `client_id` chống trùng.
- AI: tính năng model `career_course/career_lesson/career_grade` (newest) và `career_l10n/career_test/career_roleplay` (lite) trong `bot/models.json`, không khóa tên model. Trong Pyodide mọi hàm gọi AI/TTS là `async` và đi qua `asyncio.to_thread(...)` để trúng `_ASYNC_OVERRIDES`; `tts.synthesize_lesson` có bản async trong `pyshims/app_runtime.py` (`_install_async_ai`).
- Đa ngôn ngữ: nội dung chuẩn tiếng Anh; lớp phủ `l10n` theo `support`, cache theo ngôn ngữ + `content_version` + `content_hash`; chuỗi `ce.*`/`ce.err.*` đủ 17 ngôn ngữ (`ce.err.` thuộc `PY_APP_PREFIXES` trong `tools/build.py`).
- Learning Hub: `source_module='career_english'`, metadata `industry` nằm trong whitelist `learning_hub.py`.
- Web: `bot/webapp/career_english.html` + `career_english.js` (khởi động, màn hình, `CE.*`) + `career_english_lesson.js` (một bài) + `career_english.css`; route `/webapp/career-english` ↔ `ROUTE_MAP['career-english']` (`tools/build.py`) ↔ `ROUTES` (`src/app.js`); thẻ ở tab Học (`src/index.html`, `data-pro-badge="career_english"`). Trang dùng `exam_core.js` (EX) và `practice_core.js` (PX).
- Giới hạn đã biết: nhập vai là văn bản từng lượt (chưa dùng Gemini Live); khóa PRO nằm ở vỏ app (Python chạy trên thiết bị); nội dung chuyên ngành do AI tạo chưa có chuyên gia thẩm định; chưa chạy trên Android/Gemini thật — CHƯA XÁC MINH.
- Test: `tools/test_career_english.py`, `tools/test_career_pro.mjs` (có trong `tools/test_all.sh`).

---

## Ghi chú kiểm chứng

- Cấu trúc dự án, `README.md`, `tools/build.py`, `pyshims/app_runtime.py`, `src/worker.js`, `src/app.js`, `src/inpage.js`, route đăng ký và tài liệu UI đã được đối chiếu trực tiếp với source ZIP tại thời điểm tổng hợp.
- `tools/build.py` không có bước chép `src/webapp_overrides/` (lớp override không còn). Chưa chạy trên thiết bị Android thật — CHƯA XÁC MINH trên APK.
- Những phần không thể xác nhận chỉ từ source ZIP (ví dụ runtime thật trên mọi thiết bị Android, Gemini key thật, quảng cáo production và build release trên CI) phải được kiểm tra riêng trên thiết bị/môi trường phát hành.
