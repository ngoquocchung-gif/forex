# Career English – Tiếng Anh chuyên ngành (tính năng chỉ dành cho PRO)

Tài liệu mô tả đúng những gì đã được triển khai trong mã nguồn. Phần chưa xác minh được ghi riêng ở mục 14.

## 1. Mục đích và phạm vi

Career English là một hệ thống học nằm **bên trong** app English AI Tutor, không phải app riêng:

- Không đăng nhập mới, không thanh toán mới, không gói mới. Quyền dùng là entitlement RevenueCat `pro` đã có (xem `docs/PRO_VA_QUANG_CAO.md`).
- Không đổi giá, sản phẩm Google Play, cách tính hạn PRO, giới hạn FREE, AdMob hay video thưởng.
- Không cần VPS hay backend riêng: dữ liệu nằm trong SQLite của app; AI gọi bằng Gemini key của người dùng.
- Mô tả hiển thị cho người học: *Learn English for your profession. Build the vocabulary, communication skills and workplace confidence you need to succeed in your career.*

Cấu trúc nội dung: **Ngành → Chuyên môn → Vai trò → Lộ trình → Module → Bài học → Luyện tập → Đánh giá.**

## 2. Các file

| File | Vai trò |
|---|---|
| `bot/system/career_catalog.py` | Danh mục 16 ngành + ngành tự nhập `custom` (chuyên môn, vai trò, tình huống, loại tài liệu, cặp vai nhập vai). Đọc thêm ngành từ `DATA_DIR/career_catalog_extra.json`. `catalog_version()` dùng làm khóa cache bản dịch danh mục. |
| `bot/system/career_english_ai.py` | Prompt, bộ kiểm tra (validator) và vòng gọi AI có sửa lỗi có giới hạn (`ask`: tối đa 2 lần, lần 2 kèm lý do lỗi). Ghi `ai_usage`. 9 tiêu chí, loại lỗi, phạm vi an toàn, chân dung giáo viên Lily/Leo (chỉ ảnh hưởng giọng văn lời nhắc). |
| `bot/system/career_english.py` | Lưu trữ và nghiệp vụ: hồ sơ, khóa học, module, bài, tiến độ, lượt luyện, từ vựng + ôn tập, bản dịch lớp phủ, bài kiểm tra đầu vào, nhập vai, báo cáo, âm thanh bài học. |
| `bot/system/career_english_audio.py` | Chọn giọng theo giới tính, gộp lượt thoại thành nhóm ≤ 2 người nói, gọi TTS, nối WAV, căn thời gian từng câu (`audioTimeline`). |
| `bot/system/career_english_web.py` | Route `/webapp/career-english` và `/api/career-english/*` (đăng ký trong `live_webapp.add_routes`). Người dùng luôn lấy từ `_current_user()`; không đọc `user_id` từ client. |
| `bot/webapp/career_english.html`, `career_english.js`, `career_english_lesson.js`, `career_english.css` | Giao diện (iframe WebApp). Dùng lại `exam_core.js`, `practice_core.js`, `exam.css`, `practice.css`, token màu `tokens.css`. |
| `src/premium.js`, `src/app.js`, `src/inpage.js`, `src/index.html` | Khóa PRO, thẻ ở tab Học, banner thiếu API key, ánh xạ route. |
| `bot/models.json` | 6 tính năng model: `career_course`, `career_lesson`, `career_grade` (hồ sơ newest) và `career_l10n`, `career_test`, `career_roleplay` (hồ sơ lite). Không ghi tên model trong code. |
| `bot/i18n/<locale>/app.json` | Khóa `ce.*`, `premium.*career_english*`, `app.routes.career_english`, `inpage.common.career_english*` cho 17 ngôn ngữ đầy đủ. |

## 3. Dữ liệu (SQLite chính, `learner.db()`, migration idempotent)

Bảng `career_english_*`: `meta` (schema_version), `profiles`, `courses`, `modules`, `lessons`, `progress`, `attempts`, `terms`, `reviews`, `localizations`, `daily`, `sessions`.

- Một hồ sơ nghề (`profiles`) có đúng một khóa học (`courses.profile_id UNIQUE`); `path_key` chống tạo trùng cùng ngành + chuyên môn + vai trò.
- Mọi bảng khóa theo `user_id` lấy từ máy chủ cục bộ; người dùng khác không thấy dữ liệu của nhau.
- Lưu trữ hồ sơ (`archive`) chỉ ẩn, **không xóa** dữ liệu. Hết hạn PRO chỉ chặn API, không xóa hay reset gì.
- Dữ liệu nằm trong DB chính nên đi theo sao lưu/khôi phục hiện có. Không có API key trong bảng nào.
- File audio bài học: `DATA_DIR/career_audio/<lesson_id>.wav` (đường dẫn lưu trong `career_english_lessons`). Đây là cache có thể tạo lại.

## 4. Luồng người học

1. **Thẻ ở tab Học** → trang Career English (`/webapp/career-english`). FREE thấy thẻ khóa và mở trang PRO.
2. **Hồ sơ nghề**: ngành (hoặc nghề tự nhập) → chuyên môn → vai trò, mục tiêu, trình độ hiện tại/mục tiêu (mặc định lấy từ hồ sơ học viên), ngữ cảnh (nội bộ / đối tác / khách hàng / quốc tế), giọng Anh (Mỹ / Anh / quốc tế), số phút mỗi ngày, kỹ năng ưu tiên, giáo viên (Lily/Leo).
3. **Kiểm tra đầu vào** (có thể bỏ qua): từ vựng, ngữ pháp, đọc, nghe, nói, viết. Kết quả là ước tính CEFR (`official:false`, `not_job_competence:true`), tách khỏi kiến thức chuyên ngành.
4. **Lộ trình (outline)**: AI chỉ tạo khung 4–8 module, mỗi module 3–6 bài. Chưa tạo nội dung bài.
5. **Mở bài**: nội dung đầy đủ của **một** bài chỉ được tạo khi người học mở bài đó, rồi lưu cache (`content_json`, `content_version`, `content_hash`).
6. **Trong bài**: Tổng quan → Từ vựng → Mẫu câu → Hội thoại → Nghe → Đọc → Nói → Viết → Nhập vai → Kiểm tra → Hoàn thành.
7. **Hoàn thành bài**: bài kiểm tra nhỏ đạt ≥ 60% **và** có ít nhất một lượt luyện (nói, viết hoặc nhập vai). Từ vựng của bài được thêm vào danh sách ôn tập.
8. **Ôn từ** (thẻ ghi nhớ, lặp lại ngắt quãng), **Báo cáo** (9 tiêu chí, lỗi lặp lại, thời gian, so sánh với học tiếng Anh chung).

Mọi thao tác ghi dùng `client_id` ổn định ở phía trang để gọi lặp (mất mạng, bấm đúp) không tạo bản ghi trùng.

## 5. Nội dung một bài học

`title`, `objectives[]`, `terms[]` (8–14: `term, ipa, pos, definition, context, example, collocations, related, mistakes, register, acronym, contrast`), `expressions[]` (chức năng giao tiếp, cách nói chuyên nghiệp / thông thường), `grammar`, `characters[]` (`character_id, name, role, gender`), `dialogues[]` (mỗi lượt có `character_id`), `listening`, `reading`, `speaking.prompts[]`, `writing`, `quiz[]`.

- Đáp án và bài mẫu bị cắt khỏi dữ liệu gửi cho trang; câu trắc nghiệm/điền từ được chấm ở máy chủ cục bộ (`POST .../submit`).
- Bộ kiểm tra từ chối nội dung không đạt (thiếu mục, nhân vật không khớp, giới tính sai, lời giải thích chung chung, lẫn ngôn ngữ). Chỉ sửa lại tối đa 1 lần (`MAX_ATTEMPTS = 2`), sau đó báo lỗi để người học thử lại.

## 6. An toàn lĩnh vực

Mỗi ngành có `scope`: `medical` (Y tế), `financial` (Tài chính), `legal` (Luật), `safety` (Xây dựng, Kỹ thuật), `aviation` (Hàng không & Ô tô), hoặc rỗng. Với `scope` khác rỗng:

- Prompt chèn quy tắc phạm vi (`SCOPE_RULES`): chỉ dạy ngôn ngữ giao tiếp, không đưa chẩn đoán, điều trị, liều thuốc, khuyến nghị đầu tư, nhận định pháp luật, ngưỡng an toàn, quy trình khai thác thật; số liệu ví dụ phải rõ ràng là minh họa.
- Bộ kiểm tra (`SCOPE_FORBIDDEN`) là lớp chặn bổ sung theo mẫu và loại nội dung vi phạm rõ ràng: liều lượng (mg, ml, units…) và "take/inject/administer + số" ở Y tế; "guaranteed return/profit", "you should buy/sell/invest" ở Tài chính; "you will/should win/sue" ở Luật; giá trị mô-men/áp suất/tải (Nm, kN, psi, bar) ở nhóm an toàn; "V1/VR/V2 = số" ở Hàng không. Đây là lưới an toàn, **không** thay thế việc chuyên gia ngành thẩm định nội dung.
- Trang hiển thị nhãn phạm vi (`ce.scope.*`): nội dung chỉ dạy tiếng Anh nghề nghiệp, không thay thế hướng dẫn chuyên môn.
- Ngành **Y tế** chỉ dùng thuật ngữ hành chính, giao tiếp và thuật ngữ chung: không chẩn đoán, không liều thuốc, không hướng dẫn lâm sàng.

## 7. Âm thanh

- Tái dùng `tts`, `voice_catalog`, `model_registry`; không khóa tên model.
- **Giọng**: `cast_voices` chọn giọng khớp giới tính của từng nhân vật, nhất quán trong cả bài; nhân vật khác nhau dùng giọng khác nhau khi danh mục cho phép.
- **Giới hạn 2 người nói/request**: lượt thoại được gộp thành nhóm ≤ 2 nhân vật (`MAX_GROUP_CHARS = 7000`, tối đa `MAX_REQUESTS = 4` request), mỗi nhóm đúng 1 lần gọi `tts.synthesize_lesson`, rồi nối thành **một file WAV** (khoảng lặng 450 ms).
- **Căn thời gian**: `audioTimeline` = `{version, alignment_status, audio_duration_ms, tts_requests, segments[{id, section, character_id, voice, start_ms, end_ms}], voices, models}`. Căn bằng cách dò khoảng lặng; không đủ chắc chắn thì ước lượng theo số ký tự và ghi `alignment_status:"estimated"` (trang hiển thị ghi chú "ước tính"). Bấm một dòng sẽ phát đúng đoạn của dòng đó.
- Lưu cache theo bài; tạo lại chỉ khi người học bấm. Chưa có audio thì dùng giọng đọc của trình duyệt làm dự phòng.
- **Trong app (Pyodide)**: `pyshims/app_runtime.py` có bản async của `tts.synthesize_lesson` (một request, không tự gửi lại, giữ cơ chế bỏ model không có gói miễn phí tối đa 4 lần).
- Hướng dẫn của giáo viên Lily/Leo là **chữ**, không phát giọng riêng.

## 8. Đa ngôn ngữ

- Ngôn ngữ giao diện, ngôn ngữ hỗ trợ (giải thích) và ngôn ngữ đích (tiếng Anh) là ba thứ riêng.
- Nội dung chuẩn luôn bằng tiếng Anh. Lớp bản địa hóa (`l10n`: nghĩa, giải thích, ghi chú lỗi, mục tiêu, đề nói/viết, giải thích đáp án) được tạo khi cần và cache trong `career_english_localizations` theo **ngôn ngữ + `content_version` + `content_hash`**. Sửa nội dung → hash đổi → cache cũ không dùng.
- Khi ngôn ngữ hỗ trợ là tiếng Anh thì không tạo lớp phủ (`ce.err.not_needed`). Không có chuyện lùi về tiếng Việt cho ngôn ngữ khác.
- Danh mục ngành/chuyên môn/vai trò có lớp dịch riêng (`/catalog/l10n`), cache theo `catalog_version()`.
- Chuỗi giao diện `ce.*` có đủ 17 ngôn ngữ nhóm 1 (vi, en, es, pt-BR, fr, de, it, ja, ko, zh-Hans, zh-Hant, id, th, tr, ru, ar, hi). 23 ngôn ngữ nhóm 2 giữ cơ chế fallback hiện có. CSS dùng thuộc tính logic nên RTL (ar) hoạt động; `tools/test_rtl.py` kiểm tra file CSS.
- Lỗi của máy chủ cục bộ trả `{ok:false, error, message}` với `message` đã dịch qua `ce.err.*` (12 thông điệp, không lộ thông tin kỹ thuật).

## 9. Chi phí AI và độ bền

- Tính năng model riêng, ghi `ai_usage` theo tính năng (`career_course`, `career_lesson`, `career_grade`, `career_l10n`, `career_test`, `career_roleplay`).
- Chỉ tạo lộ trình khi người học bấm; chỉ tạo bài khi mở bài; lớp dịch chỉ tạo khi cần và có cache.
- Chống trùng: một khóa học/bài chỉ có một lượt tạo đang chạy (giành quyền nguyên tử bằng `gen_started_at`); gọi lặp trả về trạng thái "đang tạo".
- Phục hồi tạo dở: tạo quá `STALE_SECONDS = 600` giây mà chưa xong bị coi là bị ngắt (đóng app) và cho phép tạo lại; lỗi lưu `gen_error` ở dạng mã, không lộ chi tiết.
- Chấm bài nói/viết trả lỗi **cụ thể**: câu người học nói, bản sửa, lý do, loại lỗi (`ERROR_TYPES`), bài tập sửa. Bộ kiểm tra bác lời khen chung chung.

## 10. Học tập và báo cáo

- 9 tiêu chí: từ vựng, ngữ pháp, nghe, độ trôi chảy, phát âm, viết, giao tiếp, mức độ trang trọng, hoàn thành yêu cầu. Điểm 0–10; tiêu chí chưa có dữ liệu hiển thị "chưa đánh giá".
- Kết quả AI chỉ là ước tính; giao diện luôn ghi không phải điểm chính thức hay chứng chỉ CEFR.
- **Learning Hub**: `record_activity` với `source_module = 'career_english'` và metadata `industry`; thống kê Career phân biệt được với học chung. Trang báo cáo Career riêng (`GET /api/career-english/report`) gồm tiến độ module, thời gian, từ vựng, 9 tiêu chí, lỗi lặp lại, kết quả đầu vào, so sánh thời gian Career vs học chung.
- Nhập vai: text từng lượt (tối đa `ROLEPLAY_TURNS = 12`), độ khó tự điều chỉnh (dễ/vừa/khó), mỗi lượt có gợi ý sửa; kết thúc có chấm điểm và danh sách từ nên ôn.

## 11. Khóa PRO – cách thực thi

Nguồn sự thật là **vỏ app** (RevenueCat entitlement `pro` qua `AppPro`), không phải `billing.is_vip()` của Python. Tính năng có id `career_english`.

| Lớp | Nơi | Hành vi |
|---|---|---|
| Thẻ giao diện | `src/index.html`, `AppPro.paintBadges` | FREE thấy thẻ khóa + huy hiệu PRO; bấm mở Paywall (lời mời riêng cho Tiếng Anh chuyên ngành). |
| Mở trang | `src/app.js` `careerBlocked()` trong `WebApp.open` | Chặn mở `/webapp/career-english`, deep link; mở Paywall thay thế. |
| Tải xong iframe | `WebApp.onLoad` | Nếu bị chặn thì đóng khung, nên điều hướng iframe trực tiếp cũng không vào được. |
| Mọi API | `AppPro.beforeApi` | Cổng đặt **trước** `if (method !== 'POST') return null;`: mọi phương thức (GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS) tới `/api/career-english/*`, trả `402 {ok:false, pro_required:true, feature:"career_english", message}` và mở Paywall. So khớp theo từng đoạn đường dẫn sau khi giải mã (tới 3 lớp `%`), đổi `\` thành `/`, không phân biệt hoa thường, nhận cả `career_english` và `career-english(.html)`, URL tuyệt đối, `..`, `?query`, `#hash`. |
| Dự phòng | `AppHost.apiFetch` | Nếu thiếu `AppPro` thì vẫn trả 402 cho đường dẫn Career English. |
| Trong trang | `career_english.js` | Kiểm tra `AppWebView.pro` khi khởi động; nhận 402 `pro_required` thì hiện màn khóa; `AppWebView.pro.onChange` khóa ngay khi hết hạn. |

- Hết hạn PRO: API bị chặn từ request kế tiếp; **dữ liệu giữ nguyên**; mua lại là dùng tiếp.
- Hoàn tiền/thu hồi entitlement (RevenueCat báo) → khóa lại ngay. Mất mạng khi chưa từng xác nhận PRO → vẫn khóa.
- Client không gửi `user_id`; máy chủ cục bộ chỉ tin `_current_user()`.
- Giới hạn có chủ đích: Python chạy trên chính thiết bị nên lớp khóa nằm ở vỏ app (giống tính năng PRO khác). Kẻ có quyền sửa APK/WebView có thể vượt qua mọi khóa phía client; không có máy chủ riêng để xác thực lại.

## 12. API `/api/career-english/*`

Thành công `{ok:true, data}`; lỗi `{ok:false, error, message}`.

GET `catalog`, `catalog/l10n`, `home`, `courses`, `courses/{id}`, `lessons/{id}`, `lessons/{id}/audio`, `lessons/{id}/audio/file`, `lessons/{id}/roleplay`, `terms`, `report`.
POST `catalog/l10n`, `profiles`, `profiles/{id}`, `profiles/{id}/archive|level|test|course`, `tests/{id}/submit`, `lessons/{id}/progress|submit|practice|complete|l10n|audio|roleplay`, `roleplay/{id}/turn|finish`, `reviews`.

## 13. Thêm một ngành mới

1. **Không cần sửa code** (khuyến nghị cho dữ liệu bổ sung): tạo `DATA_DIR/career_catalog_extra.json` dạng `{"industries":[{"id":"agriculture","name":"Agriculture","icon":"🌾","scope":"","specs":[{"id":"crop","name":"Crop Production","roles":["Farm Manager","Agronomist"]}],"scenarios":[…≥4…],"documents":[…],"pairs":[["Farm Manager","Buyer"]]}]}`. Ngành sai định dạng bị bỏ qua, không làm lỗi app; tên hiển thị lấy từ `name` nếu chưa có khóa dịch.
2. **Ngành dựng sẵn**: thêm một mục vào `INDUSTRIES` trong `career_catalog.py`, tăng `CATALOG_VERSION`, thêm khóa `ce.ind.<id>` vào 17 `app.json`; `tools/test_career_english.py` sẽ báo thiếu bản dịch.
3. Với ngành có rủi ro chuyên môn, đặt `scope` phù hợp (mục 6).

## 14. Giới hạn đã biết và phần chưa xác minh

- **Chưa chạy trên Android thật và chưa gọi Gemini/TTS thật.** Test dùng AI và HTTP giả; chất lượng nội dung, độ chính xác chuyên ngành và độ chuẩn căn thời gian trên giọng thật chưa được kiểm chứng. Nội dung chuyên ngành do AI tạo, chưa có chuyên gia ngành thẩm định.
- Nhập vai là **văn bản từng lượt**, chưa tích hợp Gemini Live; Lily/Leo ảnh hưởng giọng văn lời nhắc, chưa có giọng nói riêng trong Career English.
- Bài kiểm tra đầu vào phần nghe dùng giọng đọc của trình duyệt.
- Căn thời gian âm thanh dựa trên khoảng lặng; khi không đủ chắc chắn là `estimated`.
- Chỉnh sửa hồ sơ chỉ ảnh hưởng các bài **tạo sau đó**; bài đã tạo giữ nguyên (trang có ghi chú).
- `npx cap sync android` và build APK/AAB **chưa chạy** trong môi trường phát triển này (thiếu thư mục `android/`, `vendor/pyodide`).

## 15. Kiểm thử

- `python3 tools/test_career_english.py` – 392 kiểm tra: danh mục, schema/migration, hồ sơ, tạo lộ trình, phục hồi tạo dở, tạo bài, an toàn lĩnh vực, chấm và hoàn thành, từ vựng/ôn tập, báo cáo, lớp dịch, kiểm tra đầu vào, nhập vai, âm thanh (giọng, request, timeline, cache), bản async trong Pyodide, handler web, sao lưu/khôi phục/đa người dùng, vệ sinh mã nguồn, khóa i18n 17 ngôn ngữ, không còn chữ Việt cứng ở JS/HTML/CSS.
- `node tools/test_career_pro.mjs` – 39 kiểm tra khóa PRO: FREE bị chặn ở 34 dạng URL × 10 phương thức, PRO đi qua, hết hạn, hoàn tiền, Trọn đời, mất mạng, thứ tự cổng trong `beforeApi`.
- Cả hai đã đăng ký trong `tools/test_all.sh`.
