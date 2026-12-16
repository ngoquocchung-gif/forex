#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { makeI18n } from './i18n_stub.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SRC = read('src/premium.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 86400000;
let pass = 0, fail = 0;
const check = (ok, msg, extra) => { ok ? pass++ : fail++; console.log((ok ? '✅ ' : '❌ ') + msg + (!ok && extra !== undefined ? '  → ' + String(extra).slice(0, 300) : '')); };

const iso = (ms) => new Date(ms).toISOString();
const ent = (productIdentifier, expiresMs, extra = {}) => ({ identifier: 'pro', isActive: true, productIdentifier, expirationDate: expiresMs == null ? null : iso(expiresMs), willRenew: expiresMs != null, periodType: 'NORMAL', ...extra });
const ci = (e) => ({ entitlements: { active: e ? { pro: e } : {}, all: {} }, managementURL: 'https://play.google.com/store/account/subscriptions' });

const RC = {
  info: ci(null), listener: null, failRefresh: false,
  async configure() {},
  async addCustomerInfoUpdateListener(cb) { this.listener = cb; return 'L1'; },
  async getCustomerInfo() { if (this.failRefresh) throw new Error('network'); return { customerInfo: this.info }; },
  async getOfferings() { return { current: { identifier: 'default', availablePackages: [] } }; },
  async purchasePackage() { throw new Error('unused'); },
  async restorePurchases() { return { customerInfo: this.info }; },
  push(info) { this.info = info; if (this.listener) this.listener({ customerInfo: info }); },
};

let created = null;
const makeEl = () => ({ hidden: false, innerHTML: '', handlers: {}, attrs: {}, scrollTop: 0, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(n, f) { this.handlers[n] = f; }, querySelector() { return { scrollTop: 0 }; } });
const ads = { premium: false, setPremium(on) { this.premium = !!on; }, block() {} };
const store = new Map();
const { Lx, AppI18n } = makeI18n('vi');
AppI18n.fmt = { number: (n, o) => new Intl.NumberFormat('vi-VN', o).format(n), date: (d) => new Date(d).toLocaleDateString('vi-VN'), time: (d) => new Date(d).toLocaleTimeString('vi-VN') };
const docListeners = {};
const sandbox = {
  console, setTimeout, clearTimeout, TextEncoder, TextDecoder, crypto: globalThis.crypto, URL, Intl, Date, Math, JSON, Promise,
  localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
  fetch: async (u) => ({ ok: true, json: async () => (String(u).startsWith('app.config.json') ? { pro: { rcKey: 'goog_test_key', entitlement: 'pro', freeLimit: 0, freeInterp: 0, cycleDays: 30, freeTeacherMin: 4, freeSessionMin: 4, freeInterpMin: 4, lockExam: true } } : {}) }),
  document: {
    readyState: 'complete', hidden: false, body: { appendChild() {} },
    addEventListener: (n, f) => { docListeners[n] = f; }, querySelectorAll: () => [], getElementById: () => null,
    createElement: () => { created = makeEl(); return created; },
  },
  Capacitor: { isNativePlatform: () => true, isPluginAvailable: (n) => n === 'Purchases', Plugins: { Purchases: RC }, registerPlugin: () => RC },
  AppI18n, Ads: ads, AppHost: { toast() {}, openExternal() {}, openWebApp() {} },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(SRC, sandbox, { filename: 'premium.js' });
const P = sandbox.AppPro;
await sleep(150);

const req = (url, method = 'GET', extra = {}) => ({ url, method, ...extra });
const gate = async (url, method) => P.beforeApi(req(url, method), {});
const parse = (r) => { try { return JSON.parse(new TextDecoder().decode(r.body)); } catch (_) { return null; } };

const CAREER_URLS = [
  '/api/career-english/catalog',
  '/api/career-english/home',
  '/api/career-english/profiles',
  '/api/career-english/courses/1',
  '/api/career-english/lessons/abc/audio/file',
  '/api/career-english/lessons/abc/audio',
  '/api/career-english/report',
  '/api/career-english',
  '/api/career-english/',
  '/api/career-english?x=1',
  '/api/career-english/home#frag',
  '/API/Career-English/Home',
  '/api/CAREER-ENGLISH/home',
  '/api/career_english/home',
  '/api/career%2Denglish/home',
  '/api/career%2denglish/home',
  '/api/career%252Denglish/home',
  '/api/career%5Fenglish/home',
  '/api/career%2Fenglish/../career-english/home',
  '/api/./career-english/home',
  '/api//career-english/home',
  '/api/x/../career-english/home',
  '/api\\career-english\\home',
  '\\api\\career-english\\home',
  'http://localhost/api/career-english/home',
  'https://localhost/api/career-english/home?lang=ar',
  'http://localhost:8080/api/career-english/home',
  '/webapp/career-english',
  '/webapp/career-english?lang=vi',
  '/webapp/career_english.html',
  '/webapp/career_english.html?x=1#y',
  '/webapp/Career_English.HTML',
  'career-english/home',
  'api/career-english/home',
];
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'get', 'post', 'delete'];
const OTHER_URLS = ['/api/vip/lesson', '/api/health', '/api/learner/profile', '/api/hub/summary', '/api/careers', '/api/career', '/api/career-english-fake/x', '/api/english/career', '/webapp/exam.html?src=career', '/api/learning-hub/report?m=career_english'];

console.log('FREE: chặn mọi đường vào Career English');
check(!P.isPro(), 'Mới cài: FREE');
check(P.isLocked('career_english') === true, 'isLocked("career_english") = true khi FREE');
check(P.status().careerLocked === true, 'status().careerLocked = true khi FREE');
check(P.isLocked('teacher') === false && P.isLocked('voice') === false && P.isLocked('interp') === false, 'Không khóa nhầm Gặp giáo viên / Hội thoại Live / Phiên dịch');
check(P.isLocked('') === false && P.isLocked('x') === false && P.isLocked(undefined) === false, 'Tính năng lạ hoặc rỗng không bị khóa');

let leaks = [];
for (const u of CAREER_URLS) {
  for (const m of METHODS) {
    const r = await gate(u, m);
    const j = r && r.status === 402 ? parse(r) : null;
    if (!r || r.status !== 402 || !j || j.ok !== false || j.pro_required !== true || j.feature !== 'career_english' || !j.message) leaks.push(`${m} ${u}`);
  }
}
check(leaks.length === 0, `FREE: ${CAREER_URLS.length} dạng URL × ${METHODS.length} phương thức đều trả 402 {ok:false, pro_required:true, feature:"career_english"}`, leaks.slice(0, 5).join(' | '));

const one = await gate('/api/career-english/home', 'GET');
check(one.status === 402 && /json/.test(one.headers['content-type']) && typeof parse(one).message === 'string' && parse(one).message.length > 5, '402 là JSON có thông báo, không lộ chi tiết kỹ thuật', JSON.stringify(parse(one)));
check(!/[{}]|undefined|null|premium\.|career_english\./.test(parse(one).message), 'Thông báo 402 đã dịch, không lộ khóa i18n', parse(one).message);

const gateBody = await P.beforeApi(req('/api/career-english/profiles', 'POST', { bodyText: '{"user_id":"someone-else","industry":"it"}' }), {});
check(gateBody && gateBody.status === 402, 'POST kèm user_id giả từ client vẫn bị chặn khi FREE');
const gateBytes = await P.beforeApi(req('/api/career-english/lessons/1/practice', 'POST', { bodyBytes: new TextEncoder().encode('{"audio_data":"AAAA"}') }), {});
check(gateBytes && gateBytes.status === 402, 'POST có bodyBytes (ghi âm) vẫn bị chặn khi FREE');

leaks = [];
for (const u of OTHER_URLS) {
  for (const m of ['GET', 'POST']) {
    const r = await gate(u, m);
    if (r && r.feature === 'career_english') leaks.push(`${m} ${u}`);
  }
}
check(leaks.length === 0, 'URL không phải Career English không bị chặn nhầm', leaks.join(' | '));

console.log('Cổng chặn mở Paywall đúng ngữ cảnh');
created = null;
await gate('/api/career-english/home', 'GET');
await sleep(150);
const wall = created ? created.innerHTML : '';
check(wall.length > 200, 'Gọi API khi FREE → tự mở Paywall');
check(/Tiếng Anh chuyên ngành cho nghề của bạn/.test(wall), 'Paywall dùng lời mời riêng cho Tiếng Anh chuyên ngành', wall.slice(0, 200));
check(/data-plan="m12"/.test(wall) && /data-plan="life"/.test(wall), 'Paywall vẫn đủ gói 12 tháng / 3 tháng / Trọn đời');
P.closePaywall();

check(P.requirePro('career_english', { source: 'test' }) === false, 'requirePro("career_english") = false khi FREE');
await sleep(30);
check(!!(created && created.innerHTML.includes('data-plan=')), 'requirePro khi FREE mở Paywall');
P.closePaywall();
check(P.requirePro('teacher') === true, 'requirePro("teacher") không bị ảnh hưởng');

console.log('PRO: mở khóa, mọi chức năng dùng được');
RC.push(ci(ent('annual:yearly', Date.now() + 365 * DAY)));
await sleep(40);
check(P.isPro() && P.isLocked('career_english') === false && P.status().careerLocked === false, 'Có entitlement pro → không còn khóa');
leaks = [];
for (const u of CAREER_URLS) {
  for (const m of METHODS) {
    const r = await gate(u, m);
    if (r !== null && r !== undefined) leaks.push(`${m} ${u} → ${r.status}`);
  }
}
check(leaks.length === 0, 'PRO: toàn bộ đường vào Career English đi qua (không chặn nhầm)', leaks.slice(0, 5).join(' | '));
check(P.requirePro('career_english') === true, 'requirePro("career_english") = true khi PRO');

console.log('Hết hạn PRO: chặn API nhưng không đụng dữ liệu');
RC.push(ci(ent('annual:yearly', Date.now() + 500)));
await sleep(40);
check(P.isPro() && (await gate('/api/career-english/home', 'GET')) === null, 'Còn hạn vài trăm ms: vẫn dùng được');
RC.info = ci(null);
await sleep(2400);
check(!P.isPro(), 'Hết hạn khi đang mở app → FREE');
const after = await gate('/api/career-english/courses', 'GET');
check(after && after.status === 402 && parse(after).pro_required === true, 'Hết hạn → request kế tiếp bị chặn 402');
const afterPost = await gate('/api/career-english/lessons/1/progress', 'POST');
check(afterPost && afterPost.status === 402, 'Hết hạn → POST lưu tiến độ cũng bị chặn (không ghi thêm)');
check(P.status().careerLocked === true, 'status().careerLocked = true sau khi hết hạn');

console.log('Hoàn tiền / thu hồi và Trọn đời');
RC.push(ci(ent('pro_lifetime', null)));
await sleep(40);
check(P.isPro() && (await gate('/api/career-english/catalog', 'GET')) === null, 'PRO Trọn đời → dùng được');
RC.push(ci(null));
await sleep(40);
const refunded = await gate('/api/career-english/catalog', 'GET');
check(!P.isPro() && refunded && refunded.status === 402, 'RevenueCat thu hồi entitlement (hoàn tiền) → chặn lại ngay');

console.log('RevenueCat lỗi mạng: không tự mở khóa');
RC.failRefresh = true;
RC.info = ci(null);
check(!P.isPro() && (await gate('/api/career-english/home', 'GET')).status === 402, 'Mất mạng + chưa từng xác nhận PRO → vẫn khóa');
RC.failRefresh = false;

console.log('Mã nguồn lớp vỏ: không có đường vòng');
const appJs = read('src/app.js');
const prem = read('src/premium.js');
const inpage = read('src/inpage.js');
const idx = read('src/index.html');
const bi = prem.indexOf('async function beforeApi');
const gateAt = prem.indexOf('careerApi(url) && !isPro()', bi);
const postAt = prem.indexOf("if (method !== 'POST') return null;", bi);
check(bi > 0 && gateAt > bi && postAt > gateAt, 'beforeApi: cổng Career English đặt TRƯỚC `if (method !== "POST") return null`');
check(!/billing\.is_vip|is_vip\(/.test(read('bot/system/career_english_web.py')) && !/is_vip/.test(read('bot/system/career_english.py')), 'Python không dùng billing.is_vip() làm nguồn PRO');
check(/function careerBlocked\(/.test(appJs) && /careerBlocked\(/.test(appJs.slice(appJs.indexOf('WebApp'))), 'app.js có careerBlocked() và dùng trong WebApp');
check((appJs.match(/careerBlocked\(/g) || []).length >= 3, 'careerBlocked được gọi ở nhiều điểm (mở trang, onLoad, điều hướng)', (appJs.match(/careerBlocked\(/g) || []).length);
check(/career\[-_\]english/i.test(appJs), 'AppHost.apiFetch có lớp chặn dự phòng cho /career-english ngay cả khi thiếu AppPro');
check(/data-webapp="\/webapp\/career-english"/.test(idx) && /data-pro-badge="career_english"/.test(idx), 'Thẻ ở tab Học: mở /webapp/career-english và có huy hiệu PRO');
check(inpage.includes('career_english\\.html') && inpage.includes('inpage.common.career_english'), 'inpage.js nhận diện trang Career English (banner khóa API key)');
check(!/rcKey|REVENUECAT|goog_/.test(read('bot/webapp/career_english.js') + read('bot/webapp/career_english_lesson.js')), 'Trang Career English không chứa khóa thanh toán');
check(!/user_id|userId|chat_id/.test(read('bot/webapp/career_english.js') + read('bot/webapp/career_english_lesson.js')), 'Trang Career English không gửi user_id từ client');

const pageJs = read('bot/webapp/career_english.js');
check(/AppWebView\.pro/.test(pageJs) && /pro_required|proRequired/.test(pageJs), 'Trang tự kiểm tra PRO khi khởi động và xử lý 402 pro_required');
check(/onChange/.test(pageJs), 'Trang theo dõi thay đổi PRO để khóa ngay khi hết hạn');

console.log(`\n${pass}/${pass + fail} kiểm tra đạt`);
process.exit(fail ? 1 : 0);
