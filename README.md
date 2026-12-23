# Vozneli – học tiếng Tây Ban Nha trên Android

Bản thử nội bộ. Ứng dụng chạy trên điện thoại, không cần tài khoản, máy chủ hay API key để học các bài có sẵn. Ngôn ngữ học là tiếng Tây Ban Nha (Mexico hoặc Tây Ban Nha), giao diện và lời giải thích có tiếng Việt và tiếng Anh.

Mã nguồn tách từ app Engmio của cùng chủ dự án. Hai app có ID, vùng dữ liệu và bản sao lưu riêng, cài cạnh nhau và không đọc dữ liệu của nhau.

## Đang có

- Ba bài ngoại tuyến A1: gọi đồ uống, giới thiệu, hỏi đường. Mỗi bài có hội thoại, giải nghĩa, chọn đáp án, tự viết, đóng vai và xem lại lỗi.
- Ngữ pháp A1: sáu chủ điểm, bảng chia tám động từ, tra ngược dạng động từ, hai cặp tương phản.
- Ôn lỗi theo lịch 1, 3, 7 ngày, thử thách nói, luyện nhanh.
- Tạo bài theo chủ đề bằng AI với API key của người học. Bài và giọng đọc lưu trên máy, học lại không cần mạng.
- Nghe, nói, đọc ngoại tuyến: tám bài luyện âm, nhại lại, bài đọc. Luyện nói, nghe, viết, trắc nghiệm với AI theo vùng Mexico hoặc Tây Ban Nha.
- Gọi giáo viên trực tiếp (Lily, Leo), 25 chủ đề A1 đến C1, tối đa 4 phút mỗi cuộc, không giới hạn số cuộc.
- Phiên dịch hai chiều giữa ngôn ngữ người học và tiếng Tây Ban Nha, nhắc hỏi lại khi giờ hoặc con số không khớp. Lịch sử mặc định tắt, xóa được.
- Tiến độ theo ngữ pháp, nghe, phản xạ, chính tả. Sao lưu và khôi phục.
- Từ vựng: 200 từ trong 10 ngày, ôn theo lịch, sơ đồ tư duy, luyện nghe và viết.
- Thư viện cộng đồng: chia sẻ và lấy bài học, audio từ vựng. Chỉ hiện khi build có `COMMUNITY_LIBRARY_URL`.
- PRO: chín tình huống tiếng Tây Ban Nha cho khách sạn, nhà hàng, chăm sóc khách hàng.

Bản thử nội bộ (`stage: internal`) dùng video giả lập trước mỗi cuộc gọi và có công tắc Dùng thử PRO ở Cá nhân; không có quảng cáo hay thanh toán thật. Bản phát hành cần `ADMOB_REWARDED_ID` riêng, nếu thiếu `tools/build.py` dừng. Tính năng `chat` đang tắt trong `bot/product.json`.

## Kiến trúc

```
Android (Capacitor WebView)
  index.html + app.js        5 tab, khung trang con, cài đặt, sao lưu
  bot/webapp/*.html          bài học, ngữ pháp, luyện tập (iframe)
  worker.js                  Pyodide + SQLite, lưu bền bằng IDBFS
    pyshims/app_runtime.py   nối app với mã Python trong bot/
```

| Thư mục | Vai trò |
|---|---|
| `bot/content/es/` | Bài học, ngữ pháp, động từ, ca chấm |
| `bot/system/`, `bot/commands/` | Nghiệp vụ Python |
| `bot/webapp/` | Trang con |
| `bot/i18n/` | Danh sách ngôn ngữ và bản dịch |
| `bot/product.json` | Tên, ID, cờ tính năng |
| `src/` | Vỏ app |
| `pyshims/`, `vendor/pyodide/` | Runtime Python trong WebView |
| `tools/` | Build và kiểm thử; `tools/pending/` là test của tính năng đang tắt |
| `android/` | Dự án Android |
| `context/`, `CLAUDE.md` | Tài liệu cho AI viết mã |

## Tạo APK debug

Trên GitHub: đẩy thư mục này lên một repository riêng tư, vào **Actions → Vozneli - build APK debug (chạy tay) → Run workflow**, tải APK ở mục **Releases** (bản pre-release `debug-<số lần chạy>`). Workflow không tự chạy và không dùng secret. APK ký bằng khóa debug, không phải bản phát hành.

Mỗi máy chạy của GitHub tự sinh khóa debug khác nhau, nên có thể phải gỡ bản debug cũ trước khi cài bản mới. Hãy xuất bản sao lưu trước khi gỡ.

Trên máy tính có Node 22, JDK 21, Android SDK:

```bash
npm ci
STRICT_PATCHES=1 python3 tools/build.py bot
npx cap sync android
cd android && bash gradlew assembleDebug
```

## Kiểm thử

```bash
bash tools/test_all.sh
RUN_E2E=1 bash tools/test_all.sh
```

Lệnh đầu cần `requests` và `pillow`. Lệnh sau cần Playwright, Chromium và `www/` đã build.

## Tài liệu

`context/AI_CONTEXT_CORE.md` mục 0 và `context/APP_CODE_MAP.md` mục 0A mô tả phần đang chạy. `docs/CHANGELOG.md` ghi thay đổi và việc chưa xác minh.

## Dữ liệu và thư viện bên thứ ba

Pyodide, CPython, SQLite, Pillow, requests và Capacitor giữ giấy phép gốc của từng dự án. Bài học và ngữ pháp tiếng Tây Ban Nha được biên soạn cho dự án, chưa có giáo viên bản ngữ duyệt. Danh sách từ vựng do dự án tự chọn và viết.
