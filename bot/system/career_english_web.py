import asyncio
import base64
import binascii
import re
import sqlite3

from aiohttp import web

from system import career_english as ce, career_english_ai as cai, config, i18n
from system.live_webapp import WEBAPP_ROOT, _current_user, _json_body

_NO_CACHE = {'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0', 'Pragma': 'no-cache', 'Expires': '0'}
_MAX_BODY = 64 * 1024
_MAX_AUDIO_BODY = 12 * 1024 * 1024
_LOCKS = {}

_AUDIO_MIMES = ('audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/aac', 'audio/m4a')


def _uid(request):
    return int(_current_user(request)['id'])


_MSG_KEYS = {'bad_request': 'invalid', 'invalid_request': 'invalid', 'invalid_level': 'invalid', 'invalid_context': 'invalid', 'invalid_variant': 'invalid', 'invalid_teacher': 'invalid',
             'invalid_minutes': 'invalid', 'invalid_skills': 'invalid', 'invalid_profession': 'invalid', 'invalid_role': 'invalid', 'invalid_section': 'invalid'}


def _msg(code, **vars):
    code = str(code)
    name = 'audio' if code.startswith('audio_') else _MSG_KEYS.get(code, code)
    key = 'ce.err.' + name
    text = i18n.tr(key, _ns='app', **vars)
    return text if text != key else i18n.tr('ce.err.generic', _ns='app')


def _ok(data=None, status=200):
    return web.json_response({'ok': True, 'data': data if data is not None else {}}, status=status, headers=_NO_CACHE)


def _bad(code, status=400, message=None):
    return web.json_response({'ok': False, 'error': code, 'message': message or _msg(code)}, status=status, headers=_NO_CACHE)


def _why(exc):
    from system.practice_web import _why as why
    return why(exc)


def _lock(name):
    lk = _LOCKS.get(name)
    if lk is None:
        lk = _LOCKS[name] = asyncio.Lock()
    return lk


async def _guard(tag, fn, lock=None):
    try:
        if lock:
            async with _lock(lock):
                return await fn()
        return await fn()
    except ce.CareerError as exc:
        return _bad(exc.code, exc.status)
    except cai.ContentError as exc:
        config.logger.warning('[CareerEnglish] %s content rejected: %s', tag, '; '.join(exc.issues[:4])[:300])
        return _bad('content_invalid', 502)
    except web.HTTPException as exc:
        return _bad('bad_request', exc.status, exc.text or None)
    except (sqlite3.Error, KeyError, TypeError, ValueError, AttributeError, IndexError) as exc:
        config.logger.warning('[CareerEnglish] %s internal error: %r', tag, exc)
        return _bad('generic', 500)
    except Exception as exc:
        config.logger.warning('[CareerEnglish] %s failed: %s', tag, str(exc)[:300])
        return _bad('ai_unavailable', 502, _why(exc))


def _q_int(request, name, default, lo, hi):
    try:
        v = int(request.query.get(name, default))
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, v))


def _param(request, name, limit=64):
    v = str(request.match_info.get(name) or '')
    if not re.fullmatch(r'[A-Za-z0-9_\-]{1,%d}' % limit, v):
        raise ce.CareerError('not_found', 404)
    return v


def _b64_audio(value):
    raw = str(value or '')
    if ',' in raw[:80] and raw[:5] == 'data:':
        raw = raw.split(',', 1)[1]
    try:
        data = base64.b64decode(raw, validate=False)
    except (binascii.Error, ValueError):
        raise ce.CareerError('invalid_request')
    if len(data) < 800:
        raise ce.CareerError('no_speech', 422)
    return data


def _audio_mime(value):
    m = str(value or '').split(';')[0].strip().lower()
    return m if m in _AUDIO_MIMES else 'audio/webm'


async def catalog_api(request):
    async def run():
        uid = _uid(request)
        data = await asyncio.to_thread(ce.catalog_public)
        data['defaults'] = await asyncio.to_thread(ce.defaults, uid)
        return _ok(data)
    return await _guard('catalog', run)


async def catalog_l10n_api(request):
    async def run():
        if request.method == 'GET':
            industry = str(request.query.get('industry') or '')[:40]
            lang = ce._lang()['support']
            return _ok({'l10n': await asyncio.to_thread(ce.get_catalog_l10n, industry, lang), 'lang': lang})
        data = await _json_body(request, _MAX_BODY)
        return _ok(await ce.save_catalog_l10n(str(data.get('industry') or '')[:40]))
    return await _guard('catalog_l10n', run, 'catalog_l10n')


async def home_api(request):
    async def run():
        uid = _uid(request)

        def build():
            courses = ce.list_courses(uid)
            return {'profiles': ce.list_profiles(uid), 'courses': courses, 'due_terms': len(ce.list_terms(uid, '', True, 200)),
                    'defaults': ce.defaults(uid)}
        return _ok(await asyncio.to_thread(build))
    return await _guard('home', run)


async def profile_save_api(request):
    async def run():
        data = await _json_body(request, _MAX_BODY)
        return _ok(await ce.save_profile(_uid(request), data))
    return await _guard('profile_save', run, 'profile')


async def profile_update_api(request):
    async def run():
        data = await _json_body(request, _MAX_BODY)
        return _ok(await asyncio.to_thread(ce.update_profile, _uid(request), _param(request, 'id'), data))
    return await _guard('profile_update', run, 'profile')


async def profile_archive_api(request):
    async def run():
        return _ok(await asyncio.to_thread(ce.archive_profile, _uid(request), _param(request, 'id')))
    return await _guard('profile_archive', run)


async def profile_level_api(request):
    async def run():
        data = await _json_body(request, _MAX_BODY)
        return _ok(await asyncio.to_thread(ce.apply_estimate, _uid(request), _param(request, 'id'), str(data.get('cefr') or '').upper()))
    return await _guard('profile_level', run)


async def test_make_api(request):
    async def run():
        return _ok(await ce.make_test(_uid(request), _param(request, 'id')))
    return await _guard('test_make', run, 'test:' + str(request.match_info.get('id')))


async def test_submit_api(request):
    async def run():
        data = await _json_body(request, _MAX_BODY)
        return _ok(await ce.submit_test(_uid(request), _param(request, 'id'), data.get('answers'), str(data.get('speaking_text') or ''), str(data.get('writing_text') or ''),
                                        str(data.get('client_id') or '')))
    return await _guard('test_submit', run, 'test:' + str(request.match_info.get('id')))


async def course_create_api(request):
    async def run():
        data = await _json_body(request, _MAX_BODY) if request.content_length else {}
        return _ok(await ce.create_course(_uid(request), _param(request, 'id'), _q_int_body(data, 'modules', 5, 4, 8), _q_int_body(data, 'lessons', 4, 3, 6)))
    return await _guard('course_create', run, 'course:' + str(request.match_info.get('id')))


def _q_int_body(data, name, default, lo, hi):
    try:
        v = int(data.get(name, default))
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, v))


async def courses_api(request):
    async def run():
        return _ok(await asyncio.to_thread(ce.list_courses, _uid(request)))
    return await _guard('courses', run)


async def course_api(request):
    async def run():
        return _ok(await asyncio.to_thread(ce.get_course, _uid(request), _param(request, 'id')))
    return await _guard('course', run)


async def lesson_api(request):
    async def run():
        return _ok(await ce.get_lesson(_uid(request), _param(request, 'id')))
    return await _guard('lesson', run, 'lesson:' + str(request.match_info.get('id')))


async def lesson_progress_api(request):
    async def run():
        data = await _json_body(request, _MAX_BODY)
        return _ok(await asyncio.to_thread(ce.save_progress, _uid(request), _param(request, 'id'), data.get('state') or {}, data.get('seconds') or 0))
    return await _guard('lesson_progress', run)


async def lesson_submit_api(request):
    async def run():
        data = await _json_body(request, _MAX_BODY)
        return _ok(await asyncio.to_thread(ce.submit_objective, _uid(request), _param(request, 'id'), str(data.get('section') or ''), data.get('answers'),
                                           str(data.get('client_id') or '')))
    return await _guard('lesson_submit', run)


async def lesson_practice_api(request):
    async def run():
        data = await _json_body(request, _MAX_AUDIO_BODY)
        kind = str(data.get('kind') or '')
        audio = None
        if data.get('audio_data'):
            audio = _b64_audio(data.get('audio_data'))
        return _ok(await ce.grade_practice(_uid(request), _param(request, 'id'), kind, str(data.get('prompt_id') or ''), str(data.get('text') or ''), audio,
                                           _audio_mime(data.get('mime')), data.get('seconds') or 0, str(data.get('client_id') or '')))
    return await _guard('lesson_practice', run, 'grade')


async def lesson_complete_api(request):
    async def run():
        return _ok(await asyncio.to_thread(ce.complete_lesson, _uid(request), _param(request, 'id')))
    return await _guard('lesson_complete', run)


async def lesson_l10n_api(request):
    async def run():
        return _ok(await ce.save_localization(_uid(request), _param(request, 'id')))
    return await _guard('lesson_l10n', run, 'l10n:' + str(request.match_info.get('id')))


async def audio_state_api(request):
    async def run():
        return _ok(await asyncio.to_thread(ce.audio_state, _uid(request), _param(request, 'id')))
    return await _guard('audio_state', run)


async def audio_make_api(request):
    async def run():
        data = await _json_body(request, _MAX_BODY) if request.content_length else {}
        return _ok(await ce.make_audio(_uid(request), _param(request, 'id'), bool(data.get('force'))))
    return await _guard('audio_make', run, 'audio:' + str(request.match_info.get('id')))


async def audio_file_api(request):
    async def run():
        path = await asyncio.to_thread(ce.audio_path, _uid(request), _param(request, 'id'))
        return web.FileResponse(path, headers=dict(_NO_CACHE, **{'Content-Type': 'audio/wav'}))
    return await _guard('audio_file', run)


async def terms_api(request):
    async def run():
        course = str(request.query.get('course') or '')[:40]
        due = request.query.get('due') in ('1', 'true')
        return _ok(await asyncio.to_thread(ce.list_terms, _uid(request), course, due, _q_int(request, 'limit', 60, 1, 200)))
    return await _guard('terms', run)


async def review_api(request):
    async def run():
        data = await _json_body(request, _MAX_BODY)
        return _ok(await asyncio.to_thread(ce.save_review, _uid(request), data.get('results'), str(data.get('client_id') or '')))
    return await _guard('review', run)


async def report_api(request):
    async def run():
        return _ok(await asyncio.to_thread(ce.report, _uid(request), str(request.query.get('course') or '')[:40]))
    return await _guard('report', run)


async def roleplay_options_api(request):
    async def run():
        return _ok(await asyncio.to_thread(ce.roleplay_options, _uid(request), _param(request, 'id')))
    return await _guard('roleplay_options', run)


async def roleplay_start_api(request):
    async def run():
        data = await _json_body(request, _MAX_BODY)
        return _ok(await asyncio.to_thread(ce.roleplay_start, _uid(request), _param(request, 'id'), str(data.get('ai_role') or ''), str(data.get('user_role') or ''),
                                           data.get('difficulty') or 2))
    return await _guard('roleplay_start', run)


async def roleplay_turn_api(request):
    async def run():
        data = await _json_body(request, _MAX_BODY)
        return _ok(await ce.roleplay_turn(_uid(request), _param(request, 'id'), str(data.get('text') or '')))
    return await _guard('roleplay_turn', run, 'rp:' + str(request.match_info.get('id')))


async def roleplay_finish_api(request):
    async def run():
        return _ok(await ce.roleplay_finish(_uid(request), _param(request, 'id')))
    return await _guard('roleplay_finish', run, 'rp:' + str(request.match_info.get('id')))


def add_routes(app):
    r = app.router
    r.add_get('/webapp/career-english', lambda request: web.FileResponse(WEBAPP_ROOT / 'career_english.html', headers=_NO_CACHE))
    base = '/api/career-english'
    r.add_get(base + '/catalog', catalog_api)
    r.add_get(base + '/catalog/l10n', catalog_l10n_api)
    r.add_post(base + '/catalog/l10n', catalog_l10n_api)
    r.add_get(base + '/home', home_api)
    r.add_post(base + '/profiles', profile_save_api)
    r.add_post(base + '/profiles/{id}', profile_update_api)
    r.add_post(base + '/profiles/{id}/archive', profile_archive_api)
    r.add_post(base + '/profiles/{id}/level', profile_level_api)
    r.add_post(base + '/profiles/{id}/test', test_make_api)
    r.add_post(base + '/profiles/{id}/course', course_create_api)
    r.add_post(base + '/tests/{id}/submit', test_submit_api)
    r.add_get(base + '/courses', courses_api)
    r.add_get(base + '/courses/{id}', course_api)
    r.add_get(base + '/lessons/{id}', lesson_api)
    r.add_post(base + '/lessons/{id}/progress', lesson_progress_api)
    r.add_post(base + '/lessons/{id}/submit', lesson_submit_api)
    r.add_post(base + '/lessons/{id}/practice', lesson_practice_api)
    r.add_post(base + '/lessons/{id}/complete', lesson_complete_api)
    r.add_post(base + '/lessons/{id}/l10n', lesson_l10n_api)
    r.add_get(base + '/lessons/{id}/audio', audio_state_api)
    r.add_post(base + '/lessons/{id}/audio', audio_make_api)
    r.add_get(base + '/lessons/{id}/audio/file', audio_file_api)
    r.add_get(base + '/lessons/{id}/roleplay', roleplay_options_api)
    r.add_post(base + '/lessons/{id}/roleplay', roleplay_start_api)
    r.add_post(base + '/roleplay/{id}/turn', roleplay_turn_api)
    r.add_post(base + '/roleplay/{id}/finish', roleplay_finish_api)
    r.add_get(base + '/terms', terms_api)
    r.add_post(base + '/reviews', review_api)
    r.add_get(base + '/report', report_api)

