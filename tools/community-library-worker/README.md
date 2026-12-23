# Thư viện cộng đồng của Vozneli

Máy chủ Cloudflare (Worker, D1, R2) cho người học chia sẻ bài học và audio từ vựng. App chạy đủ chức năng khi không có máy chủ này; lúc đó mọi lối vào Cộng đồng được ẩn. Hiện chưa triển khai.

## Lưu gì

| Nội dung | Khóa |
|---|---|
| Bài học: hội thoại, câu luyện tiếng Tây Ban Nha | `es_mx_…` hoặc `es_es_…`, băm theo nội dung |
| Lời giảng của bài theo ngôn ngữ | cùng bài, mỗi ngôn ngữ một bản |
| Hình minh họa | theo bài và phiên bản |
| Giọng đọc của bài | băm lời thoại, vùng, giọng, phiên bản |
| Audio từ vựng một ngày | `d01-es-MX-<giọng>-<băm>` |

Không nhận: API key, tên người học, ghi âm, lịch sử cuộc gọi, câu trả lời, tiến độ. App lọc trước khi gửi, máy chủ kiểm tra lại.

## Triển khai

Dùng tài nguyên riêng của Vozneli, không dùng chung với Engmio. Các lệnh sau tạo tài nguyên thật trên tài khoản Cloudflare của bạn.

```bash
cd tools/community-library-worker
npx wrangler r2 bucket create vozneli-community-library-dev
npx wrangler d1 create vozneli-community-library-dev
```

Chép `database_id` vừa in ra vào `wrangler.toml`, đổi `workers_dev` thành `true`, rồi:

```bash
npx wrangler d1 migrations apply vozneli-community-library-dev --remote
npx wrangler secret put INSTALL_SALT
npx wrangler secret put ADMIN_TOKEN
npx wrangler deploy
```

`INSTALL_SALT` là chuỗi ngẫu nhiên, đặt một lần và không đổi. `ADMIN_TOKEN` dài ít nhất 24 ký tự. Mở `/health` của địa chỉ vừa in ra: `db`, `bucket`, `salt`, `admin` phải là `true`.

Khi build app, đặt biến môi trường `COMMUNITY_LIBRARY_URL` bằng địa chỉ đó. Địa chỉ phải là `https` và có chữ `vozneli`; địa chỉ khác bị bỏ qua để không gửi nhầm sang máy chủ của app khác.

## Thử trên máy

```bash
node --no-warnings tools/test_community_worker.mjs
python3 tools/e2e_community.py
```

Lệnh thứ hai cần Playwright và chạy máy chủ giả bằng `dev_server.mjs`.
