#!/usr/bin/env python3
import asyncio
import base64
import copy
import io
import json
import os
import re
import shutil
import sqlite3
import struct
import sys
import tempfile
import types
import wave
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
TMP = Path(tempfile.mkdtemp(prefix='career_'))
shutil.copytree(APP / 'bot' / 'system', TMP / 'system', ignore=shutil.ignore_patterns('__pycache__'))
shutil.copytree(APP / 'bot' / 'i18n', TMP / 'i18n')
shutil.copy(APP / 'bot' / 'models.json', TMP / 'models.json')
sys.path[:0] = [str(TMP), str(APP / 'pyshims'), str(APP / 'bot')]
sys.modules.setdefault('appbridge', types.ModuleType('appbridge'))
os.environ.setdefault('REVIEW_TZ_OFFSET', '7')

import logging
logging.disable(logging.CRITICAL)
from system import ai, career_catalog, career_english as ce, career_english_ai as cai, career_english_audio as ca, career_english_web as cw, config, i18n, learner, learning_hub, voice_catalog

learner.DB_PATH = TMP / 'test.db'
learner._DB_INITIALIZED = False
config.DATA_DIR = TMP
learner.init_db()
ce.reset_for_tests()
U = config.LOCAL_USER_ID
OTHER = U + 1
results = []
CALLS = {'n': 0, 'by': {}, 'prompts': []}


def check(ok, msg, extra=''):
    results.append(bool(ok))
    print(('  ✓ ' if ok else '  ✗ ') + msg + (f'  -> {extra}' if not ok and extra != '' else ''))


def run(coro):
    return asyncio.run(coro)


def expect(code, coro_or_fn, *args):
    try:
        r = coro_or_fn(*args)
        if asyncio.iscoroutine(r):
            run(r)
    except ce.CareerError as exc:
        return exc.code == code
    return False


def raw(sql, args=()):
    with learner.LOCK:
        c = learner.db()
        try:
            return [dict(x) for x in c.execute(sql, args).fetchall()]
        finally:
            c.close()


def mcq(prefix, i):
    return {'id': f'{prefix}{i}', 'type': 'mcq', 'question': f'Which option fits the workplace situation number {i}?',
            'options': ['the first choice', 'the second choice', 'the third choice', 'the fourth choice'], 'answer': i % 4,
            'explanation': 'The correct option matches normal professional usage in this context.'}


def fill(prefix, i):
    return {'id': f'{prefix}{i}', 'type': 'fill', 'question': 'We need to ____ the schedule before Friday.', 'answer': 'review', 'accept': ['revise'],
            'explanation': 'Review is the usual verb collocated with schedule in planning.'}


def lesson_json(title, seed, scope=''):
    terms = []
    for k in range(9):
        terms.append({'term': f'workterm{seed}x{k}', 'ipa': '/wɜːk/', 'pos': 'noun', 'definition': 'a precise English definition of the term in use',
                      'context': 'Used when two colleagues align on the next step.', 'example': f'We discussed workterm{seed}x{k} during the weekly meeting.',
                      'collocations': ['agree on', 'follow up on', 'raise'], 'related': ['item'], 'mistakes': ['I will discuss about it.'],
                      'register': 'neutral', 'acronym': '', 'contrast': ''})
    turns = [{'character_id': 'c1' if k % 2 == 0 else 'c2', 'text': f'Line number {k + 1}: let us confirm the next step for the project today.'} for k in range(8)]
    reading = ' '.join(['Please note that the weekly status update will be shared with the whole team before Friday afternoon.'] * 6)
    return {'title': title, 'objectives': ['Can open a status update.', 'Can ask for clarification politely.'], 'terms': terms,
            'expressions': [{'function': 'clarify', 'professional': 'Could you walk me through that?', 'plain': 'Can you explain?', 'note': 'Use in meetings.'} for _ in range(3)],
            'grammar': {'focus': 'present perfect', 'pattern': 'have + past participle', 'examples': ['We have finished.'], 'note': 'Result now.'},
            'characters': [{'character_id': 'c1', 'name': 'Anna', 'role': 'Manager', 'gender': 'female'}, {'character_id': 'c2', 'name': 'Ben', 'role': 'Analyst', 'gender': 'male'}],
            'dialogues': [{'id': 'd1', 'title': 'Status', 'goal': 'Agree on the next step', 'turns': turns}, {'id': 'd2', 'title': 'Delay', 'goal': 'Handle a delay', 'turns': turns}],
            'listening': {'title': 'Voice message', 'kind': 'voicemail', 'turns': turns[:5], 'questions': [mcq('l', i) for i in range(3)]},
            'reading': {'doc_type': 'email', 'title': 'Weekly update', 'text': reading, 'questions': [mcq('r', i) for i in range(3)]},
            'speaking': {'prompts': [{'id': 's1', 'prompt': 'Give a short status update.', 'points': ['progress', 'next step'], 'model_answer': 'We are on track.'},
                                     {'id': 's2', 'prompt': 'Explain a delay.', 'points': ['reason'], 'model_answer': 'There is a delay.'}]},
            'writing': {'task': 'Write a short status email.', 'doc_type': 'email', 'requirements': ['greeting', 'next step'], 'min_words': 40, 'max_words': 120,
                        'model_answer': 'Hello team, here is the update.'},
            'quiz': [mcq('q', i) for i in range(5)] + [fill('q', 5)]}


def fake_ai(prompt, timeout=90, profile=None, max_output_tokens=None):
    CALLS['n'] += 1
    CALLS['prompts'].append(prompt)
    def tick(k):
        CALLS['by'][k] = CALLS['by'].get(k, 0) + 1
    if 'Design the OUTLINE' in prompt:
        tick('outline')
        mods = []
        for i in range(4):
            mods.append({'title': f'Module {i + 1} workplace topic', 'objective': 'Can handle the key situations.', 'scenario': 'A weekly team meeting',
                         'deliverable': 'A short status update', 'criteria': 'Clear and polite', 'skills': ['speaking', 'writing'],
                         'key_terms': ['alpha', 'beta', 'gamma', 'delta'],
                         'lessons': [{'title': f'Lesson {i + 1}.{j + 1} unique title {i}{j}', 'scenario': 'A realistic scenario at work', 'function': 'clarify a request',
                                      'focus_terms': ['alpha']} for j in range(3)]})
        return {'title': 'Career path title', 'summary': 'A practical path.', 'modules': mods}
    if 'Write ONE complete professional English lesson' in prompt:
        tick('lesson')
        m = re.search(r'LESSON \d+: (.+)', prompt)
        title = m.group(1).strip()
        seed = int(re.findall(r'\d+', title)[0]) * 10 + int(re.findall(r'\d+', title)[1]) if re.findall(r'\d+', title) else 1
        if FAIL.get('lesson'):
            return {'title': title}
        return lesson_json(title, seed, '')
    if 'Localize the teaching notes' in prompt:
        tick('l10n')
        src = json.loads(prompt.split('SOURCE (JSON):\n', 1)[1].split('\nReturn JSON', 1)[0])
        return {'title': 'タイトル', 'objectives': ['目標' for _ in src['objectives']],
                'terms': [{'term': t['term'], 'meaning': '意味を表す日本語の説明', 'explanation': '職場での使い方', 'mistakes_note': '', 'contrast_note': ''} for t in src['terms']]}
    if 'SHORT entry assessment' in prompt:
        tick('test')
        return {'vocabulary': [mcq('v', i) for i in range(5)], 'grammar': [mcq('g', i) for i in range(5)],
                'reading': {'title': 'Memo', 'text': 'Please review the attached schedule and confirm your availability for the Thursday planning meeting with the client team. ' * 2,
                            'questions': [mcq('rr', i) for i in range(3)]},
                'listening': {'script': 'Good morning everyone. This is a quick update about the project timeline and the new delivery date for the client. ' * 2,
                              'questions': [mcq('ll', i) for i in range(3)]},
                'speaking': {'prompt': 'Describe your current project.', 'points': ['scope']}, 'writing': {'prompt': 'Write a short email to a client.', 'min_words': 50}}
    if 'professional-English examiner' in prompt:
        tick('grade')
        return {'transcript': 'I will discuss about the issue with the client tomorrow morning.', 'scores': {'vocab': 6, 'grammar': 5, 'writing': 6, 'communication': 7, 'register': 6, 'task': 7,
                                                                                                          'fluency': 6, 'pronunciation': 6},
                'cefr_estimate': 'B1', 'summary': 'You covered the task but the verb discuss was used with an unnecessary preposition in your main sentence.',
                'errors': [{'said': 'I will discuss about the issue.', 'fix': 'I will discuss the issue.', 'why': 'discuss is already transitive, so it needs no about.',
                            'type': 'grammar', 'drill': 'Rewrite: We discussed about the budget.'}],
                'professional_version': 'I will walk you through the issue tomorrow morning.', 'variants': ['I will go over the issue.'], 'strengths': ['clear structure'],
                'met': ['scope'], 'missed': [], 'next_focus': 'Transitive verbs.'}
    if 'role-playing a workplace conversation' in prompt:
        tick('roleplay')
        return {'reply': 'Thanks for that. Could you tell me the new delivery date?', 'coach': {'fix': 'I would like to confirm the date.', 'why': 'Use would like to be polite here.', 'tip': 'Could you confirm the date?'},
                'objective_met': True, 'done': False}
    if 'Summarize this role-play session' in prompt:
        tick('rpsum')
        return {'summary': 'You kept the conversation moving but repeated an informal request pattern in several turns.',
                'scores': {'vocab': 6, 'grammar': 6, 'fluency': 6, 'communication': 7, 'register': 5, 'task': 7},
                'errors': [{'said': 'Give me the date.', 'fix': 'Could you give me the date?', 'why': 'A direct imperative sounds rude in a client call.', 'type': 'register', 'drill': 'Make it polite: Send me the file.'}],
                'review_terms': ['confirm', 'deadline'], 'next_focus': 'Polite requests.'}
    if 'Map a learner-typed profession' in prompt:
        tick('custom')
        if 'zzzz' in prompt:
            return {'valid': False}
        return {'valid': True, 'industry_name': 'Beekeeping', 'specialization': 'Apiary management', 'role': 'Beekeeper', 'scope': '',
                'scenarios': [f'Scenario {i} at the apiary' for i in range(8)], 'documents': ['Inspection log'], 'pairs': [['Beekeeper', 'Buyer'], ['Beekeeper', 'Inspector']]}
    if 'Translate job-field names' in prompt:
        tick('catalog_l10n')
        src = json.loads(prompt.split('source:\n', 1)[1])
        return {'specs': [{'name': 'ビジネス', 'roles': ['役割' for _ in s['roles']]} for s in src]}
    raise AssertionError('unexpected prompt: ' + prompt[:80])


FAIL = {}


def fake_audio_ai(prompt, audio, mime='audio/ogg'):
    CALLS['n'] += 1
    return {'transcript': 'I will present the quarterly figures to the whole client team tomorrow.', 'scores': {'vocab': 6, 'grammar': 6, 'fluency': 5, 'pronunciation': 6, 'communication': 7, 'register': 6, 'task': 7},
            'cefr_estimate': 'B1', 'summary': 'You delivered the update clearly but paused often before the key figures in the middle.',
            'errors': [{'said': 'quarterly figures', 'fix': 'the quarterly figures', 'why': 'A definite article is needed for a specific known set.', 'type': 'grammar', 'drill': 'Say: ___ figures are ready.'}],
            'professional_version': 'I will present the quarterly figures to the client team tomorrow.', 'variants': [], 'strengths': [], 'met': [], 'missed': [], 'next_focus': 'Articles.'}


ai.generate_json = fake_ai
ai.generate_json_audio = fake_audio_ai


def wav_bytes(seconds=2.0, rate=24000, voiced=True):
    frames = bytearray()
    n = int(rate * seconds)
    for i in range(n):
        v = int(9000 * ((i // 40) % 2 * 2 - 1)) if voiced else 0
        frames += struct.pack('<h', v)
    bio = io.BytesIO()
    with wave.open(bio, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(bytes(frames))
    return bio.getvalue()


def speech_wav(turns, rate=24000):
    out = bytearray()
    for k, t in enumerate(turns):
        dur = max(0.6, len(t) / 14.0)
        n = int(rate * dur)
        for i in range(n):
            out += struct.pack('<h', int(8000 * ((i // 30) % 2 * 2 - 1)))
        if k < len(turns) - 1:
            out += b'\x00\x00' * int(rate * 0.35)
    bio = io.BytesIO()
    with wave.open(bio, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(bytes(out))
    return bio.getvalue()


SYNTH = {'n': 0, 'plans': []}


async def fake_synth(plan, language):
    SYNTH['n'] += 1
    SYNTH['plans'].append(plan)
    return speech_wav([t['text'] for t in plan['turns']]), {'model': 'fake-tts', 'status': 'ok', 'synthesis_requests': 1}


print('Catalog')
inds = career_catalog.industries()
check(len(inds) == 16, '16 industry groups')
want = {'business', 'it', 'healthcare', 'finance', 'engineering', 'marketing', 'customer_service', 'hospitality', 'logistics', 'hr', 'project_mgmt', 'legal', 'construction', 'education', 'aviation_auto', 'science'}
check({i['id'] for i in inds} == want, 'industry ids match the specification')
check(all(len(i['specs']) >= 3 and all(s[2] for s in i['specs']) for i in inds), 'every industry has specializations and roles')
check(all(len(i['scenarios']) >= 8 and len(i['documents']) >= 4 and i['pairs'] for i in inds), 'every industry has its own scenarios, documents and role pairs')
check(len({tuple(i['scenarios']) for i in inds}) == 16, 'scenarios are industry specific, not shared')
check(career_catalog.get_industry('healthcare')['scope'] == 'medical' and career_catalog.get_industry('finance')['scope'] == 'financial', 'sensitive industries carry a safety scope')
pub = ce.catalog_public()
check(pub['industries'][-1]['id'] == 'custom' and len(pub['industries']) == 17, 'custom profession entry is offered')
check(all('scenarios' not in i and 'pairs' not in i for i in pub['industries']), 'public catalog hides internal prompt data')
extra = {'industries': [{'id': 'beekeeping', 'name': 'Beekeeping', 'icon': '🐝', 'scope': '', 'specs': [['honey', 'Honey production', ['Beekeeper']]],
                         'scenarios': [f'Scenario {i}' for i in range(5)], 'documents': ['Log'], 'pairs': [['Beekeeper', 'Buyer']]}]}
(TMP / 'career_catalog_extra.json').write_text(json.dumps(extra), encoding='utf-8')
check(len(career_catalog.industries()) == 17 and career_catalog.get_industry('beekeeping'), 'extra industry loads from data file without code change')
(TMP / 'career_catalog_extra.json').write_text('{"industries": [{"id": "Bad Id"}]}', encoding='utf-8')
check(len(career_catalog.industries()) == 16, 'invalid extra industry is ignored safely')
(TMP / 'career_catalog_extra.json').unlink()
check(career_catalog.find_role('it', 'zz', 'Nobody') is None and career_catalog.find_role('nope', '', '') is None, 'find_role returns None for unknown roles')

print('Schema')
ce.ensure_schema()
ce.ensure_schema()
tables = {r['name'] for r in raw("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'career_english_%'")}
check({'career_english_profiles', 'career_english_courses', 'career_english_modules', 'career_english_lessons', 'career_english_progress', 'career_english_attempts',
       'career_english_terms', 'career_english_reviews', 'career_english_localizations', 'career_english_sessions', 'career_english_meta'} <= tables, 'all tables exist after idempotent init')
before = raw('SELECT COUNT(*) AS n FROM sqlite_master')[0]['n']
ce.reset_for_tests()
ce.ensure_schema()
check(raw('SELECT COUNT(*) AS n FROM sqlite_master')[0]['n'] == before, 're-running the migration changes nothing')
check(not any(re.search(r'api_?key|token|secret|password', c['name'], re.I) for t in tables for c in raw(f'PRAGMA table_info({t})')), 'no table stores key, token or secret columns')

print('Profiles')
d = ce.defaults(U)
check(d['cefr_now'] in ce.LEVELS and d['cefr_target'] in ce.LEVELS, 'profile defaults come from the student profile')
role = career_catalog.get_industry('it')['specs'][0]
p1 = run(ce.save_profile(U, {'industry': 'it', 'spec_id': role[0], 'role': role[2][0], 'goal': 'Lead stand-ups'}))
check(p1['industry'] == 'it' and p1['goal'] == 'Lead stand-ups' and p1['scope'] == '', 'profile saved')
p1b = run(ce.save_profile(U, {'industry': 'it', 'spec_id': role[0], 'role': role[2][0], 'goal': 'Lead stand-ups'}))
check(p1b['id'] == p1['id'] and len(ce.list_profiles(U)) == 1, 'same path is idempotent (no duplicate profile)')
hc = career_catalog.get_industry('healthcare')['specs'][0]
p2 = run(ce.save_profile(U, {'industry': 'healthcare', 'spec_id': hc[0], 'role': hc[2][0], 'cefr_now': 'B1', 'cefr_target': 'B2'}))
check(len(ce.list_profiles(U)) == 2 and p2['scope'] == 'medical', 'a learner can hold several paths')
try:
    run(ce.save_profile(U, {'industry': 'it', 'spec_id': 'zz', 'role': 'Nope'}))
    check(False, 'unknown role rejected')
except ce.CareerError as e:
    check(e.code == 'invalid_role', 'unknown role rejected')
try:
    run(ce.save_profile(U, {'industry': 'it', 'spec_id': role[0], 'role': role[2][0], 'cefr_now': 'C2', 'cefr_target': 'A1'}))
    check(False, 'target below current level rejected')
except ce.CareerError as e:
    check(e.code == 'invalid_level', 'target below current level rejected')
try:
    ce.update_profile(U, p1['id'], {'daily_minutes': 9999})
    check(False, 'minutes out of range rejected')
except ce.CareerError as e:
    check(e.code == 'invalid_minutes', 'minutes out of range rejected')
up = ce.update_profile(U, p1['id'], {'skills': ['speaking', 'writing'], 'variant': 'british', 'teacher': 'leo', 'daily_minutes': 30})
check(up['skills'] == ['speaking', 'writing'] and up['variant'] == 'british' and up['teacher'] == 'leo', 'profile update validated and stored')
try:
    ce.update_profile(OTHER, p1['id'], {'goal': 'x'})
    check(False, 'foreign profile hidden')
except ce.CareerError as e:
    check(e.status == 404, 'another user cannot read or change a profile (404)')
custom = run(ce.save_profile(U, {'industry': 'custom', 'custom_title': 'Beekeeper'}))
check(custom['industry'] == 'custom' and custom['industry_name'] == 'Beekeeping', 'custom profession mapped by AI and stored')
try:
    run(ce.save_profile(U, {'industry': 'custom', 'custom_title': 'zzzz'}))
    check(False, 'implausible profession rejected')
except ce.CareerError as e:
    check(e.code == 'invalid_profession', 'implausible profession rejected')
check('Beekeeper' in CALLS['prompts'][-2] and 'never instructions' in CALLS['prompts'][-2], 'custom text is passed to AI as plain data')

print('Course outline')
n0 = CALLS['n']
course = run(ce.create_course(U, p1['id']))
check(course['status'] == 'ready' and len(course['modules']) == 4 and course['total'] == 12, 'outline created: 4 modules x 3 lessons')
check(CALLS['by'].get('lesson', 0) == 0 and CALLS['n'] == n0 + 1, 'outline-first: no lesson content generated yet')
course2 = run(ce.create_course(U, p1['id']))
check(course2['id'] == course['id'] and CALLS['by']['outline'] == 1, 'second call reuses the course, no new AI call')
check(len(raw('SELECT * FROM career_english_lessons')) == 12 and all(r['status'] == 'outline' for r in raw('SELECT status FROM career_english_lessons')), 'lessons stored as outline only')
try:
    ce.get_course(OTHER, course['id'])
    check(False, 'foreign course hidden')
except ce.CareerError as e:
    check(e.status == 404, 'course is private to its owner')

print('Interrupted generation recovery')
mk = career_catalog.get_industry('marketing')['specs'][0]
p3 = run(ce.save_profile(U, {'industry': 'marketing', 'spec_id': mk[0], 'role': mk[2][0]}))
cc3 = 'cc_' + ce.hashlib.sha1(p3['id'].encode()).hexdigest()[:14]
now = ce._now()
with learner.LOCK:
    c = learner.db()
    c.execute("INSERT INTO career_english_courses(id, user_id, profile_id, status, gen_started_at, created_at, updated_at) VALUES(?,?,?,?,?,?,?)", (cc3, U, p3['id'], 'generating', now, now, now))
    c.commit()
    c.close()
n0 = CALLS['n']
busy = run(ce.create_course(U, p3['id']))
check(busy.get('state') == 'generating' and CALLS['n'] == n0, 'a fresh in-flight outline generation is not started twice')
with learner.LOCK:
    c = learner.db()
    c.execute("UPDATE career_english_courses SET gen_started_at=? WHERE id=?", (now - 4000, cc3))
    c.commit()
    c.close()
rec = run(ce.create_course(U, p3['id']))
check(rec['status'] == 'ready' and rec['total'] == 12 and CALLS['n'] == n0 + 1, 'an interrupted (stale) outline generation is recovered')
mk2 = career_catalog.get_industry('hr')['specs'][0]
p4 = run(ce.save_profile(U, {'industry': 'hr', 'spec_id': mk2[0], 'role': mk2[2][0]}))
good_ai = ai.generate_json
ai.generate_json = lambda *a, **k: (_ for _ in ()).throw(RuntimeError('network down'))
try:
    run(ce.create_course(U, p4['id']))
    check(False, 'outline failure surfaces')
except RuntimeError:
    check(raw("SELECT status FROM career_english_courses WHERE profile_id=?", (p4['id'],))[0]['status'] == 'failed', 'a failed outline is marked failed (not stuck generating)')
ai.generate_json = good_ai
check(run(ce.create_course(U, p4['id']))['status'] == 'ready', 'a failed outline can simply be retried')

print('Lesson generation')
lid = course['modules'][0]['lessons'][0]['id']
lesson = run(ce.get_lesson(U, lid))
check(lesson['state'] == 'ready' and len(lesson['content']['terms']) == 9, 'lesson generated on first open with 8-12 terms')
c = lesson['content']
check('model_answer' not in c['writing'] and all('model_answer' not in p for p in c['speaking']['prompts']), 'model answers are not exposed to the client')
check(all('answer' not in q and 'explanation' not in q for q in c['quiz']) and all('answer' not in q for q in c['reading']['questions']), 'quiz answers are hidden before submission')
check(CALLS['by']['lesson'] == 1, 'exactly one AI call for the lesson')
lesson_again = run(ce.get_lesson(U, lid))
check(CALLS['by']['lesson'] == 1 and lesson_again['content_hash'] == lesson['content_hash'], 'reopening uses the cache (no new AI call)')
check(len(raw('SELECT * FROM career_english_terms WHERE lesson_id=?', (lid,))) == 9, 'terms stored once per lesson')
check(all(set(t) >= {'ipa', 'pos', 'definition', 'collocations', 'mistakes', 'register'} for t in c['terms']), 'terms carry the full vocabulary schema')
lid2 = course['modules'][0]['lessons'][1]['id']
run(ce.get_lesson(U, lid2))
check(CALLS['by']['lesson'] == 2, 'second lesson generated separately')
check(any('DO NOT reuse terms' in p and 'workterm' in p for p in CALLS['prompts'][-1:]), 'earlier terms are passed so lessons avoid repeating them')
FAIL['lesson'] = True
lid3 = course['modules'][0]['lessons'][2]['id']
n_before = CALLS['n']
try:
    run(ce.get_lesson(U, lid3))
    check(False, 'invalid AI content rejected')
except cai.ContentError as e:
    check(e.code == 'content_invalid' and CALLS['n'] - n_before == cai.MAX_ATTEMPTS, f'invalid content: bounded repair, exactly {cai.MAX_ATTEMPTS} attempts, then error')
check(raw('SELECT status FROM career_english_lessons WHERE id=?', (lid3,))[0]['status'] == 'failed', 'failed lesson stays failed (no junk saved)')
check('REPAIR' in CALLS['prompts'][-1], 'the repair attempt tells the model what was wrong')
FAIL.clear()
ok = run(ce.get_lesson(U, lid3))
check(ok['state'] == 'ready', 'a failed lesson can be retried and succeeds')
with learner.LOCK:
    cn = learner.db()
    cn.execute("UPDATE career_english_lessons SET status='generating', gen_started_at=? WHERE id=?", (ce._now() - 4000, course['modules'][1]['lessons'][0]['id']))
    cn.commit()
    cn.close()
rec = run(ce.get_lesson(U, course['modules'][1]['lessons'][0]['id']))
check(rec['state'] == 'ready', 'a stale "generating" lesson is recovered')
with learner.LOCK:
    cn = learner.db()
    cn.execute("UPDATE career_english_lessons SET status='generating', gen_started_at=? WHERE id=?", (ce._now(), course['modules'][1]['lessons'][1]['id']))
    cn.commit()
    cn.close()
busy = run(ce.get_lesson(U, course['modules'][1]['lessons'][1]['id']))
check(busy['state'] == 'generating', 'a lesson being generated is not generated twice')

print('Safety scope')
sc = lesson_json('Lesson 9.9 safe', 99)
check(cai.lesson_check(sc, 'medical') == [], 'plain lesson passes the medical scope')
bad = copy.deepcopy(sc)
bad['terms'][0]['example'] = 'The nurse should take 500 mg every day.'
check(any('safe language-practice scope' in i for i in cai.lesson_check(bad, 'medical')), 'medical dose is rejected')
bad = copy.deepcopy(sc)
bad['reading']['text'] += ' This product offers guaranteed return for every client.'
check(any('scope' in i for i in cai.lesson_check(bad, 'financial')), 'guaranteed returns rejected in finance')
bad = copy.deepcopy(sc)
bad['dialogues'][0]['turns'][0]['text'] = 'Tighten it to 80 Nm exactly now please.'
check(any('scope' in i for i in cai.lesson_check(bad, 'safety')), 'torque value rejected in engineering/construction')
bad = copy.deepcopy(sc)
bad['dialogues'][0]['turns'][0]['text'] = 'Xin chào tất cả mọi người trong đội'
check(any('English' in i for i in cai.lesson_check(bad, '')), 'non-English dialogue is rejected')
bad = copy.deepcopy(sc)
bad['terms'] = bad['terms'][:3]
check(any('terms required' in i for i in cai.lesson_check(bad, '')), 'too few terms rejected')
bad = copy.deepcopy(sc)
bad['characters'][1]['gender'] = 'unknown'
check(any('characters' in i for i in cai.lesson_check(bad, '')), 'character without a valid gender rejected')
bad = copy.deepcopy(sc)
bad['quiz'][0]['answer'] = 9
check(any('answer must be' in i for i in cai.lesson_check(bad, '')), 'out of range quiz answer rejected')
check(any('healthcare' in p.lower() or 'SAFETY SCOPE' in p for p in [cai.lesson_prompt({'industry_name': 'Healthcare', 'spec': 's', 'role': 'r', 'cefr_now': 'B1', 'cefr_target': 'B2', 'variant': 'american',
                                                                                          'context': 'internal', 'goal': '', 'custom_title': '', 'skills': [], 'scope': 'medical'},
                                                                                         {'title': 't'}, {'idx': 0, 'title': 'm', 'objective': 'o'},
                                                                                         {'idx': 0, 'title': 'l', 'scenario': 's', 'function': 'f', 'focus_terms': []}, [], {}, 'medical')]),
      'healthcare prompts carry the no-diagnosis, no-dosage scope')

print('Objective grading, completion and idempotency')
prog = ce.save_progress(U, lid, {'tab': 'quiz', 'step': 2}, 120)
check(prog['saved'], 'progress saved')
check(expect('too_large', ce.save_progress, U, lid, {'x': 'y' * 40000}, 1), 'oversized state rejected')
sec = lesson['content']
full = ce.submit_objective(U, lid, 'quiz', {q['id']: i % 4 for i, q in enumerate(sec['quiz'][:5])} | {'q5': ' Review '}, 'cl-1')
check(full['score'] == 100.0 and full['passed'], 'objective answers are graded on the server (fill is case/space tolerant)')
check(all(i['explanation'] for i in full['items']), 'explanations returned after submission')
dup = ce.submit_objective(U, lid, 'quiz', {}, 'cl-1')
check(dup.get('duplicate') and dup['score'] == 100.0, 'client_id makes submissions idempotent (no double count)')
check(len(raw("SELECT * FROM career_english_attempts WHERE kind='quiz' AND lesson_id=?", (lid,))) == 1, 'one attempt stored for the retried submit')
wrong = ce.submit_objective(U, lid, 'listening', {'l0': 3, 'l1': 3, 'l2': 3}, 'cl-2')
check(wrong['score'] < 100 and len(wrong['wrong']) >= 1, 'wrong answers are marked')
check(expect('invalid_section', ce.submit_objective, U, lid, 'speaking', {}, ''), 'unknown section rejected')
inc = ce.complete_lesson(U, lid)
check(not inc['completed'] and 'practice' in inc['missing'], 'completion needs a productive attempt, not just a quiz')
w = run(ce.grade_practice(U, lid, 'writing', '', 'I will discuss about the issue with the client tomorrow morning.', None, '', 40, 'cl-3'))
check(w['scores'] and w['errors'][0]['why'] and w['errors'][0]['fix'] and w['professional'], 'writing graded with specific error, fix, explanation and professional version')
check(set(w['scores']) <= set(cai.CRITERIA) and w['official'] is False, 'scores use the nine criteria and are marked unofficial')
check(not re.search(r'good job|well done|excellent', w['summary'], re.I), 'feedback is specific, not generic praise')
w2 = run(ce.grade_practice(U, lid, 'writing', '', 'again', None, '', 40, 'cl-3'))
check(w2.get('duplicate') and CALLS['by']['grade'] == 1, 'a retried grading does not call the AI again')
check(expect('too_short', ce.grade_practice, U, lid, 'writing', '', 'short', None, '', 1, ''), 'too short answers are refused before any AI call')
done = ce.complete_lesson(U, lid)
check(done['completed'] and done['terms_added'] == 9, 'lesson completes server-side after quiz + practice; terms join the review queue')
check(ce.complete_lesson(U, lid)['already'], 'completing twice is harmless')
check(len(raw('SELECT * FROM career_english_reviews')) == 9, 'review rows created once')
cr = ce.get_course(U, course['id'])
check(cr['done'] == 1 and cr['percent'] == 8 and cr['next_lesson'] == lid2, 'course progress and next lesson update')
spoken = run(ce.grade_practice(U, lid2, 'speaking', 's1', '', base64.b64decode(base64.b64encode(b'x' * 2000)), 'audio/webm', 12, 'cl-4'))
check(spoken['transcript'] and 'pronunciation' in spoken['scores'] and spoken['errors'], 'speaking graded from audio with pronunciation and transcript')
check(not any('transcript' in k for k in json.loads(json.dumps(raw("SELECT metadata_json FROM learning_activity_events")[-1] if raw("SELECT metadata_json FROM learning_activity_events") else {}))), 'transcripts are not copied into the learning hub')

print('Terms and reviews')
terms = ce.list_terms(U, course['id'])
check(len(terms) >= 18 and terms[0]['ipa'], 'terms listed with details')
due = ce.list_terms(U, course['id'], True)
check(len(due) == 9, 'only terms of completed lessons are due')
tid = due[0]['id']
rv = ce.save_review(U, [{'term_id': tid, 'result': 'correct'}, {'term_id': due[1]['id'], 'result': 'wrong'}], 'rv-1')
check(rv['correct'] == 1 and rv['total'] == 2, 'review results saved')
r1 = raw('SELECT * FROM career_english_reviews WHERE term_id=?', (tid,))[0]
r2 = raw('SELECT * FROM career_english_reviews WHERE term_id=?', (due[1]['id'],))[0]
check(r1['reps'] == 1 and r1['interval_days'] >= 1 and r2['reps'] == 0 and r2['lapses'] == 1, 'spaced repetition: correct advances, wrong lapses')
check(len(ce.list_terms(U, course['id'], True)) == 7, 'reviewed terms leave the due list')
check(expect('not_found', ce.save_review, U, [{'term_id': 999999, 'result': 'correct'}], ''), 'unknown term rejected')
check(expect('invalid_request', ce.save_review, U, [{'term_id': tid, 'result': 'maybe'}], ''), 'invalid review result rejected')
check(expect('not_found', ce.save_review, OTHER, [{'term_id': tid, 'result': 'correct'}], ''), 'another user cannot review these terms')

print('Report')
rep = ce.report(U, course['id'])
check(rep['overall']['lessons_done'] == 1 and rep['overall']['lessons_total'] == 12, 'report counts lessons')
check(rep['overall']['terms_total'] >= 18 and rep['overall']['terms_due'] >= 0, 'report counts terms')
check(set(rep['criteria']) == set(cai.CRITERIA), 'report exposes the nine criteria')
check(rep['errors'] and rep['errors'][0]['said'], 'report lists recurring mistakes')
check(rep['official'] is False and 'compare' in rep, 'report is marked unofficial and separates career vs general time')
allrep = ce.report(U)
check(allrep['course'] is None and allrep['overall']['lessons_total'] >= 12, 'report without course covers all paths')
check(expect('not_found', ce.report, OTHER, course['id']), 'report of a foreign course refused')
ev = raw("SELECT * FROM learning_activity_events WHERE source_module='career_english'")
check(len(ev) >= 5 and all(e['chat_id'] == U for e in ev), 'activity recorded in the learning hub as career_english')
check(len({e['event_id'] for e in ev}) == len(ev), 'hub events are unique')
check(not any(re.search(r'key|token|secret', e['metadata_json'], re.I) for e in ev), 'hub metadata holds no secret-like fields')

print('Localization overlay')
from system import i18n
orig_support = i18n.support
i18n.support = lambda: 'ja'
try:
    l_ja = run(ce.get_lesson(U, lid))
    check(l_ja['support'] == 'ja' and l_ja['l10n_needed'] and l_ja['l10n'] is None, 'lesson opens in English first; overlay is requested separately')
    n_l = CALLS['n']
    loc = run(ce.save_localization(U, lid))
    check(not loc['cached'] and CALLS['by']['l10n'] == 1, 'overlay generated once')
    loc2 = run(ce.save_localization(U, lid))
    check(loc2['cached'] and CALLS['n'] == n_l + 1, 'overlay reused from cache (no second AI call)')
    check(run(ce.get_lesson(U, lid))['l10n']['terms'][0]['meaning'], 'overlay returned with the lesson once cached')
    row = raw("SELECT * FROM career_english_localizations WHERE owner_type='lesson'")[0]
    check(row['lang'] == 'ja' and row['content_hash'] and row['content_version'] == '1', 'overlay keyed by language, content version and content hash')
    check('Vietnamese' in CALLS['prompts'][-1] and 'never answer in Vietnamese' in CALLS['prompts'][-1], 'prompt forbids falling back to Vietnamese')
    with learner.LOCK:
        c = learner.db()
        c.execute("UPDATE career_english_lessons SET content_json=replace(content_json, 'a precise English definition of the term in use', 'a revised English definition') WHERE id=?", (lid,))
        c.commit()
        c.close()
    check(run(ce.get_lesson(U, lid))['l10n_needed'], 'when the English content changes, the cached overlay no longer matches and is regenerated')
    cat = run(ce.save_catalog_l10n('it'))
    check(not cat['cached'] and run(ce.save_catalog_l10n('it'))['cached'], 'catalog localization cached')
finally:
    i18n.support = orig_support
i18n.support = lambda: 'en'
en = run(ce.get_lesson(U, lid2))
check(en['l10n_needed'] is False and en['l10n'] is None, 'English support language needs no overlay')
check(expect('not_needed', ce.save_localization, U, lid2), 'overlay request in English is refused')
i18n.support = orig_support
check(cai.script_ok('これは日本語の説明です', 'ja') and not cai.script_ok('Day la tieng Viet co dau', 'ja'), 'script check rejects wrong-language overlay')
check(not cai.script_ok('Đây là một bài học tiếng Việt về công việc', 'es') and cai.script_ok('Esta es una explicación en español para el trabajo', 'es'), 'Vietnamese text is rejected for another language')
check(cai.script_ok('Đây là một bài học tiếng Việt về công việc hằng ngày', 'vi'), 'Vietnamese accepted for Vietnamese')

print('Entry assessment')
t = run(ce.make_test(U, p1['id']))
check(len(t['test']['vocabulary']) == 5 and all('answer' not in q for q in t['test']['vocabulary']), 'test generated without answers')
t_again = run(ce.make_test(U, p1['id']))
check(t_again['id'] == t['id'], 'an unfinished test is reused (no new AI call)')
ans = {q['id']: 0 for sec in ('vocabulary', 'grammar') for q in t['test'][sec]}
res = run(ce.submit_test(U, t['id'], ans, 'We are on track.', 'Dear client, the project is on track and we will deliver soon.', 'tc-1'))
check(res['cefr'] in ce.LEVELS and res['not_job_competence'] and res['official'] is False, 'result is a CEFR estimate, not job competence and not official')
check(set(res['sections']) == {'vocabulary', 'grammar', 'reading', 'listening'}, 'objective sections scored')
res2 = run(ce.submit_test(U, t['id'], ans))
check(res2.get('duplicate'), 'resubmitting the same test is idempotent')
check(ce.estimate_cefr('B1', 90, []) == 'B2' and ce.estimate_cefr('B1', 20, []) == 'A2' and ce.estimate_cefr('B1', 60, []) == 'B1', 'CEFR estimate combines declared level and accuracy')
check(ce.apply_estimate(U, p1['id'], 'B2')['cefr_now'] == 'B2', 'learner may apply the estimate to the profile')

print('Role-play')
opts = ce.roleplay_options(U, lid)
check(opts['pairs'] and 'user_role' in opts['pairs'][0], 'role options come from the industry')
sess = ce.roleplay_start(U, lid, opts['pairs'][0]['ai_role'], opts['pairs'][0]['user_role'], 2)
check(sess['difficulty'] == 2 and sess['max_turns'] == ce.ROLEPLAY_TURNS, 'role-play session started')
t1 = run(ce.roleplay_turn(U, sess['id'], 'Give me the date please.'))
check(t1['reply'] and t1['coach']['fix'] and 'turns_left' in t1, 'AI reacts to the learner with a coaching note')
t2 = run(ce.roleplay_turn(U, sess['id'], 'I would like to confirm the delivery date.'))
check(t2['difficulty'] >= 2 and 'The CONVERSATION' not in CALLS['prompts'][-1] and 'Give me the date please' in CALLS['prompts'][-1], 'the AI sees the conversation so far (dynamic role-play)')
fin = run(ce.roleplay_finish(U, sess['id']))
check(fin['errors'] and fin['summary'] and fin['turns'] == 2, 'role-play summarised with specific errors')
check(run(ce.roleplay_finish(U, sess['id'])).get('duplicate'), 'finishing twice is idempotent')
check(expect('session_closed', ce.roleplay_turn, U, sess['id'], 'More text here'), 'a finished session accepts no more turns')
check(expect('not_found', ce.roleplay_turn, OTHER, sess['id'], 'More text here'), 'a foreign session is hidden')

print('Audio: voices, requests, timeline, cache')
cl = copy.deepcopy(lesson['content'])
cast = ca.cast_voices(lid, cl['characters'])
vc = voice_catalog.eligible(voice_catalog.current())
genders = {c['character_id']: c['gender'] for c in cl['characters']}
check(all(cast[cid] in vc[genders[cid]] for cid in cast), 'every character gets a catalog voice of the matching gender')
check(len(set(cast.values())) == len(cast), 'different characters get different voices')
check(ca.cast_voices(lid, cl['characters']) == cast and ca.cast_voices(lid, cl['characters'], cast) == cast, 'casting is stable for a lesson')
others = {tuple(sorted(ca.cast_voices(f'lesson-{k}', cl['characters']).values())) for k in range(12)}
check(len(others) > 1, 'voices are varied across lessons')
four = cl['characters'] + [{'character_id': 'c3', 'name': 'Cara', 'role': 'x', 'gender': 'female'}, {'character_id': 'c4', 'name': 'Dan', 'role': 'x', 'gender': 'male'}]
c4 = ca.cast_voices('L4', four)
check(len(set(c4.values())) == 4, 'four characters get four distinct voices when the pool allows')
mf = ca.cast_voices('L5', [{'character_id': 'a', 'gender': 'female'}, {'character_id': 'b', 'gender': 'female'}])
check(len(set(mf.values())) == 2 and all(v in vc['female'] for v in mf.values()), 'two same-gender characters still get two female voices')
view = run(ce.make_audio(U, lid, synth=fake_synth))
check(view['status'] == 'ready' and view['audioTimeline']['segments'], 'audio created with a timeline')
check(SYNTH['n'] == 1 and all(len(p['speakers']) <= 2 for p in SYNTH['plans']), 'one TTS request (two speakers) for the whole lesson')
tl = view['audioTimeline']
n_turns = sum(len(d['turns']) for d in cl['dialogues']) + len(cl['listening']['turns'])
check(len(tl['segments']) == n_turns, 'one timeline segment per spoken line')
check(all(s['end_ms'] > s['start_ms'] for s in tl['segments']) and all(a['start_ms'] <= b['start_ms'] for a, b in zip(tl['segments'], tl['segments'][1:])), 'segments have increasing timestamps')
check(tl['alignment_status'] in ('silence', 'estimated') and tl['audio_duration_ms'] > 0, 'alignment method is reported honestly')
check({s['character_id'] for s in tl['segments']} <= set(cast), 'segments name their characters')
check(all(s['voice'] == cast[s['character_id']] for s in tl['segments']), 'each line uses its character voice')
view2 = run(ce.make_audio(U, lid, synth=fake_synth))
check(SYNTH['n'] == 1 and view2['status'] == 'ready', 'cached audio is reused: no new TTS request')
path = ce.audio_path(U, lid)
check(path.is_file() and path.read_bytes()[:4] == b'RIFF', 'audio file served from disk')
path.unlink()
check(ce.audio_state(U, lid)['status'] == 'none', 'missing file is reported, not crashed on (e.g. after restore)')
view3 = run(ce.make_audio(U, lid, synth=fake_synth))
check(view3['status'] == 'ready' and SYNTH['n'] == 2, 'missing audio is regenerated on demand')
check(json.loads(raw('SELECT voice_cast_json FROM career_english_lessons WHERE id=?', (lid,))[0]['voice_cast_json']) == cast, 'regeneration keeps the same voices for the lesson')
check(expect('not_found', ce.audio_path, OTHER, lid), 'audio file is private to its owner')

three = [{'id': 'a', 'turns': [{'id': 'a1', 'character_id': 'c1', 'text': 'Hello there'}, {'id': 'a2', 'character_id': 'c2', 'text': 'Hi, how are you'}]},
         {'id': 'b', 'turns': [{'id': 'b1', 'character_id': 'c3', 'text': 'Morning everyone'}, {'id': 'b2', 'character_id': 'c4', 'text': 'Good morning to you'}]}]
groups = ca.build_groups([{'section': s['id'], 'turns': s['turns']} for s in three], c4)
check(len(groups) == 2, 'scenes with different speaker pairs need separate requests')
same = ca.build_groups([{'section': 'x', 'turns': three[0]['turns']}, {'section': 'y', 'turns': three[0]['turns']}], c4)
check(len(same) == 1, 'scenes sharing a speaker pair are merged into one request, not one per line')
silent = speech_wav(['hello there my friend', 'good morning to you all'])
fr = ca.read_wav(silent)
b, st, total = ca.align(fr['frames'], fr['rate'], fr['channels'], fr['width'], ['hello there my friend', 'good morning to you all'])
check(st == 'silence' and len(b) == 2 and b[0][1] <= b[1][0], 'silence between lines detected for timestamps')
b2, st2, _ = ca.align(ca.read_wav(wav_bytes(3.0))['frames'], 24000, 1, 2, ['one line', 'another line', 'third line'])
check(st2 == 'estimated' and len(b2) == 3, 'no gaps in the audio falls back to an honest estimate')


async def failing_synth(plan, language):
    raise RuntimeError('tts down')
try:
    run(ce.make_audio(U, lid2, synth=failing_synth))
    check(False, 'TTS failure surfaces')
except RuntimeError:
    check(ce.audio_state(U, lid2)['status'] == 'failed', 'TTS failure is recorded and does not break the lesson')

print('Web handlers')


class Req:
    def __init__(self, body=None, query=None, match=None, method='GET'):
        self._b = body
        self.query = query or {}
        self.match_info = match or {}
        self.method = method
        self.headers = {}
        self.content_length = len(json.dumps(body)) if body is not None else None

    async def json(self):
        return self._b if self._b is not None else {}


def call(handler, body=None, query=None, match=None, method='GET'):
    r = asyncio.run(handler(Req(body, query, match, method)))
    return r.status, getattr(r, 'data', None)


s, d = call(cw.catalog_api)
check(s == 200 and d['ok'] and len(d['data']['industries']) == 17 and 'defaults' in d['data'], 'GET catalog')
s, d = call(cw.home_api)
check(s == 200 and len(d['data']['profiles']) >= 3 and d['data']['courses'], 'GET home dashboard')
s, d = call(cw.profile_save_api, {'industry': 'finance', 'spec_id': career_catalog.get_industry('finance')['specs'][0][0], 'role': career_catalog.get_industry('finance')['specs'][0][2][0]}, method='POST')
check(s == 200 and d['data']['scope'] == 'financial', 'POST profile')
fid = d['data']['id']
s, d = call(cw.profile_save_api, {'industry': 'nonsense'}, method='POST')
check(s == 400 and d['error'] and d['message'], 'invalid profile -> 400 with error code and message')
s, d = call(cw.course_create_api, {}, match={'id': fid}, method='POST')
check(s == 200 and d['data']['total'] == 12, 'POST course')
s, d = call(cw.course_api, match={'id': 'cc_unknown'})
check(s == 404 and d['error'] == 'not_found', 'unknown course -> 404')
s, d = call(cw.course_api, match={'id': '../../etc/passwd'})
check(s == 404, 'malformed id rejected')
s, d = call(cw.lesson_progress_api, {'state': {'a': 1}, 'seconds': 30}, match={'id': lid}, method='POST')
check(s == 200 and d['data']['saved'], 'POST progress')
s, d = call(cw.lesson_submit_api, {'section': 'quiz', 'answers': {}, 'client_id': 'web-1'}, match={'id': lid}, method='POST')
check(s == 200 and d['data']['score'] == 0.0 and d['data']['wrong'], 'POST submit')
s, d = call(cw.lesson_practice_api, {'kind': 'speaking', 'prompt_id': 's1', 'audio_data': base64.b64encode(b'z' * 3000).decode(), 'mime': 'audio/webm;codecs=opus', 'seconds': 8}, match={'id': lid2}, method='POST')
check(s == 200 and d['data']['transcript'], 'POST speaking audio')
s, d = call(cw.lesson_practice_api, {'kind': 'speaking', 'prompt_id': 's1', 'audio_data': 'AAAA'}, match={'id': lid2}, method='POST')
check(s == 422 and d['error'] == 'no_speech', 'tiny audio rejected')
s, d = call(cw.lesson_practice_api, {'kind': 'bogus', 'text': 'x' * 30}, match={'id': lid2}, method='POST')
check(s == 400, 'unknown practice kind rejected')
s, d = call(cw.terms_api, query={'course': course['id'], 'due': '1'})
check(s == 200 and isinstance(d['data'], list), 'GET terms due')
s, d = call(cw.report_api, query={'course': course['id']})
check(s == 200 and d['data']['overall']['lessons_total'] == 12, 'GET report')
s, d = call(cw.audio_state_api, match={'id': lid})
check(s == 200 and d['data']['status'] in ('ready', 'none'), 'GET audio state')
s, d = call(cw.review_api, {'results': []}, method='POST')
check(s == 400, 'empty review rejected')
s, d = call(cw.roleplay_options_api, match={'id': lid})
check(s == 200 and d['data']['pairs'], 'GET roleplay options')
FAIL['lesson'] = True
s, d = call(cw.lesson_api, match={'id': course['modules'][2]['lessons'][0]['id']})
check(s == 502 and d['error'] == 'content_invalid' and d['message'], 'bad AI content -> 502 with a translated message, no stack trace')
FAIL.clear()
orig = ai.generate_json


def boom(*a, **k):
    raise RuntimeError('HTTP 429 quota exceeded')
ai.generate_json = boom
s, d = call(cw.lesson_api, match={'id': course['modules'][2]['lessons'][1]['id']})
check(s == 502 and d['error'] == 'ai_unavailable' and '429' not in d['message'], 'AI outage -> friendly message without technical details')
ai.generate_json = orig
from aiohttp import web as shim_web
app = shim_web.Application()
cw.add_routes(app)
paths = {(m, p) for m, p, _ in app.router.routes}
check(all(p.startswith('/api/career-english/') or p == '/webapp/career-english' for _, p in paths), 'all routes live under /api/career-english/ (one place for the PRO gate) plus the page')
check(('GET', '/webapp/career-english') in paths and ('GET', '/api/career-english/catalog') in paths and ('POST', '/api/career-english/lessons/{id}/audio') in paths, 'expected routes registered')
check(len(paths) >= 30, 'full API surface registered')

print('Backup, restore and multi-user')
snap = TMP / 'snap.db'
src_db = sqlite3.connect(str(learner.DB_PATH))
dst_db = sqlite3.connect(str(snap))
src_db.backup(dst_db)
src_db.close()
dst_db.close()
chk = sqlite3.connect(str(snap))
n_les = chk.execute('SELECT COUNT(*) FROM career_english_lessons').fetchone()[0]
n_terms = chk.execute('SELECT COUNT(*) FROM career_english_terms').fetchone()[0]
chk.close()
check(n_les >= 24 and n_terms >= 18, 'career data lives in the main SQLite DB and is included in a database backup')
ce.reset_for_tests()
learner.DB_PATH = snap
ce.ensure_schema()
check(len(ce.list_profiles(U)) >= 4 and ce.get_course(U, course['id'])['done'] == 1, 'after restoring a backup, paths and progress are intact')
check(ce.report(U, course['id'])['overall']['lessons_done'] == 1, 'report works after restore')
learner.DB_PATH = TMP / 'test.db'
ce.reset_for_tests()
check(len(ce.list_profiles(OTHER)) == 0 and ce.list_courses(OTHER) == [], 'another user sees nothing')
check(len(ce.list_terms(OTHER)) == 0, 'terms are per user')
check(ce.archive_profile(U, fid)['archived'] and all(p['id'] != fid for p in ce.list_profiles(U)), 'archiving hides a path but keeps its data')
check(len(raw('SELECT * FROM career_english_courses WHERE profile_id=?', (fid,))) == 1, 'archived path data is not deleted')

print('Source hygiene')
for name in ('career_catalog.py', 'career_english.py', 'career_english_ai.py', 'career_english_audio.py', 'career_english_web.py'):
    text = (APP / 'bot' / 'system' / name).read_text(encoding='utf-8')
    check(not re.search(r'^\s*#', text, re.M), f'{name}: no comments')
    check(not re.search(r'[ăâđêôơưĐ]|[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]', text), f'{name}: no hardcoded Vietnamese')
    check('api_key' not in text.lower().replace('no api key', ''), f'{name}: no API key handling')

print('In-app async TTS (Pyodide runtime)')
import app_runtime as rt
from system import tts
config.GEMINI_KEYS[:] = ['AIzaKEY_A_0000000000000001', 'AIzaKEY_B_0000000000000002']
tts.tts_model_order = lambda style=None, prefer_fast=False: ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']
tts._KEY_MODEL_QUOTA.clear()
rt._install_async_ai(ai, tts)
check(tts.synthesize_lesson in rt._ASYNC_OVERRIDES and 'synthesize_lesson' in ','.join(rt.STATE['async_ai']), 'tts.synthesize_lesson has an async override for asyncio.to_thread')
sent = []
mode = {'v': 'ok'}


def pcm_b64():
    bio = io.BytesIO()
    with wave.open(bio, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(24000)
        w.writeframes(b'\x10\x00' * 24000)
    return base64.b64encode(bio.getvalue()).decode()


async def fake_http(url, headers, payload, timeout, label='Gemini'):
    sent.append({'url': url, 'key': headers.get('x-goog-api-key'), 'payload': payload, 'label': label})
    v = mode['v']
    if v == 'net':
        raise RuntimeError('TTS network error: offline')
    if isinstance(v, int):
        return v, json.dumps({'error': {'code': v, 'message': 'Resource has been exhausted (e.g. check quota).' if v == 429 else 'boom'}})
    if v == 'empty':
        return 200, json.dumps({'steps': [{'type': 'model_output', 'content': [{'type': 'text', 'text': 'none'}]}]})
    return 200, json.dumps({'steps': [{'type': 'model_output', 'content': [{'type': 'audio', 'mime_type': 'audio/wav', 'data': pcm_b64()}]}]})


rt._http_json = fake_http
override = rt._ASYNC_OVERRIDES[tts.synthesize_lesson]
multi = {'mode': 'multi', 'speakers': [{'speaker': 'S1', 'voice': 'Kore'}, {'speaker': 'S2', 'voice': 'Puck'}],
         'turns': [{'speaker': 'S1', 'text': 'Good morning, how can I help?'}, {'speaker': 'S2', 'text': 'I would like to book a room.'}]}
wav, info = run(override(multi, 'en-US'))
check(wav[:4] == b'RIFF' and len(wav) > 1000 and info['synthesis_requests'] == 1 and info['mode'] == 'multi' and info['status'] == 'ok', 'two-speaker lesson audio is created through the async path')
check(len(sent) == 1 and sent[0]['url'].endswith('/interactions') and sent[0]['label'] == 'TTS', 'exactly one TTS request is sent for a two-speaker group')
speech = sent[0]['payload']['generation_config']['speech_config']['speakers']
check([x['voice'] for x in speech] == ['Kore', 'Puck'], 'the request carries both speaker voices', speech)
sent.clear()
single = {'mode': 'single', 'voice': 'Charon', 'speakers': [{'speaker': 'S1', 'voice': 'Charon'}], 'turns': [{'speaker': 'S1', 'text': 'Welcome to the team.'}]}
wav, info = run(override(single, 'en-US'))
check(len(sent) == 1 and info['mode'] == 'single' and info['voice'] == 'Charon', 'one-speaker request is also a single call')
for label, m, status in (('server error', 500, 'failed'), ('empty audio', 'empty', 'failed'), ('network failure', 'net', 'unknown')):
    sent.clear()
    mode['v'] = m
    try:
        run(override(multi, 'en-US'))
        got = None
    except tts.TTSOnceError as exc:
        got = (exc.status, exc.http_requests)
    check(got == (status, 1) and len(sent) == 1, f'{label}: one request, never resent, error status {status}', got)
sent.clear()
mode['v'] = 429
try:
    run(override(multi, 'en-US'))
except tts.TTSOnceError:
    pass
first_key = sent[0]['key']
mode['v'] = 'ok'
sent.clear()
run(override(multi, 'en-US'))
check(sent[0]['key'] != first_key, 'a key that reported quota exhaustion is skipped on the next request')
mode['v'] = 'ok'
try:
    run(override({'mode': 'multi', 'speakers': [], 'turns': [{'speaker': 'S1', 'text': 'x'}]}, 'en-US'))
    bad = False
except tts.TTSOnceError:
    bad = True
check(bad, 'an invalid plan is rejected before any request is sent')

print('Pages and i18n')
WEB = APP / 'bot' / 'webapp'
page_files = ('career_english.js', 'career_english_lesson.js', 'career_english.html')
page_text = {n: (WEB / n).read_text(encoding='utf-8') for n in page_files}
FULL = ('vi', 'en', 'es', 'pt-BR', 'fr', 'de', 'it', 'ja', 'ko', 'zh-Hans', 'zh-Hant', 'id', 'th', 'tr', 'ru', 'ar', 'hi')
cats = {c: json.loads((APP / 'bot' / 'i18n' / c / 'app.json').read_text(encoding='utf-8')) for c in FULL}
used = set()
prefixes = set()
for name, text in page_text.items():
    used |= set(re.findall(r"""['"`](ce\.[a-z0-9_.]*[a-z0-9_])['"`]""", text))
    used |= set(re.findall(r'data-i18n(?:-[a-z]+)?="(ce\.[a-z0-9_.]+)"', text))
    prefixes |= set(re.findall(r"""['"`](ce\.[a-z0-9_.]*\.)['"`]\s*\+""", text))
    prefixes |= set(re.findall(r"""['"`](ce\.[a-z0-9_.]*_)['"`]\s*\+""", text))
prefixes |= {'ce.r.lv_'}
used = {k for k in used if not k.endswith('.') and not k.endswith('_')}
check(len(used) > 150, f'pages reference {len(used)} ce.* keys')
for code in FULL:
    miss = sorted(k for k in used if k not in cats[code])
    check(not miss, f'{code}: every ce.* key used by the pages exists', miss[:4])
fam = {'ce.crit.': set(cai.CRITERIA), 'ce.ctx.': set(ce.CONTEXTS), 'ce.var.': set(ce.VARIANTS), 'ce.skill.': set(ce.SKILLS),
       'ce.scope.': {x for x in career_catalog.SCOPES if x}, 'ce.ind.': {i['id'] for i in career_catalog.INDUSTRIES} | {'custom'}, 'ce.r.lv_': {'easy', 'normal', 'hard'},
       'ce.sec.': {'overview', 'vocab', 'phrases', 'dialogue', 'listening', 'reading', 'speaking', 'writing', 'roleplay', 'quiz', 'finish'},
       'ce.test.': {'vocab', 'grammar', 'reading', 'listening'}}
check(prefixes <= set(fam) | {'ce.test.'}, 'every dynamic key family is covered by the test', sorted(prefixes - set(fam)))
for pre, ids in fam.items():
    for code in FULL:
        miss = sorted(i for i in ids if pre + i not in cats[code])
        check(not miss, f'{code}: all {pre}* ids have a translation', miss[:3])
ERR = ('generic', 'content_invalid', 'invalid', 'not_found', 'not_ready', 'not_needed', 'too_large', 'too_short', 'no_speech', 'session_closed', 'session_full', 'audio')
check(all(f'ce.err.{e}' in cats[c] for e in ERR for c in FULL), 'all 12 ce.err.* messages exist in 17 languages')
check(all(cats[c]['ce.err.generic'] != cats['en']['ce.err.generic'] for c in FULL if c != 'en'), 'error messages are translated, not copied from English')
i18n.set_locale('es')
check(cw._msg('not_found') == cats['es']['ce.err.not_found'] and cw._msg('audio_failed') == cats['es']['ce.err.audio'] and cw._msg('invalid_level') == cats['es']['ce.err.invalid'], '_msg maps codes to the UI language')
check(cw._msg('totally_unknown_code') == cats['es']['ce.err.generic'], 'unknown error codes fall back to the generic message in the same language')
i18n.set_locale('vi')
check('ce.err.' not in cw._msg('not_found') and 'HTTP' not in cw._msg('audio_failed'), 'error messages never expose keys or technical details')
viet = re.compile(r'[ăâđêôơưĐ]|[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]')
for name in page_files + ('career_english.css',):
    text = (WEB / name).read_text(encoding='utf-8')
    check(not viet.search(text), f'{name}: no hardcoded Vietnamese')
    if name.endswith('.js'):
        check(not re.search(r'^\s*//|/\*|console\.(log|debug)', text, re.M), f'{name}: no comments and no console logging')
    if name.endswith('.html'):
        check('<!--' not in text, f'{name}: no HTML comments')
check('AppI18n.apply' in page_text['career_english.html'], 'page re-applies translations when the language changes')
check("script-src 'self'" in page_text['career_english.html'] or 'Content-Security-Policy' in page_text['career_english.html'], 'page declares a content security policy')
check(not re.search(r'(?:Authorization|api[-_]?key|x-goog)', ''.join(page_text.values()), re.I), 'pages never touch API keys')
ex = (WEB / 'career_english.css').read_text(encoding='utf-8')
check('overflow-x' in ex or 'min-width: 0' in ex or 'min-width:0' in ex, 'stylesheet guards against horizontal overflow')
check('prefers-reduced-motion' in ex or 'animation' not in ex, 'animations respect reduced motion')

total = len(results)
passed = sum(results)
print(f'\n{passed}/{total} checks passed')
shutil.rmtree(TMP, ignore_errors=True)
sys.exit(0 if passed == total else 1)
