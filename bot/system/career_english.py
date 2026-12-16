from __future__ import annotations

import asyncio
import hashlib
import json
import re
import sqlite3
import time
from datetime import datetime
from contextlib import contextmanager
from pathlib import Path

from system import career_catalog, career_english_ai as cai, config, i18n, language, learner, learning_hub

SCHEMA_VERSION = 1
LEVELS = cai.LEVELS
VARIANTS = ('american', 'british', 'international')
CONTEXTS = ('internal', 'partners', 'clients', 'international')
SKILLS = ('vocabulary', 'grammar', 'listening', 'speaking', 'reading', 'writing')
TEACHERS = ('lily', 'leo')
STALE_SECONDS = 600
QUIZ_PASS = 60.0
MAX_STATE_BYTES = 32 * 1024
MAX_TEXT = 4000
ROLEPLAY_TURNS = 12
SOURCE_MODULE = 'career_english'
MASTERED_REPS = 3
MASTERED_DAYS = 7
DAY = 86400.0
_SCHEMA_READY = False

SCHEMA = '''
CREATE TABLE IF NOT EXISTS career_english_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS career_english_profiles (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, path_key TEXT NOT NULL, industry TEXT NOT NULL, spec_id TEXT NOT NULL DEFAULT '',
    spec TEXT NOT NULL DEFAULT '', role TEXT NOT NULL, custom_title TEXT NOT NULL DEFAULT '', custom_json TEXT NOT NULL DEFAULT '{}',
    goal TEXT NOT NULL DEFAULT '', cefr_now TEXT NOT NULL, cefr_target TEXT NOT NULL, context TEXT NOT NULL DEFAULT 'internal',
    variant TEXT NOT NULL DEFAULT 'international', daily_minutes INTEGER NOT NULL DEFAULT 20, skills_json TEXT NOT NULL DEFAULT '[]',
    teacher TEXT NOT NULL DEFAULT 'lily', weak TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active',
    created_at REAL NOT NULL, updated_at REAL NOT NULL, UNIQUE(user_id, path_key));
CREATE TABLE IF NOT EXISTS career_english_courses (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, profile_id TEXT NOT NULL UNIQUE, title TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new', gen_started_at REAL NOT NULL DEFAULT 0, gen_error TEXT NOT NULL DEFAULT '', content_version INTEGER NOT NULL DEFAULT 1,
    content_hash TEXT NOT NULL DEFAULT '', created_at REAL NOT NULL, updated_at REAL NOT NULL, last_opened_at REAL NOT NULL DEFAULT 0,
    FOREIGN KEY(profile_id) REFERENCES career_english_profiles(id));
CREATE TABLE IF NOT EXISTS career_english_modules (
    id TEXT PRIMARY KEY, course_id TEXT NOT NULL, idx INTEGER NOT NULL, title TEXT NOT NULL, objective TEXT NOT NULL DEFAULT '',
    skills_json TEXT NOT NULL DEFAULT '[]', key_terms_json TEXT NOT NULL DEFAULT '[]', scenario TEXT NOT NULL DEFAULT '',
    deliverable TEXT NOT NULL DEFAULT '', criteria TEXT NOT NULL DEFAULT '', UNIQUE(course_id, idx),
    FOREIGN KEY(course_id) REFERENCES career_english_courses(id));
CREATE TABLE IF NOT EXISTS career_english_lessons (
    id TEXT PRIMARY KEY, course_id TEXT NOT NULL, module_id TEXT NOT NULL, module_idx INTEGER NOT NULL, lesson_idx INTEGER NOT NULL, seq INTEGER NOT NULL,
    title TEXT NOT NULL, scenario TEXT NOT NULL DEFAULT '', function TEXT NOT NULL DEFAULT '', focus_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'outline', gen_started_at REAL NOT NULL DEFAULT 0, gen_error TEXT NOT NULL DEFAULT '', content_json TEXT NOT NULL DEFAULT '',
    content_version INTEGER NOT NULL DEFAULT 1, content_hash TEXT NOT NULL DEFAULT '', audio_status TEXT NOT NULL DEFAULT 'none', audio_path TEXT NOT NULL DEFAULT '',
    audio_timeline_json TEXT NOT NULL DEFAULT '', voice_cast_json TEXT NOT NULL DEFAULT '', created_at REAL NOT NULL, updated_at REAL NOT NULL,
    UNIQUE(course_id, module_idx, lesson_idx), FOREIGN KEY(module_id) REFERENCES career_english_modules(id));
CREATE TABLE IF NOT EXISTS career_english_progress (
    user_id INTEGER NOT NULL, lesson_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'doing', state_json TEXT NOT NULL DEFAULT '{}', seconds REAL NOT NULL DEFAULT 0,
    quiz_best REAL NOT NULL DEFAULT 0, opened_at REAL NOT NULL, completed_at REAL NOT NULL DEFAULT 0, updated_at REAL NOT NULL, PRIMARY KEY(user_id, lesson_id),
    FOREIGN KEY(lesson_id) REFERENCES career_english_lessons(id));
CREATE TABLE IF NOT EXISTS career_english_attempts (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, course_id TEXT NOT NULL DEFAULT '', lesson_id TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL,
    client_id TEXT NOT NULL DEFAULT '', parent_id TEXT NOT NULL DEFAULT '', prompt_json TEXT NOT NULL DEFAULT '{}', answer_json TEXT NOT NULL DEFAULT '{}',
    result_json TEXT NOT NULL DEFAULT '{}', score REAL, cefr TEXT NOT NULL DEFAULT '', created_at REAL NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_career_attempt_client ON career_english_attempts(user_id, client_id) WHERE client_id <> '';
CREATE INDEX IF NOT EXISTS idx_career_attempt_lesson ON career_english_attempts(user_id, lesson_id, kind);
CREATE TABLE IF NOT EXISTS career_english_terms (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, course_id TEXT NOT NULL, lesson_id TEXT NOT NULL, term_key TEXT NOT NULL,
    term TEXT NOT NULL, data_json TEXT NOT NULL, created_at REAL NOT NULL, UNIQUE(user_id, course_id, term_key));
CREATE TABLE IF NOT EXISTS career_english_reviews (
    user_id INTEGER NOT NULL, term_id INTEGER NOT NULL, reps INTEGER NOT NULL DEFAULT 0, lapses INTEGER NOT NULL DEFAULT 0, interval_days REAL NOT NULL DEFAULT 0,
    ease REAL NOT NULL DEFAULT 2.3, due_at REAL NOT NULL, last_result TEXT NOT NULL DEFAULT '', last_at REAL NOT NULL DEFAULT 0, updated_at REAL NOT NULL,
    PRIMARY KEY(user_id, term_id), FOREIGN KEY(term_id) REFERENCES career_english_terms(id));
CREATE TABLE IF NOT EXISTS career_english_localizations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, owner_type TEXT NOT NULL, owner_id TEXT NOT NULL, lang TEXT NOT NULL, content_version TEXT NOT NULL,
    content_hash TEXT NOT NULL, data_json TEXT NOT NULL, created_at REAL NOT NULL, UNIQUE(owner_type, owner_id, lang, content_version));
CREATE TABLE IF NOT EXISTS career_english_daily (user_id INTEGER NOT NULL, day TEXT NOT NULL, seconds REAL NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, day));
CREATE TABLE IF NOT EXISTS career_english_sessions (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, course_id TEXT NOT NULL, lesson_id TEXT NOT NULL DEFAULT '', scenario TEXT NOT NULL, user_role TEXT NOT NULL,
    ai_role TEXT NOT NULL, task TEXT NOT NULL, difficulty INTEGER NOT NULL DEFAULT 2, teacher TEXT NOT NULL DEFAULT 'lily', turns_json TEXT NOT NULL DEFAULT '[]',
    summary_json TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'open', created_at REAL NOT NULL, updated_at REAL NOT NULL);
'''


class CareerError(Exception):

    def __init__(self, code, status=400, detail=None):
        super().__init__(code)
        self.code = code
        self.status = status
        self.detail = detail


def _gs(value, limit=0):
    s = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]', ' ', str(value if value is not None else '')).strip()
    return s[:limit] if limit else s


def _loads(raw, default):
    try:
        v = json.loads(raw or '')
        return v if isinstance(v, type(default)) else default
    except (TypeError, ValueError):
        return default


def _dumps(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), default=str)


def _hash(value):
    return hashlib.sha1(json.dumps(value, ensure_ascii=False, sort_keys=True, default=str).encode('utf-8')).hexdigest()[:16]


def _now():
    return time.time()


def ensure_schema():
    global _SCHEMA_READY
    if _SCHEMA_READY and Path(learner.DB_PATH).is_file():
        return
    with learner.LOCK:
        c = learner.db()
        try:
            c.executescript(SCHEMA)
            c.execute('INSERT OR IGNORE INTO career_english_meta(key, value) VALUES(?, ?)', ('schema_version', str(SCHEMA_VERSION)))
            c.commit()
        finally:
            c.close()
    _SCHEMA_READY = True


def reset_for_tests():
    global _SCHEMA_READY
    _SCHEMA_READY = False


@contextmanager
def _tx():
    ensure_schema()
    with learner.LOCK:
        c = learner.db()
        try:
            yield c
            c.commit()
        except Exception:
            c.rollback()
            raise
        finally:
            c.close()


def _one(c, sql, args=()):
    r = c.execute(sql, args).fetchone()
    return dict(r) if r else None


def _all(c, sql, args=()):
    return [dict(r) for r in c.execute(sql, args).fetchall()]


def _student(uid):
    s = dict(learner.get_student(uid))
    for k in ('level', 'target_level'):
        s[k] = s.get(k) if s.get(k) in LEVELS else config.DEFAULT_LEVEL if k == 'level' else 'B1'
    return s


def _lang():
    return language.language_context()


def catalog_public():
    inds = [career_catalog.public(i) for i in career_catalog.industries()]
    inds.append({'id': career_catalog.CUSTOM_ID, 'name': 'Other / Custom Profession', 'icon': '✨', 'scope': '', 'specs': [], 'scenario_count': 0})
    return {'version': career_catalog.catalog_version(), 'industries': inds, 'levels': list(LEVELS), 'variants': list(VARIANTS), 'contexts': list(CONTEXTS),
            'skills': list(SKILLS), 'teachers': list(TEACHERS), 'criteria': list(cai.CRITERIA)}


def defaults(uid):
    s = _student(uid)
    try:
        minutes = int(s.get('daily_minutes') or 20)
    except (TypeError, ValueError):
        minutes = 20
    return {'cefr_now': s['level'], 'cefr_target': s['target_level'], 'daily_minutes': min(180, max(5, minutes)), 'variant': 'international',
            'context': 'internal', 'teacher': 'lily', 'skills': []}


def _path_key(industry, spec_id, role, custom_title):
    return hashlib.sha1('|'.join((industry, spec_id, role.lower(), custom_title.lower())).encode('utf-8')).hexdigest()[:14]


def _industry_of(p):
    if p['industry'] == career_catalog.CUSTOM_ID:
        cj = _loads(p['custom_json'], {})
        return {'id': career_catalog.CUSTOM_ID, 'name': cj.get('industry_name') or p['custom_title'], 'icon': '✨', 'scope': cj.get('scope') or '',
                'specs': ((p['spec_id'] or 'custom', p['spec'], (p['role'],)),), 'scenarios': tuple(cj.get('scenarios') or ()),
                'documents': tuple(cj.get('documents') or ()), 'pairs': tuple(tuple(x) for x in cj.get('pairs') or ())}
    return career_catalog.get_industry(p['industry'])


def _profile_view(p, industry=None):
    industry = industry or _industry_of(p)
    skills = _loads(p['skills_json'], [])
    return {'id': p['id'], 'industry': p['industry'], 'industry_name': industry['name'] if industry else p['industry'], 'icon': industry['icon'] if industry else '🧭',
            'scope': industry['scope'] if industry else '', 'spec_id': p['spec_id'], 'spec': p['spec'], 'role': p['role'], 'custom_title': p['custom_title'],
            'goal': p['goal'], 'cefr_now': p['cefr_now'], 'cefr_target': p['cefr_target'], 'context': p['context'], 'variant': p['variant'],
            'daily_minutes': p['daily_minutes'], 'skills': skills, 'teacher': p['teacher'], 'weak': p['weak'], 'status': p['status'], 'updated_at': p['updated_at']}


def _clean_profile_fields(data, base):
    out = dict(base)
    if 'goal' in data:
        out['goal'] = _gs(data.get('goal'), 200)
    for k in ('cefr_now', 'cefr_target'):
        if k in data:
            v = _gs(data.get(k)).upper()
            if v not in LEVELS:
                raise CareerError('invalid_level')
            out[k] = v
    if LEVELS.index(out['cefr_target']) < LEVELS.index(out['cefr_now']):
        raise CareerError('invalid_level')
    for k, allowed in (('context', CONTEXTS), ('variant', VARIANTS), ('teacher', TEACHERS)):
        if k in data:
            v = _gs(data.get(k)).lower()
            if v not in allowed:
                raise CareerError('invalid_' + k)
            out[k] = v
    if 'daily_minutes' in data:
        try:
            m = int(data.get('daily_minutes'))
        except (TypeError, ValueError):
            raise CareerError('invalid_minutes')
        if not 5 <= m <= 180:
            raise CareerError('invalid_minutes')
        out['daily_minutes'] = m
    if 'skills' in data:
        sk = data.get('skills')
        if not isinstance(sk, list) or any(s not in SKILLS for s in sk) or len(sk) > len(SKILLS):
            raise CareerError('invalid_skills')
        out['skills'] = sorted(set(sk), key=SKILLS.index)
    return out


async def resolve_custom(uid, title):
    title = _gs(title, 80)
    if len(title) < 2:
        raise CareerError('invalid_profession')
    data = await cai.ask('career_course', cai.custom_prompt(title, _student(uid)), cai.custom_check, 60, 2000)
    if data.get('valid') is False:
        raise CareerError('invalid_profession')
    pairs = [[_gs(a, 60), _gs(b, 60)] for a, b in (p for p in data.get('pairs') or [] if isinstance(p, (list, tuple)) and len(p) == 2)][:6]
    return {'industry_name': _gs(data['industry_name'], 80), 'specialization': _gs(data['specialization'], 80), 'role': _gs(data['role'], 80),
            'scope': data.get('scope') if data.get('scope') in cai.SCOPE_RULES else '',
            'scenarios': [_gs(s, 120) for s in data.get('scenarios') or [] if _gs(s)][:12],
            'documents': [_gs(s, 80) for s in data.get('documents') or [] if _gs(s)][:8], 'pairs': pairs}


async def save_profile(uid, data):
    if not isinstance(data, dict):
        raise CareerError('invalid_request')
    industry_id = _gs(data.get('industry')).lower()
    spec_id = _gs(data.get('spec_id')).lower()
    role = _gs(data.get('role'), 80)
    custom_title = ''
    custom = {}
    if industry_id == career_catalog.CUSTOM_ID:
        custom_title = _gs(data.get('custom_title'), 80)
        if not custom_title:
            raise CareerError('invalid_profession')
        custom = await resolve_custom(uid, custom_title)
        role = custom['role']
        spec_name = custom['specialization']
        spec_id = 'custom'
    else:
        found = career_catalog.find_role(industry_id, spec_id, role)
        if not found:
            raise CareerError('invalid_role')
        spec_name = found['spec']
    key = _path_key(industry_id, spec_id, role, custom_title)
    now = _now()
    base = dict(defaults(uid), goal='')
    with _tx() as c:
        cur = _one(c, 'SELECT * FROM career_english_profiles WHERE user_id=? AND path_key=?', (uid, key))
        if cur:
            base.update({'goal': cur['goal'], 'cefr_now': cur['cefr_now'], 'cefr_target': cur['cefr_target'], 'context': cur['context'], 'variant': cur['variant'],
                         'daily_minutes': cur['daily_minutes'], 'skills': _loads(cur['skills_json'], []), 'teacher': cur['teacher']})
        vals = _clean_profile_fields(data, base)
        pid = cur['id'] if cur else 'cp_' + hashlib.sha1(f'{uid}|{key}'.encode()).hexdigest()[:14]
        if cur:
            c.execute('UPDATE career_english_profiles SET goal=?, cefr_now=?, cefr_target=?, context=?, variant=?, daily_minutes=?, skills_json=?, teacher=?, status=?, updated_at=? WHERE id=?',
                      (vals['goal'], vals['cefr_now'], vals['cefr_target'], vals['context'], vals['variant'], vals['daily_minutes'], _dumps(vals['skills']), vals['teacher'], 'active', now, pid))
        else:
            c.execute('INSERT INTO career_english_profiles(id, user_id, path_key, industry, spec_id, spec, role, custom_title, custom_json, goal, cefr_now, cefr_target, context, variant, '
                      'daily_minutes, skills_json, teacher, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                      (pid, uid, key, industry_id, spec_id, spec_name, role, custom_title, _dumps(custom), vals['goal'], vals['cefr_now'], vals['cefr_target'], vals['context'],
                       vals['variant'], vals['daily_minutes'], _dumps(vals['skills']), vals['teacher'], now, now))
        row = _one(c, 'SELECT * FROM career_english_profiles WHERE id=?', (pid,))
    return _profile_view(row)


def get_profile_row(c, uid, pid):
    row = _one(c, 'SELECT * FROM career_english_profiles WHERE id=? AND user_id=?', (_gs(pid, 40), uid))
    if not row:
        raise CareerError('not_found', 404)
    return row


def update_profile(uid, pid, data):
    if not isinstance(data, dict):
        raise CareerError('invalid_request')
    with _tx() as c:
        row = get_profile_row(c, uid, pid)
        base = {'goal': row['goal'], 'cefr_now': row['cefr_now'], 'cefr_target': row['cefr_target'], 'context': row['context'], 'variant': row['variant'],
                'daily_minutes': row['daily_minutes'], 'skills': _loads(row['skills_json'], []), 'teacher': row['teacher']}
        vals = _clean_profile_fields(data, base)
        c.execute('UPDATE career_english_profiles SET goal=?, cefr_now=?, cefr_target=?, context=?, variant=?, daily_minutes=?, skills_json=?, teacher=?, updated_at=? WHERE id=?',
                  (vals['goal'], vals['cefr_now'], vals['cefr_target'], vals['context'], vals['variant'], vals['daily_minutes'], _dumps(vals['skills']), vals['teacher'], _now(), row['id']))
        row = _one(c, 'SELECT * FROM career_english_profiles WHERE id=?', (row['id'],))
    return _profile_view(row)


def list_profiles(uid):
    with _tx() as c:
        rows = _all(c, "SELECT p.*, c.id AS course_id, c.status AS course_status FROM career_english_profiles p LEFT JOIN career_english_courses c ON c.profile_id=p.id "
                       "WHERE p.user_id=? AND p.status='active' ORDER BY p.updated_at DESC", (uid,))
    return [dict(_profile_view(r), course_id=r['course_id'] or '', course_status=r['course_status'] or '') for r in rows]


def _claim(c, table, row_id, ready_states, now):
    cur = c.execute(f"UPDATE {table} SET status='generating', gen_started_at=?, gen_error='' WHERE id=? AND (status IN ({','.join('?' * len(ready_states))}) "
                    "OR (status='generating' AND gen_started_at<?))", (now, row_id, *ready_states, now - STALE_SECONDS))
    return cur.rowcount == 1


def _gen_profile(row):
    industry = _industry_of(row)
    return _profile_view(row, industry), industry


async def create_course(uid, pid, modules=5, lessons=4):
    now = _now()
    with _tx() as c:
        prow = get_profile_row(c, uid, pid)
        cid = 'cc_' + hashlib.sha1(prow['id'].encode()).hexdigest()[:14]
        c.execute('INSERT OR IGNORE INTO career_english_courses(id, user_id, profile_id, status, created_at, updated_at) VALUES(?,?,?,?,?,?)', (cid, uid, prow['id'], 'new', now, now))
        course = _one(c, 'SELECT * FROM career_english_courses WHERE id=?', (cid,))
        if course['status'] == 'ready':
            return get_course_in(c, uid, cid)
        if not _claim(c, 'career_english_courses', cid, ('new', 'failed'), now):
            return dict(get_course_in(c, uid, cid), state='generating')
    view, industry = _gen_profile(prow)
    view['modules'] = max(4, min(8, int(modules)))
    view['lessons'] = max(3, min(6, int(lessons)))
    try:
        data = await cai.ask('career_course', cai.outline_prompt(view, industry, _student(uid)), cai.outline_check, 120, 6000)
    except Exception as exc:
        with _tx() as c:
            c.execute("UPDATE career_english_courses SET status='failed', gen_error=?, updated_at=? WHERE id=?", (_gs(getattr(exc, 'code', 'ai_error'), 40), _now(), cid))
        raise
    now = _now()
    with _tx() as c:
        seq = 0
        for mi, m in enumerate(data['modules']):
            mid = f'{cid}_m{mi + 1}'
            c.execute('INSERT OR IGNORE INTO career_english_modules(id, course_id, idx, title, objective, skills_json, key_terms_json, scenario, deliverable, criteria) VALUES(?,?,?,?,?,?,?,?,?,?)',
                      (mid, cid, mi, _gs(m['title'], 120), _gs(m['objective'], 300), _dumps([s for s in m.get('skills') or [] if s in SKILLS]),
                       _dumps([_gs(t, 60) for t in m.get('key_terms') or []][:12]), _gs(m['scenario'], 300), _gs(m['deliverable'], 300), _gs(m['criteria'], 300)))
            for li, l in enumerate(m['lessons']):
                seq += 1
                c.execute('INSERT OR IGNORE INTO career_english_lessons(id, course_id, module_id, module_idx, lesson_idx, seq, title, scenario, function, focus_json, created_at, updated_at) '
                          'VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
                          (f'{mid}_l{li + 1}', cid, mid, mi, li, seq, _gs(l['title'], 140), _gs(l['scenario'], 300), _gs(l['function'], 120),
                           _dumps([_gs(t, 60) for t in l.get('focus_terms') or []][:8]), now, now))
        c.execute("UPDATE career_english_courses SET title=?, summary=?, status='ready', gen_error='', content_hash=?, updated_at=? WHERE id=?",
                  (_gs(data['title'], 160), _gs(data.get('summary'), 400), _hash(data), now, cid))
        return get_course_in(c, uid, cid)


def _progress_map(c, uid, course_id):
    rows = _all(c, 'SELECT p.* FROM career_english_progress p JOIN career_english_lessons l ON l.id=p.lesson_id WHERE p.user_id=? AND l.course_id=?', (uid, course_id))
    return {r['lesson_id']: r for r in rows}


def get_course_in(c, uid, cid):
    course = _one(c, 'SELECT * FROM career_english_courses WHERE id=? AND user_id=?', (cid, uid))
    if not course:
        raise CareerError('not_found', 404)
    prow = _one(c, 'SELECT * FROM career_english_profiles WHERE id=?', (course['profile_id'],))
    prog = _progress_map(c, uid, cid)
    mods = _all(c, 'SELECT * FROM career_english_modules WHERE course_id=? ORDER BY idx', (cid,))
    lessons = _all(c, 'SELECT id, module_idx, lesson_idx, seq, title, scenario, function, status, audio_status FROM career_english_lessons WHERE course_id=? ORDER BY seq', (cid,))
    out_mods = []
    nxt = None
    for m in mods:
        ls = []
        for l in (x for x in lessons if x['module_idx'] == m['idx']):
            p = prog.get(l['id'])
            st = p['status'] if p else 'new'
            ls.append({'id': l['id'], 'idx': l['lesson_idx'], 'seq': l['seq'], 'title': l['title'], 'scenario': l['scenario'], 'function': l['function'],
                       'ready': l['status'] == 'ready', 'status': st, 'seconds': round(p['seconds']) if p else 0, 'quiz_best': round(p['quiz_best']) if p else 0})
            if nxt is None and st != 'done':
                nxt = l['id']
        done = sum(1 for x in ls if x['status'] == 'done')
        out_mods.append({'id': m['id'], 'idx': m['idx'], 'title': m['title'], 'objective': m['objective'], 'skills': _loads(m['skills_json'], []),
                         'key_terms': _loads(m['key_terms_json'], []), 'scenario': m['scenario'], 'deliverable': m['deliverable'], 'criteria': m['criteria'],
                         'lessons': ls, 'done': done, 'total': len(ls)})
    total = sum(m['total'] for m in out_mods)
    done = sum(m['done'] for m in out_mods)
    return {'id': cid, 'profile': _profile_view(prow), 'title': course['title'], 'summary': course['summary'], 'status': course['status'], 'error': course['gen_error'],
            'modules': out_mods, 'total': total, 'done': done, 'percent': round(done * 100 / total) if total else 0, 'next_lesson': nxt or '',
            'seconds': round(sum(p['seconds'] for p in prog.values()))}


def get_course(uid, cid):
    with _tx() as c:
        c.execute('UPDATE career_english_courses SET last_opened_at=? WHERE id=? AND user_id=?', (_now(), _gs(cid, 40), uid))
        return get_course_in(c, uid, _gs(cid, 40))


def list_courses(uid):
    with _tx() as c:
        ids = [r['id'] for r in _all(c, "SELECT c.id FROM career_english_courses c JOIN career_english_profiles p ON p.id=c.profile_id WHERE c.user_id=? AND p.status='active' "
                                        "ORDER BY MAX(c.last_opened_at, c.updated_at) DESC", (uid,))]
        out = []
        for i in ids:
            d = get_course_in(c, uid, i)
            out.append({k: d[k] for k in ('id', 'title', 'status', 'total', 'done', 'percent', 'next_lesson', 'seconds')} | {'profile': d['profile']})
    return out


def archive_profile(uid, pid):
    with _tx() as c:
        row = get_profile_row(c, uid, pid)
        c.execute("UPDATE career_english_profiles SET status='archived', updated_at=? WHERE id=?", (_now(), row['id']))
    return {'archived': True}


def _lesson_row(c, uid, lid):
    row = _one(c, 'SELECT l.*, c.profile_id, c.title AS course_title, c.user_id, p.industry AS industry FROM career_english_lessons l JOIN career_english_courses c ON c.id=l.course_id '
               'JOIN career_english_profiles p ON p.id=c.profile_id WHERE l.id=?', (_gs(lid, 60),))
    if not row or row['user_id'] != uid:
        raise CareerError('not_found', 404)
    return row


def _known_terms(c, uid, course_id):
    return {r['term_key'] for r in _all(c, 'SELECT term_key FROM career_english_terms WHERE user_id=? AND course_id=?', (uid, course_id))}


def _weak_note(c, uid, course_id):
    scores = _criteria_scores(c, uid, course_id)
    weak = [k for k, v in sorted(((k, v) for k, v in scores.items() if v is not None), key=lambda kv: kv[1]) if v < 6][:3]
    errs = _top_errors(c, uid, course_id, 3)
    parts = []
    if weak:
        parts.append('weaker criteria: ' + ', '.join(weak))
    if errs:
        parts.append('frequent mistakes: ' + '; '.join(f"\"{e['said']}\" -> \"{e['fix']}\"" for e in errs))
    return ' | '.join(parts)[:400]


def _store_terms(c, uid, row, content, now):
    for t in content['terms']:
        key = re.sub(r'\s+', ' ', _gs(t['term']).lower())
        c.execute('INSERT OR IGNORE INTO career_english_terms(user_id, course_id, lesson_id, term_key, term, data_json, created_at) VALUES(?,?,?,?,?,?,?)',
                  (uid, row['course_id'], row['id'], key, _gs(t['term'], 80), _dumps(t), now))


def _clean_content(data):
    chars = {c['character_id']: {'character_id': _gs(c['character_id'], 24), 'name': _gs(c['name'], 40), 'role': _gs(c.get('role'), 60), 'gender': c['gender']}
             for c in data['characters'] if isinstance(c, dict)}

    def turns(lst):
        return [{'character_id': t['character_id'], 'text': _gs(t['text'], 500)} for t in lst]
    used = {t['character_id'] for blk in (*data['dialogues'], data['listening']) for t in blk['turns']}
    out = dict(data)
    out['characters'] = [v for k, v in chars.items() if k in used]
    out['dialogues'] = [dict(d, id=_gs(d.get('id') or f'd{i + 1}', 12), turns=turns(d['turns'])) for i, d in enumerate(data['dialogues'])]
    out['listening'] = dict(data['listening'], turns=turns(data['listening']['turns']))
    return out


async def generate_lesson(uid, lid):
    now = _now()
    with _tx() as c:
        row = _lesson_row(c, uid, lid)
        if row['status'] == 'ready':
            return {'state': 'ready'}
        if not _claim(c, 'career_english_lessons', row['id'], ('outline', 'failed'), now):
            return {'state': 'generating'}
        prow = _one(c, 'SELECT * FROM career_english_profiles WHERE id=?', (row['profile_id'],))
        module = _one(c, 'SELECT * FROM career_english_modules WHERE id=?', (row['module_id'],))
        known = _known_terms(c, uid, row['course_id'])
        weak = _weak_note(c, uid, row['course_id'])
    view, industry = _gen_profile(prow)
    view['weak'] = weak
    module = dict(module, idx=row['module_idx'])
    lesson = {'idx': row['lesson_idx'], 'title': row['title'], 'scenario': row['scenario'], 'function': row['function'], 'focus_terms': _loads(row['focus_json'], [])}
    scope = view['scope']
    avoid = sorted(known)
    try:
        data = await cai.ask('career_lesson', cai.lesson_prompt(view, {'title': row['course_title']}, module, lesson, avoid, _student(uid), scope),
                       lambda d: cai.lesson_check(d, scope, known), 150, 9000)
    except Exception as exc:
        with _tx() as c:
            c.execute("UPDATE career_english_lessons SET status='failed', gen_error=?, updated_at=? WHERE id=?", (_gs(getattr(exc, 'code', 'ai_error'), 40), _now(), row['id']))
        raise
    content = _clean_content(data)
    now = _now()
    with _tx() as c:
        c.execute("UPDATE career_english_lessons SET status='ready', content_json=?, content_hash=?, gen_error='', updated_at=? WHERE id=?", (_dumps(content), _hash(content), now, row['id']))
        _store_terms(c, uid, row, content, now)
    return {'state': 'ready'}


def _questions_view(blk):
    out = []
    for q in blk or []:
        out.append({k: q[k] for k in ('id', 'type', 'question', 'options') if k in q})
    return out


def public_content(content):
    c = json.loads(json.dumps(content))
    for blk in (c['listening'], c['reading']):
        blk['questions'] = _questions_view(blk.get('questions'))
    c['quiz'] = _questions_view(c.get('quiz'))
    c['writing'].pop('model_answer', None)
    for p in c['speaking']['prompts']:
        p.pop('model_answer', None)
    return c


def _l10n_row(c, owner_type, owner_id, lang, version, chash):
    return _one(c, 'SELECT * FROM career_english_localizations WHERE owner_type=? AND owner_id=? AND lang=? AND content_version=? AND content_hash=?',
                (owner_type, owner_id, lang, version, chash))


async def get_lesson(uid, lid):
    row_state = None
    with _tx() as c:
        row = _lesson_row(c, uid, lid)
        if row['status'] != 'ready':
            row_state = row['status']
    if row_state is not None:
        gen = await generate_lesson(uid, lid)
        if gen['state'] != 'ready':
            return {'state': gen['state'], 'id': _gs(lid, 60)}
    ctx = _lang()
    with _tx() as c:
        row = _lesson_row(c, uid, lid)
        content = _loads(row['content_json'], {})
        prog = _one(c, 'SELECT * FROM career_english_progress WHERE user_id=? AND lesson_id=?', (uid, row['id']))
        now = _now()
        if not prog:
            c.execute('INSERT INTO career_english_progress(user_id, lesson_id, status, opened_at, updated_at) VALUES(?,?,?,?,?)', (uid, row['id'], 'doing', now, now))
            prog = _one(c, 'SELECT * FROM career_english_progress WHERE user_id=? AND lesson_id=?', (uid, row['id']))
        ov = None if ctx['support'] == 'en' else _l10n_row(c, 'lesson', row['id'], ctx['support'], str(row['content_version']), cai_hash(content))
        module = _one(c, 'SELECT title FROM career_english_modules WHERE id=?', (row['module_id'],))
        c.execute('UPDATE career_english_courses SET last_opened_at=? WHERE id=?', (now, row['course_id']))
        attempts = _all(c, "SELECT kind, score, created_at FROM career_english_attempts WHERE user_id=? AND lesson_id=? ORDER BY created_at DESC LIMIT 30", (uid, row['id']))
        audio = _audio_view(row)
        profile = _profile_view(_one(c, 'SELECT * FROM career_english_profiles WHERE id=?', (row['profile_id'],)))
    return {'state': 'ready', 'id': row['id'], 'course_id': row['course_id'], 'module_title': module['title'] if module else '', 'title': row['title'],
            'scenario': row['scenario'], 'content': public_content(content), 'content_version': row['content_version'], 'content_hash': cai_hash(content),
            'support': ctx['support'], 'l10n': _loads(ov['data_json'], {}) if ov else None, 'l10n_needed': ctx['support'] != 'en' and ov is None,
            'progress': {'status': prog['status'], 'state': _loads(prog['state_json'], {}), 'seconds': round(prog['seconds']), 'quiz_best': round(prog['quiz_best'])},
            'attempts': attempts, 'audio': audio, 'profile': profile, 'scope': profile['scope']}


def cai_hash(content):
    return _hash(cai.l10n_source(content))


def _audio_view(row):
    tl = _loads(row['audio_timeline_json'], {})
    ready = row['audio_status'] == 'ready' and bool(row['audio_path']) and Path(row['audio_path']).is_file()
    return {'status': 'ready' if ready else ('failed' if row['audio_status'] == 'failed' else 'none'), 'audioTimeline': tl if ready else None,
            'alignment': tl.get('alignment_status', '') if ready else ''}


async def save_localization(uid, lid, lang=None):
    ctx = _lang()
    lang = lang or ctx['support']
    if lang == 'en':
        raise CareerError('not_needed')
    with _tx() as c:
        row = _lesson_row(c, uid, lid)
        if row['status'] != 'ready':
            raise CareerError('not_ready', 409)
        content = _loads(row['content_json'], {})
        chash = cai_hash(content)
        cur = _l10n_row(c, 'lesson', row['id'], lang, str(row['content_version']), chash)
    if cur:
        return {'cached': True, 'l10n': _loads(cur['data_json'], {})}
    name = i18n.name_of(lang, 'en') or lang
    data = await cai.ask('career_l10n', cai.l10n_prompt(content, name, lang, _student(uid)), lambda d: cai.l10n_check(d, content, lang), 120, 8000)
    with _tx() as c:
        c.execute('INSERT OR REPLACE INTO career_english_localizations(owner_type, owner_id, lang, content_version, content_hash, data_json, created_at) VALUES(?,?,?,?,?,?,?)',
                  ('lesson', row['id'], lang, str(row['content_version']), chash, _dumps(data), _now()))
    return {'cached': False, 'l10n': data}


def get_catalog_l10n(industry_id, lang):
    ind = career_catalog.get_industry(industry_id)
    if not ind or lang == 'en':
        return None
    version = career_catalog.catalog_version()
    with _tx() as c:
        row = _one(c, 'SELECT * FROM career_english_localizations WHERE owner_type=? AND owner_id=? AND lang=? AND content_version=?', ('catalog', industry_id, lang, version))
    return _loads(row['data_json'], {}) if row else None


async def save_catalog_l10n(industry_id, lang=None):
    lang = lang or _lang()['support']
    ind = career_catalog.get_industry(industry_id)
    if not ind:
        raise CareerError('not_found', 404)
    if lang == 'en':
        raise CareerError('not_needed')
    cur = get_catalog_l10n(industry_id, lang)
    if cur:
        return {'cached': True, 'l10n': cur}
    name = i18n.name_of(lang, 'en') or lang
    data = await cai.ask('career_l10n', cai.catalog_l10n_prompt(ind, name, lang), lambda d: cai.catalog_l10n_check(d, ind, lang), 60, 3000)
    with _tx() as c:
        c.execute('INSERT OR REPLACE INTO career_english_localizations(owner_type, owner_id, lang, content_version, content_hash, data_json, created_at) VALUES(?,?,?,?,?,?,?)',
                  ('catalog', industry_id, lang, career_catalog.catalog_version(), _hash(data), _dumps(data), _now()))
    return {'cached': False, 'l10n': data}


def save_progress(uid, lid, state, seconds):
    if not isinstance(state, dict):
        raise CareerError('invalid_request')
    raw = _dumps(state)
    if len(raw.encode('utf-8')) > MAX_STATE_BYTES:
        raise CareerError('too_large', 413)
    try:
        secs = max(0.0, min(900.0, float(seconds or 0)))
    except (TypeError, ValueError):
        secs = 0.0
    now = _now()
    with _tx() as c:
        row = _lesson_row(c, uid, lid)
        prog = _one(c, 'SELECT * FROM career_english_progress WHERE user_id=? AND lesson_id=?', (uid, row['id']))
        if not prog:
            c.execute('INSERT INTO career_english_progress(user_id, lesson_id, status, state_json, seconds, opened_at, updated_at) VALUES(?,?,?,?,?,?,?)', (uid, row['id'], 'doing', raw, secs, now, now))
        else:
            c.execute('UPDATE career_english_progress SET state_json=?, seconds=seconds+?, updated_at=? WHERE user_id=? AND lesson_id=?', (raw, secs, now, uid, row['id']))
        _bump_day(c, uid, secs, 0)
    return {'saved': True}


def _norm_answer(value):
    return re.sub(r'[^a-z0-9 ]+', '', _gs(value).lower()).strip()


def _grade_objective(items, answers):
    out = []
    right = 0
    for q in items:
        a = answers.get(q['id']) if isinstance(answers, dict) else None
        if q.get('type') == 'fill':
            accepted = {_norm_answer(q['answer'])} | {_norm_answer(x) for x in q.get('accept') or []}
            ok = _norm_answer(a) in accepted and _norm_answer(a) != ''
        else:
            ok = isinstance(a, int) and not isinstance(a, bool) and a == q['answer']
        right += 1 if ok else 0
        out.append({'id': q['id'], 'ok': ok, 'answer': q['answer'], 'explanation': q.get('explanation', '')})
    return out, (right * 100.0 / len(items) if items else 0.0)


def _bump_day(c, uid, seconds, attempts):
    c.execute('INSERT INTO career_english_daily(user_id, day, seconds, attempts) VALUES(?,?,?,?) ON CONFLICT(user_id, day) DO UPDATE SET seconds=seconds+excluded.seconds, attempts=attempts+excluded.attempts',
              (uid, learning_hub.local_date(_now()), seconds, attempts))


def _record_attempt(c, uid, row, kind, client_id, prompt, answer, result, score, cefr=''):
    cid = _gs(client_id, 60)
    if cid:
        dup = _one(c, 'SELECT * FROM career_english_attempts WHERE user_id=? AND client_id=?', (uid, cid))
        if dup:
            return dup, True
    aid = 'at_' + hashlib.sha1(f'{uid}|{time.time()}|{kind}|{cid}|{row["id"] if row else ""}'.encode()).hexdigest()[:16]
    c.execute('INSERT INTO career_english_attempts(id, user_id, course_id, lesson_id, kind, client_id, prompt_json, answer_json, result_json, score, cefr, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
              (aid, uid, row['course_id'] if row else '', row['id'] if row else '', kind, cid, _dumps(prompt), _dumps(answer), _dumps(result), score, cefr, _now()))
    _bump_day(c, uid, 0, 1)
    return _one(c, 'SELECT * FROM career_english_attempts WHERE id=?', (aid,)), False


def submit_objective(uid, lid, section, answers, client_id=''):
    if section not in ('quiz', 'listening', 'reading'):
        raise CareerError('invalid_section')
    with _tx() as c:
        row = _lesson_row(c, uid, lid)
        content = _loads(row['content_json'], {})
        if row['status'] != 'ready':
            raise CareerError('not_ready', 409)
        items = content['quiz'] if section == 'quiz' else content[section]['questions']
        graded, score = _grade_objective(items, answers)
        att, dup = _record_attempt(c, uid, row, section, client_id, {}, {'answers': answers if isinstance(answers, dict) else {}}, {'items': graded}, score)
        if dup:
            return dict(_loads(att['result_json'], {}), score=att['score'], duplicate=True)
        if section == 'quiz':
            now = _now()
            c.execute('INSERT OR IGNORE INTO career_english_progress(user_id, lesson_id, status, opened_at, updated_at) VALUES(?,?,?,?,?)', (uid, row['id'], 'doing', now, now))
            c.execute('UPDATE career_english_progress SET quiz_best=MAX(quiz_best, ?), updated_at=? WHERE user_id=? AND lesson_id=?', (score, now, uid, row['id']))
    wrong = [g['id'] for g in graded if not g['ok']]
    _hub(uid, att['id'], 'quiz_submit', {'listening': 'listening', 'reading': 'reading'}.get(section, 'vocabulary'), score, 100,
         {'industry': row['industry'], 'kind': section, 'correct_count': len(graded) - len(wrong), 'question_count': len(graded)}, lesson=row)
    return {'items': graded, 'score': round(score, 1), 'wrong': wrong, 'passed': score >= QUIZ_PASS}


def _hub(uid, attempt_id, activity, skill, score, max_score, meta, lesson=None, seconds=None):
    try:
        payload = {'event_id': 'career:' + attempt_id, 'source_module': SOURCE_MODULE, 'source_ref': attempt_id, 'activity_type': activity, 'skill': skill,
                   'target_type': 'lesson' if lesson else '', 'target_key': lesson['id'] if lesson else '', 'metadata': dict(meta)}
        if score is not None:
            payload.update(score=max(0.0, min(float(score), float(max_score))), max_score=max_score)
        if seconds is not None:
            payload['duration_seconds'] = seconds
        learning_hub.record_activity(uid, payload)
    except Exception as exc:
        config.logger.warning('[CareerEnglish] learning hub record skipped: %s', str(exc)[:200])


def _scores(value):
    out = {}
    for k, v in (value or {}).items() if isinstance(value, dict) else ():
        if k in cai.CRITERIA and isinstance(v, (int, float)) and not isinstance(v, bool):
            out[k] = round(max(0.0, min(10.0, float(v))), 1)
    return out


def _clean_errors(errs):
    out = []
    for e in (errs or [])[:5]:
        if isinstance(e, dict) and _gs(e.get('said')) and _gs(e.get('fix')):
            t = _gs(e.get('type')).lower()
            out.append({'said': _gs(e['said'], 200), 'fix': _gs(e['fix'], 200), 'why': _gs(e.get('why'), 500), 'type': t if t in cai.ERROR_TYPES else 'grammar',
                        'drill': _gs(e.get('drill'), 200)})
    return out


def _strs(lst, n, m):
    return [_gs(x, m) for x in (lst or [])[:n] if _gs(x)] if isinstance(lst, list) else []


def _grade_view(data, transcript):
    sc = _scores(data.get('scores'))
    avg = sum(sc.values()) / len(sc) if sc else 0.0
    est = _gs(data.get('cefr_estimate')).upper()
    return {'transcript': _gs(transcript or data.get('transcript'), MAX_TEXT), 'scores': sc, 'score': round(avg * 10, 1), 'cefr': est if est in LEVELS else '',
            'summary': _gs(data.get('summary'), 700), 'errors': _clean_errors(data.get('errors')), 'professional': _gs(data.get('professional_version'), 1500),
            'variants': _strs(data.get('variants'), 3, 300), 'strengths': _strs(data.get('strengths'), 3, 300), 'met': _strs(data.get('met'), 6, 200),
            'missed': _strs(data.get('missed'), 6, 200), 'next_focus': _gs(data.get('next_focus'), 300), 'official': False}


async def grade_practice(uid, lid, kind, prompt_id, text='', audio=None, mime='', seconds=0, client_id=''):
    if kind not in ('writing', 'speaking'):
        raise CareerError('invalid_section')
    text = _gs(text, MAX_TEXT)
    with _tx() as c:
        row = _lesson_row(c, uid, lid)
        if row['status'] != 'ready':
            raise CareerError('not_ready', 409)
        content = _loads(row['content_json'], {})
        prow = _one(c, 'SELECT * FROM career_english_profiles WHERE id=?', (row['profile_id'],))
        if client_id:
            dup = _one(c, 'SELECT * FROM career_english_attempts WHERE user_id=? AND client_id=?', (uid, _gs(client_id, 60)))
            if dup:
                return dict(_loads(dup['result_json'], {}), duplicate=True, attempt_id=dup['id'])
    if kind == 'writing':
        blk = content['writing']
        task, expected = blk['task'], blk['requirements']
    else:
        prompts = {p['id']: p for p in content['speaking']['prompts']}
        p = prompts.get(_gs(prompt_id))
        if not p:
            raise CareerError('invalid_section')
        task, expected = p['prompt'], p.get('points') or []
    if not audio and len(text) < 10:
        raise CareerError('too_short')
    view, _ = _gen_profile(prow)
    student = _student(uid)
    gk = 'writing' if kind == 'writing' else ('speaking' if audio else 'speaking_text')
    prompt = cai.grade_prompt(gk, task, text, view, student, expected, bool(audio))
    check = lambda d: cai.grade_check(d, text=text or _gs(d.get('transcript')))
    if audio:
        data = await _grade_audio(prompt, audio, mime, check)
        if cai.words(data.get('transcript')) < 2:
            raise CareerError('no_speech', 422)
    else:
        data = await cai.ask('career_grade', prompt, check, 90, 3000)
    result = _grade_view(data, text)
    with _tx() as c:
        att, dup = _record_attempt(c, uid, row, kind, client_id, {'task': task}, {'text': result['transcript']}, result, result['score'], result['cefr'])
        c.execute('UPDATE career_english_progress SET updated_at=? WHERE user_id=? AND lesson_id=?', (_now(), uid, row['id']))
    result['attempt_id'] = att['id']
    _hub(uid, att['id'], 'writing_submit' if kind == 'writing' else 'speaking_session_complete', 'writing' if kind == 'writing' else 'speaking', result['score'], 100,
         {'industry': prow['industry'], 'kind': kind}, lesson=row, seconds=min(max(float(seconds or 0), 0.0), 3600.0) if seconds else None)
    return result


async def _grade_audio(prompt, audio, mime, check):
    from system import ai, ai_usage, model_registry
    _, profile = model_registry.feature_profile('career_grade')
    issues = []
    for _ in range(cai.MAX_ATTEMPTS):
        text = prompt if not issues else prompt + '\n\nREPAIR: previous JSON rejected: ' + '; '.join(issues[:5])
        data = await asyncio.to_thread(ai.generate_json_audio, text, audio, mime or 'audio/webm')
        issues = check(data) if isinstance(data, dict) else ['one JSON object required']
        ai_usage.record('career_grade', profile, not issues)
        if not issues:
            return data
    raise cai.ContentError('content_invalid', issues)


def complete_lesson(uid, lid):
    with _tx() as c:
        row = _lesson_row(c, uid, lid)
        prog = _one(c, 'SELECT * FROM career_english_progress WHERE user_id=? AND lesson_id=?', (uid, row['id']))
        if prog and prog['status'] == 'done':
            return {'completed': True, 'already': True}
        quiz_best = prog['quiz_best'] if prog else 0
        productive = _one(c, "SELECT COUNT(*) AS n FROM career_english_attempts WHERE user_id=? AND lesson_id=? AND kind IN ('writing','speaking','roleplay')", (uid, row['id']))['n']
        missing = []
        if quiz_best < QUIZ_PASS:
            missing.append('quiz')
        if not productive:
            missing.append('practice')
        if missing:
            return {'completed': False, 'missing': missing, 'quiz_best': round(quiz_best), 'pass': QUIZ_PASS}
        now = _now()
        c.execute("UPDATE career_english_progress SET status='done', completed_at=?, updated_at=? WHERE user_id=? AND lesson_id=?", (now, now, uid, row['id']))
        terms = _all(c, 'SELECT id FROM career_english_terms WHERE user_id=? AND lesson_id=?', (uid, row['id']))
        for t in terms:
            c.execute('INSERT OR IGNORE INTO career_english_reviews(user_id, term_id, due_at, updated_at) VALUES(?,?,?,?)', (uid, t['id'], now, now))
        seconds = prog['seconds'] if prog else 0
    _hub(uid, 'done_' + row['id'], 'lesson_complete', 'general', quiz_best, 100, {'industry': row['industry'], 'kind': 'lesson'}, lesson=row, seconds=min(float(seconds), 6 * 3600.0))
    return {'completed': True, 'terms_added': len(terms)}


def list_terms(uid, course_id='', due_only=False, limit=60):
    now = _now()
    sql = ('SELECT t.id, t.term, t.course_id, t.lesson_id, t.data_json, r.reps, r.interval_days, r.due_at, r.last_result FROM career_english_terms t '
           'LEFT JOIN career_english_reviews r ON r.term_id=t.id AND r.user_id=t.user_id WHERE t.user_id=?')
    args = [uid]
    if course_id:
        sql += ' AND t.course_id=?'
        args.append(_gs(course_id, 40))
    if due_only:
        sql += ' AND r.due_at IS NOT NULL AND r.due_at<=?'
        args.append(now)
    sql += ' ORDER BY COALESCE(r.due_at, 9e18), t.id LIMIT ?'
    args.append(max(1, min(200, int(limit))))
    with _tx() as c:
        rows = _all(c, sql, args)
    out = []
    for r in rows:
        d = _loads(r['data_json'], {})
        out.append({'id': r['id'], 'term': r['term'], 'course_id': r['course_id'], 'lesson_id': r['lesson_id'], 'ipa': d.get('ipa', ''), 'pos': d.get('pos', ''),
                    'definition': d.get('definition', ''), 'example': d.get('example', ''), 'collocations': d.get('collocations', []), 'register': d.get('register', ''),
                    'reviewing': r['reps'] is not None, 'reps': r['reps'] or 0, 'interval_days': r['interval_days'] or 0, 'due_at': r['due_at'],
                    'mastered': bool(r['reps'] and r['reps'] >= MASTERED_REPS and (r['interval_days'] or 0) >= MASTERED_DAYS)})
    return out


def save_review(uid, results, client_id=''):
    if not isinstance(results, list) or not 0 < len(results) <= 100:
        raise CareerError('invalid_request')
    now = _now()
    correct = 0
    with _tx() as c:
        for item in results:
            if not isinstance(item, dict) or item.get('result') not in ('correct', 'hard', 'wrong'):
                raise CareerError('invalid_request')
            tid = int(item.get('term_id') or 0)
            if not _one(c, 'SELECT id FROM career_english_terms WHERE id=? AND user_id=?', (tid, uid)):
                raise CareerError('not_found', 404)
            r = _one(c, 'SELECT * FROM career_english_reviews WHERE user_id=? AND term_id=?', (uid, tid)) or {'reps': 0, 'lapses': 0, 'interval_days': 0.0, 'ease': 2.3}
            res = item['result']
            if res == 'wrong':
                reps, lapses, interval, ease = 0, r['lapses'] + 1, 0.0, max(1.3, r['ease'] - 0.2)
                due = now + 600
            else:
                reps, lapses, ease = r['reps'] + 1, r['lapses'], r['ease'] + (0.05 if res == 'correct' else -0.1)
                ease = max(1.3, min(3.0, ease))
                base = 1.0 if reps == 1 else 3.0 if reps == 2 else r['interval_days'] * ease
                interval = base * (0.6 if res == 'hard' else 1.0)
                due = now + max(0.5, interval) * DAY
                correct += 1 if res == 'correct' else 0
            c.execute('INSERT INTO career_english_reviews(user_id, term_id, reps, lapses, interval_days, ease, due_at, last_result, last_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?) '
                      'ON CONFLICT(user_id, term_id) DO UPDATE SET reps=excluded.reps, lapses=excluded.lapses, interval_days=excluded.interval_days, ease=excluded.ease, '
                      'due_at=excluded.due_at, last_result=excluded.last_result, last_at=excluded.last_at, updated_at=excluded.updated_at',
                      (uid, tid, reps, lapses, interval, ease, due, res, now, now))
        att, dup = _record_attempt(c, uid, None, 'review', client_id, {}, {'n': len(results)}, {'correct': correct}, correct * 100.0 / len(results))
    if not dup:
        _hub(uid, att['id'], 'review_session_complete', 'vocabulary', correct, len(results), {'kind': 'career_terms', 'total': len(results)})
    return {'saved': True, 'correct': correct, 'total': len(results)}


def _criteria_scores(c, uid, course_id=''):
    sql = "SELECT result_json FROM career_english_attempts WHERE user_id=? AND kind IN ('writing','speaking','roleplay','entry')"
    args = [uid]
    if course_id:
        sql += ' AND (course_id=? OR course_id=\'\')'
        args.append(course_id)
    sums, counts = {}, {}
    for r in _all(c, sql + ' ORDER BY created_at DESC LIMIT 60', args):
        for k, v in _scores(_loads(r['result_json'], {}).get('scores')).items():
            sums[k] = sums.get(k, 0) + v
            counts[k] = counts.get(k, 0) + 1
    obj = _all(c, "SELECT kind, AVG(score) AS s FROM career_english_attempts WHERE user_id=? AND kind IN ('listening','quiz') " + ('AND course_id=? ' if course_id else '') + 'GROUP BY kind',
               [uid] + ([course_id] if course_id else []))
    for r in obj:
        key = 'listening' if r['kind'] == 'listening' else 'vocab'
        if r['s'] is not None:
            sums[key] = sums.get(key, 0) + r['s'] / 10.0
            counts[key] = counts.get(key, 0) + 1
    return {k: (round(sums[k] / counts[k], 1) if k in counts else None) for k in cai.CRITERIA}


def _top_errors(c, uid, course_id='', limit=5):
    sql = "SELECT result_json FROM career_english_attempts WHERE user_id=? AND kind IN ('writing','speaking','roleplay')"
    args = [uid]
    if course_id:
        sql += ' AND course_id=?'
        args.append(course_id)
    seen = {}
    for r in _all(c, sql + ' ORDER BY created_at DESC LIMIT 80', args):
        for e in _loads(r['result_json'], {}).get('errors') or []:
            key = (e.get('said', '').lower(), e.get('fix', '').lower())
            if key in seen:
                seen[key]['count'] += 1
            else:
                seen[key] = dict(e, count=1)
    return sorted(seen.values(), key=lambda e: -e['count'])[:limit]


def report(uid, course_id=''):
    course_id = _gs(course_id, 40)
    since = _now() - 28 * DAY
    with _tx() as c:
        courses = _all(c, 'SELECT id FROM career_english_courses WHERE user_id=?', (uid,))
        if course_id and not any(x['id'] == course_id for x in courses):
            raise CareerError('not_found', 404)
        target = [course_id] if course_id else [x['id'] for x in courses]
        detail = get_course_in(c, uid, course_id) if course_id else None
        qs = ','.join('?' * len(target))
        lessons_total = done = seconds = terms_total = mastered = due = 0
        if target:
            lessons_total = _one(c, f'SELECT COUNT(*) AS n FROM career_english_lessons WHERE course_id IN ({qs})', target)['n']
            done = _one(c, f"SELECT COUNT(*) AS n FROM career_english_progress p JOIN career_english_lessons l ON l.id=p.lesson_id WHERE p.user_id=? AND p.status='done' AND l.course_id IN ({qs})", [uid] + target)['n']
            seconds = _one(c, f'SELECT COALESCE(SUM(p.seconds),0) AS s FROM career_english_progress p JOIN career_english_lessons l ON l.id=p.lesson_id WHERE p.user_id=? AND l.course_id IN ({qs})', [uid] + target)['s']
            terms_total = _one(c, f'SELECT COUNT(*) AS n FROM career_english_terms WHERE user_id=? AND course_id IN ({qs})', [uid] + target)['n']
            mastered = _one(c, f'SELECT COUNT(*) AS n FROM career_english_reviews r JOIN career_english_terms t ON t.id=r.term_id WHERE r.user_id=? AND r.reps>=? AND r.interval_days>=? AND t.course_id IN ({qs})',
                            [uid, MASTERED_REPS, MASTERED_DAYS] + target)['n']
            due = _one(c, f'SELECT COUNT(*) AS n FROM career_english_reviews r JOIN career_english_terms t ON t.id=r.term_id WHERE r.user_id=? AND r.due_at<=? AND t.course_id IN ({qs})',
                       [uid, _now()] + target)['n']
        scores = _criteria_scores(c, uid, course_id)
        errors = _top_errors(c, uid, course_id, 5)
        daily = _all(c, 'SELECT day, seconds, attempts FROM career_english_daily WHERE user_id=? AND day>=? ORDER BY day', (uid, learning_hub.local_date(since)))
        last_entry = _one(c, "SELECT cefr, score, created_at FROM career_english_attempts WHERE user_id=? AND kind='entry' ORDER BY created_at DESC LIMIT 1", (uid,))
        general = _general_seconds(c, uid, since)
    weekly = {}
    for d in daily:
        wk = datetime.strptime(d['day'], '%Y-%m-%d').strftime('%G-W%V')
        weekly[wk] = weekly.get(wk, 0.0) + d['seconds'] / 60.0
    rated = {k: v for k, v in scores.items() if v is not None}
    weak = [k for k, v in sorted(rated.items(), key=lambda kv: kv[1]) if v < 6][:3]
    return {'course': {'id': detail['id'], 'title': detail['title'], 'percent': detail['percent'],
                       'modules': [{'idx': m['idx'], 'title': m['title'], 'done': m['done'], 'total': m['total']} for m in detail['modules']]} if detail else None,
            'overall': {'lessons_total': lessons_total, 'lessons_done': done, 'percent': round(done * 100 / lessons_total) if lessons_total else 0, 'minutes': round(seconds / 60),
                        'terms_total': terms_total, 'terms_mastered': mastered, 'terms_due': due},
            'criteria': scores, 'weak': weak, 'errors': errors,
            'activity': [{'day': d['day'], 'minutes': round(d['seconds'] / 60), 'attempts': d['attempts']} for d in daily][-14:],
            'weekly_minutes': {k: round(v) for k, v in sorted(weekly.items())[-8:]},
            'entry': {'cefr': last_entry['cefr'], 'score': round(last_entry['score'] or 0), 'at': last_entry['created_at']} if last_entry else None,
            'compare': {'career_minutes': round(sum(d['seconds'] for d in daily) / 60), 'general_minutes': round(general / 60)}, 'official': False}


def _general_seconds(c, uid, since):
    try:
        row = _one(c, 'SELECT COALESCE(SUM(duration_seconds),0) AS s FROM learning_activity_events WHERE chat_id=? AND occurred_at>=? AND source_module<>?', (uid, since, SOURCE_MODULE))
    except sqlite3.OperationalError:
        return 0.0
    return row['s']


async def make_test(uid, pid):
    now = _now()
    with _tx() as c:
        prow = get_profile_row(c, uid, pid)
        cur = _one(c, "SELECT * FROM career_english_attempts WHERE user_id=? AND kind='entry_test' AND parent_id=? ORDER BY created_at DESC LIMIT 1", (uid, prow['id']))
        used = cur and _one(c, "SELECT id FROM career_english_attempts WHERE user_id=? AND kind='entry' AND parent_id=?", (uid, cur['id']))
        if cur and not used:
            return {'id': cur['id'], 'test': _public_test(_loads(cur['prompt_json'], {}))}
    view, industry = _gen_profile(prow)
    data = await cai.ask('career_test', cai.test_prompt(view, industry, _student(uid)), cai.test_check, 120, 6000)
    with _tx() as c:
        att, _ = _record_attempt(c, uid, None, 'entry_test', '', data, {}, {}, None)
        c.execute('UPDATE career_english_attempts SET parent_id=? WHERE id=?', (prow['id'], att['id']))
    return {'id': att['id'], 'test': _public_test(data)}


def _public_test(data):
    out = json.loads(json.dumps(data))
    for sec in ('vocabulary', 'grammar'):
        out[sec] = _questions_view(out[sec])
    for sec in ('reading', 'listening'):
        out[sec]['questions'] = _questions_view(out[sec]['questions'])
    return out


def estimate_cefr(declared, objective_pct, productive):
    idx = LEVELS.index(declared)
    shift = 1 if objective_pct >= 85 else 0 if objective_pct >= 55 else -1
    base = max(0, min(5, idx + shift))
    prod = [LEVELS.index(x) for x in productive if x in LEVELS]
    if prod:
        base = round((base + sum(prod) / len(prod)) / 2)
    return LEVELS[max(0, min(5, base))]


async def submit_test(uid, test_id, answers, speaking_text='', writing_text='', client_id=''):
    with _tx() as c:
        test = _one(c, "SELECT * FROM career_english_attempts WHERE id=? AND user_id=? AND kind='entry_test'", (_gs(test_id, 40), uid))
        if not test:
            raise CareerError('not_found', 404)
        prev = _one(c, "SELECT * FROM career_english_attempts WHERE user_id=? AND kind='entry' AND parent_id=?", (uid, test['id']))
        if prev:
            return dict(_loads(prev['result_json'], {}), duplicate=True)
        prow = get_profile_row(c, uid, test['parent_id'])
    data = _loads(test['prompt_json'], {})
    answers = answers if isinstance(answers, dict) else {}
    sections = {}
    for sec, items in (('vocabulary', data['vocabulary']), ('grammar', data['grammar']), ('reading', data['reading']['questions']), ('listening', data['listening']['questions'])):
        graded, pct = _grade_objective(items, answers)
        sections[sec] = {'score': round(pct), 'items': graded}
    view, _ = _gen_profile(prow)
    student = _student(uid)
    prod = {}
    for kind, text, blk in (('speaking_text', _gs(speaking_text, 1500), data['speaking']), ('writing', _gs(writing_text, MAX_TEXT), data['writing'])):
        if len(text) < 10:
            prod[kind] = None
            continue
        task = blk.get('prompt', '')
        g = await cai.ask('career_grade', cai.grade_prompt(kind, task, text, view, student, blk.get('points') or []), lambda d, t=text: cai.grade_check(d, text=t), 90, 3000)
        prod[kind] = _grade_view(g, text)
    obj = sum(s['score'] for s in sections.values()) / len(sections)
    done = [p for p in prod.values() if p]
    cefr = estimate_cefr(prow['cefr_now'], obj, [p['cefr'] for p in done])
    scores = {}
    for p in done:
        for k, v in p['scores'].items():
            scores.setdefault(k, []).append(v)
    scores = {k: round(sum(v) / len(v), 1) for k, v in scores.items()}
    scores['vocab'] = round(sections['vocabulary']['score'] / 10.0, 1)
    scores['grammar'] = round((scores.get('grammar', sections['grammar']['score'] / 10.0) + sections['grammar']['score'] / 10.0) / 2, 1)
    scores['listening'] = round(sections['listening']['score'] / 10.0, 1)
    weak_sections = [k for k, v in sorted(sections.items(), key=lambda kv: kv[1]['score']) if v['score'] < 60][:3]
    result = {'cefr': cefr, 'declared': prow['cefr_now'], 'sections': {k: v['score'] for k, v in sections.items()}, 'scores': scores, 'weak': weak_sections,
              'recommended_skills': [k for k in weak_sections if k in SKILLS] + (['writing'] if prod.get('writing') and prod['writing']['score'] < 60 else []),
              'professional_vocab': sections['vocabulary']['score'], 'productive': {k: v for k, v in prod.items() if v}, 'not_job_competence': True, 'official': False}
    with _tx() as c:
        att, dup = _record_attempt(c, uid, None, 'entry', client_id, {}, {'n': len(answers)}, result, obj, cefr)
        c.execute('UPDATE career_english_attempts SET parent_id=? WHERE id=?', (test['id'], att['id']))
        if result['weak']:
            c.execute('UPDATE career_english_profiles SET weak=?, updated_at=? WHERE id=?', ('weak areas: ' + ', '.join(result['weak']), _now(), prow['id']))
    if not dup:
        _hub(uid, att['id'], 'placement_complete', 'general', obj, 100, {'industry': prow['industry'], 'kind': 'entry', 'band': cefr})
    return result


def apply_estimate(uid, pid, cefr):
    if cefr not in LEVELS:
        raise CareerError('invalid_level')
    with _tx() as c:
        row = get_profile_row(c, uid, pid)
        target = row['cefr_target'] if LEVELS.index(row['cefr_target']) >= LEVELS.index(cefr) else cefr
        c.execute('UPDATE career_english_profiles SET cefr_now=?, cefr_target=?, updated_at=? WHERE id=?', (cefr, target, _now(), row['id']))
        row = _one(c, 'SELECT * FROM career_english_profiles WHERE id=?', (row['id'],))
    return _profile_view(row)


def roleplay_options(uid, lid):
    with _tx() as c:
        row = _lesson_row(c, uid, lid)
        prow = _one(c, 'SELECT * FROM career_english_profiles WHERE id=?', (row['profile_id'],))
    industry = _industry_of(prow)
    pairs = [{'user_role': a, 'ai_role': b} for a, b in industry['pairs']][:5]
    return {'scenario': row['scenario'], 'pairs': pairs, 'role': prow['role']}


def roleplay_start(uid, lid, ai_role='', user_role='', difficulty=2):
    with _tx() as c:
        row = _lesson_row(c, uid, lid)
        prow = _one(c, 'SELECT * FROM career_english_profiles WHERE id=?', (row['profile_id'],))
    industry = _industry_of(prow)
    allowed = {(a, b) for a, b in industry['pairs']}
    ai_role, user_role = _gs(ai_role, 60), _gs(user_role, 60)
    if (user_role, ai_role) not in allowed:
        user_role, ai_role = industry['pairs'][0] if industry['pairs'] else (prow['role'], 'Colleague')
    try:
        diff = max(1, min(5, int(difficulty)))
    except (TypeError, ValueError):
        diff = 2
    sid = 'rp_' + hashlib.sha1(f'{uid}|{lid}|{time.time()}'.encode()).hexdigest()[:14]
    now = _now()
    task = row['function'] or row['title']
    with _tx() as c:
        c.execute('INSERT INTO career_english_sessions(id, user_id, course_id, lesson_id, scenario, user_role, ai_role, task, difficulty, teacher, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
                  (sid, uid, row['course_id'], row['id'], row['scenario'], user_role, ai_role, task, diff, prow['teacher'], now, now))
    return {'id': sid, 'scenario': row['scenario'], 'user_role': user_role, 'ai_role': ai_role, 'task': task, 'difficulty': diff, 'max_turns': ROLEPLAY_TURNS}


def _session(c, uid, sid):
    s = _one(c, 'SELECT * FROM career_english_sessions WHERE id=? AND user_id=?', (_gs(sid, 40), uid))
    if not s:
        raise CareerError('not_found', 404)
    return s


async def roleplay_turn(uid, sid, text):
    text = _gs(text, 800)
    if len(text) < 2:
        raise CareerError('too_short')
    with _tx() as c:
        s = _session(c, uid, sid)
        if s['status'] != 'open':
            raise CareerError('session_closed', 409)
        prow = _one(c, 'SELECT p.* FROM career_english_profiles p JOIN career_english_courses c ON c.profile_id=p.id WHERE c.id=?', (s['course_id'],))
    turns = _loads(s['turns_json'], [])
    if sum(1 for t in turns if t['role'] == 'user') >= ROLEPLAY_TURNS:
        raise CareerError('session_full', 409)
    view, _ = _gen_profile(prow)
    data = await cai.ask('career_roleplay', cai.roleplay_prompt(view, _student(uid), s, turns, s['difficulty'], text), cai.roleplay_check, 60, 1200)
    coach = data['coach']
    fix = _gs(coach.get('fix'), 400)
    turns += [{'role': 'user', 'text': text, 'fix': fix, 'why': _gs(coach.get('why'), 500)}, {'role': 'ai', 'text': _gs(data['reply'], 600)}]
    user_turns = sum(1 for t in turns if t['role'] == 'user')
    good = bool(data.get('objective_met'))
    diff = min(5, s['difficulty'] + (1 if good and user_turns % 3 == 0 else 0))
    done = bool(data.get('done')) or user_turns >= ROLEPLAY_TURNS
    with _tx() as c:
        c.execute('UPDATE career_english_sessions SET turns_json=?, difficulty=?, updated_at=? WHERE id=?', (_dumps(turns), diff, _now(), s['id']))
    return {'reply': turns[-1]['text'], 'coach': {'fix': fix, 'why': turns[-2]['why'], 'tip': _gs(coach.get('tip'), 400)}, 'difficulty': diff, 'objective_met': good, 'done': done,
            'turns_left': ROLEPLAY_TURNS - user_turns}


async def roleplay_finish(uid, sid):
    with _tx() as c:
        s = _session(c, uid, sid)
        if s['status'] == 'done':
            return dict(_loads(s['summary_json'], {}), duplicate=True)
        prow = _one(c, 'SELECT p.* FROM career_english_profiles p JOIN career_english_courses c ON c.profile_id=p.id WHERE c.id=?', (s['course_id'],))
        row = _one(c, 'SELECT * FROM career_english_lessons WHERE id=?', (s['lesson_id'],))
    turns = _loads(s['turns_json'], [])
    if sum(1 for t in turns if t['role'] == 'user') < 2:
        raise CareerError('too_short')
    view, _ = _gen_profile(prow)
    learner_text = ' '.join(t['text'] for t in turns if t['role'] == 'user')
    data = await cai.ask('career_roleplay', cai.roleplay_summary_prompt(view, _student(uid), s, turns), lambda d: cai.roleplay_summary_check(d, learner_text), 90, 2500)
    result = _grade_view(data, '')
    result['review_terms'] = _strs(data.get('review_terms'), 5, 80)
    result['turns'] = len([t for t in turns if t['role'] == 'user'])
    with _tx() as c:
        att, _ = _record_attempt(c, uid, row, 'roleplay', 'rp:' + s['id'], {'scenario': s['scenario'], 'user_role': s['user_role'], 'ai_role': s['ai_role']}, {'turns': len(turns)}, result, result['score'])
        c.execute("UPDATE career_english_sessions SET status='done', summary_json=?, updated_at=? WHERE id=?", (_dumps(result), _now(), s['id']))
    _hub(uid, att['id'], 'speaking_session_complete', 'speaking', result['score'], 100, {'industry': prow['industry'], 'kind': 'roleplay', 'mode': 'roleplay'}, lesson=row)
    return result


def audio_scenes(content):
    scenes = [{'section': d['id'], 'turns': [{'id': f"{d['id']}-{k + 1}", 'character_id': t['character_id'], 'text': t['text']} for k, t in enumerate(d['turns'])]} for d in content['dialogues']]
    scenes.append({'section': 'listening', 'turns': [{'id': f'listening-{k + 1}', 'character_id': t['character_id'], 'text': t['text']} for k, t in enumerate(content['listening']['turns'])]})
    return scenes


def audio_dir():
    d = Path(config.DATA_DIR) / 'career_audio'
    d.mkdir(parents=True, exist_ok=True)
    return d


async def make_audio(uid, lid, force=False, synth=None):
    from system import career_english_audio as ca
    with _tx() as c:
        row = _lesson_row(c, uid, lid)
        if row['status'] != 'ready':
            raise CareerError('not_ready', 409)
        if not force and row['audio_status'] == 'ready' and row['audio_path'] and Path(row['audio_path']).is_file():
            return _audio_view(row)
        content = _loads(row['content_json'], {})
        previous = _loads(row['voice_cast_json'], {})
    try:
        cast = ca.cast_voices(row['id'], content['characters'], previous)
        wav, timeline = await ca.synthesize(audio_scenes(content), cast, synth)
    except ca.AudioError as exc:
        _audio_failed(row['id'])
        raise CareerError('audio_' + exc.code, 422)
    except Exception:
        _audio_failed(row['id'])
        raise
    path = audio_dir() / f"{row['id']}.wav"
    path.write_bytes(wav)
    if path.stat().st_size <= 1024:
        _audio_failed(row['id'])
        raise CareerError('audio_empty', 422)
    with _tx() as c:
        c.execute("UPDATE career_english_lessons SET audio_status='ready', audio_path=?, audio_timeline_json=?, voice_cast_json=?, updated_at=? WHERE id=?",
                  (str(path), _dumps(timeline), _dumps(cast), _now(), row['id']))
        row = _lesson_row(c, uid, row['id'])
    return _audio_view(row)


def _audio_failed(lid):
    with _tx() as c:
        c.execute("UPDATE career_english_lessons SET audio_status='failed', updated_at=? WHERE id=?", (_now(), lid))


def audio_state(uid, lid):
    with _tx() as c:
        return _audio_view(_lesson_row(c, uid, lid))


def audio_path(uid, lid):
    with _tx() as c:
        row = _lesson_row(c, uid, lid)
    p = Path(row['audio_path']) if row['audio_path'] else None
    if not p or row['audio_status'] != 'ready' or not p.is_file():
        raise CareerError('not_found', 404)
    return p
