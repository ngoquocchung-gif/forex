import re
import json
import time
import asyncio
import base64
import secrets
from pathlib import Path
from collections import defaultdict

from aiohttp import web

from system import billing, config, learner, lesson_factory, image as image_service, teacher, live_audio, live_teacher, i18n
from system import vip_lesson, voice_catalog
from system import teacher_memory as tm, transcript_analysis, translator_history

WEBAPP_ROOT = config.ROOT / 'webapp'
_VIP_SUBMIT_LOCKS = defaultdict(asyncio.Lock)
_VIP_LOCK_USERS = defaultdict(int)


class _vip_job_lock:

    def __init__(self, job_id):
        self.job_id = job_id

    async def __aenter__(self):
        _VIP_LOCK_USERS[self.job_id] += 1
        try:
            await _VIP_SUBMIT_LOCKS[self.job_id].acquire()
        except BaseException:
            self._leave()
            raise

    async def __aexit__(self, *exc):
        _VIP_SUBMIT_LOCKS[self.job_id].release()
        self._leave()

    def _leave(self):
        _VIP_LOCK_USERS[self.job_id] -= 1
        if _VIP_LOCK_USERS[self.job_id] <= 0:
            _VIP_LOCK_USERS.pop(self.job_id, None)
            _VIP_SUBMIT_LOCKS.pop(self.job_id, None)
_NO_CACHE = {'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0', 'Pragma': 'no-cache', 'Expires': '0'}
_MAX_TOOL_BODY = 64 * 1024
_MAX_END_BODY = 256 * 1024
_BACKGROUND_TASKS: set = set()
_APP_TO_TEACHER_SKILL = {'vocabulary': 'vocabulary_knowledge', 'grammar': 'grammar_accuracy', 'listening': 'listening',
                         'speaking': 'speaking_fluency', 'writing': 'writing'}
_SKILL_ERROR_TYPE = {'vocabulary': 'word_choice', 'grammar': 'grammar', 'listening': 'listening_comprehension',
                     'speaking': 'other', 'writing': 'grammar'}


def _json_http_error(status: int, message: str):
    return web.json_response({'ok': False, 'message': message}, status=status, content_type='application/json')


def _current_user(request=None):
    return {'id': config.LOCAL_USER_ID, 'first_name': config.LOCAL_USER_NAME or 'Bạn', 'language_code': 'vi'}


async def _json_body(request, limit=_MAX_TOOL_BODY):
    length = request.content_length
    if length is not None and length > limit:
        raise web.HTTPBadRequest(text=i18n.tr('bot.lesson_web.req_too_big'))
    try:
        data = await request.json()
    except Exception:
        raise web.HTTPBadRequest(text=i18n.tr('bot.lesson_web.bad_json'))
    if not isinstance(data, dict):
        raise web.HTTPBadRequest(text=i18n.tr('bot.lesson_web.bad_json'))
    return data


async def translator_page(request):
    return web.FileResponse(WEBAPP_ROOT / 'translator.html', headers=_NO_CACHE)


def live_translator_script(request):
    return web.FileResponse(WEBAPP_ROOT / 'live_translator.js', headers={**_NO_CACHE, 'Content-Type': 'application/javascript; charset=utf-8'})


def live_interpreter_script(request):
    return web.FileResponse(WEBAPP_ROOT / 'live_interpreter.js', headers={**_NO_CACHE, 'Content-Type': 'application/javascript; charset=utf-8'})


async def translator_config_api(request):
    try:
        user = _current_user(request)
        if not billing.is_vip(int(user['id'])):
            return web.json_response({'ok': False, 'message': i18n.tr('bot.lesson_web.vip_only')}, status=403)
        if not config.LIVE_TRANSLATION_ENABLED:
            return web.json_response({'ok': False, 'message': i18n.tr('bot.live_web.translator_off')}, status=403)
        pair = config.live_interpreter_pair(i18n.support())
        return web.json_response({'ok': True, 'models': {
            'live': config.GEMINI_TRANSCRIBE_LIVE_MODEL,
            'batch': config.GEMINI_TRANSCRIBE_MODEL,
            'translation': config.GEMINI_TRANSLATION_MODEL,
            'postcheck': config.LIVE_TRANSLATION_POSTCHECK,
            'save_history': config.LIVE_TRANSLATION_SAVE_HISTORY,
            'source_languages': list(config.LIVE_TRANSLATION_SOURCE_LANGS),
            'transcribe_mode': config.LIVE_TRANSCRIBE_MODE,
            'custom_vocabulary': list(config.LIVE_TRANSLATION_CUSTOM_VOCABULARY),
            'tuning': dict(config.LIVE_TRANSLATION_TUNING),
        }, 'interpreter': {
            'model': config.GEMINI_LIVE_TRANSLATE_MODEL,
            'lang_a': pair[0],
            'lang_b': pair[1],
            'mode': config.LIVE_INTERPRETER_MODE,
            'languages': list(config.LIVE_TRANSLATE_SUPPORTED_LANGUAGES),
            'save_history': config.LIVE_TRANSLATION_SAVE_HISTORY,
            'tuning': dict(config.LIVE_INTERPRETER_TUNING),
        }}, headers=_NO_CACHE)
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.live_web.no_user'))


async def translator_start_api(request):
    try:
        user = _current_user(request)
        if not billing.is_vip(int(user['id'])):
            return web.json_response({'ok': False, 'message': i18n.tr('bot.lesson_web.vip_only')}, status=403)
        if not config.LIVE_TRANSLATION_ENABLED:
            return web.json_response({'ok': False, 'message': i18n.tr('bot.live_web.translator_off')}, status=403)
        return web.json_response({'ok': True, 'session_id': 'tr-%d-%s' % (int(time.time() * 1000), secrets.token_hex(4))}, headers=_NO_CACHE)
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.live_web.no_user'))


async def translator_end_api(request):
    try:
        _current_user(request)
        data = await _json_body(request, limit=4096)
        return web.json_response({'ok': True, 'session_id': str(data.get('session_id') or '')[:100]}, headers=_NO_CACHE)
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.live_web.bad_data'))


async def translator_history_api(request):
    try:
        user = _current_user(request)
        user_id = int(user['id'])
        if not billing.is_vip(user_id):
            return web.json_response({'ok': False, 'message': i18n.tr('bot.lesson_web.vip_only')}, status=403)
        if request.method == 'GET':
            rows = await asyncio.to_thread(translator_history.list_sessions, user_id, 20)
            return web.json_response({'ok': True, 'sessions': rows}, headers=_NO_CACHE)
        data = await _json_body(request, limit=1024 * 1024)
        segments = data.get('segments') if isinstance(data.get('segments'), list) else []
        if len(segments) > 400:
            return _json_http_error(400, i18n.tr('bot.live_web.max_segments', n=400))
        stats = data.get('stats') if isinstance(data.get('stats'), dict) else None
        result = await asyncio.to_thread(translator_history.save_session, user_id,
            str(data.get('mode') or 'standalone'), segments, str(data.get('session_id') or '')[:64], stats,
            str(data.get('language_pair') or '')[:40], str(data.get('engine') or '')[:24])
        return web.json_response({'ok': True, **result})
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.live_web.no_user'))
    except Exception as exc:
        config.logger.exception('[TranslatorHistory] error: %s', exc)
        return web.json_response({'ok': False, 'message': i18n.tr('bot.live_web.history_save')}, status=500)


def api_key_page(request):
    return web.FileResponse(WEBAPP_ROOT / 'api-key.html', headers={'Cache-Control':'no-store, no-cache, must-revalidate, max-age=0','Pragma':'no-cache','Expires':'0'})


async def voice_page(request):
    return web.FileResponse(
        WEBAPP_ROOT / 'voice.html',
        headers={
            'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
            'Pragma': 'no-cache',
            'Expires': '0',
        },
    )


async def vip_learning_context(request):
    try:
        user = _current_user(request)
        user_id = int(user['id'])
        if not billing.is_vip(user_id):
            return web.json_response({'ok':False,'vip':False,'message':i18n.tr('bot.lesson_web.vip_only')},status=403)
        student = learner.get_student(user_id) or {}
        context = learner.get_lesson_learning_context(user_id, limit=8)
        mistakes_count = learner.mistake_count(user_id)
        teacher_context = await asyncio.to_thread(teacher.build_context, student, context, learner.vocab_count(user_id), mistakes_count, user_id)
        teacher_context['mistakes_count'] = mistakes_count
        return web.json_response({'ok':True,'profile':{
            'level':student.get('level') or 'A1','target_level':student.get('target_level') or 'B1',
            'goal':student.get('goal') or 'Giao tiếp tiếng Anh','teacher_style':student.get('teacher_style') or 'Friendly Teacher',
            'correction_mode':student.get('correction_mode') or 'Nhẹ nhàng'
        },'learning_context':context,'teacher_context':teacher_context})
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.live_web.no_user'))
    except Exception as exc:
        config.logger.exception('[VipLearningContext] error: %s', exc)
        return web.json_response({'ok':False,'message':i18n.tr('bot.live_web.profile_load')},status=500)


async def vip_teacher_live(request):
    try:
        user = _current_user(request)
        user_id = int(user['id'])
        if not billing.is_vip(user_id):
            return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.vip_only')}, status=403)
        data = await request.json()
        api_key = str(data.get('api_key') or '').strip()
        audio_data = str(data.get('audio_data') or '').strip()
        if not api_key or len(api_key) < 20:
            return _json_http_error(400, i18n.tr('bot.live_web.no_api_key'))
        if not audio_data:
            return _json_http_error(400, i18n.tr('bot.live_web.no_speech'))
        try:
            audio_bytes = base64.b64decode(audio_data, validate=True)
        except Exception:
            return _json_http_error(400, i18n.tr('bot.live_web.bad_speech'))
        if not audio_bytes or len(audio_bytes) > 12 * 1024 * 1024:
            return _json_http_error(400, i18n.tr('bot.live_web.bad_speech_size'))
        instruction = await asyncio.to_thread(live_teacher.oneshot_instruction, user_id, str(user.get('first_name') or ''))
        ogg, text, model, input_text = await live_audio.respond_to_voice_with_transcript(audio_bytes, api_key=api_key, system_instruction=instruction)
        return web.json_response({'ok':True,'audio_data':base64.b64encode(ogg).decode('ascii') if ogg else '', 'audio_mime':'audio/ogg', 'text':text or '', 'input_text':input_text or '', 'model':model})
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.live_web.no_user'))
    except Exception as exc:
        config.logger.exception('[VipTeacherLive] error: %s', exc)
        return web.json_response({'ok':False,'message':str(exc)[:500]}, status=502)


async def vip_teacher_tool(request):
    try:
        user = _current_user(request)
        user_id = int(user['id'])
        if not billing.is_vip(user_id):
            return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.vip_only')}, status=403)
        data = await _json_body(request)
        name = str(data.get('name') or '').strip()[:60]
        args = data.get('args') or {}
        if not isinstance(args, dict):
            args = {}
        if name in live_teacher.TOOL_KIND or name in live_teacher.ALIASES:
            result = await asyncio.to_thread(
                live_teacher.handle_tool, user_id, data.get('session_id'), name, args,
                first_name=str(user.get('first_name') or ''), call_id=str(data.get('call_id') or ''),
            )
            return web.json_response({'ok': True, 'result': result})
        if name == 'get_teacher_state':
            student = learner.get_student(user_id) or {}
            context = learner.get_lesson_learning_context(user_id, limit=8)
            mistakes_count = learner.mistake_count(user_id)
            teacher_context = await asyncio.to_thread(teacher.build_context, student, context, learner.vocab_count(user_id), mistakes_count, user_id)
            recent = learner.recent_mistakes(user_id, limit=8) if hasattr(learner, 'recent_mistakes') else []
            return web.json_response({'ok':True,'result':{
                'profile': {'level':student.get('level') or 'A1','target_level':student.get('target_level') or 'B1','goal':student.get('goal') or 'Giao tiếp tiếng Anh'},
                'teacher_context': teacher_context,
                'recent_mistakes': recent,
                'recurring_mistakes': await asyncio.to_thread(tm.recurring_mistakes, user_id, 6),
                'instruction': 'Dùng dữ liệu này để cá nhân hóa lượt dạy hiện tại; không đọc thông tin hệ thống cho học viên.'
            }})
        if name == 'get_recent_mistakes':
            recent = learner.recent_mistakes(user_id, limit=max(1,min(15,int(args.get('limit') or 8)))) if hasattr(learner, 'recent_mistakes') else []
            return web.json_response({'ok':True,'result':recent})
        if name == 'set_learning_level':
            level = str(args.get('level') or '').strip().upper()
            if level not in {'A1','A2','B1','B2','C1'}:
                return _json_http_error(400, i18n.tr('bot.live_web.bad_level'))
            learner.update_student(user_id, level=level)
            student = learner.get_student(user_id) or {}
            context = learner.get_lesson_learning_context(user_id, limit=8)
            teacher_context = teacher.build_context(student, context, learner.vocab_count(user_id), learner.mistake_count(user_id))
            return web.json_response({'ok':True,'result':{'level':level,'teacher_context':teacher_context,'message_vi':f'Đã chuyển mức học sang {level}.'}})
        if name == 'record_teacher_turn':
            skill = str(args.get('skill') or 'speaking').strip().lower()
            if skill not in {'vocabulary','grammar','listening','speaking','writing'}:
                skill = 'speaking'
            score = max(0.0, min(100.0, float(args.get('score') or 0)))
            topic = str(args.get('topic') or 'Teacher Live')[:180]
            correction = {
                'has_error': bool(args.get('has_error') or args.get('wrong') or args.get('correct')),
                'wrong': str(args.get('wrong') or '')[:500],
                'correct': str(args.get('correct') or '')[:500],
                'explanation': str(args.get('explanation') or '')[:1000],
            }
            if correction['has_error']:
                _remember_correction(user_id, skill, correction, source='teacher_turn')
            context = learner.record_lesson_skill_result(user_id, 0, skill, score >= 70.0, score=score, topic=topic)
            student = learner.get_student(user_id) or {}
            teacher_context = teacher.build_context(student, context, learner.vocab_count(user_id), learner.mistake_count(user_id))
            return web.json_response({'ok':True,'result':{
                'saved':True,'skill':skill,'score':score,'teacher_context':teacher_context,
                'feedback_vi': str(args.get('feedback_vi') or '')[:1200],
                'next_action': str(args.get('next_action') or '')[:600]
            }})
        return _json_http_error(400, i18n.tr('bot.live_web.tool_unsupported', name=name))
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.lesson_web.auth_fail'))
    except Exception as exc:
        config.logger.exception('[VipTeacherTool] error: %s', exc)
        return web.json_response({'ok':False,'message':str(exc)[:500]}, status=500)


def _with_teacher(request, client_context):
    cc = dict(client_context) if isinstance(client_context, dict) else {}
    raw = ''
    try:
        for k, v in (getattr(request, 'headers', None) or {}).items():
            if str(k).lower() == 'x-app-teacher':
                raw = str(v or '').strip()[:40]
                break
    except Exception:
        raw = ''
    if raw and not cc.get('teacher'):
        key, _, voice = raw.partition(':')
        cc['teacher'] = key.strip()[:10]
        if voice and not cc.get('voice'):
            cc['voice'] = voice.strip()[:24]
    return cc or None


async def vip_teacher_live_setup(request):
    try:
        user = _current_user(request)
        user_id = int(user['id'])
        if not billing.is_vip(user_id):
            return web.json_response({'ok': False, 'message': i18n.tr('bot.lesson_web.vip_only')}, status=403)
        try:
            data = await request.json()
        except Exception:
            data = {}
        channel = str(data.get('channel') or 'teacher_live').strip()[:30]
        focus = str(data.get('focus') or '').strip()[:20]
        client_context = _with_teacher(request, data.get('client_context') if isinstance(data.get('client_context'), dict) else None)
        model_candidates = data.get('model_candidates') if isinstance(data.get('model_candidates'), list) else []
        model_candidates = [str(item)[:120] for item in model_candidates[:30]]
        payload = await asyncio.to_thread(
            live_teacher.build_live_setup, user_id, channel,
            first_name=str(user.get('first_name') or ''), client_context=client_context, focus=focus,
            model_candidates=model_candidates,
        )
        return web.json_response({'ok': True, **payload}, headers=_NO_CACHE)
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.live_web.no_user'))
    except Exception as exc:
        config.logger.exception('[VipTeacherLiveSetup] error: %s', exc)
        reason = str(exc).strip() if isinstance(exc, RuntimeError) else ''
        return web.json_response({'ok': False, 'message': reason[:300] or i18n.tr('bot.live_web.live_prepare')}, status=500)


async def vip_teacher_live_end(request):
    try:
        user = _current_user(request)
        user_id = int(user['id'])
        data = await _json_body(request, limit=_MAX_END_BODY)

        def _num(value):
            try:
                return max(0.0, float(value))
            except (TypeError, ValueError):
                return None
        view = await asyncio.to_thread(
            live_teacher.end_session, user_id, data.get('session_id'),
            reason=str(data.get('reason') or '')[:40], learner_turns=_num(data.get('learner_turns')),
            teacher_turns=_num(data.get('teacher_turns')), duration_sec=_num(data.get('duration_sec')),
        )
        if not view:
            return _json_http_error(404, i18n.tr('bot.live_web.no_session'))
        analysis = 'none'
        if isinstance(data.get('transcript'), list) and data.get('transcript'):
            analysis = 'not_vip'
            if billing.is_vip(user_id):
                try:
                    analysis = await asyncio.to_thread(transcript_analysis.queue, user_id, view['session_id'], data.get('transcript'))
                except Exception as exc:
                    config.logger.warning('[VipTeacherLiveEnd] transcript queue failed: %s', exc)
                    analysis = 'error'
                if analysis == 'queued':
                    task = asyncio.get_running_loop().create_task(transcript_analysis.process_async(user_id, view['session_id']))
                    _BACKGROUND_TASKS.add(task)
                    task.add_done_callback(_BACKGROUND_TASKS.discard)
        return web.json_response({'ok': True, 'session': view, 'analysis': analysis})
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.live_web.no_user'))
    except Exception as exc:
        config.logger.exception('[VipTeacherLiveEnd] error: %s', exc)
        return web.json_response({'ok': False, 'message': i18n.tr('bot.live_web.end_save')}, status=500)


async def vip_teacher_session_analysis(request):
    try:
        user = _current_user(request)
        user_id = int(user['id'])
        data = await _json_body(request)
        try:
            session_id = int(data.get('session_id') or 0)
        except (TypeError, ValueError):
            return _json_http_error(400, i18n.tr('bot.live_web.bad_session_id'))
        result = await asyncio.to_thread(transcript_analysis.status, user_id, session_id)
        if result.get('status') == 'done':
            result['session'] = await asyncio.to_thread(lambda: tm.session_view(tm.get_session(user_id, session_id)))
        return web.json_response({'ok': True, 'session_id': session_id, **result}, headers=_NO_CACHE)
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.live_web.no_user'))
    except Exception as exc:
        config.logger.exception('[VipTeacherSessionAnalysis] error: %s', exc)
        return web.json_response({'ok': False, 'message': i18n.tr('bot.live_web.analysis_read')}, status=500)


async def live_teacher_script(request):
    return web.FileResponse(WEBAPP_ROOT / 'live_teacher.js', headers={**_NO_CACHE, 'Content-Type': 'application/javascript; charset=utf-8'})


def _remember_correction(user_id: int, skill: str, correction: dict, *, source: str) -> dict:
    wrong = str(correction.get('wrong') or '')[:500]
    right = str(correction.get('correct') or '')[:500]
    explanation = str(correction.get('explanation') or '')[:1000]
    res = tm.log_mistake(user_id, None, learner_said=wrong, corrected=right,
                         error_type=correction.get('error_type') or _SKILL_ERROR_TYPE.get(skill, 'other'),
                         pattern=str(correction.get('pattern') or correction.get('topic') or '')[:90],
                         explanation=explanation, source=source)
    if res.get('saved'):
        return {'saved': True, 'pattern': res.get('label'), 'occurrences': res.get('occurrences'), 'recurring': res.get('is_recurring')}
    if res.get('error') != 'not_a_mistake' and (wrong or right):
        learner.add_mistake(user_id, skill, wrong, right, explanation)
        return {'saved': True, 'pattern': None, 'occurrences': None, 'recurring': False}
    return {'saved': False, 'error': res.get('error')}


async def vip_teacher_progress(request):
    try:
        user = _current_user(request)
        user_id = int(user['id'])
        if not billing.is_vip(user_id):
            return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.vip_only')}, status=403)
        data = await _json_body(request)
        skill = str(data.get('skill') or '').strip().lower()
        if skill not in {'vocabulary','grammar','listening','speaking','writing'}:
            return _json_http_error(400, i18n.tr('bot.live_web.bad_skill'))
        try:
            score = max(0.0, min(100.0, float(data.get('score') or 0)))
        except (TypeError, ValueError):
            score = 0.0
        correct = score >= 70.0
        topic = str(data.get('topic') or 'Teacher Mode')[:180]
        source = 'tutor' if str(data.get('source') or '') == 'tutor' else 'text_teacher'
        record_score = data.get('record_score', True) is not False
        correction = data.get('correction') or {}
        memory = {}
        if data.get('answered') is False:
            record_score, correction = False, {}
            memory['skipped'] = 'not_an_answer'
        learner_input = str(data.get('learner_input') or '')[:4000]
        if isinstance(correction, dict) and correction.get('has_error'):
            if (learner_input or source == 'tutor') and not tm.text_from_learner(correction.get('wrong'), learner_input):
                memory['mistake'] = {'saved': False, 'error': 'not_from_learner'}
            else:
                memory['mistake'] = await asyncio.to_thread(_remember_correction, user_id, skill, correction, source=source)
        if record_score:
            context = learner.record_lesson_skill_result(user_id, 0, skill, correct, score=score, topic=topic)
            outcome = 'independent' if score >= 80 else 'with_hint' if score >= 50 else 'struggled'
            ev = await asyncio.to_thread(tm.record_skill_evidence, user_id, None, skill=_APP_TO_TEACHER_SKILL[skill], outcome=outcome,
                                         note=f'{source}: {topic}'[:200], source=source, sync_app=False)
            memory['skill'] = {'saved': bool(ev.get('saved')), 'skill': ev.get('skill'), 'outcome': outcome}
        else:
            context = learner.get_lesson_learning_context(user_id, limit=8)
        student = learner.get_student(user_id) or {}
        teacher_context = await asyncio.to_thread(teacher.build_context, student, context, learner.vocab_count(user_id), learner.mistake_count(user_id), user_id)
        return web.json_response({'ok':True,'learning_context':context,'teacher_context':teacher_context,'memory':memory})
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.live_web.progress_save'))
    except Exception as exc:
        config.logger.exception('[VipTeacherProgress] error: %s', exc)
        return web.json_response({'ok':False,'message':i18n.tr('bot.live_web.lesson_save')},status=500)


async def vip_teacher_instruction(request):
    try:
        user = _current_user(request)
        user_id = int(user['id'])
        if not billing.is_vip(user_id):
            return web.json_response({'ok': False, 'message': i18n.tr('bot.lesson_web.vip_only')}, status=403)
        try:
            data = await _json_body(request, limit=16 * 1024)
        except web.HTTPException:
            data = {}
        ctx = _with_teacher(request, data.get('client_context') if isinstance(data.get('client_context'), dict) else None)
        text = await asyncio.to_thread(live_teacher.text_instruction, user_id, str(user.get('first_name') or ''), ctx)
        return web.json_response({'ok': True, 'instruction': text, 'channel': 'teacher_text'}, headers=_NO_CACHE)
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.live_web.no_user'))
    except Exception as exc:
        config.logger.exception('[VipTeacherInstruction] error: %s', exc)
        return web.json_response({'ok': False, 'message': i18n.tr('bot.live_web.teacher_prepare')}, status=500)


async def vip_access(request):
    try:
        user = _current_user(request)
        user_id = int(user['id'])
        sub = billing.get_subscription(user_id)
        if not billing.is_vip(user_id):
            return web.json_response({'ok':False,'vip':False,'message':i18n.tr('bot.lesson_web.vip_only')}, status=403)
        student = learner.get_student(user_id) or {}
        return web.json_response({'ok':True,'vip':True,'profile':{
            'level':student.get('level') or 'A1',
            'target_level':student.get('target_level') or 'B1',
            'goal':student.get('goal') or 'Giao tiếp tiếng Anh',
            'goal_label':i18n.enum_label('goal', 'Giao tiếp' if student.get('goal') in (None, '', 'Giao tiếp tiếng Anh') else student.get('goal')),
            'teacher_style':student.get('teacher_style') or 'Friendly Teacher',
            'correction_mode':student.get('correction_mode') or 'Nhẹ nhàng',
            'correction_label':i18n.enum_label('correction', student.get('correction_mode') or 'Nhẹ nhàng'),
            'language_support':student.get('language_support') or 'support',
            'vip_expires_at':sub.get('expires_at') if sub else None,
        }})
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.live_web.no_user'))
    except Exception as exc:
        config.logger.exception('[VipWebApp] access error: %s', exc)
        return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.vip_auth')}, status=500)




def _lesson_prompt_for_vip(level, topic='', user_id=None, brief=None, prior=None):
    topic=str(topic or '').strip()[:160]
    if prior is None and user_id:
        try: prior=vip_lesson.recent_lessons(int(user_id))
        except Exception: prior=[]
    d=vip_lesson.choose_descriptor(level, topic, prior or [])
    block=''
    if user_id:
        try:
            brief = brief if brief is not None else teacher.lesson_brief(int(user_id))
            block = teacher.lesson_prompt_block(brief) or ''
        except Exception as exc:
            config.logger.warning('[VipLesson] personal brief unavailable for %s: %s', user_id, exc)
    return d,vip_lesson.build_prompt(d, user_id, brief, prior or [], block)


def _personal_summary(brief):
    if not brief or not brief.get('has_evidence'):
        return None
    t = brief.get('target') or {}
    return {'objective': brief.get('objective') or '', 'why_vi': brief.get('why_vi') or '',
            'target': ({'wrong': t.get('wrong'), 'correct': t.get('correct')} if t else None),
            'review': brief.get('review') or []}


async def vip_lesson_library(request):
    try:
        user = _current_user(request)
        if not billing.is_vip(int(user['id'])):
            return _json_http_error(403, i18n.tr('bot.lesson_web.vip_only'))
        level = str(request.query.get('level') or '').strip().upper()
        q = str(request.query.get('q') or '').strip().lower()
        page = max(1, int(request.query.get('page') or 1))
        page_size = min(1000, max(1, int(request.query.get('page_size') or 20)))
        with learner.LOCK:
            c = learner.db()
            if level:
                rows = c.execute("SELECT id,level,category,theme,title,content_json,created_at,usage_count,place,situation,image_path FROM shared_lessons WHERE status='published' AND level=? ORDER BY id DESC", (level,)).fetchall()
            else:
                rows = c.execute("SELECT id,level,category,theme,title,content_json,created_at,usage_count,place,situation,image_path FROM shared_lessons WHERE status='published' ORDER BY id DESC").fetchall()
            c.close()
        out=[]
        for row in rows:
            try: content=json.loads(row['content_json'] or '{}')
            except Exception: content={}
            blob=' '.join(str(content.get(k) or row[k] or '') for k in ('title','category','theme','place','situation','introduction_vi','introduction_en')).lower()
            if q and q not in blob:
                continue
            out.append({'id':int(row['id']),'level':row['level'],'category':row['category'],'theme':row['theme'],'title':row['title'],'place':row['place'],'situation':row['situation'],'created_at':row['created_at'],'usage_count':row['usage_count'],'introduction_vi':content.get('introduction_vi'),'introduction_en':content.get('introduction_en'),'image_path':row['image_path'] or ''})
        total=len(out); start=(page-1)*page_size
        page_items=out[start:start+page_size]
        for item in page_items:
            path=item.pop('image_path','')
            item['has_image']=bool(path) and Path(path).is_file()
        return web.json_response({'ok':True,'items':page_items,'total':total,'page':page,'page_size':page_size,'pages':max(1,(total+page_size-1)//page_size)})
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.lesson_web.library_read'))
    except Exception as exc:
        config.logger.exception('[VipWebApp] library error: %s', exc)
        return _json_http_error(500, i18n.tr('bot.lesson_web.library_read'))

def _vip_asset_path(shared, asset):
    mapping = {
        'image': 'image_path',
        'audio_en': 'audio_en_path',
        'audio_vi': 'audio_vi_path',
        'audio_main': 'audio_main_path',
    }
    field = mapping.get(str(asset or '').strip().lower())
    if not field:
        raise web.HTTPNotFound(text=i18n.tr('bot.lesson_web.asset_invalid'))
    raw = shared.get(field)
    if not raw:
        raise web.HTTPNotFound(text=i18n.tr('bot.lesson_web.asset_missing'))
    path = Path(raw).resolve()
    if not path.is_file():
        raise web.HTTPNotFound(text=i18n.tr('bot.lesson_web.asset_missing'))

    allowed_roots = []
    for root_key in ('DATA_DIR',):
        root = getattr(config, root_key, None)
        if root:
            try:
                allowed_roots.append(Path(root).resolve())
            except Exception:
                pass
    if allowed_roots and not any(path == root or root in path.parents for root in allowed_roots):
        raise web.HTTPForbidden(text=i18n.tr('bot.lesson_web.asset_invalid'))
    return path

def _shared_main_audio(shared):
    try:
        path = _vip_asset_path(shared, 'audio_main')
    except web.HTTPException:
        return None
    content = shared.get('content') if isinstance(shared.get('content'), dict) else {}
    timeline = shared.get('audio_timeline_json') or shared.get('audio_timeline') or content.get('audio_timeline')
    if isinstance(timeline, str):
        try:
            timeline = json.loads(timeline)
        except Exception:
            timeline = None
    if not isinstance(timeline, dict):
        timeline = None
    try:
        duration = int(shared.get('audio_duration_ms') or (timeline or {}).get('audio_duration_ms') or 0)
    except Exception:
        duration = 0
    return {'path': path, 'timeline': timeline, 'duration_ms': duration,
            'timeline_version': (timeline or {}).get('audio_timeline_version'),
            'format': str(shared.get('audio_format') or path.suffix.lstrip('.') or 'wav').lower()}


def _shared_assets_ready(shared):
    if learner.shared_lesson_assets_ready(shared):
        return True
    try:
        _vip_asset_path(shared, 'image')
    except web.HTTPException:
        return False
    return _shared_main_audio(shared) is not None


async def vip_lesson_library_detail(request):
    try:
        user = _current_user(request)
        if not billing.is_vip(int(user['id'])):
            return _json_http_error(403, i18n.tr('bot.lesson_web.vip_only'))
        lesson_id=int(request.match_info['lesson_id'])
        shared=learner.get_shared_lesson(lesson_id)
        if not shared or str(shared.get('status') or '').lower()!='published':
            return _json_http_error(404, i18n.tr('bot.lesson_web.not_in_library'))
        shared=learner.repair_shared_lesson_assets(shared)
        if not _shared_assets_ready(shared):
            return _json_http_error(409, i18n.tr('bot.lesson_web.library_incomplete'))
        lesson=shared.get('content') or {}
        base=f'/api/vip/lesson/library/{lesson_id}/asset'
        try:
            _vip_asset_path(shared, 'image')
            has_image=True
        except web.HTTPException:
            has_image=False
        out={
            'ok':True,
            'lesson':lesson,
            'image_url':f'{base}/image' if has_image else '',
            'image_status':'complete' if has_image else 'missing_image',
            'source':'warehouse',
            'lesson_id':lesson_id,
            'cloud_master_id':shared.get('cloud_master_id') or '',
            'cloud_sync_status':shared.get('cloud_sync_status') or ''
        }
        if shared.get('audio_en_path'):
            out['audio_en_url']=f'{base}/audio_en'
        if shared.get('audio_vi_path'):
            out['audio_vi_url']=f'{base}/audio_vi'
        main=_shared_main_audio(shared)
        if main:
            out['audio_main_url']=f'{base}/audio_main'
            out['audio_timeline']=main['timeline']
            out['audio_duration_ms']=main['duration_ms']
            out['audio_timeline_version']=main['timeline_version']
            out['audio_format']=main['format']
        return web.json_response(out)
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.lesson_web.open_fail'))
    except Exception as exc:
        config.logger.exception('[VipWebApp] library detail error: %s', exc)
        return _json_http_error(500, i18n.tr('bot.lesson_web.open_fail'))

async def vip_lesson_library_asset(request):
    try:
        user = _current_user(request)
        if not billing.is_vip(int(user['id'])):
            return _json_http_error(403, i18n.tr('bot.lesson_web.vip_only'))
        lesson_id=int(request.match_info['lesson_id'])
        shared=learner.get_shared_lesson(lesson_id)
        if not shared or str(shared.get('status') or '').lower()!='published':
            return _json_http_error(404, i18n.tr('bot.lesson_web.not_in_library'))
        shared=learner.repair_shared_lesson_assets(shared)
        if not _shared_assets_ready(shared):
            return _json_http_error(409, i18n.tr('bot.lesson_web.library_incomplete'))
        path=_vip_asset_path(shared, request.match_info.get('asset'))
        suffix=path.suffix.lower()
        content_type={
            '.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp',
            '.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg','.m4a':'audio/mp4','.opus':'audio/ogg','.webm':'audio/webm'
        }.get(suffix,'application/octet-stream')
        return web.FileResponse(path, headers={
            'Content-Type':content_type,
            'Cache-Control':'private, max-age=3600',
            'X-Content-Type-Options':'nosniff',
            'Access-Control-Allow-Origin':'*',
        })
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.lesson_web.asset_load'))
    except Exception as exc:
        config.logger.exception('[VipWebApp] library asset error: %s', exc)
        return _json_http_error(500, i18n.tr('bot.lesson_web.asset_load'))

async def vip_lesson_core_script(request):
    return web.FileResponse(WEBAPP_ROOT/'vip_lesson_core.js',headers={'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'no-store, no-cache, must-revalidate, max-age=0','Pragma':'no-cache','Expires':'0'})


async def taobai_page(request):
    return web.FileResponse(WEBAPP_ROOT/'taobai.html',headers={'Cache-Control':'no-store, no-cache, must-revalidate, max-age=0','Pragma':'no-cache','Expires':'0'})


async def vip_page(request):
    return web.FileResponse(WEBAPP_ROOT/'vip_gate.html',headers={'Cache-Control':'no-store, no-cache, must-revalidate, max-age=0','Pragma':'no-cache','Expires':'0'})


async def vip_content_page(request):
    try:
        user = _current_user(request)
        if not billing.is_vip(int(user['id'])):
            return _json_http_error(403, i18n.tr('bot.lesson_web.vip_only'))
        return web.FileResponse(WEBAPP_ROOT/'vip.html',headers={'Cache-Control':'no-store, no-cache, must-revalidate, max-age=0','Pragma':'no-cache','Expires':'0'})
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.lesson_web.vip_auth'))
    except Exception:
        config.logger.exception('[VipWebApp] content error')
        return _json_http_error(500, i18n.tr('bot.lesson_web.vip_page'))


def _vip_user(request, need_vip=True):
    user=_current_user(request)
    user_id=int(user['id'])
    if need_vip and not billing.is_vip(user_id):
        raise _VipRequired()
    return user_id


class _VipRequired(Exception):
    pass


def _vip_denied(message=None):
    return web.json_response({'ok':False,'vip':False,'error_code':'vip_required','message':message or i18n.tr('bot.lesson_web.ai_vip_only')},status=403)


def _vip_lesson_limits():
    return {'max_output_tokens':config.VIP_LESSON_MAX_OUTPUT_TOKENS,'text_timeout_ms':config.VIP_LESSON_TEXT_TIMEOUT_MS,
            'tts_timeout_ms':config.VIP_LESSON_TTS_TIMEOUT_MS,'max_gemini_calls':config.VIP_LESSON_MAX_GEMINI_CALLS,
            'keep_days':config.VIP_LESSON_KEEP_DAYS,'stale_minutes':config.VIP_LESSON_STALE_MINUTES}


def _vip_context_payload(row,d,prompt,personal,how=''):
    return {'ok':True,'job_id':row['job_id'],'level':row['level'],'status':row['status'],'topic':row.get('topic') or '',
            'reused':bool(how),'reuse_reason':how,'resumed':how=='resumed','attempts':int(row.get('attempts') or 0),
            'context':{'place':d.get('place') or '','situation':d.get('situation') or '','theme':d.get('theme') or '','open_context':bool(d.get('open_context'))},
            'prompt':prompt,'personal':personal,
            'models':_lesson_models('text'),'tts_models':_lesson_models('tts'),'tts_voices':list(config.GEMINI_TTS_VOICES),
            'tts_voice_catalog':voice_catalog.public_catalog(),
            'image_model':config.CLOUDFLARE_IMAGE_MODEL,'limits':_vip_lesson_limits()}


def _lesson_models(category):
    fallback=list(config.GEMINI_TEXT_MODELS if category=='text' else config.GEMINI_TTS_MODELS)
    try:
        from system import model_registry
        cat,profile=model_registry.feature_profile('lesson_create' if category=='text' else 'lesson_tts')
        return model_registry.pick(cat,profile) or fallback
    except Exception:
        return fallback


def _vip_result_payload(row,include_lesson=True):
    job=vip_lesson.public_job(row)
    out={'ok':True,'job_id':row['job_id'],'status':row['status'],'job':job,'image_status':job['image_status'],
         'image_url':('/api/vip/lesson/image?job_id='+row['job_id']) if job['image_status']=='READY' and vip_lesson.image_file(row) else '',
         'image_mime':row.get('image_mime') or 'image/png','image_error':job['image_error'],'keep_days':config.VIP_LESSON_KEEP_DAYS}
    if include_lesson:
        try: out['lesson']=json.loads(row.get('lesson_json') or 'null')
        except Exception: out['lesson']=None
        try: out['repaired']=json.loads(row.get('warnings_json') or '[]')
        except Exception: out['repaired']=[]
    return out


async def vip_lesson_context(request):
    try:
        user_id=_vip_user(request)
        try: body=await request.json()
        except Exception: body={}
        if not isinstance(body,dict): body={}
        topic=str(body.get('topic') or '').strip()[:160]
        request_id=re.sub(r'[^0-9A-Za-z_\-]','',str(body.get('client_request_id') or ''))[:80]
        resume_job_id=str(body.get('resume_job_id') or '').strip()[:120]
        try: vip_lesson.cleanup()
        except Exception as exc: config.logger.warning('[VipLesson] cleanup skipped: %s',exc)
        await _refresh_voice_catalog()
        try:
            brief=await asyncio.to_thread(teacher.lesson_brief,user_id)
        except Exception:
            brief=None
        personal=_personal_summary(brief)
        existing,how=vip_lesson.find_reusable(user_id,topic,request_id,resume_job_id)
        if existing and vip_lesson.has_lesson(existing):
            out=_vip_result_payload(existing); out.update({'already_done':True,'reused':True,'reuse_reason':how})
            return web.json_response(out)
        if existing and str(existing.get('prompt_text') or '').strip():
            try: d=json.loads(existing.get('context_json') or '{}')
            except Exception: d={}
            vip_lesson.update_job(user_id,existing['job_id'],status='PENDING' if existing['status']=='FAILED' else existing['status'])
            existing=vip_lesson.get_job(user_id,existing['job_id'])
            config.logger.info('[VipLesson][Context] user=%s job=%s reused (%s)',user_id,existing['job_id'],how)
            return web.json_response(_vip_context_payload(existing,d,existing['prompt_text'],personal,how))
        student=learner.get_student(user_id) or {}
        level=str(student.get('level') or 'A2').upper()
        if level not in lesson_factory.LEVELS: level='A2'
        prior=vip_lesson.recent_lessons(user_id)
        d,prompt=_lesson_prompt_for_vip(level,topic,user_id,brief,prior)
        job_id=vip_lesson.create_job(user_id,level,topic,d,prompt,request_id)
        row=vip_lesson.get_job(user_id,job_id)
        config.logger.info('[VipLesson][Context] user=%s job=%s level=%s topic=%r open=%s prior=%d',user_id,job_id,level,topic,bool(d.get('open_context')),len(prior))
        return web.json_response(_vip_context_payload(row,d,prompt,personal))
    except _VipRequired:
        return _vip_denied()
    except web.HTTPException as exc:
        return _json_http_error(exc.status,exc.text or i18n.tr('bot.lesson_web.auth_fail'))
    except Exception as exc:
        config.logger.exception('[VipLesson] context error: %s',exc)
        return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.prepare_fail')},status=500)


async def vip_lesson_status(request):
    try:
        user_id=_vip_user(request,need_vip=False)
        job_id=str(request.query.get('job_id') or '').strip()
        if not job_id:
            return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.missing_job')},status=400)
        row=vip_lesson.get_job(user_id,job_id)
        if not row:
            return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.job_missing')},status=404)
        return web.json_response({'ok':True,'job':vip_lesson.public_job(row)})
    except web.HTTPException as exc:
        return _json_http_error(exc.status,exc.text or i18n.tr('bot.lesson_web.auth_fail'))
    except Exception as exc:
        config.logger.exception('[VipLesson] status error: %s',exc)
        return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.status_read')},status=500)


async def vip_lesson_stage(request):
    try:
        user_id=_vip_user(request)
        try: body=await request.json()
        except Exception: body={}
        job_id=str(body.get('job_id') or '').strip()
        stage=str(body.get('stage') or '').strip().upper()
        row=vip_lesson.get_job(user_id,job_id) if job_id else None
        if not row:
            return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.job_missing')},status=404)
        if stage not in ('GENERATING','FAILED'):
            return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.bad_status')},status=400)
        if vip_lesson.has_lesson(row) or row['status'] in ('VALIDATING','GENERATING_IMAGE','DONE'):
            return web.json_response({'ok':True,'job':vip_lesson.public_job(row),'ignored':True})
        fields={'status':stage,'model':str(body.get('model') or row.get('model') or '')[:80]}
        if stage=='FAILED':
            fields['error']=vip_lesson.clean_text(body.get('error') or 'unknown')
            fields['failed_step']=re.sub(r'[^a-z_]','',str(body.get('failed_step') or 'generate').lower())[:24] or 'generate'
            config.logger.warning('[VipLesson][Failed] user=%s job=%s step=%s error=%s',user_id,job_id,fields['failed_step'],fields['error'])
        else:
            fields['error']=''; fields['failed_step']=''
        vip_lesson.update_job(user_id,job_id,**fields)
        return web.json_response({'ok':True,'job':vip_lesson.public_job(vip_lesson.get_job(user_id,job_id))})
    except _VipRequired:
        return _vip_denied(i18n.tr('bot.lesson_web.vip_inactive'))
    except web.HTTPException as exc:
        return _json_http_error(exc.status,exc.text or i18n.tr('bot.lesson_web.auth_fail'))
    except Exception as exc:
        config.logger.exception('[VipLesson] stage error: %s',exc)
        return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.status_update')},status=500)


async def _vip_generate_image(user_id,job_id,prompt):
    vip_lesson.update_job(user_id,job_id,status='GENERATING_IMAGE',image_status='GENERATING',image_prompt=prompt[:8000],image_error='')
    last=i18n.tr('bot.lesson_web.img_none')
    for attempt in (1,2):
        try:
            raw=await asyncio.wait_for(asyncio.to_thread(image_service.generate_image,prompt),timeout=config.VIP_LESSON_IMAGE_TIMEOUT_SEC)
            mime,ext=vip_lesson.check_image(raw)
            path=await asyncio.to_thread(vip_lesson.save_image,user_id,job_id,raw,ext)
            vip_lesson.update_job(user_id,job_id,status='DONE',image_status='READY',image_path=path,image_mime=mime,image_error='')
            config.logger.info('[VipLesson][Image] user=%s job=%s ready %s %d bytes (attempt %d)',user_id,job_id,mime,len(raw),attempt)
            return True,''
        except asyncio.TimeoutError:
            last=i18n.tr('bot.lesson_web.img_timeout', sec=config.VIP_LESSON_IMAGE_TIMEOUT_SEC)
            config.logger.warning('[VipLesson][Image] timeout user=%s job=%s',user_id,job_id)
            break
        except ValueError as exc:
            last=str(exc)
            config.logger.warning('[VipLesson][Image] invalid image user=%s job=%s attempt=%d: %s',user_id,job_id,attempt,exc)
        except Exception as exc:
            text=vip_lesson.clean_text(exc,240)
            config.logger.warning('[VipLesson][Image] failed user=%s job=%s attempt=%d: %s',user_id,job_id,attempt,text)
            if 'CLOUDFLARE_API_TOKEN' in str(exc):
                last=i18n.tr('bot.lesson_web.img_not_configured')
                break
            last=i18n.tr('bot.lesson_web.img_service', e=text)
            if re.search(r'HTTP (400|401|403)',str(exc)):
                break
        await asyncio.sleep(1.5)
    vip_lesson.update_job(user_id,job_id,status='DONE',image_status='FAILED',image_error=vip_lesson.clean_text(last,300))
    return False,last


async def _vip_image_data_url(row):
    path=vip_lesson.image_file(row)
    if not path: return ''
    raw=await asyncio.to_thread(path.read_bytes)
    return 'data:%s;base64,%s' % (row.get('image_mime') or 'image/png',base64.b64encode(raw).decode('ascii'))


async def vip_lesson_submit(request):
    try:
        user_id=_vip_user(request)
        body=await request.json()
        if not isinstance(body,dict): body={}
        job_id=str(body.get('job_id') or '').strip()
        data=body.get('lesson')
        model=str(body.get('model') or '')[:80]
        image_prompt=str(body.get('image_prompt') or '').strip()[:8000]
        defer_image=bool(body.get('defer_image'))
        if not job_id or not isinstance(data,dict):
            return web.json_response({'ok':False,'error_code':'bad_request','message':i18n.tr('bot.lesson_web.bad_job_data')},status=400)
        async with _vip_job_lock(job_id):
            return await _vip_lesson_submit_locked(user_id,job_id,data,model,image_prompt,defer_image)
    except _VipRequired:
        return _vip_denied(i18n.tr('bot.lesson_web.vip_inactive'))
    except web.HTTPException as exc:
        return _json_http_error(exc.status,exc.text or i18n.tr('bot.lesson_web.auth_fail'))
    except Exception as exc:
        config.logger.exception('[VipLesson] submit error: %s',exc)
        return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.submit_fail')},status=500)


async def _vip_lesson_submit_locked(user_id,job_id,data,model,image_prompt,defer_image):
    row=vip_lesson.get_job(user_id,job_id)
    if not row:
        return web.json_response({'ok':False,'error_code':'job_not_found','message':i18n.tr('bot.lesson_web.job_gone')},status=404)
    if not vip_lesson.has_lesson(row):
        if row['status'] not in vip_lesson.SUBMITTABLE:
            return web.json_response({'ok':False,'error_code':'bad_state','message':i18n.tr('bot.lesson_web.job_state', status=row["status"])},status=409)
        if int(row.get('attempts') or 0)>=vip_lesson.MAX_SUBMIT_ATTEMPTS:
            return web.json_response({'ok':False,'error_code':'job_exhausted','retryable':False,'message':i18n.tr('bot.lesson_web.job_exhausted')},status=409)
        try: d=json.loads(row.get('context_json') or '{}')
        except Exception: d={}
        if not isinstance(d,dict): d={}
        d['level']=str(row.get('level') or d.get('level') or 'A2').upper()
        if not d.get('place_id') and not d.get('open_context'):
            d['open_context']=True
        attempts=int(row.get('attempts') or 0)+1
        vip_lesson.update_job(user_id,job_id,status='VALIDATING',attempts=attempts,model=model)
        ok,reason,lesson,repaired=await asyncio.to_thread(vip_lesson.repair_and_validate,data,d)
        if ok:
            prior=[r for r in vip_lesson.recent_lessons(user_id,30)]
            similarity=await asyncio.to_thread(vip_lesson.duplicate_of_previous,lesson,prior)
            if similarity>=vip_lesson.DUPLICATE_SIMILARITY:
                ok,reason=False,f'duplicate_of_previous:{similarity:.2f}'
        if not ok:
            left=max(0,vip_lesson.MAX_SUBMIT_ATTEMPTS-attempts)
            vip_lesson.update_job(user_id,job_id,status='FAILED',failed_step='validate',error=vip_lesson.clean_text(reason))
            config.logger.warning('[VipLesson][Validate] rejected user=%s job=%s level=%s reason=%s attempt=%d',user_id,job_id,d['level'],reason,attempts)
            return web.json_response({'ok':False,'error_code':'validation_failed','reason':reason,'retryable':left>0,'attempts_left':left,
                                      'message':i18n.tr('bot.lesson_web.rejected', reason=vip_lesson.reason_text(reason))},status=422)
        vip_lesson.update_job(user_id,job_id,status='GENERATING_IMAGE',lesson_json=json.dumps(lesson,ensure_ascii=False,separators=(',',':')),
                              title=str(lesson.get('title') or '')[:200],model=model,error='',failed_step='',image_status='NONE',
                              warnings_json=json.dumps(repaired,ensure_ascii=False),image_prompt=image_prompt)
        config.logger.info('[VipLesson][Saved] user=%s job=%s level=%s repaired=%s',user_id,job_id,d['level'],','.join(repaired) or '-')
        row=vip_lesson.get_job(user_id,job_id)
    else:
        lesson=json.loads(row['lesson_json'])
    if not defer_image and row.get('image_status')!='READY':
        prompt=image_prompt or str(row.get('image_prompt') or '').strip() or vip_lesson.fallback_image_prompt(lesson)
        await _vip_generate_image(user_id,job_id,prompt)
        row=vip_lesson.get_job(user_id,job_id)
    out=_vip_result_payload(row)
    if not defer_image:
        out['image_data']=await _vip_image_data_url(row) if row.get('image_status')=='READY' else ''
        out['local_only']=False
    out['message']=i18n.tr('bot.lesson_web.saved_ok') if row.get('image_status')!='FAILED' else i18n.tr('bot.lesson_web.saved_noimg')
    return web.json_response(out)


async def vip_lesson_image_create(request):
    try:
        user_id=_vip_user(request)
        try: body=await request.json()
        except Exception: body={}
        job_id=str(body.get('job_id') or '').strip()
        row=vip_lesson.get_job(user_id,job_id) if job_id else None
        if not row:
            return web.json_response({'ok':False,'error_code':'job_not_found','message':i18n.tr('bot.lesson_web.not_on_server')},status=404)
        if not vip_lesson.has_lesson(row):
            return web.json_response({'ok':False,'error_code':'no_lesson','message':i18n.tr('bot.lesson_web.no_lesson_img')},status=409)
        async with _vip_job_lock(job_id):
            row=vip_lesson.get_job(user_id,job_id)
            if not row:
                return web.json_response({'ok':False,'error_code':'job_not_found','message':i18n.tr('bot.lesson_web.not_on_server')},status=404)
            if row.get('image_status')=='READY' and vip_lesson.image_file(row) and not body.get('force'):
                return web.json_response(_vip_result_payload(row,include_lesson=False))
            lesson=json.loads(row['lesson_json'])
            prompt=str(body.get('image_prompt') or '').strip()[:8000] or str(row.get('image_prompt') or '').strip() or vip_lesson.fallback_image_prompt(lesson)
            ok,error=await _vip_generate_image(user_id,job_id,prompt)
            row=vip_lesson.get_job(user_id,job_id)
            out=_vip_result_payload(row,include_lesson=False)
            if not ok:
                out.update({'ok':False,'error_code':'image_failed','retryable':True,'message':error})
                return web.json_response(out,status=502)
            return web.json_response(out)
    except _VipRequired:
        return _vip_denied(i18n.tr('bot.lesson_web.vip_inactive'))
    except web.HTTPException as exc:
        return _json_http_error(exc.status,exc.text or i18n.tr('bot.lesson_web.auth_fail'))
    except Exception as exc:
        config.logger.exception('[VipLesson] image error: %s',exc)
        return web.json_response({'ok':False,'error_code':'image_failed','retryable':True,'message':i18n.tr('bot.lesson_web.img_now')},status=500)


async def vip_lesson_image_get(request):
    try:
        user_id=_vip_user(request)
        row=vip_lesson.get_job(user_id,str(request.query.get('job_id') or '').strip())
        path=vip_lesson.image_file(row) if row else None
        if not path:
            return _json_http_error(404,i18n.tr('bot.lesson_web.no_image'))
        return web.FileResponse(path,headers={'Content-Type':row.get('image_mime') or 'image/png','Cache-Control':'private, max-age=3600','X-Content-Type-Options':'nosniff'})
    except _VipRequired:
        return _vip_denied(i18n.tr('bot.lesson_web.vip_inactive'))
    except web.HTTPException as exc:
        return _json_http_error(exc.status,exc.text or i18n.tr('bot.lesson_web.auth_fail'))
    except Exception as exc:
        config.logger.exception('[VipLesson] image get error: %s',exc)
        return _json_http_error(500,i18n.tr('bot.lesson_web.img_load'))


async def vip_lesson_result(request):
    try:
        user_id=_vip_user(request)
        row=vip_lesson.get_job(user_id,str(request.query.get('job_id') or '').strip())
        if not row:
            return web.json_response({'ok':False,'error_code':'job_not_found','message':i18n.tr('bot.lesson_web.not_on_server')},status=404)
        if not vip_lesson.has_lesson(row):
            return web.json_response({'ok':False,'error_code':'no_lesson','job':vip_lesson.public_job(row),'message':i18n.tr('bot.lesson_web.not_finished')},status=409)
        return web.json_response(_vip_result_payload(row))
    except _VipRequired:
        return _vip_denied(i18n.tr('bot.lesson_web.vip_inactive'))
    except web.HTTPException as exc:
        return _json_http_error(exc.status,exc.text or i18n.tr('bot.lesson_web.auth_fail'))
    except Exception as exc:
        config.logger.exception('[VipLesson] result error: %s',exc)
        return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.read_fail')},status=500)


async def vip_lesson_jobs(request):
    try:
        user_id=_vip_user(request)
        try: vip_lesson.cleanup()
        except Exception as exc: config.logger.warning('[VipLesson] cleanup skipped: %s',exc)
        return web.json_response({'ok':True,'jobs':vip_lesson.list_jobs(user_id),'limits':_vip_lesson_limits()})
    except _VipRequired:
        return _vip_denied(i18n.tr('bot.lesson_web.vip_inactive'))
    except web.HTTPException as exc:
        return _json_http_error(exc.status,exc.text or i18n.tr('bot.lesson_web.auth_fail'))
    except Exception as exc:
        config.logger.exception('[VipLesson] jobs error: %s',exc)
        return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.list_fail')},status=500)


async def _refresh_voice_catalog():
    try:
        await asyncio.to_thread(voice_catalog.refresh)
    except Exception as exc:
        config.logger.warning('[VoiceCatalog] refresh skipped: %s',exc)


async def vip_lesson_config(request):
    try:
        _vip_user(request)
        await _refresh_voice_catalog()
        return web.json_response({'ok':True,'models':_lesson_models('text'),'tts_models':_lesson_models('tts'),
                                  'tts_voices':list(config.GEMINI_TTS_VOICES),'tts_voice_catalog':voice_catalog.public_catalog(),'image_model':config.CLOUDFLARE_IMAGE_MODEL,'limits':_vip_lesson_limits()})
    except _VipRequired:
        return _vip_denied(i18n.tr('bot.lesson_web.vip_inactive'))
    except web.HTTPException as exc:
        return _json_http_error(exc.status,exc.text or i18n.tr('bot.lesson_web.auth_fail'))


async def vip_lesson_delete(request):
    try:
        user_id=_vip_user(request,need_vip=False)
        try: body=await request.json()
        except Exception: body={}
        job_id=str(body.get('job_id') or '').strip()
        if not job_id:
            return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.missing_job')},status=400)
        deleted=vip_lesson.delete_job(user_id,job_id)
        return web.json_response({'ok':True,'deleted':bool(deleted)})
    except web.HTTPException as exc:
        return _json_http_error(exc.status,exc.text or i18n.tr('bot.lesson_web.auth_fail'))
    except Exception as exc:
        config.logger.exception('[VipLesson] delete error: %s',exc)
        return web.json_response({'ok':False,'message':i18n.tr('bot.lesson_web.delete_fail')},status=500)


TIMELINE_MAX_SEGMENTS = 2000


def _clean_timeline(raw):
    if not isinstance(raw, dict):
        raise ValueError(i18n.tr('bot.lesson_web.timeline_missing'))
    segs = raw.get('segments')
    if not isinstance(segs, list) or len(segs) > TIMELINE_MAX_SEGMENTS:
        raise ValueError(i18n.tr('bot.lesson_web.timeline_invalid', part='segments'))
    for sg in segs:
        if not isinstance(sg, dict) or not isinstance(sg.get('id'), str):
            raise ValueError(i18n.tr('bot.lesson_web.timeline_invalid', part='segments.id'))
    try:
        version = int(raw.get('audio_timeline_version') or 0)
    except (TypeError, ValueError):
        version = 0
    if version < 1:
        raise ValueError(i18n.tr('bot.lesson_web.timeline_invalid', part='version'))
    return raw


async def lesson_timeline_save(request):
    try:
        user = _current_user(request)
        if not billing.is_vip(int(user['id'])):
            return _json_http_error(403, i18n.tr('bot.lesson_web.vip_only'))
        lesson_id = int(request.match_info['lesson_id'])
        shared = learner.get_shared_lesson(lesson_id)
        if not shared or str(shared.get('status') or '').lower() != 'published':
            return _json_http_error(404, i18n.tr('bot.lesson_web.not_in_library'))
        if _shared_main_audio(shared) is None:
            return _json_http_error(409, i18n.tr('bot.lesson_web.timeline_not_shared'))
        try:
            body = await request.json()
        except Exception:
            body = {}
        try:
            timeline = _clean_timeline((body or {}).get('timeline'))
        except ValueError as exc:
            return _json_http_error(400, str(exc))
        saved = learner.save_shared_lesson_timeline(lesson_id, timeline)
        return web.json_response({'ok': bool(saved), 'lesson_id': lesson_id,
                                  'alignment_status': timeline.get('alignment_status'),
                                  'transcribe_status': timeline.get('transcribe_status')})
    except web.HTTPException as exc:
        return _json_http_error(exc.status, exc.text or i18n.tr('bot.lesson_web.timeline_save'))
    except Exception as exc:
        config.logger.exception('[VipWebApp] timeline save error: %s', exc)
        return _json_http_error(500, i18n.tr('bot.lesson_web.timeline_save'))


def add_routes(app):
    app.router.add_get('/webapp/api-key', api_key_page)
    app.router.add_get('/webapp/voice', voice_page)
    app.router.add_get('/webapp/translator', translator_page)
    app.router.add_get('/webapp/live-translator.js', live_translator_script)
    app.router.add_get('/webapp/live-interpreter.js', live_interpreter_script)
    app.router.add_get('/api/vip/translator/config', translator_config_api)
    app.router.add_post('/api/vip/translator/start', translator_start_api)
    app.router.add_post('/api/vip/translator/end', translator_end_api)
    app.router.add_get('/api/vip/translator/history', translator_history_api)
    app.router.add_post('/api/vip/translator/history', translator_history_api)
    app.router.add_get('/webapp/taobai', taobai_page)
    app.router.add_get('/webapp/exam', lambda request: web.FileResponse(WEBAPP_ROOT/'exam.html',headers={'Cache-Control':'no-store, no-cache, must-revalidate, max-age=0'}))
    app.router.add_get('/webapp/grammar', lambda request: web.FileResponse(WEBAPP_ROOT/'grammar.html',headers={'Cache-Control':'no-store, no-cache, must-revalidate, max-age=0'}))
    app.router.add_get('/webapp/hoc-homnay', lambda request: web.FileResponse(WEBAPP_ROOT/'hoc_homnay.html',headers={'Cache-Control':'no-store, no-cache, must-revalidate, max-age=0','Pragma':'no-cache','Expires':'0'}))
    app.router.add_get('/api/vip/lesson/library', vip_lesson_library)
    app.router.add_get('/api/vip/lesson/library/{lesson_id}', vip_lesson_library_detail)
    app.router.add_get('/api/vip/lesson/library/{lesson_id}/asset/{asset}', vip_lesson_library_asset)
    app.router.add_post('/api/lesson/{lesson_id}/timeline', lesson_timeline_save)
    app.router.add_get('/webapp/vip', vip_page)
    app.router.add_get('/webapp/vip-content', vip_content_page)
    app.router.add_get('/api/vip/access', vip_access)
    app.router.add_get('/api/vip/learning/context', vip_learning_context)
    app.router.add_post('/api/vip/teacher/live', vip_teacher_live)
    app.router.add_post('/api/vip/teacher/progress', vip_teacher_progress)
    app.router.add_post('/api/vip/teacher/tool', vip_teacher_tool)
    app.router.add_post('/api/vip/teacher/live/setup', vip_teacher_live_setup)
    app.router.add_post('/api/vip/teacher/live/end', vip_teacher_live_end)
    app.router.add_post('/api/vip/teacher/session/analysis', vip_teacher_session_analysis)
    app.router.add_post('/api/vip/teacher/instruction', vip_teacher_instruction)
    app.router.add_get('/webapp/live-teacher.js', live_teacher_script)
    app.router.add_post('/api/vip/lesson/context', vip_lesson_context)
    app.router.add_post('/api/vip/lesson/submit', vip_lesson_submit)
    app.router.add_get('/api/vip/lesson/status', vip_lesson_status)
    app.router.add_get('/webapp/vip-lesson-core.js', vip_lesson_core_script)
    app.router.add_get('/webapp/lesson-view.js', lambda request: web.FileResponse(WEBAPP_ROOT/'lesson_view.js',headers={'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'no-store, no-cache, must-revalidate, max-age=0'}))
    app.router.add_get('/webapp/lesson-view.css', lambda request: web.FileResponse(WEBAPP_ROOT/'lesson_view.css',headers={'Content-Type':'text/css; charset=utf-8','Cache-Control':'no-store, no-cache, must-revalidate, max-age=0'}))
    app.router.add_post('/api/vip/lesson/stage', vip_lesson_stage)
    app.router.add_post('/api/vip/lesson/image', vip_lesson_image_create)
    app.router.add_get('/api/vip/lesson/image', vip_lesson_image_get)
    app.router.add_get('/api/vip/lesson/result', vip_lesson_result)
    app.router.add_get('/api/vip/lesson/jobs', vip_lesson_jobs)
    app.router.add_get('/api/vip/lesson/config', vip_lesson_config)
    app.router.add_post('/api/vip/lesson/delete', vip_lesson_delete)
    from system import vocab6000_web
    vocab6000_web.add_routes(app)
    from system import learning_hub_web
    learning_hub_web.add_routes(app)
    from system import practice_web
    practice_web.add_routes(app)
    from system import community_web
    community_web.add_routes(app)
    from system import career_english_web
    career_english_web.add_routes(app)
