# AI Learning Brain (Learning Hub)

Lớp tổng hợp việc học của mọi module thành bốn thứ: **sự kiện học chung**, **Ôn tập tổng hợp**, **Kế hoạch hôm nay**, **hồ sơ năng lực và báo cáo**. Chạy hoàn toàn trên máy (SQLite trong Pyodide), không cần AI để chạy; AI chỉ dùng cho nút "Vì sao kế hoạch này?".

## 1. File

| File | Vai trò |
|---|---|
| `bot/system/learning_hub.py` | Schema, ghi event, adapter đọc các module, hàng đợi ôn tập, planner, tổng quan, báo cáo |
| `bot/system/learning_hub_web.py` | Route `/api/learning/*` (không qua VIP, người học luôn là `LOCAL_USER_ID`) |
| `bot/webapp/learning_events.js` | `window.LearningEvents`: hàng chờ gửi event có thử lại (localStorage `learning_events_pending_v1`) |
| `src/app.js` (`LearnHub`) | Bảng trượt Kế hoạch / Ôn tập / Báo cáo, `#pgHub` ở Tiến độ, nút `#ctaToday`/`#ctaReview` ở Trang chủ |
| `tools/test_learning_hub.py`, mục cuối `tools/test_pyodide.mjs`, `tools/e2e_learning_hub.py` | Test |

Route: `POST /activity`, `POST /state`, `GET /overview`, `GET /review`, `GET /report?days=7|30`, `GET|POST /plan`, `POST /plan/task`, `POST /plan/explain`, `GET|POST /settings` (tất cả dưới `/api/learning`).

## 2. Quyết định kiến trúc

1. **Không thêm RPC worker.** Vỏ app gọi `/api/learning/*` bằng `Server.http` như WebApp; POST tự `markDirty` để lưu bền.
2. **Event chỉ cho nguồn chưa có bảng kết quả trong SQLite** (Ngữ pháp WebApp, Luyện thi). Từ vựng/ngữ pháp chat, nghe, nói, viết, bài học, Teacher Live, 6000 từ đã có bảng riêng → đọc bằng adapter, không phát event thêm (tránh đếm đôi). Learning Hub **không ghi** `skill_evidence`/`skill_profile`.
3. **Ảnh chụp tiến độ Ngữ pháp** (`learning_module_state`): Python không đọc được localStorage nên trang Ngữ pháp gửi khi mở trang và sau mỗi lượt; vỏ app cũng gửi từ localStorage cùng origin để tiến độ có từ trước vẫn vào Ôn tập tổng hợp.
4. **Planner xác định** (`select_tasks`), trọng số `PLANNER_WEIGHTS = {review 40, weak 30, goal 20, new 10}` (heuristic sản phẩm, chỉnh trong code). Thời lượng chọn trong `PLANNER_MINUTES` (mặc định 20), số task 3 (≤ 15 phút) · 4 (≤ 30 phút) · 5 (còn lại), vượt thời lượng tối đa 10% hoặc 2 phút (lấy mức lớn hơn). Một plan mỗi ngày; plan đã có chỉ được *thêm* mục đến hạn khi còn thời lượng (`_top_up_due`), không thì trả `missing_due` để UI gợi ý "Tạo lại". Đổi thời lượng hoặc "Tạo lại" chọn lại task `pending/in_progress`, giữ `completed/skipped`. Refresh trang không sinh lại vô hạn.
5. **Task chỉ hoàn thành khi có bằng chứng:** event của module, dữ liệu adapter (lượt nói/nghe/viết/bài học/ôn 6000 từ/phiên `/ontap` sau thời điểm tạo task) hoặc người dùng tự đánh dấu (`completed_event_id='manual'`). Mở task = `in_progress`; bỏ qua = `skipped`, không tính là thất bại.
6. **Thời lượng/ngày** lưu riêng `learning_plan_settings`; mặc định đọc `students.daily_minutes` nếu hợp lệ, không ghi đè trường cũ.
7. **Không bịa năng lực:** `skill_profile.score` hiển thị là "điểm bằng chứng 0–100", ẩn khi ít hơn 2 lần chấm; `estimated_level` chỉ hiện khi confidence ≥ medium; `assessed_level` = null (chưa có placement tổng thể); điểm IELTS/SAT giữ thang gốc, không quy thành điểm kỹ năng; "tiến bộ" chỉ khi có ≥ 2 mốc cùng thang mỗi kỳ. Không ghi đè trình độ người dùng chọn bằng điểm một bài quiz ngắn. Thời gian học chỉ hiện khi có duration đáng tin, không suy ra từ số lần mở màn.
8. **AI chỉ cho "Vì sao kế hoạch này?"** do người dùng bấm. Đầu ra bị kiểm tra: mã CEFR/con số không có trong dữ liệu → bỏ, dùng câu xác định. AI không được tạo task, đặt điểm/CEFR, đổi lịch SRS, đánh dấu hoàn thành hay ghi đè plan đã hoàn thành. Lỗi quota/offline → dùng template.

## 3. Ôn tập tổng hợp

Nguồn: `review_coach` (đến hạn), `teacher_memory` (lỗi/khái niệm cần ôn), 6000 từ (SRS/FSRS đến hạn), Ngữ pháp WebApp (ảnh chụp), Luyện thi (câu sai đã lưu). Ưu tiên: đến hạn → lỗi lặp lại có tác động cao → vừa sai/quên → kỹ năng yếu có đủ bằng chứng → nội dung mới cân bằng kỹ năng (`WEAK_SKILL_SCORE = 55`, cần ≥ 3 lần chấm). Mỗi mục có lý do hiển thị, module gốc, deep link hợp lệ; không tạo chu kỳ SRS song song, không xóa trạng thái SRS của module gốc, không gộp hai mục khi thiếu khóa xác định.

Confidence (`CONFIDENCE_RULE`): `insufficient` < 2 bằng chứng · `low` 2–3 · `medium` ≥ 4 và ≥ 2 ngày · `high` ≥ 8 và ≥ 3 ngày.

## 4. Dữ liệu và tương thích

- Bảng mới (`CREATE … IF NOT EXISTS`): `learning_activity_events` (UNIQUE(chat_id,event_id) + chỉ mục duy nhất từng phần (chat_id,source_module,source_ref) khi source_ref ≠ ''), `learning_module_state`, `learning_plans` (UNIQUE(chat_id,plan_date)), `learning_plan_tasks` (UNIQUE(plan_id,task_key)), `learning_plan_settings`. `learner.init_db()` gọi `learning_hub.ensure_schema()`.
- Giữ nguyên localStorage `grammar_progress_v1`, `grammar_cfg_v1`, `grammar_why_*`, `exam_history_v1`, `exam_active_v1`, `exam_*_cfg`, IndexedDB `english_coach_exam/reviews`. Key mới: `learning_events_pending_v1`.
- Sao lưu/khôi phục: bảng mới nằm trong SQLite nên đi theo `.db`/`.eatbackup`; `import_db` → `_reset_schema_flags()` đặt lại `_SCHEMA_READY` để migration chạy lại. `dashboard()` không đổi, `insights()` chỉ thêm field `learning`.
- Career English (`bot/system/career_english.py`) ghi event với `source_module = 'career_english'` và metadata `industry` (cả hai nằm trong whitelist `SOURCE_MODULES` / `METADATA_KEYS`), nên thống kê phân biệt được học nghề với học chung; từ vựng nghề có hàng đợi ôn riêng trong `career_english_terms`/`career_english_reviews` (không trộn vào `get_review_queue`). Báo cáo riêng: `GET /api/career-english/report` (`docs/CAREER_ENGLISH.md` mục 10). Nếu ghi event lỗi, bài học vẫn lưu bình thường (lỗi chỉ được ghi log).
- Whitelist metadata, giới hạn kích thước JSON/chuỗi; không lưu API key, transcript, audio hay dữ liệu cá nhân nhạy cảm trong event/plan; client không được chọn `chat_id`; không thêm quyền Android hay dịch vụ trả phí.

## 5. Giao diện

Giữ 5 khu vực chính. **Trang chủ:** `#ctaToday` đổi thành "HỌC THEO KẾ HOẠCH · x/y" khi có kế hoạch, `#ctaReview` hiện tổng mục đến hạn và mở bảng Ôn tập. **Tiến độ:** `#pgHub` gồm Kế hoạch hôm nay, Ôn tập tổng hợp, Hồ sơ năng lực (theo bằng chứng), Báo cáo tuần/tháng. Chưa xác minh trên thiết bị Android thật.
