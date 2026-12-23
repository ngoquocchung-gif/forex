# VOZNELI — AI CONTEXT CORE

> **Vozneli tách từ mã nguồn Engmio (23/12/2026).** Mục 0 mô tả phần đang chạy và là phần ưu tiên. Các mục sau giữ mô tả của app gốc cho phần khung dùng chung và cho tính năng đang tắt, đã đổi khóa lưu trữ và đường dẫn. Mọi câu nói "dạy tiếng Anh" ở phần tính năng đang tắt là hiện trạng cần chuyển ở bước tương ứng, không phải yêu cầu của Vozneli.

## 0. Vozneli: trạng thái và hợp đồng đang áp dụng

### 0.1 Danh tính

- `bot/product.json` là nguồn chung cho tên, `applicationId`, `debugSuffix`, `titles`, `stage` và danh sách `features`. `tools/build.py` thay `__APP_NAME__`, `__APP_ID__`, `__APP_FILE__`; `android/app/build.gradle` và `capacitor.config.json` phải khớp (`tools/test_identity.py`).
- ID `vn.vozneli.spanish`, bản debug thêm `.dev` một lần bằng `applicationIdSuffix`. Firebase, AdMob, RevenueCat không có trong Gradle, npm, manifest. `tools/*-worker` chỉ là mã tham khảo, tên `vozneli-…-dev`, không có ID cơ sở dữ liệu, không có lịch chạy.
- Một workflow `.github/workflows/android.yml`, chỉ `workflow_dispatch`, chỉ `assembleDebug`, đưa APK lên GitHub Releases dạng pre-release với tag `debug-<run_number>`; chỉ có quyền `contents: write`, không dùng secret, không dùng artifact.

### 0.2 Bật tắt tính năng

- `features` trong `bot/product.json`: đang bật `lessons`, `ai_lessons`, `grammar`, `practice`, `speaking`, `listening`, `writing`, `quiz`, `teacher`, `voice`, `interpreter`, `vocab`, `career`, `community`, `ads`, `pro`, `progress`, `guide`, `backup`, `keys`. Chỉ `chat` đang tắt.
- `check_live_gate()` trong `tools/build.py` dừng build khi `stage` khác `internal` mà có tính năng Live nhưng thiếu `ADMOB_REWARDED_ID`: chưa có video thưởng thật trước cuộc gọi.
- Tắt một tính năng có tác dụng ở mọi tầng: `FEATURE_FILES`/`SHARED_FILES` trong `tools/build.py` không đóng tệp vào `www/`; `bot/system/product.py` chặn lệnh, liên kết (`link_enabled`) và gợi ý; `src/app.js` ẩn lối vào và từ chối route; khối `<!--feature:x-->…<!--/feature-->` trong `src/privacy.html`, `src/terms.html` bị cắt khi build.
- Không bật cờ khi nội dung bên trong còn dạy tiếng Anh. Khi bật, chuyển test tương ứng ra khỏi `tools/pending/` (xem `tools/pending/README.md`).
- Luyện thi IELTS, SAT, THPT đã xóa hẳn. `exam_core.js`, `exam.css` chỉ còn phần tiện ích mà các trang kỹ năng đang tắt dùng chung.

### 0.3 Ngôn ngữ

- `ui`, `support`, `native`, `target`, `targetLocale`, `mode`, `level` là các trường riêng. Nguồn: `bot/i18n/registry.json`; `src/i18n.js` và `bot/system/language.py` phải cho cùng kết quả trên `tools/fixtures/language_cases.json`.
- `target` luôn là `es`; vùng `es-MX` (mặc định) hoặc `es-ES`. Build dừng nếu `target` khác `es`. Giao diện phát hành: en, vi. Lời giải thích: vi, en, es. Header nội bộ `x-vz-lang`, `x-vz-tz`.
- Đổi `ui` hay `support` không đổi tiến độ, lịch ôn, giọng. Đổi vùng chỉ đổi nội dung phụ thuộc vùng.
- Chuỗi Python (`tr()`) chỉ đọc `bot.json`; chuỗi vỏ app và trang con đọc `app.json`. Bản build chỉ đóng khóa đang dùng.

### 0.4 Nội dung tiếng Tây Ban Nha

- Nguồn: `bot/content/es/{grammar,verbs,grading,bank}.json` và `bot/content/es/lessons/*.json`. `build_content()` gộp thành `www/webapp/es_content.js` (`window.ES_CONTENT`), đồng thời đóng vào `bot.zip` cho Python.
- ID ổn định: chủ điểm `es-a1-…`, bài `es-a1-<chủ đề>-001` kèm `revision`. Thêm bài: thêm JSON, chạy `tools/test_es_content.py`.
- Chọn nguồn bài: tệp trong app → IndexedDB `vozneli_lesson_files` → thông báo cần tạo bài. `bot/webapp/lesson_files.js` là nơi duy nhất đọc, ghi và kiểm tra kho này; bài AI được ghi vào đây. Bài có sẵn chưa có audio thì dùng giọng của máy; bài AI có giọng tạo sẵn (0.4c).

### 0.4b Bài do AI viết

- Luồng: `bot/webapp/crear.js` → `VipLessonCore.createLesson` → `POST /api/vip/lesson/context` (tạo phiên, lời nhắc) → Gemini gọi từ trình duyệt bằng key của người học → `POST /api/vip/lesson/submit` (kiểm tra) → `LessonFiles.save` → mở bằng `leccion.html`. Không còn nhánh tạo bài bằng Python; không có trang nào khác tạo bài.
- `bot/system/lesson_factory.py` giữ hợp đồng: lời nhắc, schema phiên bản 1, `validate()`, đổi lời giảng. Bài lưu cùng khuôn với `bot/content/es/lessons/`, thêm `items` riêng, `supports`, `targetLocale`, `fingerprint`.
- Phiên (`vip_lesson_jobs.context_json`) giữ ảnh chụp trình độ, vùng, ngôn ngữ giải thích lúc bấm tạo. Đổi cài đặt giữa chừng không ảnh hưởng.
- Một lần bấm là một lượt AI viết bài. JSON dở, bài bị cắt, quá giờ, bài không đạt đều dừng lại chờ người học. Chỉ chuyển key hay model khi máy chủ từ chối trước lúc viết (429, 404, 503). Nội dung đã viết mà chưa lưu được giữ ở nháp `vz_vip_draft_<phiên>` hoặc trong phiên, mở lại không tốn thêm lượt.
- Không đạt kiểm tra thì không lưu, không vẽ hình, không tạo giọng. Giọng được gắn sau bước lưu.
- `POST /api/vip/lesson/localize`: viết thêm lời giảng ở ngôn ngữ khác. `fingerprint` bảo đảm thoại, đáp án, câu mẫu không đổi; tiến độ giữ nguyên vì `lessonId` và `revision` không đổi.
- Câu mở của bài AI có `selfCheck`: câu ngoài danh sách không bị coi là sai, người học xem mẫu rồi tự đối chiếu. Các câu này không vào lịch ôn lỗi vì chưa có mục tiêu trong `bank.json`.
- Hình minh họa chỉ chạy khi người học đã nhập token Cloudflare; máy chủ `api.cloudflare.com` chỉ mở khi `ai_lessons` bật.

### 0.4c Giọng đọc của bài và bốn kỹ năng

- `bot/webapp/lesson_voice.js` tạo và cắt giọng, `lesson_player.js` phát; tệp giọng nằm cùng bài trong `vozneli_lesson_files`. Hỏng giọng không làm mất bài.
- Vùng đi xuyên suốt: lời nhắc giọng, nhận dạng, bộ đệm giọng của `/api/practice/tts`, `DeviceTtsPlugin`. Không có đường lùi sang tiếng Anh; thiếu giọng thì báo.
- `bot/webapp/sonidos.html` đọc `bot/content/es/sounds.json`, chạy ngoại tuyến. Câu gõ tay không bị chấm phát âm.

### 0.4d Cuộc gọi Live

- `bot/webapp/live_call.js` là cổng duy nhất của mọi cuộc gọi (`teacher`, `voice`, `interp`): `begin(kind)` → `admit()` (gọi `AppWebView.session.admit`, xem 0.4g) → `run()` đếm giờ khi đang nối → `close()`. Nối lại trong 10 phút dùng tiếp thời gian còn lại, không qua cổng lần hai. Thời lượng ở `free` của `bot/product.json`.
- Giáo viên: `profesor.html` + `profesor.js` + `live_teacher.js`; lời dặn ở `bot/system/prompts/live_teacher_master.txt` và `bot/system/live_teacher.py`; chủ đề ở `bot/content/es/topics.json`, ngữ pháp lấy từ `grammar.json`. `save:false` thì không tạo phiên, không có công cụ ghi nhớ.
- Phiên dịch: `interprete.html` + `interprete.js` + `live_interpreter.js`. Model dịch trực tiếp không nhận lời dặn, nên không có prompt; `setup` không được mang `systemInstruction` hay `tools`. Vai A nghe tiếng Tây Ban Nha dịch ra ngôn ngữ người học, vai B ngược lại; hai chiều mở hai phiên. `setMode()` đổi chiều giữa cuộc gọi và giữ lời đang nói.
- `pause()` đóng hẳn micro, `resume()` mở micro mới. Rời trang hoặc app chuyển nền thì micro đóng.
- Chống tự nghe: chặn micro lúc máy đọc bằng loa, bỏ câu trùng câu gốc. Cặp ngôn ngữ gần nhau (`RELATED`) dùng ngưỡng chặt hơn vì câu dịch đúng vốn giống câu gốc.
- `interpreter_facts.js` so giờ và con số giữa hai câu (es, pt, en, vi); lệch thì chỉ nhắc hỏi lại, không tự sửa bản dịch.
- Lịch sử: `bot/system/translator_history.py`, bảng `translation_sessions`, `translation_segments`; mặc định tắt, chỉ lưu chữ, không phần nào khác được đọc.

### 0.4e Từ vựng

- 200 từ, 10 ngày, mỗi ngày 20 từ, ở `bot/content/es/vocab.json`; sinh bằng `tools/gen_vocab.py` từ `tools/vocab_src/`. ID từ không đổi khi sửa nghĩa.
- Tiến độ, lịch ôn, mục tiêu ngày: `bot/system/words.py` (bảng `words_*`). Trang: `bot/webapp/palabras.html` với `palabras.js`, `palabras_core.js`, `palabras_map.js`.
- Audio: một gói mỗi ngày, vùng và giọng, lưu ở IndexedDB `vozneli_word_audio` (`src/word_audio.js`). Chỉ tạo khi người học bấm. Mọi lượt tạo giọng, kể cả giọng đọc của bài, đi qua `src/tts_queue.js` để không vượt hạn mức ngày.

### 0.4f Thư viện cộng đồng

- Chỉ chia sẻ bài học (chữ, hình, giọng) và gói audio từ vựng. Mặc định riêng tư; chỉ gửi sau khi người học đồng ý (`vz_cl_share`) hoặc bấm Chia sẻ ở từng bài, rút lại được.
- Một bản gốc tiếng Tây Ban Nha cho mỗi bài và vùng (`es_mx_…`, `es_es_…`, băm theo nội dung); lời giảng từng ngôn ngữ tách riêng. Giọng khóa theo băm lời thoại, vùng, giọng, phiên bản.
- `bot/system/community_library.py` lọc thông tin riêng rồi đóng, mở gói; `src/community.js` là nơi duy nhất gọi mạng; máy chủ ở `tools/community-library-worker/`. Không có `COMMUNITY_LIBRARY_URL` thì app ẩn mọi lối vào.

### 0.4g Free, PRO, video thưởng

- `free` trong `bot/product.json` là nguồn duy nhất: không giới hạn số cuộc gọi, tối đa 4 phút mỗi cuộc. Không có bộ đếm số cuộc trên máy hay máy chủ.
- Trước mỗi cuộc gọi: `SessionGate.admit()` (`src/app.js`) đợi `Ads.configured()`, mời xem video, cấp một vé (`AppPro.tickets`, `vz_pro_tickets_v1`). `live_call.js` dùng vé khi nối được máy lần đầu, trả vé khi chưa nối được.
- Bản `internal` dùng video giả lập, không nạp AdMob, có công tắc Dùng thử PRO. Bản `public` cần `ADMOB_*_ID` và RevenueCat riêng.
- PRO mở tiếng Tây Ban Nha cho công việc, bỏ quảng cáo và giới hạn phút. Học, ôn, tạo bài không khóa.

### 0.4h Tiếng Tây Ban Nha cho công việc (PRO)

- Chín tình huống trong `bot/content/es/career.json`, sinh bằng `tools/gen_career.py` từ `tools/career_src/a2_trabajo.txt`. Không sửa JSON bằng tay. Tệp chỉ nằm trong `bot.zip`, không có trong `www/webapp/`.
- ID bắt đầu bằng `work-`. `leccion.html?id=` và `crear.html?audio=` lấy bài qua `/api/career/lesson`; `trabajo.html` là danh sách, phần ôn và lịch sử.
- Ba lớp khóa: `careerBlocked()` (`src/app.js`) chặn link có giá trị `work-…`; `AppPro.beforeApi` chặn mọi `/api/career/…`; `bot/system/career_web.py` kiểm tra header `x-vz-pro` do vỏ app gắn. Chỉ `/api/career/history` mở cho Free.
- Mục `register: "usted"`: câu dùng tú bị báo lỗi `formality`, bảng đổi ở `tuteo` trong `grading.json`. Mục `mode: "reply"` chấm bốn phần bằng từ khóa: xin lỗi, xưng hô, xác nhận, phương án. Bộ chấm này không đánh giá toàn bộ ngữ pháp.
- Bảng `career_attempts`, `career_progress` không bị xóa khi đổi quyền. Câu sai chờ ôn tới khi trả lời đúng trong phần ôn.

### 0.5 Chấm câu

- `bot/webapp/es_grader.js` và `bot/system/es_grader.py` là hai bản của một thuật toán; sửa một bên phải sửa bên kia, `tools/test_es_grader.py` so từng ca.
- Kết quả tách ý định, hình thức, vùng. Khác vùng hợp lệ chỉ là ghi chú. Không đủ dữ kiện thì hỏi ngữ cảnh. Nhận dạng giọng không chắc thì mời nói lại, không ghi lỗi. Máy không trả độ tin cậy thì để trống, không tự đặt số.
- Mã lỗi nằm ở `bot/system/error_taxonomy.py`; không dùng lại mã lỗi tiếng Anh.

### 0.6 Ôn lỗi

- `bot/system/error_review.py`, bảng `error_reviews`: lỗi mới ôn trong ngày, rồi 1, 3, 7 ngày theo ngày địa phương (`bot/system/clock.py`). Chỉ câu đúng, không gợi ý, ở ngữ cảnh mới mới tăng bậc, tối đa một bậc mỗi ngày, kể cả khi đổi múi giờ.
- Sự kiện gửi lại cùng `event_id` chỉ tính một lần. Không ghi câu trả lời của người học vào hàng đợi, chỉ ghi ID mục, mã lỗi, kết quả.

### 0.7 Dữ liệu trên máy

- localStorage tiền tố `vz_`; IndexedDB `vozneli_chat`, `vozneli_lessons`, `vozneli_lesson_files`, `vozneli_vocab`, `vozneli_word_audio`; SQLite `vozneli.db`; thư mục lưu bền `vozneli_persist`.
- Sao lưu tay: `.vozbackup` có `productId`, `target`, `schemaVersion`. Kiểm tra xong mới ghi, lỗi giữa chừng thì trả lại trạng thái cũ. Từ chối `.eatbackup` và gói thiếu định danh. Không bao giờ chứa API key.
- API key: `PersistStore` (Block Store, tối đa 4096 byte) và `keys.json` trong `vozneli_persist` (Auto Backup). Quá 4096 byte thì ghi dấu tràn và dùng `keys.json`. Người học xóa key trong app thì bản lưu bền cũng rỗng. Việc khôi phục sau gỡ app còn tùy tài khoản Google và cài đặt sao lưu của máy.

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
- Lịch sử tin nhắn/kho bài của vỏ app: IndexedDB `vozneli_chat`, object store `msgs` trong `src/app.js`.
- Learning Hub: bảng SQLite `learning_*` (event học chung, ảnh chụp tiến độ WebApp, kế hoạch hôm nay); hàng chờ gửi lại event của WebApp: localStorage `vz_learning_events_pending_v1` (không chứa key/audio/transcript).
- Giữ qua gỡ/cài lại app: `src/persist.js` (`window.AppPersist`) ghi bản chụp vào `vz_persist/` trong thư mục dữ liệu app: `keys.json` (mọi key Gemini, Groq, Cloudflare – ghi lại mỗi khi `pushKeys()` thấy đổi, xóa key trong app thì ghi danh sách rỗng), `quota.json` (bản sao `vz_pro_quota_v1`), `content.vozbackup` (gói `.vozbackup` KHÔNG audio, dựng bằng `buildFullPack(false)`, tối đa 18 MB, ≥ 20 phút/lần, khi ẩn app và 2 phút sau khi mở). Manifest bật `allowBackup` nhưng `backup_rules.xml`/`data_extraction_rules.xml` chỉ cho phép đúng thư mục `vz_persist` (giới hạn Google 25 MB, chạy ~1 lần/ngày khi máy rảnh + Wi-Fi). Lần mở đầu sau cài lại (chưa `vz_onboarded`) `restorePersisted()` nạp key, `AppPro.adoptQuota()` (lấy số lớn hơn trong cùng chu kỳ) và gói nội dung rồi tải lại; chỉ sau bước này mới `AppPersist.arm()`. Key và bộ đếm còn được ghi vào Google Block Store (plugin native `PersistStore` = `android/app/src/main/java/vn/vozneli/spanish/PersistStorePlugin.java`, đăng ký ở `MainActivity.java`, thư viện `play-services-auth-blockstore` trong `android/app/build.gradle`; mỗi mục ≤ 4 KB) để sống sót khi gỡ rồi cài lại ngay, không phải chờ Auto Backup; `loadKeys()/loadQuota()` lấy bản mới hơn giữa file và Block Store. Không có audio trong bản chụp (tạo lại được). Chưa kiểm thử trên thiết bị thật: CHƯA XÁC MINH restore trên máy thật.
- Cài đặt và API key trên máy: localStorage do `src/app.js` quản lý (ví dụ các key Gemini, Cloudflare, tên người học; `vz_models_snapshot`, `vz_ai_usage_js`).
- Không phải app chạy backend VPS. Python chạy trên thiết bị qua Pyodide; các dịch vụ AI bên ngoài được gọi qua Internet bằng API key người dùng.

## 3. File duy nhất cần đọc trong mọi yêu cầu

**`context/AI_CONTEXT_CORE.md` — file này.**

Không có source-code file nào vừa phải được đọc cho mọi thay đổi, vừa có thể cam kết không bao giờ cần sửa. Các file nền tảng như `src/app.js`, `pyshims/app_runtime.py`, `tools/build.py` đều là code đang chạy và có thể cần nâng cấp khi thay đổi kiến trúc hoặc tích hợp.

## 4. Những hợp đồng kiến trúc quan trọng

### 4.1 Nguồn gốc và build artifact

- `bot/` là nguồn Python và WebApp gốc được build đưa vào ứng dụng.
- `pyshims/` là lớp tương thích/runtime để mã Python bot chạy trong Pyodide.
- `vendor/pyodide/` là runtime và wheel đã đóng gói; không sửa thủ công nếu không thay phiên bản/runtime/thư viện.
- `www/`, `bot.zip`, APK/AAB, `node_modules/`, thư mục Gradle build và cache là đầu ra/phụ thuộc sinh tự động; không sửa trực tiếp. Sửa nguồn rồi build lại.

### 4.2 Luồng khởi động Python

- `src/app.js` tạo Worker `worker.js` và gửi `boot`.
- `src/worker.js` tải `bot.zip` song song với `loadPyodide`, nạp package `sqlite3` + `requests` song song với mount IDBFS/`syncfs(true)`, đăng ký module JS `appbridge`, import `app_runtime` và gọi `boot()` (meta: `tz_offset`, `build`, `www`). Pillow nạp lười (`app_runtime.ensure_pillow()`), `ssl`/`libopenssl` không nạp. Vòng nền `start_background()` chạy sau ready + 8 s.
- `pyshims/app_runtime.py` thiết lập môi trường, khởi tạo database, learner/billing/teacher memory, dựng dispatcher và đăng ký API routes.
- Không tự ý đổi tên message types hoặc payload giữa `app.js` ↔ `worker.js` ↔ `app_runtime.py`; phải kiểm tra cả ba đầu.

### 4.3 Luồng API của WebApp

- WebApp được nhúng bằng iframe trong `src/app.js`.
- `src/inpage.js` cung cấp `window.AppWebView` và chuyển `fetch('/api/...')` từ iframe thành request nội bộ qua host app.
- `src/app.js` nhận request từ iframe, chuyển thành `Server.http(...)`.
- Cầu nối có thêm `AppHost.keyCount()` → `AppWebView.keys.count()/has()` (chỉ số lượng key, không bao giờ trả key) – dùng cho banner "Chưa có API key" (`keyBanner()` trong `src/inpage.js`, chọn nội dung theo đường dẫn trang).
- `AppHost.apiFetch` gọi `AppPro.beforeApi(req, ctx)` trước khi chuyển request: `POST /api/vip/teacher/live/setup` khi hết lượt miễn phí và chưa PRO → trả **402** JSON `{ok:false, pro_required:true, feature, message}` ngay ở vỏ app (không tới Python) và mở trang PRO; sau response 200 có `session_id` → `AppPro.afterApi` trừ một lượt. `POST /api/vip/teacher/live/end` chỉ được đọc (hoàn lượt khi `learner_turns` = 0 và `duration_sec` < 60), vẫn đi tiếp tới Python. Người dùng FREE trên Android có quảng cáo Rewarded: còn lượt nhưng không có ticket video thưởng của đúng kênh → **403** `{ok:false, reward_required:true, feature}`; có ticket → đặt chỗ, `afterApi` (chạy trong `finally`, một lần) dùng ticket khi có `session_id`, trả ticket khi lỗi. Xem 4.16 và 4.16b.
- `/api/learning/*` (`learning_hub_web.py`) dùng cho mọi người học – KHÔNG qua `billing.is_vip`. Vỏ app gọi trực tiếp bằng `Server.http` (không thêm RPC worker); WebApp gọi bằng `fetch` qua inpage.
- Khi thêm/sửa API, kiểm tra đủ: JS/HTML gọi API → inpage bridge → AppHost/Server → worker → app_runtime → handler Python → định dạng response.

### 4.3b Nút Back của Android trong WebApp

- Vỏ app (`src/app.js`): hàm `hardwareBack()` gắn vào `App.addListener('backButton')` (lộ ra `window.__appHardwareBack` cho test). Khi WebApp đang mở → `WebApp.back()`: (1) hỏi trang `waFrame.contentWindow.AppBack.handle()` – trang tự lùi một bước thì dừng; (2) còn trang trước trong khung (`WebApp.hist`) thì `location.replace` về trang đó; (3) hết mới `WebApp.close()`.
- `WebApp.hist` ghi mỗi lần khung tải xong một trang (`onLoad`, sự kiện `load` của `#waFrame`): trang mới → thêm; trùng trang ngay trước → coi như quay lại (bỏ mục cuối); tải lại → giữ. So khớp bằng `pathname + search` bỏ tham số `v`; `hashchange` cập nhật `href` để quay lại đúng màn. Tiêu đề `#waTitle` đổi theo trang (`frameTitle()` dò `ROUTES`, kể cả file `.html` đã build). Mở WebApp từ app (đang đóng) → xóa `hist`.
- Trang (`src/inpage.js`): `window.AppBack = { handle, click, shown }`; trang đăng ký `AppWebView.onBack(fn)` (fn trả `true` nếu đã lùi; đăng ký sau được hỏi trước). `AppWebView.BackButton` kiểu Telegram (`show()` + `onClick(fn)`) cũng được gọi khi đang hiện. Trang không đăng ký → vỏ app lùi trang / đóng như (2)(3).
- **Đợt 24:** Luyện nói / nghe / viết / Kiểm tra là trang WebApp (không còn menu chat); `PX.onBack` (`bot/webapp/practice_core.js`) đăng ký MỘT handler `AppWebView.onBack`: bảng trượt → bận (đang gọi AI) → màn đầu trả `false` (vỏ đóng WebApp về đúng tab, vd. Học tập) → còn lại lùi một bước (`leave()` của từng trang; hỏi xác nhận khi đang ghi âm / làm dở). Test: .
- Mỗi trang lùi đúng một bước như nút ‹ / ✕ của chính nó: bảng trượt → màn con → màn cha; đang gọi Live (phòng giáo viên, Hội thoại Live) thì hỏi trước khi kết thúc. Phiên dịch đang chạy cũng hỏi trước khi kết thúc; đang chờ AI thì hiện `wp.busy_note` thay vì im lặng. Trang mở thẳng vào một màn con (`?exam=ielts`, `?topic=…`, `#/review`) thì Back về nơi đã mở, không ghé trang danh sách chưa từng xem. Chi tiết từng trang: `context/APP_CODE_MAP.md`. Test: , `tools/pending/e2e_back_steps.py`.

#### Lùi màn của vỏ app (quy tắc chung: về đúng nơi vừa đứng, không nhảy về Trang chủ)

- `UI.trail` là lịch sử màn. `UI.show(view, dir, onExit)` và `UI.lesson(page, onExit, up)` ghi màn đang đứng (`leave()`: vị trí cuộn, tab Cá nhân, màn bài học, `onExit`) rồi mới vẽ; `UI.back()` lấy mục cuối, vẽ lại đúng trạng thái và gọi `onExit`. Về Trang chủ (`show('home')`) là xóa lịch sử. Giữa 5 tab gốc mỗi tab chỉ có một mục (mới nhất). Bấm tab đang sáng khi ở màn con → về gốc của tab (`UI.tab()`).
- Mở bài/trang từ một bảng trượt PHẢI truyền `onExit` mở lại bảng đó: `Chat.tile(data, onExit)`, `Chat.command(cmd, onExit)`, `LearnHub.open(link, label, onExit)`, `WebApp.open(url, label, {onExit})`.
- Màn bài học = một `page` `{key, items, error}` (`Chat.page`). Bấm nút điều hướng trong bài (không khớp `IN_ACTIVITY`) tạo `page` mới nên Back quay lại màn bài trước. Bot sửa tin nhắn tại chỗ, nhưng `items` giữ đối tượng tin cũ; khi bấm nút trên màn cũ, `press()` gửi kèm `shown` để `Transport.restore()` đưa bản ghi `app_messages` về đúng nội dung đang hiện. Nút của bot có ◀️ (`Pretty.isBack`): `menu:home` = `UI.back()`, mã khác thì cắt lịch sử về màn cùng `key`; 🏠 Menu chính = Trang chủ. Cả hai không gửi `menu:home` cho bot nữa (trước đây làm mất nội dung bài trong Kho bài).
- Mỗi lượt `Chat.run()` có `id` gửi trong update (`run`); `app_runtime` giữ bằng `ContextVar` và gắn vào mọi sự kiện `chat` (`_post_chat`), nên kết quả về đúng `page` đã yêu cầu. Người học đã rời màn → kết quả vào mục "Gia sư vừa gửi cho bạn", không kéo họ quay lại. Sự kiện xử lý tuần tự qua `Chat.flow`. Rời màn bài học thì tiếng đang phát dừng (`hush()`).

### 4.3c Bảng trượt thay trang web ở Cá nhân

- `sheet(html, onMount, {cls, kind, onClose})`: chỉ một bảng; mở bảng mới gọi `onClose` của bảng cũ. Kiểm tra bảng đang mở bằng `#sheetCard[data-kind]` (`keys|privacy|v6set|remind|wa-more`).
- Không thêm route/API Python mới. Trang `api-key.html`, `privacy.html` vẫn giữ (dự phòng, trang công khai, cài đặt nâng cao).

### 4.3d Chế độ Sáng / Tối / Tự động và giao diện đồng nhất

- Một nguồn: `localStorage['vz_theme']` ("auto"|"light"|"dark", chuỗi JSON). Vỏ app: `src/theme.js` (`window.AppTheme`, nạp trong `<head>`); trang WebApp: `src/inpage.js` (`applyTheme`, `AppWebView.theme`). Cả hai luôn đặt `<html data-theme>` đã quy đổi light|dark – mọi CSS phải lấy màu từ biến `tokens.css` (hoặc `color-mix` với chúng), KHÔNG dùng `@media (prefers-color-scheme)` hay mã màu tối/sáng cố định cho nền/chữ.
- Đổi chế độ: `AppTheme.set(m)` (Cá nhân → Giao diện, hoặc trang gọi `AppWebView.theme.set` → `AppHost.setTheme`) → vỏ app đổi ngay, gọi `__appApplyTheme` của khung đang mở; trang khác nhận qua sự kiện `storage`.
- Không trang nào ép nền tối; mọi trang dùng biến trong `src/tokens.css`.
- `bot/webapp/app-ui.css` chèn vào mọi trang: phông `var(--font)`, ẩn tiêu đề trùng thanh trên, hộp thoại trong trang là bảng trượt kiểu `.sheet-card` của app. Hỏi người học trong trang dùng `AppWebView.showConfirm/showPopup` (bảng trượt của app), không dùng `confirm()/prompt()` của trình duyệt.
- Kiểm tra: `tools/pending/e2e_contrast.py` (mọi trang × sáng/tối, ngưỡng 3:1), `tools/pending/e2e_sheets.py` (chọn chế độ, trang đổi ngay).

### 4.3e Chọn giáo viên (Cô Lily / Thầy Leo) và giọng đọc

- Lưu: `localStorage['vz_teacher']` = `{t:'lily'|'leo', v:{lily:'<giọng>', leo:'<giọng>'}}`. API trong trang: `AppWebView.teacher` (`TEACHERS`, `VOICES`, `get()` → `{id,title,img,voice}`, `voiceOf(id)`, `save(id,voice)`) ở `src/inpage.js`; `save()` gọi `AppHost.teacherChanged()` (vỏ app: `Teacher.apply()` trong `src/app.js`) và phát sự kiện `app-teacher`.
- Giọng Gemini Live: 30 giọng dựng sẵn. Nữ (Lily, 14): Aoede (mặc định, `LIVE_VOICE`), Achernar, Autonoe, Callirrhoe, Despina, Erinome, Gacrux, Kore, Laomedeia, Leda, Pulcherrima, Sulafat, Vindemiatrix, Zephyr. Nam (Leo, 16): Charon (mặc định, `LIVE_TEACHER_VOICE_MALE`), Achird, Algenib, Algieba, Alnilam, Enceladus, Fenrir, Iapetus, Orus, Puck, Rasalgethi, Sadachbia, Sadaltager, Schedar, Umbriel, Zubenelgenubi.
- Server là nơi quyết định: `bot/system/live_teacher.py` `persona(client_context)` kiểm tra giọng thuộc đúng danh sách của giáo viên (không phân biệt hoa thường), sai thì dùng giọng mặc định của giáo viên đó; `build_system_instruction` dùng tên/giới tính/xưng "cô"/"thầy"; `build_live_setup` đặt `speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName` và trả thêm `teacher`, `voice`.
- Đổi chữ "Lily" → "Leo" khi chọn Leo: `inpage.js` và `app.js` duyệt chữ + thuộc tính (placeholder/title/aria-label/alt) và theo dõi bằng MutationObserver; phần tử có `[data-no-swap]` được bỏ qua (`#trVoiceSheet`, `#vGuide`). Ảnh: `lily_*` → `leo_*` (`img`, `source srcset`).
- Test: `tools/test_teacher_persona.py` (trong `npm test`; kiểm tĩnh nhãn nút + lời chào 2 thứ tiếng + ảnh gốc Leo).

### 4.4 Route WebApp và build

- `tools/build.py` có `ROUTE_MAP` để đổi URL `/webapp/...` sang file tĩnh trong `www/webapp` khi build; đây không phải route API của Python.
- Thêm WebApp mới thường cần rà `bot/system/live_webapp.py`, `tools/build.py:ROUTE_MAP`, link/điểm mở trong `src/app.js` hoặc nơi gọi, và test tương ứng.
- `tools/build.py` copy `bot/webapp/` sang `www/webapp/`, chèn `inpage.js`, áp CSS theme (`bot/webapp/app-theme-{dark,light}.css`, `src/tokens.css`) và các patch JS. Không còn bước chép đè: file trong `bot/webapp/` chính là file được đóng vào APK.

### 4.5 Giao diện chính

- `src/index.html` chứa DOM/shell và các ID mà `src/app.js`, CSS và E2E tests phụ thuộc.
- `src/app.js` điều khiển điều hướng 5 khu vực (Trang chủ, Học tập, Gia sư AI, Tiến độ, Cá nhân), màn con, kho bài, WebApp iframe, cài đặt và bridge.
- `src/tokens.css` là Design System tokens; `src/app.css` định nghĩa component/layout vỏ app. Quy ước: **không đổi giá trị token cũ** (WebApp dùng chung) – muốn đổi giao diện app chính thì thêm biến mới (`--g-hero`, `--g-night`, `--sh-soft`…) và dùng trong `app.css`.
- Học tập: vuốt ngang 2 trang **Luyện kỹ năng `#lSkills` · Bài học AI `#lAi`** (2 tab `[data-slide]`); Bài học AI chỉ còn ô Bài học của tôi + Tạo bài mới; đã bỏ mục Kho bài `#lLib`, Thư viện bài và lối vào Xưởng tạo bài. Đã bỏ "Lộ trình mỗi ngày" `#lPath` (Bài theo trình độ, `#lPlan`/`#lReview`, thẻ **Từ vựng mỗi ngày** `#lVocab`, `.v6card`, `#lv6*`). Bảng Từ vựng (`Hubs.vocabSheet()`) mở từ ô Từ vựng `[data-vhub]` ở Trang chủ; Kế hoạch hôm nay/Ôn tập tổng hợp mở từ Tiến độ (`#pgHub [data-lp]`) và Trang chủ (`#ctaReview`). Luyện kỹ năng còn 5 ô (không còn `menu:vocab`).
- Chưa có key: phần tử `[data-keyban]` ở Trang chủ/Học tập/Gia sư AI/màn bài học do `renderKeyBanners()` (`src/app.js`) vẽ và tự ẩn khi có key. Mọi hộp báo thiếu key (vỏ app, `inpage.js`, `PX.keyBanner()`) mặc định thu gọn một hàng, trạng thái mở dùng chung `localStorage vz_keyban_open`. Banner của `inpage.js` tự gắn lại khi trang vẽ lại nội dung và ẩn khi `body.in-test`; phần cài đặt chiều dịch/loa của Phiên dịch Live cũng mặc định thu gọn (`vz_tl_setup_open`). Đừng đổi các ID `#keyWarn #learnKeyWarn #tutorKeyWarn #lessonKeyWarn` khi chưa rà `app.js`.
- `src/pretty.js` hiển thị nội dung tin nhắn/học liệu từ bot; `src/guide.js` là nguồn nội dung hướng dẫn; `src/ads.js` là logic AdMob phía frontend.
- Trước khi đổi DOM ID, `data-view`, `data-tile`, `data-cmd`, `data-webapp`, `data-guide`, `data-slide` (thanh tab trang ngang), kiểm tra code và tests dùng chúng.

### 4.6 Dữ liệu cũ và tính tương thích

- SQLite, backup và các dữ liệu học đã tạo là dữ liệu người dùng; không thay schema/column/enum tùy tiện.
- README ghi rõ một số tên cũ như `users.telegram_id`, `vip_lessons.telegram_sent_at`, `telegram_voice`, `telegram_review` vẫn cần giữ để dữ liệu/backup cũ đọc được.
- Trước khi đổi schema: đọc `bot/system/learner.py`, `bot/system/backup.py`, các nơi query/insert/update liên quan và thiết kế migration có thể chạy trên database đã tồn tại.
- IDBFS, IndexedDB, localStorage là ba vùng lưu độc lập; xác định đúng vùng trước khi sửa backup/restore/xóa dữ liệu.

### 4.6b Trình độ khi nói chuyện với giáo viên Live (A1 → C2)

- Hợp đồng: `POST /api/vip/teacher/live/setup` nhận thêm `client_context.live_level` ∈ `A1|A2|B1|B2|C1|C2` (tùy chọn). Không có chế độ "Tự động": WebApp luôn gửi một mức (lựa chọn riêng hoặc trình độ hồ sơ); giá trị khác/rỗng → `build_live_setup()` dùng trình độ hồ sơ (`profile_live_level`, mặc định A1).
- Nguồn giá trị: `window.LiveLevel` trong `bot/webapp/live_teacher.js` – localStorage `vz_live_level` (lựa chọn riêng) và `vz_user_level` (bản sao `students.level` đọc từ `/api/vip/access` / `profile_settings`); không ghi vào SQLite, không đổi `students.level`, không ảnh hưởng backup/restore.
- `live_teacher.level_rule()` tạo khối "LEVEL AND LANGUAGE" (tỉ lệ, phân công ngôn ngữ giải thích/tiếng Anh, độ dài câu, lượt nói mẫu lấy từ `level_examples` của hồ sơ L1; A1: ngôn ngữ giải thích là ngôn ngữ dạy chính; support = en → khối "whole session is in English") đặt ở **cuối** system instruction, ưu tiên hơn mục 4 Master prompt, khối chủ đề/ngữ pháp và tùy chọn hỗ trợ ngôn ngữ đã lưu. `opening_text(level)` thêm lời nhắc tỉ lệ vào câu "[APP] SESSION START". Chỉ áp dụng kênh Live.
- Master prompt (`bot/system/prompts/live_teacher_master.txt`) mục 4 "Language selection" dùng cùng thang A1 → C2 cho kênh không có khối LEVEL AND LANGUAGE (kênh chữ; kênh Live luôn có khối này).
- `APP_LEVELS` (A1–C1, tool `set_learning_level`, đánh giá) không đổi; C2 chỉ có trong `LIVE_LEVELS` và `GRAMMAR_LEVELS`.

### 4.6d Giao diện phòng giáo viên / Buổi học 1–1

- Mục ① Chọn cách học = hàng ["Trò chuyện với giáo viên theo chủ đề" `#trOpenTopics` · "Học ngữ pháp với giáo viên" `#trOpenGrammar`] rồi Buổi học 1–1 `#teacherStart` bên dưới (ID không đổi).

### 4.6e Giáo án và nhịp buổi học Gặp giáo viên (15–20 phút)

- Chỉ áp dụng kênh `teacher_live`; Hội thoại Live (`voice_live`) không đổi.
- `live_lesson_plan.build_plan()` tạo giáo án 6–8 phần theo loại buổi (`talk`, `roleplay`, `grammar`, `review`, `free`); `prompt_block()` đặt ngay trước khối LEVEL AND LANGUAGE. `/api/vip/teacher/live/setup` trả thêm `lesson_plan` (`min_sec` 900, `max_sec` 1200, `start`, `steps[]`, `extras[]`).
- `client_context.conversation_topic` nhận thêm `material` (`phrases`, `dialogue`, `questions`, `situations`, `drills`) và `resume_step`; dữ liệu luôn qua `_q()` (ngoặc kép, cắt theo `MATERIAL_LIMITS`).
- AI không có đồng hồ. Công cụ `next_lesson_step` và việc chặn `complete_learning_session` trước `min_sec` được xử lý **trong trình duyệt** (`LessonPacer`, `lessonTool()` ở `live_teacher.js`), không gửi `/api/vip/teacher/tool`. Được kết thúc sớm khi `learner_asked_to_stop: true`, khi bấm Kết thúc hoặc khi hết giờ cuộc gọi (`ending`). `keepGoing()` nhắc AI dạy tiếp (tối đa 4 lần) nếu AI tự chào kết thúc sớm.
- Thời gian tắt mic / mất kết nối không tính. Phần đang học lưu ở localStorage `vz_lesson_progress_v1` (theo id chủ đề, 14 ngày, tối đa 30 mục) để cuộc gọi sau học tiếp – cần cho cuộc gọi miễn phí 4 phút. Chủ đề tự nhập không lưu.

### 4.7 Model Gemini / TTS

- **Model được chọn tự động** bởi `bot/system/model_registry.py` (xem 4.10). `bot/models.json` là hạt giống/dự phòng offline (seeds, family_rank, routed, deprecated, `legacy_until`, `features` → hồ sơ newest/lite, `thinking`, voices); `bot/env.example` chỉ còn là gợi ý.
- App vẫn giữ `_tune_gemini_models`, `GEMINI_ROUTED_TEXT`, `GEMINI_TTS_PREFERRED`, `GEMINI_TTS_LEGACY_UNTIL` trong `pyshims/app_runtime.py` làm lớp bảo vệ thứ hai; `tools/build.py` sinh `appTtsOrder` (danh sách dự phòng có cổng ngày) từ `models.json`.
- WebApp lấy model qua `window.AppWebView.models.pick(category, profile)`; danh sách cứng trong `vip_lesson_core.js`, `live_interpreter.js` chỉ là dự phòng khi chạy ngoài app.
- Khi thay model: kiểm tra `bot/models.json`, `bot/system/model_registry.py`, `ai.py`, `tts.py`, `live_model_registry.py`, `live_audio.py`, `pyshims/app_runtime.py`, `tools/build.py` và `tools/test_model_registry.py`, `tools/test_models.py`.

### 4.7b Không hiện thông tin kỹ thuật cho người dùng

- Văn bản người dùng thấy không được chứa tên model, mã HTTP, số lần thử (`#n`), "lần trước: …", nội dung lỗi thô của Google/máy chủ, hay thuật ngữ nội bộ (TTS, JSON, Transcribe, Files API, WebView/CORS, job, WebSocket). Chi tiết kỹ thuật chỉ ghi `console`/log.
- Khóa i18n mới cho lỗi kỹ thuật không được dịch riêng: dùng lại câu chung cùng ngôn ngữ (`vc.kind.budget`/`overloaded`/`network`, `wp.error`, `wp.ai_fail`).
- Phía Python cũng theo quy tắc này: câu trả về WebApp và Luyện nghe nằm trong `bot/i18n/*/bot.json` (`bot.lesson_web.*`, `bot.live_web.*`, `bot.audio.*`, `bot.listening.*`, `check_import_file`/`import_db`) không chứa tên model, mã HTTP, `{e}`/`{msg}`, tên bảng hay thuật ngữ nội bộ; route lỗi bất ngờ của `app_runtime.handle_http` trả `bot.lesson_web.unexpected`, chi tiết ghi `print`/`_log`. Khi thêm câu báo lỗi mới, dùng lại câu chung cùng ngôn ngữ thay vì dịch lại câu kỹ thuật.

### 4.7c Mở micro và việc chạy lâu

- Việc chạy lâu (AI, tải audio) khi xong chỉ được vẽ nếu khung đích còn trên trang (`isConnected`) và vẫn đúng phần đang mở.
- Múi giờ gửi cho Python (`tz_offset`) lấy từ máy, không cố định UTC+7.
- Ngoại lệ có chủ đích: bảng/nhật ký chẩn đoán do người dùng tự bấm mở kết quả "Kiểm tra key", "Thử tạo ảnh" (`bot.app_runtime.cf_error.*`), thông báo cấu hình `WEBAPP_BASE_URL` của bot Telegram. Test: `node tools/test_lesson_progress.js`, `python3 tools/test_user_text.py`.

### 4.8 Hợp đồng RPC worker và phục hồi

- `Server.rpc(type, payload, transfer, timeoutMs)` (`src/app.js`): mặc định `call` 60 s, `http` 180 s, `update` 300 s, API AI 300 s, `import_db` 180 s, `export_db`/`models_refresh` 120 s, `test_image` 180 s. Hết giờ → reject "Gia sư chưa trả lời sau N giây…", phản hồi muộn bị bỏ qua.
- `worker.js` `mainThreadRequest` hết giờ `meta.timeout_ms + 15 s` (mặc định 180 s) → `{error:'timeout'}`.
- Worker chết sau ready (`onerror`/`fatal`) → reject mọi lời chờ, tự tạo Worker mới tối đa 2 lần/10 phút; lần 3 hiện sheet "Gia sư gặp lỗi — Khởi động lại". `onReady` có cờ `readyOnce` để không gắn lại listener/không chạy lại `/start`.
- Lưu bền: interval 15 s chỉ `syncfs` khi chữ ký mtime/size trong `/app/bot/data` đổi; flush khi `pause`/`pagehide`/ẩn app; `import_db` luôn `syncfs`.

### 4.9 Sao lưu và khôi phục

- `.vozbackup` = ZIP chuẩn (`src/backup_pack.js`, không dependency): `manifest.json` (`format: eatbackup`, `format_version: 1`, build, số bản ghi, `include_audio`), `vozneli.db`, `idb/<tên DB>.json` + `blobs/…` cho Blob/TypedArray, `localStorage.json` **trừ** key/token/secret (lọc cả khi xuất lẫn khi nhập). Định dạng mới hơn → yêu cầu cập nhật app.
- Nhập: `.db` → đường cũ; ZIP → `import_db` trước (lỗi thì dừng, chưa đụng IndexedDB) → IndexedDB `put` gộp (không xóa bản ghi không có trong file; DB trên máy mới hơn → bỏ qua phần đó) → localStorage gộp → khởi động lại.
- `app_runtime.import_db`: `PRAGMA integrity_check`, bắt buộc bảng `students`/`vocab`, `backup.backup_now('preimport')`, ghi đè, reset cờ schema của mọi `system.*`, chạy lại các `init_db`; lỗi → khôi phục bản `preimport`.
- Cá nhân → "Dung lượng & dữ liệu": chỉ đọc kích thước (`storage_info`, `navigator.storage.estimate`, `EatBackup.idbUsage`); "Dọn audio bài cũ" chỉ xóa store `audio` của `vozneli_lessons` sau xác nhận 2 bước, nội dung bài giữ nguyên, mở lại bài hiện "Tạo lại audio".
- Cá nhân → Hồ sơ/Học tập: đổi trình độ, mục tiêu, giáo viên, cách sửa lỗi, hỗ trợ tiếng Việt, mục tiêu mỗi ngày, nhắc ôn, tự phát audio, bản dịch qua RPC worker `set_profile` (đọc: `profile_settings`). Chỉ nhận mã trong `PROFILE_CHOICES` (`pyshims/app_runtime.py`) và ghi CÙNG giá trị/bảng như callback `setlevel/setgoal/setcorrection/setsupport/setteacher/setdaily/setnotify/setaudio/settranslation` của `bot/commands/settings.py`; đổi một bên phải đổi cả bên kia. Trình độ mới ≥ mục tiêu → `set_profile` tự nâng mục tiêu một bậc. Trang `api-key.html` chỉ ghi localStorage `vz_gemini_keys` (tự kiểm tra key bằng ListModels, không tốn token); `?back=` nhận khóa cũ hoặc đường dẫn `/webapp/…` cùng gốc + `from=` để quay lại đúng trang sau khi nạp key.

### 4.10 Model registry

- `model_registry.py`: ListModels (≤ 5 key, phân trang), phân loại text/tts/live/live_translate/transcribe/transcribe_live/image/embedding, xếp hạng mới nhất trước, hồ sơ `newest`/`lite` theo tính năng, Search ≤ 1 request/24 giờ, ID phải qua `models.get`, cache bảng SQLite `app_model_registry` (TTL 12 giờ), offline → cache → seeds, `GEMINI_MODEL_PIN_<LOAI>`, đánh dấu không khả dụng 6 giờ, `apply_to_config()`.
- Worker `call`: `models`, `models_refresh`, `models_report`; message ra `models`. `AppHost.models` / `AppWebView.models` (`pick/first/info/report/ready`).
- Audio bài học: dò model chỉ bằng ListModels/models.get; TTS bài học đúng 1 request với model đứng đầu `newest`; lỗi không lùi model/key.
- **Gói miễn phí (từ 15/12/2026):** tạo bài/TTS/transcribe chỉ dùng model còn miễn phí – model mới nhất TRONG các model miễn phí, rồi tới model cũ hơn còn miễn phí. ListModels không cho biết gói, nên registry học từ lỗi thật: `is_no_free_error(status, message)` (429/0 có `limit: 0` hoặc "no/not available on free tier"; 400/403 có "billed users"/billing; 429 `limit: 20` KHÔNG tính) → `report()` gọi `mark_not_free` (TTL `NOT_FREE_TTL` = 3 ngày, lưu `app_model_registry`, xóa khi gọi thành công hoặc `refresh(force=True)`), `pick()` đi qua `free_first` (loại model đã chứng minh không miễn phí, chỉ trả lại khi không còn gì khác). Gợi ý mềm trước khi gặp lỗi chỉ hạ thứ tự, không xóa: `bot/models.json` `free_tier.paid_only/paid_only_patterns` (theo trang giá chính thức, cần cập nhật khi Google đổi) và hai khóa `free`/`paid_only` trong lần hỏi Search hằng ngày.
- **Model quá tải (từ 15/12/2026):** 503/"high demand" (hoặc timeout phía JS) không phải lỗi gói miễn phí: `report()` gọi `mark_busy` (TTL `BUSY_TTL` = 10 phút, chỉ trong bộ nhớ, xóa khi gọi thành công, `refresh(force=True)` hoặc `reset_state`), `pick()` xếp các model đang quá tải CUỐI danh sách (không xóa; mọi model đều quá tải thì giữ nguyên thứ tự). JS `rotateCalls`: sau khi bỏ một model vì `server`/`overloaded`/`timeout` thì `markBusy` (`state.busy` 10 phút + `reportBusy` → `models.report(…, 503, …)`), xếp model đang quá tải xuống cuối vòng thử (cả vòng viết lại dùng chung `state`), và KHÔNG thử lại cùng model nếu lần lỗi trước đã chờ ≥ `SLOW_FAIL_MS` (20 giây). `ai.py` báo mọi lỗi về registry nên đường Python cũng nhớ; vòng thử của `ai.py` bỏ model không miễn phí mà không tính vào trần số lần thử.
- JS: `classifyHttp` → `no_free_tier` (`isNoFree`); `rotateCalls` chuyển (model, key) kế tiếp, không trừ ngân sách lượt; `synthesizeOnce` bỏ qua TTS không miễn phí và thử TTS kế tiếp (request bị từ chối ngay trước khi sinh nên không tính vào quy tắc "đúng 1 request" – `info.freeTierSkipped`, `httpRequestCount` chỉ đếm request thật), mọi lỗi khác vẫn không lùi; `transcribeLessonAudio` lùi qua danh sách `transcribe`; `markNoFree` chỉ báo registry khi MỌI key hiện có đều bị từ chối. Python: `tts.synthesize_lesson` lùi tối đa 4 model. Hạn chế đã biết: báo từ phía Python (`tts._rotate_plan`) áp dụng cho toàn app, nên người có cả key miễn phí lẫn key trả phí có thể bị ẩn model tối đa 3 ngày (làm mới model để thử lại).
- Sinh JSON bài học AI (WebApp): mỗi request text chờ tối đa `VIP_LESSON_TEXT_TIMEOUT_MS` (mặc định 240000 ms, trước là 150000; JS mặc định cùng giá trị). Trong lúc chờ, bước 3 cập nhật mỗi giây và chỉ hiện số giây đã chờ (model, lượt thử và lỗi lần trước không hiện cho người dùng, xem 4.7b).
- Kiểm tra lẫn giọng bài VIP đã lưu (từ 17/12/2026): `checkLessonVoices(lesson, rec)` chạy trên máy khi mở bài có audio, không gọi AI. (1) giới đã dùng trong `rec.audioScript` khác registry hiện tại → lẫn. (2) bỏ qua khi `ttsMode='single'` hoặc `ttsVoiceSplit='ok'`; còn lại (sửa lại 17/12/2026 chiều vì bản đầu báo nhầm gần như mọi bài: chỉ một câu cao/thấp giọng vì biểu cảm, mốc thời gian lệch, hay hai giọng có âm vực gần nhau là bị báo) chỉ xét nửa giữa mỗi câu thoại `matched` (dùng `raw_start_ms/raw_end_ms`, ≥ 0,6 s, ≥ 20 khung), cần ≥ 3 câu mỗi giọng (`VOICE_MIN_LINES`). Mỗi câu lấy âm sắc (12 hệ số MFCC mỗi khung 10 ms, `voiceFrames`) và cao độ (YIN, `linePitch`); so với mô hình giọng (Gauss chéo, `voiceModel`) dựng từ các câu còn lại của từng kênh. Một câu bị báo khi **cả hai** cùng nghiêng hẳn về giọng kia: điểm âm sắc > 1 (`VOICE_WRONG_SCORE`) và cao độ gần nhóm kia hơn ≥ 20 % khoảng cách hai nhóm (`VOICE_WRONG_PITCH`). Ngoài ra: kênh nam cao hơn kênh nữ ≥ 1,35 lần → đảo cả bài; hai kênh cùng một giọng (âm sắc không phân biệt, cao độ lệch < 10 %) → báo kênh sai theo âm vực (≥ 175 Hz là giọng nữ, ≤ 130 Hz là giọng nam, ở giữa thì không báo). Chỉ bài bị báo mới hiện lại nút "Tạo lại audio" (`lv.voice_mixed`); tạo lại theo luồng mỗi giọng một request. Mô phỏng bằng 13 giọng Piper công khai (bài 24–36 câu, mốc lệch ±0,3 s và thỉnh thoảng 0,7 s, biểu cảm ±8–12 %): bài đúng 0/336 bị báo (bản đầu 14–34 % tùy độ dài bài), bắt được 57–85 % bài lẫn 1 câu và ~92 % bài lẫn 3 câu. Ưu tiên không báo nhầm nên bỏ sót được. CHƯA kiểm trên giọng Gemini thật.

### 4.11 AI async và quota

- `bot/system/plan_driver.py` chạy "kế hoạch thử" dùng chung cho bản đồng bộ (`requests`) và async (`pyodide.http.pyfetch`, `app_runtime._install_async_ai`, tắt bằng `APP_ASYNC_AI=0`). Chuỗi lỗi của hai bản giống nhau (`Gemini HTTP <mã>: …`).
- `_attempt_loop`: 429 nghỉ cặp (model, key) hoặc cả key, key sai bỏ ngay, trần `min(số key × 2, 6)` lần (`GEMINI_MAX_ATTEMPTS`), 404 lùi model không tính trần; `thinkingLevel=low` chỉ cho model hỗ trợ; `maxOutputTokens` 4096 cho tác vụ ngắn.
- Đếm lượt: bảng `app_ai_usage(day, feature, model, ok, fail)` (60 ngày, chỉ số đếm) + localStorage `vz_ai_usage_js` cho WebApp; worker `call` `ai_usage`.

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
- `tools/pending/e2e.py`, `tools/pending/e2e_contrast.py` (và `tools/pending/e2e_ads.py` nếu liên quan quảng cáo).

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
- `bot/system/prompts/live_teacher_master.txt` nếu thay hành vi/role/prompt của giáo viên.

### E. Phiên dịch / live interpreter / lịch sử dịch

Đọc:
- `bot/webapp/interprete.js`, `live_interpreter.js`, `interpreter_facts.js`, `live_call.js`
- `bot/system/live_webapp.py`, `bot/system/translator_history.py`, `bot/system/live_model_registry.py`
- `src/inpage.js`, `src/app.js`, `pyshims/app_runtime.py` nếu có đổi bridge/audio/native HTTP.

### F. TTS, ghi âm, nhận dạng giọng, audio playback

Đọc:
- `bot/system/tts.py`, `bot/system/live_audio.py`, `bot/system/voice_coach.py`
- `src/app.js` (recording/audio player/native plugins), `src/worker.js` nếu đi qua worker
- `android/app/src/main/AndroidManifest.xml`, `package.json`, `android/app/build.gradle` nếu đổi plugin/quyền native
- `pyshims/app_runtime.py`, `tools/build.py`, `tools/test_models.py` nếu đổi model/format TTS.

### H. Bài học AI / tạo bài / hình ảnh / thư viện bài VIP

Đọc:
- `bot/system/lesson_factory.py`, `vip_lesson.py`, `lesson_audio.py`, `voice_catalog.py`, `tts.py`, `image.py`
- `bot/system/live_webapp.py`
- `pyshims/app_runtime.py`, `src/inpage.js`, `tools/build.py` nếu đổi API, Cloudflare native HTTP, route hoặc quá trình build.
- Thư viện bài học cộng đồng: `bot/system/community_library.py`, `community_web.py`, `bot/webapp/community_lib.js`, `src/community.js`, `tools/community-library-worker/` (xem 4.21).

### J. Android native, Capacitor plugin, quyền, icon, splash

Đọc:
- `capacitor.config.json`, `package.json`, `package-lock.json`
- `android/app/build.gradle`, `android/app/src/main/AndroidManifest.xml`
- `android/app/src/main/java/vn/vozneli/spanish/MainActivity.java` nếu có logic native riêng
- resource liên quan trong `android/app/src/main/res/`
- `.github/workflows/android.yml` và `android/variables.gradle` nếu đổi build.

## 7. Những file/folder không nên đưa vào context thường xuyên

- `vendor/pyodide/**`: runtime compiled lớn; chỉ đọc metadata/package manifest khi nâng cấp Pyodide hoặc wheel.
- `bot/webapp/data/**`: dữ liệu lớn; chỉ mở dữ liệu topic/item cần thiết.
- `android/gradle/wrapper/gradle-wrapper.jar`, binary `.png`, `.wasm`, `.whl`, `.zip`: không hữu ích khi đọc context văn bản.
- `package-lock.json`: chỉ đọc/đổi khi dependency thay đổi; không cần nạp cho sửa UI/logic.
- `tools/e2e*.py`: chỉ nạp test tương ứng với khu vực sửa; không cần nạp hết.
- `docs/play/assets/**`, `src/assets/**`: chỉ mở khi chỉnh hình/branding.

## 8. Lệnh kiểm tra

```bash
STRICT_PATCHES=1 python3 tools/build.py bot
bash tools/test_all.sh              # không cần trình duyệt, mạng hay key
RUN_E2E=1 bash tools/test_all.sh    # thêm các bộ thử trên Chromium
npx cap sync android && cd android && ./gradlew assembleDebug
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

### 4.18 AI Learning Brain – Learning Hub

- Lõi: `bot/system/learning_hub.py` (không import UI, không gọi AI) + `bot/system/learning_hub_web.py` (route `/api/learning/{activity,state,overview,review,report,plan,plan/task,plan/explain,settings}`, đăng ký cuối `live_webapp.add_routes`). Người học luôn là `config.LOCAL_USER_ID`; `chat_id`/`user_id` client gửi bị bỏ qua (trả `ignored_fields`).
- Event chung (`record_activity`): whitelist `source_module/activity_type/skill/outcome/target_type`, điểm giữ thang gốc (`score` bắt buộc kèm `max_score`), `occurred_at` giây (mili giây tự đổi, chỉ nhận 30 ngày qua), metadata whitelist ≤ 2 KB (bỏ khóa audio/token/transcript…). Trùng `event_id` hoặc `(source_module, source_ref)` → `ok + duplicate`, không ghi thêm. Lỗi dữ liệu → 400 `{ok:false,error,message,field}`.
- Kế hoạch hôm nay (`build_daily_plan`): xác định, không cần Gemini; `settings_json.lang` lưu ngôn ngữ giao diện, khác ngôn ngữ hiện tại thì soạn lại mục chưa làm; trọng số `PLANNER_WEIGHTS` review 40/weak 30/goal 20/new 10; 3–5 task, dung sai max(2 phút, 10 %); một plan/ngày; gọi lại không trùng; mục mới đến hạn được thêm nếu còn thời lượng, nếu không trả `missing_due`; "Tạo lại" giữ task completed/skipped; task completed không bị đặt lại. Hoàn thành = event của module, bằng chứng adapter (lượt nói/nghe/viết/bài học/ôn từ/phiên /ontap sau khi tạo task) hoặc người dùng tự đánh dấu (`completed_event_id='manual'`). Mở task chỉ chuyển `in_progress`. Thời lượng/ngày lưu ở `learning_plan_settings` (mặc định đọc `students.daily_minutes` nếu thuộc 10/15/20/30/45/60) – không ghi `students.daily_minutes` hay `user_settings.daily_goal`.
- "Vì sao kế hoạch này?" (`POST /api/learning/plan/explain`): tùy chọn, `ai.generate` với dữ liệu kế hoạch; câu trả lời chứa mã CEFR/con số không có trong dữ liệu → bỏ, dùng câu xác định. Thiếu key/hết quota/offline → câu xác định.
- Hồ sơ năng lực: `skill_profile.score` (0–100, trung bình trượt outcome 85/60/30) – không phải CEFR; confidence `insufficient <2 · low 2–3 · medium ≥4 & ≥2 ngày · high ≥8 & ≥3 ngày`; ẩn điểm khi insufficient; `assessed_level` luôn null (app chưa có placement tổng thể), kết quả kiểm tra ngữ pháp ghi riêng ở `assessments` (phạm vi ngữ pháp).
- Tương thích: `dashboard()` không đổi; `insights()` thêm field `learning` (chỉ đọc). Vỏ app: `LearnHub` trong `src/app.js` (sheet Kế hoạch/Ôn tập/Báo cáo, `#pgHub` ở Tiến độ (`#lPlan/#lReview` ở Học tập đã bỏ), `#ctaToday` mở hoạt động tiếp theo của kế hoạch – không có kế hoạch thì vẫn `menu:lesson`; `#ctaReview` mở Ôn tập tổng hợp). Listener `data-lp`/`data-lp-task` riêng (capture), không đổi bộ delegation chính.
- Test: `tools/test_learning_hub.py` (trong `npm test`), mục cuối `tools/test_pyodide.mjs`, `tools/pending/e2e_learning_hub.py` (trình duyệt). Thiết kế: `docs/AI_LEARNING_BRAIN.md`.

### 4.19 Trang Luyện nói / nghe / viết / Kiểm tra

- Mỗi kỹ năng là một trang WebApp: `bot/webapp/{speaking,listening,writing,quiz}.html|js`, dùng chung `practice_core.js` (`window.PX`), `practice.css`, `exam_core.js` (`EX`), `exam.css`, `learning_events.js`. Mở bằng `SKILL_PAGES` trong `src/app.js` (đường vào: thẻ Học tập `data-tile`, ô Trang chủ, `tile:menu:*` của kế hoạch hôm nay, `AppHost.openTile`, nút trong tin cũ) + `ROUTES` (`src/app.js`) + `ROUTE_MAP` (`tools/build.py`).
- API Python `bot/system/practice_web.py` (đăng ký trong `live_webapp.add_routes`, không VIP): `GET /api/practice/overview`, `POST /tts`, `/speaking/new|evaluate`, `/listening/new|answer`, `GET /listening/history`, `/writing/new|submit`, `/quiz/start|progress|finish`, và `GET /library?skill=`, `POST /open {skill,id,mode}`, `GET /review?skill=&id=`. Đáp án câu nghe chỉ trả sau khi trả lời; đáp án Kiểm tra có trong dữ liệu (tự luyện). Lỗi: `{ok:false,error,message}` theo ngôn ngữ giao diện, không lộ lỗi thô.
- Dữ liệu vẫn nằm ở các bảng cũ (`speaking_turns`, `listening_attempts`, `writing_attempts`, sessions `quiz`), nên Learning Hub dò hoàn thành như trước. **Kho bài không còn nhận mục mới** từ 4 kỹ năng này.
- Không còn ô "Chat với gia sư" / "Đóng vai" ở vỏ app; handler Python (`menu:chat`, `menu:roleplay`, `/chat`, `/roleplay`) giữ nguyên để tin cũ không vỡ, nhưng vỏ app chuyển `menu:chat|roleplay` sang `/webapp/vip?teacher=1&tab=chat|roleplay`.
- **Kho bài**: đề/bài do AI tạo luôn được giữ — nói/nghe/viết ở bảng DB sẵn có (`speaking_challenges`, `listening_lessons`, `writing_challenges` + bảng lượt), bộ Kiểm tra ở JSON `DATA_DIR/practice_state/quiz_sets.json` (24 bộ gần nhất, nhóm theo `base`), ảnh Mô tả hình ảnh ở `DATA_DIR/practice_images/speaking_<id>.bin`; tất cả dưới `DATA_DIR` nên được `worker.js` đồng bộ IDBFS. `open` với `mode=resume|redo`: làm lại KHÔNG gọi AI (dùng lại đề/audio/ảnh); nghe tiếp tục không được gọi `start_listening_attempt` trên lượt đang `active` (nó đặt lại `current_index`). Lượt làm lại chưa làm gì không đổi trạng thái `done` của bài. Back không hỏi xác nhận: tự lưu rồi thoát.
- Test: `tools/test_practice_web.py` (165). Chi tiết DOM/luồng: `APP_CODE_MAP.md` mục 5.6.

### 4.20 Đa ngôn ngữ (i18n) – một "Ngôn ngữ sử dụng" cho toàn app

- **Một lựa chọn duy nhất (từ 21/12/2026):** người dùng chỉ chọn **Ngôn ngữ sử dụng** (`AppI18n.lang()`); giao diện (`ui()`), ngôn ngữ giải thích của gia sư (`support()`) và điều kiện nội dung theo ngôn ngữ (`native()`) là ba hàm đọc **luôn trả cùng một mã**, giữ tên cũ vì WebApp và prompt đang gọi; không còn cách đặt riêng từng loại. **Ngôn ngữ đích** luôn là English (`registry.json → target`): đổi ngôn ngữ sử dụng không đổi nội dung tiếng Anh của bài học. Trong tài liệu này "ngôn ngữ giải thích"/`support` = ngôn ngữ sử dụng. Python vẫn nhận `set_locale({ui, support})` nhưng vỏ app luôn gửi hai giá trị giống nhau.
- Nguồn chuỗi: `bot/i18n/registry.json` (40 locale: `code, native, english, script, dir, status, fallback, voice, aliases`; `default: en`) + `bot/i18n/<locale>/app.json` (vỏ app, hướng dẫn, `inpage`) và `bot.json` (Python). `vi` là bản gốc; khóa dạng `ns.hàm.slug` sinh từ câu tiếng Việt. Một giá trị có thể là object số nhiều `{one, few, many, other…}` (CLDR).
- Trạng thái thật: 17 locale `full` (vi, en, es, pt-BR, fr, de, it, ja, ko, zh-Hans, zh-Hant, id, th, tr, ru, ar, hi) đủ mọi khóa; 23 locale `partial` chỉ có bộ lõi 41 chuỗi `app.json` (chọn ngôn ngữ, thanh điều hướng, Trang chủ), phần còn lại theo `fallback` (pt-PT → pt-BR → en, còn lại → en). Bảng chọn ngôn ngữ ghi "dịch một phần" cho locale không `full`. Không bao giờ fallback về tiếng Việt.
- JS: `src/i18n.js` → `window.AppI18n` (`t, fmt, plural, dir, chain, match, lang, setLang, ui, support, native, pref, onChange`). Lưu lựa chọn ở localStorage `vz_lang` `{lang, v: 2, seen}`; `lang: 'auto'` = chưa chọn, theo `navigator.languages` (zh-TW/HK/MO → zh-Hant, iw → he, nb/nn → no). Mỗi file JS có `const Lx = (k, v) => window.AppI18n.t(k, v)`; mảng/object hằng dùng `Lx.map(...)` với chuỗi `'@@khóa'` (dịch lười). `{support_lang}`/`{ui_lang}` tự điền cùng tên ngôn ngữ sử dụng. `<html lang/dir>` cập nhật theo ngôn ngữ (RTL: ar, he, fa, ur). `index.html` có chữ mặc định tiếng Anh + `data-i18n` / `data-i18n-attr`.
- Lưu trữ: SQLite `user_settings.language` và `user_profiles.native_language` cùng bằng ngôn ngữ sử dụng (chỉ `app_runtime.set_locale` ghi; callback `setsupport:` trong chat chỉ đổi chế độ hỗ trợ); `students.explanation_language` chỉ giữ `vi`/`en` cho tương thích; `students.language_support` là chế độ Support/Balanced/Immersion, không phải ngôn ngữ; `set_profile()` không ghi các trường ngôn ngữ. Không coi mặc định `'vi'` cũ trong SQLite là lựa chọn của người dùng.
- Lần mở đầu: `onboarding()` bắt buộc chọn ngôn ngữ sử dụng trước (`LangSheet.first`, `vz_lang.lang` còn `auto` thì hiện; không đóng được bằng chạm nền/nút Back; nút Tiếp tục chỉ bật sau khi bấm chọn). Màn chào sau đó cũng khóa; lịch thông báo chỉ đặt sau khi vào app. E2E gọi `e2e.pick_language(page)` trước `#oName`.
- Nâng cấp từ bản cũ: không onboarding lại; chưa có `vz_lang` = chưa chọn → theo điện thoại; `LangSheet.upgradeNotice()` (`src/app.js`) hiện hộp báo một lần khi ngôn ngữ nhận được khác `vi`. Dữ liệu cũ `{ui, support, native}` được `migrate()` gộp một lần: lấy giá trị đã chọn tay đầu tiên theo thứ tự `ui` → `native` → `support` (ưu tiên ngôn ngữ người dùng đang thấy trên màn hình), không có thì `auto`; không đọc được `registry.json` thì không ghi đè. Bản sao lưu cũ khôi phục vào cũng đi qua bước này. Tổng quan cho người bảo trì: `docs/MULTILINGUAL_ARCHITECTURE.md`.
- WebApp: `src/inpage.js` dùng `window.parent.AppI18n` của vỏ app, đặt `lang/dir` cho trang và phát `app-lang` khi đổi ngôn ngữ.
- CSS các trang WebApp dùng thuộc tính logical (`margin-inline`, `inset-inline`, `text-align:start`); riêng phần tử căn giữa bằng `left:50%` giữ nguyên.
- Python: `bot/system/i18n.py` – `tr(key, **vars)`, `ltr()` (LazyText, dùng cho hằng cấp module, phải `str()` trước khi ghi SQLite/JSON), `set_locale(ui, support)` (vỏ app gọi RPC `set_locale` khi boot và khi đổi), `enum_label/stored_enum` (CSDL vẫn lưu giá trị tiếng Việt cũ của `goal`, `correction_mode` – chỉ dịch khi hiển thị), `packed/unpack` (task kế hoạch lưu khóa + biến trong `target_json['i18n']`, dựng lại theo ngôn ngữ lúc đọc). Không có `set_locale` thì Python mặc định `vi` (giữ tương thích test cũ).
- Build: `tools/build.py build_i18n()` chép `bot/i18n/**` sang `www/i18n/` và đưa vào `bot.zip` (`bot/i18n/`). `app.json` trong `bot.zip` chỉ giữ các khóa có tiền tố `PY_APP_PREFIXES`: Python dùng khóa `app` mới ngoài các tiền tố này thì phải thêm tiền tố (`test_i18n.py` kiểm tra). Ngược lại, `bot.json` không chép sang `www/i18n/`; riêng các khóa có tiền tố `WEB_BOT_PREFIXES` (hiện chỉ `bot.situations.*` – tên 200 tình huống của danh mục `situations.py`) được **gộp vào `www/i18n/<locale>/app.json` lúc build** để WebApp dịch được (nguồn duy nhất vẫn là `bot.json`, không chép tay sang `app.json`).
- Khóa gắn bằng `data-i18n` / `data-i18n-attr` hiển thị dạng chữ thuần: không viết `&amp;` hay thẻ HTML trong bản dịch (chỉ `data-i18n-html` hoặc `innerHTML` mới được). `AppI18n.lazy()` dịch cả object tạo trong iframe WebApp (khác realm).
- Quy tắc dịch: giữ nguyên placeholder `{x}`, thẻ HTML, số `**`, nhãn nút `[[...]]` trong hướng dẫn phải trùng nhãn giao diện của chính ngôn ngữ đó; tên riêng giữ Latin (Vozneli, Lily, Leo, AI Live, Speaking Coach); câu thoại tiếng Anh của bot giữ English. Dịch do Claude làm, không gửi nội dung ra dịch vụ dịch máy.
- **Prompt AI theo ngôn ngữ giải thích (GĐ4, đã làm):** mọi prompt lấy ngôn ngữ từ MỘT hàm `language.language_context(student)` → `{ui, ui_name_en, support, support_name_en, support_native, support_dir, support_voice, target:'en', mode, l1_profile}` (`support` = `i18n.support()` do vỏ app đặt qua `set_locale`). Không còn "Vietnamese learner"/"explain in Vietnamese" cứng trong prompt; câu tiếng Việt chỉ còn ở hồ sơ L1 `vi` và chuỗi giao diện.
  - Khối chung `language.prompt_block(student, ctx)` ("LANGUAGES …": đích English, giải thích bằng `support_name_en`, field `*_vi` là tên lịch sử, giọng điệu/xưng hô, ghi chú khi giao diện ≠ giải thích (không còn xảy ra từ vỏ app), chế độ hỗ trợ, không phiên âm bằng chữ bản ngữ, khó khăn điển hình của người nói L1 – chỉ là xu hướng). Hàm phụ: `learner_phrase`, `mode_line`, `l1_style`, `cause(key)`, `goal_en`/`correction_en` (CSDL vẫn lưu giá trị tiếng Việt cũ, prompt gửi tiếng Anh), `lesson_prompt/feedback_prompt/roleplay_prompt/quiz_prompt/vocab_prompt` (có bản English-only khi support = en).
  - Hồ sơ L1: `bot/i18n/l1/<code>.json` cho 17 ngôn ngữ nhóm 1 (`language_en, register, persona, grammar[], pronunciation[], vocabulary[], teaching[], causes{}, level_examples{}`); `en` = "chưa biết L1" (không có ghi chú L1). Biến thể vùng (pt-PT…) dùng ghi chú của gốc nhưng bỏ register/persona/ví dụ; ngôn ngữ nhóm 2 → hồ sơ chung (`generic: true`), không bao giờ mượn hồ sơ `vi`. Thư mục `l1` vào `bot.zip`, không chép sang `www/i18n` (JS không dùng).
  - Hợp đồng dữ liệu giữ nguyên: tên field JSON `*_vi` (`teacher_message_vi`, `explanation_vi`, `meaning_vi`, `prompt_vi`, `study_guide_vi`…) không đổi, nội dung viết bằng ngôn ngữ giải thích; bài sinh mới có thêm `support_lang` (`lesson_factory`, `vip_lesson`, phản hồi `practice_web`). Bài cũ không có trường này = `vi`. `learner.claim_random_shared_lesson(..., support_lang=)` ưu tiên bài kho cùng ngôn ngữ, hết thì lấy bài khác. Kho câu hỏi Kiểm tra theo ngôn ngữ: `language.bank_key(key)` (`vi` giữ khóa cũ, khác → `key@<code>`).
  - Loại lỗi: prompt yêu cầu `l1_interference`; `teacher_memory.ERROR_ALIASES` đổi về giá trị đã lưu `vietnamese_interference` (enum CSDL không đổi).
- Giọng đọc (GĐ6): `registry.json` có `voice` và `spoken` (nhãn đọc "Bước n", "Thử thách cuối bài"). Lời giải thích của bài học đọc theo `lesson.support_lang` (thiếu = `vi`), hội thoại giữ `en-US`; vẫn 1 request TTS/bài (hội thoại 2 người: giọng nam/nữ riêng, xem 4.10). `tts.synthesize_support` (tên cũ `synthesize_vietnamese` là bí danh). Gợi ý căn timeline = ngôn ngữ các đoạn + `en-US`. `inpage.js` lùi giọng khi máy thiếu (đúng mã → ngôn ngữ chính → `en-US`).
- Tình huống nhập vai: `situations.py` giữ tiêu đề tiếng Việt làm dữ liệu (kho bài `lesson_factory`, khóa `place_id`/`situation_id` không đổi); mỗi tình huống có `title_key` (`bot.situations.<nhóm>.<nn>`), hiển thị qua `situation_title(item, lang)` và `group_name(key, lang)` (`bot.situations.g.<nhóm>`). `roleplay.py` hiện theo ngôn ngữ giao diện, prompt gửi AI dùng bản `en`, lời dẫn đọc theo ngôn ngữ giải thích.
- Mô tả hình ảnh: 16 cảnh trong `practice_web.PICTURE_SCENES`; `_scene_text()` trả cảnh và nghĩa từ gợi ý theo ngôn ngữ giải thích từ khóa `bot.picture.sNN` / `bot.picture.sNN.wM` (`vi` dùng dữ liệu gốc; ngôn ngữ nhóm 2 lùi về `en`: mô tả và giải nghĩa tiếng Anh). Cảnh không nằm trong danh sách (đề cũ) vẫn hiện tiếng Anh, nghĩa trống.
- Hồ sơ học viên: CSDL vẫn lưu `goal`/`correction_mode` tiếng Việt (kể cả mặc định `Giao tiếp tiếng Anh`, đã có trong `i18n.LEGACY_ENUMS`). `app_runtime.profile_settings()` trả thêm `keys: {goal, correction}` (mã trung lập); màn Cá nhân (`renderSettings` trong `src/app.js`) hiển thị và chọn theo `keys`, không so chuỗi tiếng Việt với nhãn đã dịch. Thông báo của `learning_hub_web.py` (`bot.hub.*`), lỗi audio bài học (`bot.audio.*`), câu hỏi ôn từ giáo viên Live tạo (`bot.memory.*`, theo ngôn ngữ giải thích) và lỗi thiếu model Live (`bot.live.no_model`) đi qua catalog.
- Giá PRO: trên máy thật giá lấy từ Google Play (`priceString`, đúng tiền tệ vùng); khi chưa có dữ liệu cửa hàng hiện giá gốc VND định dạng theo ngôn ngữ giao diện (`AppI18n.fmt.number`). Ngày giờ ở `premium.js`, `ads.js` dùng `AppI18n.fmt.date/time`, không còn `'vi-VN'` cứng.
  - Fallback khi chưa có cache/không có key/offline: tên chủ đề – nhánh hiện tiếng Anh; nghĩa hiện "chưa có nghĩa"; bài tập cần nghĩa đổi sang nghe/chép; không hiện tiếng Việt thay thế. Từ, IPA, ví dụ tiếng Anh giữ nguyên; không phiên âm bằng chữ bản ngữ.
  - Giới hạn: tìm theo nghĩa chỉ quét nghĩa đã cache; chuỗi đã lưu trong lịch sử (tên nhánh ở Tái tạo Mindmap, báo cáo tuần/giải thích lỗi đã lưu) giữ ngôn ngữ lúc tạo.
  - Test: `tools/pending/test_v6_l10n.py` (test 6: fr → ja → fr dùng lại cache, tiến độ không đổi; test 8: offline; `l10n.js` chạy thật qua node).
- Test: `tools/test_i18n.py` (registry, catalog đủ khóa/placeholder/thẻ, không lẫn tiếng Việt, tr/fallback/enum/LazyText/số nhiều), `tools/test_i18n.mjs` (chạy `src/i18n.js` thật: một ngôn ngữ sử dụng, gộp dữ liệu cũ, nhận ngôn ngữ máy, chọn tay được giữ khi mở lại, fallback, RTL, định dạng số), `tools/pending/e2e_language.py` (Playwright: luồng chọn ngôn ngữ trên app thật). JS test cắt đoạn mã từ `app.js` dùng `tools/i18n_stub.mjs` để có `Lx`/`AppI18n` tiếng Việt.
