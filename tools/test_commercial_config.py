import importlib.util
import json
import os
import re
import sys
import tempfile
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
passed = failed = 0

FREE = {'PRO_FREE_LIMIT': '0', 'PRO_FREE_INTERP': '0', 'PRO_CYCLE_DAYS': '30', 'PRO_FREE_TEACHER_MIN': '4', 'PRO_FREE_SESSION_MIN': '4', 'PRO_FREE_INTERP_MIN': '4'}
ADS = {'ADS_INTERSTITIAL_GAP_SEC': '480', 'ADS_INTERSTITIAL_FIRST_SEC': '300', 'ADS_MAX_PER_DAY': '4', 'ADS_QUIZ_EVERY': '15', 'ADS_APP_OPEN_AWAY_SEC': '600',
       'ADS_APP_OPEN_MAX_PER_DAY': '1', 'ADS_APP_OPEN_GAP_SEC': '600', 'ADS_BANNER_DELAY_SEC': '20'}
ADS_JSON = {'interstitialMinGapSec': 480, 'firstInterstitialAfterSec': 300, 'maxInterstitialsPerDay': 4, 'quizEvery': 15, 'appOpenAwaySec': 600,
            'appOpenMaxPerDay': 1, 'appOpenMinGapSec': 600, 'bannerDelaySec': 20}


def check(ok, msg, extra=''):
    global passed, failed
    passed += bool(ok)
    failed += not ok
    print(('  ✓ ' if ok else '  ✗ ') + msg + (f'  → {extra}' if not ok and extra != '' else ''))


wf = (APP / '.github/workflows/android.yml').read_text(encoding='utf-8')
env_wf = dict(re.findall(r"^\s{6}([A-Z_]+):\s*'([^']*)'\s*$", wf, re.M))
print('GitHub Actions (android.yml)')
for k, v in {**FREE, **ADS}.items():
    check(env_wf.get(k) == v, f'{k} cố định = {v} (không để biến cũ ghi đè)', env_wf.get(k))
check(not re.search(r'PRO_FREE_LIMIT:\s*\$\{\{\s*vars', wf), 'PRO_FREE_LIMIT không còn lấy từ vars (tránh giá trị cũ 10)')

spec = importlib.util.spec_from_file_location('build', APP / 'tools/build.py')
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)
print('tools/build.py → www/app.config.json + www/ads.config.json')
with tempfile.TemporaryDirectory() as tmp:
    build.WWW = Path(tmp)
    build.render_privacy = lambda *a, **k: ''
    saved = dict(os.environ)
    for scenario, extra in (('mặc định (không biến môi trường)', {}), ('môi trường CI', {**FREE, **ADS})):
        os.environ.clear(); os.environ.update({k: v for k, v in saved.items() if not k.startswith(('PRO_', 'ADS_', 'ADMOB_'))}); os.environ.update(extra)
        build.write_app_config('t')
        build.write_ads_config()
        pro = json.loads((Path(tmp) / 'app.config.json').read_text())['pro']
        ads = json.loads((Path(tmp) / 'ads.config.json').read_text())
        check((pro['freeLimit'], pro['freeInterp'], pro['cycleDays'], pro['freeTeacherMin'], pro['freeSessionMin'], pro['freeInterpMin']) == (0, 0, 30, 4, 4, 4),
              f'{scenario}: bản miễn phí không giới hạn số buổi (0 = không giới hạn), 4 phút mỗi buổi', pro)
        check(all(ads.get(k) == v for k, v in ADS_JSON.items()), f'{scenario}: tần suất quảng cáo đã chốt được ghi vào ads.config.json', {k: ads.get(k) for k in ADS_JSON})
    os.environ.clear(); os.environ.update(saved)

print('Mặc định trong mã nguồn')
prem = (APP / 'src/premium.js').read_text(encoding='utf-8')
m = re.search(r'const CFG = \{([^}]*)\}', prem).group(1)
check(all(f'{k}: {v}' in m for k, v in (('freeLimit', 0), ('freeInterp', 0), ('cycleDays', 30), ('freeSessionMin', 4), ('freeTeacherMin', 4), ('freeInterpMin', 4))), 'premium.js CFG = không giới hạn số buổi + 4 phút', m)
adsjs = (APP / 'src/ads.js').read_text(encoding='utf-8')
d = adsjs[adsjs.index('const DEFAULTS'):adsjs.index('breakMarkers')]
check(all(re.search(rf'\b{k}: {v}\b', d) for k, v in ADS_JSON.items()), 'ads.js DEFAULTS khớp cấu hình đã chốt', d[:300])
toml = (APP / 'tools/pro-quota-worker/wrangler.toml').read_text(encoding='utf-8')
check('FREE_LIMIT = "5"' in toml and 'FREE_INTERP = "2"' in toml and 'CYCLE_DAYS = "30"' in toml, 'Cloudflare Worker wrangler.toml giữ 5/2/30 cho chế độ có giới hạn lượt (app không gửi lượt khi PRO_FREE_LIMIT/PRO_FREE_INTERP = 0)')

print('Gói bán & entitlement')
plans = re.search(r'const PLANS = Lx\.map\(\[(.*?)\]\);', prem, re.S).group(1)
ids = re.findall(r"id: '(\w+)'", plans)
check(ids == ['m12', 'm3', 'life'], 'Paywall: m12 → m3 → life', ids)
check("rcPackage: '$rc_lifetime'" in plans and 'lifetime: true' in plans and 'price: 1490000' in plans, 'Trọn đời: gói $rc_lifetime, 1.490.000đ, cờ lifetime')
check('$rc_monthly' not in plans and '$rc_six_month' not in plans, 'Không bán 1 tháng / 6 tháng cho khách mới')
check(all(k in prem for k in ("monthly: '@@premium.product_names.1_thang'", "six_month: '@@premium.product_names.6_thang'")), 'Vẫn nhận diện tên gói cũ 1 tháng / 6 tháng của khách đã mua')

print('Trình độ A1–C2 mở cho bản miễn phí')
lvl_files = ['bot/webapp/live_teacher.js', 'bot/webapp/teacher_room.js', 'bot/webapp/voice.html', 'bot/webapp/teacher_grammar.js']
lt = (APP / 'bot/webapp/live_teacher.js').read_text(encoding='utf-8')
check(re.search(r"\['A1', \d+\], \['A2', \d+\], \['B1', \d+\], \['B2', \d+\], \['C1', \d+\], \['C2', \d+\]", lt), 'live_teacher.js có đủ 6 trình độ A1–C2')
lock = []
for f in lvl_files + ['src/app.js', 'src/premium.js', 'src/inpage.js']:
    src = (APP / f).read_text(encoding='utf-8')
    for mm in re.finditer(r"(?:isLocked|requirePro)\(\s*'(\w+)'", src):
        if mm.group(1) not in ('exam', 'career_english'):
            lock.append(f'{f}:{mm.group(1)}')
    if re.search(r"(?:isPro|pro\.status)\([^)]*\)[^;\n]{0,80}\b(?:B2|C1|C2)\b|\b(?:B2|C1|C2)\b[^;\n]{0,80}(?:isPro|requirePro|isLocked)", src):
        lock.append(f'{f}:level')
check(not lock, 'Không có khóa PRO theo trình độ CEFR ở Gặp giáo viên / Hội thoại Live (chỉ khóa Luyện thi và Tiếng Anh chuyên ngành)', lock)
check(re.search(r"LOCKED = Lx\.map\(\{\s*exam:", prem) and "function isLocked(feature) { return ((feature === 'exam' && !!CFG.lockExam) || feature === CAREER) && !isPro(); }" in prem and "const CAREER = 'career_english';" in prem, 'isLocked chỉ áp dụng cho Luyện thi IELTS/SAT và Tiếng Anh chuyên ngành')

print(f'\n{passed} passed, {failed} failed')
sys.exit(1 if failed else 0)
