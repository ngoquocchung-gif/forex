#!/usr/bin/env bash
set -u
cd "$(dirname "$0")/.."
FAIL=0
step() { echo; echo "=== $1"; }
run() { if "$@"; then echo "--- OK: $*"; else echo "--- LỖI: $*"; FAIL=1; fi; }

step "py_compile bot/**/*.py + pyshims/**/*.py + tools/*.py"
PYFILES=$(find bot pyshims tools -name '*.py' -not -path '*/__pycache__/*' | sort)
if python3 - $PYFILES <<'EOF'
import py_compile, sys, os, tempfile
bad = 0
tmp = tempfile.mkdtemp()
for i, f in enumerate(sys.argv[1:]):
    try:
        py_compile.compile(f, cfile=os.path.join(tmp, f'{i}.pyc'), doraise=True)
    except py_compile.PyCompileError as e:
        bad += 1
        print(e.msg)
print(f'{len(sys.argv) - 1} file Python, {bad} lỗi cú pháp')
sys.exit(1 if bad else 0)
EOF
then echo "--- OK: py_compile"; else echo "--- LỖI: py_compile"; FAIL=1; fi

step "node --check src/*.js + bot/webapp/**/*.js + tools/*.js"
JSBAD=0; JSN=0
while IFS= read -r f; do
  JSN=$((JSN + 1))
  if ! node --check "$f" 2>/tmp/eat_nodecheck.txt; then echo "Lỗi cú pháp: $f"; cat /tmp/eat_nodecheck.txt; JSBAD=1; fi
done < <(find src bot/webapp tools -name '*.js' -not -path '*/node_modules/*' | sort)
echo "$JSN file JS"
if [ "$JSBAD" = 0 ]; then echo "--- OK: node --check"; else echo "--- LỖI: node --check"; FAIL=1; fi

step "test_runtime_py";            run python3 tools/test_runtime_py.py
step "test_models";                run python3 tools/test_models.py
step "test_live_webapp_audio";     run python3 tools/test_live_webapp_audio.py
step "test_lesson_single_audio";   run python3 tools/test_lesson_single_audio.py
step "test_reminder_defaults (nhắc nhở bật sẵn)"; run python3 tools/test_reminder_defaults.py
step "test_single_audio";          run node tools/test_single_audio.js
step "test_lesson_progress (bước tạo bài chỉ hiện số giây)"; run node tools/test_lesson_progress.js
step "test_user_text (không lộ thông tin kỹ thuật)"; run python3 tools/test_user_text.py
step "test_free_tier (model miễn phí)"; run node tools/test_free_tier.js
step "test_audio_l10n (giọng đọc đa ngôn ngữ)"; run node tools/test_audio_l10n.mjs
step "test_model_registry (GĐ3)";  run python3 tools/test_model_registry.py
step "test_rpc_timeout (GĐ2)";      run node tools/test_rpc_timeout.mjs
step "test_quota (GĐ6)";            run python3 tools/test_quota.py
step "test_backup_pack (GĐ2)";      run node tools/test_backup_pack.mjs
step "test_persist (giữ key, bài học, lượt miễn phí sau khi gỡ/cài lại)"; run node tools/test_persist.mjs
step "test_security (GĐ8)";        run node tools/test_security.mjs
step "test_ux (GĐ9)";              run node tools/test_ux.mjs
step "test_packaging (GĐ10)";      run python3 tools/test_packaging.py
step "test_teacher_grammar (ngữ pháp A1–C2 + trình độ Live)"; run python3 tools/test_teacher_grammar.py
step "test_live_interpreter (Phiên dịch Live: model, chống vọng)"; run node tools/test_live_interpreter.mjs
step "test_pro_worker (máy chủ đếm lượt PRO, chống lách)"; run node --no-warnings tools/test_pro_worker.mjs
step "test_community_worker (thư viện cộng đồng theo ngôn ngữ: R2 + D1, ngăn dung lượng, đặt chỗ, ảnh, audio, random, migration, kiểm duyệt)"; run node --no-warnings tools/test_community_worker.mjs
step "test_community_client (app ↔ Worker thư viện cộng đồng: luôn chia sẻ, đồng bộ, audio, luyện nghe)"; run node --no-warnings tools/test_community_client.mjs
step "test_community_library (Python: lọc riêng tư, hàng chờ local-first, luyện nghe + audio)"; run python3 tools/test_community_library.py
step "test_pro_billing (RevenueCat: 3/12 tháng, Trọn đời, hết hạn, hoàn tiền, khôi phục, Paywall)"; run node tools/test_pro_billing.mjs
step "test_commercial_config (hạn mức Free, quảng cáo, CI, Worker, trình độ A1–C2 đồng bộ)"; run python3 tools/test_commercial_config.py
step "test_rewarded_sessions (video thưởng → 1 buổi Gặp giáo viên / Hội thoại Live, ticket, chống cấp trùng, bỏ thưởng 2 giờ)"; run node tools/test_rewarded_sessions.mjs
step "test_live_wakelock (buổi Live giữ màn hình sáng)"; run node tools/test_live_wakelock.mjs
step "test_learning_hub (AI Learning Brain: event, ôn tập tổng hợp, kế hoạch hôm nay)"; run python3 tools/test_learning_hub.py
step "test_teacher_persona (Cô Lily / Thầy Leo + giọng đọc Live)"; run python3 tools/test_teacher_persona.py
step "test_practice_web (đợt 24: API trang Luyện nói / nghe / viết / Kiểm tra)"; run python3 tools/test_practice_web.py
step "test_career_english (Career English: CSDL, nội dung AI, an toàn lĩnh vực, âm thanh, trang web, 17 ngôn ngữ, sao lưu)"; run python3 tools/test_career_english.py
step "test_career_pro (Career English chỉ cho PRO: chặn mọi URL/phương thức, hết hạn, hoàn tiền)"; run node --no-warnings tools/test_career_pro.mjs
step "test_i18n (catalog 40 ngôn ngữ, tr()/fallback/enum, giao diện tách ngôn ngữ giải thích)"; run python3 tools/test_i18n.py
step "test_i18n.mjs (nhận ngôn ngữ máy, chọn tay được giữ, fallback, RTL)"; run node tools/test_i18n.mjs
step "test_language_context (GĐ4: gia sư AI giải thích đúng ngôn ngữ – test 3, 4, 5)"; run python3 tools/test_language_context.py
step "test_v6_l10n (GĐ5: nghĩa/ví dụ 6000 từ theo ngôn ngữ, cache, offline – test 6, 8)"; run python3 tools/test_v6_l10n.py
step "test_rtl (GĐ7: CSS logical cho ar/he – test 7)"; run python3 tools/test_rtl.py
if [ "${RUN_E2E:-0}" = "1" ]; then
  step "e2e_offline (GĐ8 test 8: ngoại tuyến, ngôn ngữ đã lưu, RTL)"; run python3 tools/e2e_offline.py
  step "e2e_backup (GĐ8 test 9: sao lưu/khôi phục giữ ngôn ngữ + tiến độ, không chứa API key)"; run python3 tools/e2e_backup.py
  step "e2e_contrast (tương phản, tràn ngang, RTL, font de/ru/ar/th/hi/ja/ko/zh)"; run python3 tools/e2e_contrast.py
  step "e2e_lang_scan (es/ja/ar: mọi màn + 13 WebApp không còn chữ tiếng Việt, kể cả giá trị cũ trong hồ sơ)"; run python3 tools/e2e_lang_scan.py
  step "e2e_exam_audio (audio chữa bài IELTS/SAT, Listening, Giáo viên: không đọc lời chỉ dẫn)"; run python3 tools/e2e_exam_audio.py
fi
if [ "${RUN_PYODIDE_TESTS:-1}" != "0" ]; then
  step "test_pyodide (runtime thật trong Pyodide/Node)"; run node tools/test_pyodide.mjs
fi

echo
if [ "$FAIL" = 0 ]; then echo "✅ test_all: tất cả đều đạt"; else echo "❌ test_all: có bước lỗi"; fi
exit $FAIL
