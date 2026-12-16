from __future__ import annotations

import array
import asyncio
import io
import random
import sys
import wave

from system import tts, voice_catalog

GENDERS = ('male', 'female')
LANGUAGE = 'en-US'
GAP_MS = 450
MAX_GROUP_CHARS = 7000
MAX_REQUESTS = 4
CHARS_PER_SECOND = 14.0
WINDOW_MS = 10
MIN_GAP_WINDOWS = 8
PLAUSIBLE_RATIO = (0.3, 3.2)


class AudioError(RuntimeError):

    def __init__(self, code, detail=''):
        super().__init__(code)
        self.code = code
        self.detail = detail


def _gs(value):
    return str(value if value is not None else '').strip()


def cast_voices(lesson_key, characters, previous=None, catalog=None):
    pools = voice_catalog.eligible(catalog or voice_catalog.current())
    prev = previous if isinstance(previous, dict) else {}
    out = {}
    used = set()
    for c in characters:
        v = prev.get(c['character_id'])
        if c['gender'] in GENDERS and v in pools[c['gender']] and v not in used:
            out[c['character_id']] = v
            used.add(v)
    for c in characters:
        cid, g = c['character_id'], c['gender']
        if cid in out:
            continue
        if g not in GENDERS or not pools[g]:
            raise AudioError('no_voice', f'{cid}:{g}')
        free = sorted(v for v in pools[g] if v not in used) or sorted(pools[g])
        out[cid] = random.Random(f'{lesson_key}:{cid}:{g}').choice(free)
        used.add(out[cid])
    return out


def _speaker_turns(scene, voice_of):
    return [{'id': t['id'], 'text': _gs(t['text']), 'character_id': t['character_id'], 'voice': voice_of[t['character_id']],
             'section': scene['section']} for t in scene['turns'] if _gs(t.get('text'))]


def build_groups(scenes, cast):
    pair_groups = []
    singles = []
    for sc in scenes:
        turns = _speaker_turns(sc, cast)
        voices = sorted({t['voice'] for t in turns})
        if not turns or len(voices) > 2:
            raise AudioError('cast', sc.get('section', ''))
        if len(voices) == 2:
            target = next((g for g in pair_groups if g['voices'] == voices and g['chars'] + sum(len(t['text']) for t in turns) <= MAX_GROUP_CHARS), None)
            if target is None:
                target = {'voices': voices, 'turns': [], 'chars': 0}
                pair_groups.append(target)
            target['turns'].extend(turns)
            target['chars'] += sum(len(t['text']) for t in turns)
        else:
            singles.append((voices[0], turns))
    single_groups = []
    for voice, turns in singles:
        host = next((g for g in pair_groups if voice in g['voices'] and g['chars'] + sum(len(t['text']) for t in turns) <= MAX_GROUP_CHARS), None)
        if host is None:
            host = next((g for g in single_groups if g['voices'] == [voice] and g['chars'] + sum(len(t['text']) for t in turns) <= MAX_GROUP_CHARS), None)
        if host is None:
            host = {'voices': [voice], 'turns': [], 'chars': 0}
            single_groups.append(host)
        host['turns'].extend(turns)
        host['chars'] += sum(len(t['text']) for t in turns)
    groups = pair_groups + single_groups
    if len(groups) > MAX_REQUESTS:
        raise AudioError('too_many_requests', str(len(groups)))
    return groups


def plan_for(group):
    tags = {v: f'S{i + 1}' for i, v in enumerate(group['voices'])}
    turns = [{'text': t['text'], 'speaker': tags[t['voice']], 'style': ''} for t in group['turns']]
    speakers = [{'speaker': tags[v], 'voice': v} for v in group['voices']]
    if len(speakers) == 2:
        return {'mode': 'multi', 'speakers': speakers, 'voice': '', 'turns': turns, 'voice_identities': 2}
    return {'mode': 'single', 'speakers': speakers, 'voice': group['voices'][0], 'turns': turns, 'voice_identities': 1}


def read_wav(data):
    with wave.open(io.BytesIO(data)) as w:
        return {'channels': w.getnchannels(), 'width': w.getsampwidth(), 'rate': w.getframerate(), 'frames': w.readframes(w.getnframes())}


def write_wav(frames, channels, width, rate):
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        w.setnchannels(channels)
        w.setsampwidth(width)
        w.setframerate(rate)
        w.writeframes(frames)
    return buf.getvalue()


def _peaks(frames, rate, channels, width):
    if width != 2:
        raise AudioError('format', str(width))
    samples = array.array('h')
    usable = len(frames) - (len(frames) % 2)
    samples.frombytes(frames[:usable])
    if sys.byteorder == 'big':
        samples.byteswap()
    step = max(1, channels)
    mono = samples[::step] if step > 1 else samples
    win = max(1, rate * WINDOW_MS // 1000)
    out = []
    for i in range(0, len(mono), win):
        chunk = mono[i:i + win:3]
        out.append(max(max(chunk), -min(chunk)) if chunk else 0)
    return out


def _threshold(peaks):
    loud = sorted(p for p in peaks if p > 0)
    if not loud:
        return 1
    ref = loud[int(len(loud) * 0.9)]
    return max(120, int(ref * 0.06))


def _voiced_span(peaks, thr):
    first = next((i for i, p in enumerate(peaks) if p >= thr), None)
    if first is None:
        return None
    last = max(i for i, p in enumerate(peaks) if p >= thr)
    return first, last + 1


def _gaps(peaks, thr, span):
    gaps = []
    run = None
    for i in range(span[0], span[1]):
        if peaks[i] < thr:
            run = i if run is None else run
        elif run is not None:
            if i - run >= MIN_GAP_WINDOWS:
                gaps.append((run, i))
            run = None
    return gaps


def _estimate(texts, span):
    weights = [max(1.0, len(t) + 2.0 * sum(t.count(c) for c in ',;:.!?')) for t in texts]
    total = sum(weights)
    start, end = span
    bounds = []
    at = float(start)
    for w in weights:
        nxt = at + (end - start) * w / total
        bounds.append((int(round(at)), int(round(nxt))))
        at = nxt
    return bounds


def _plausible(texts, bounds):
    ratios = []
    for t, (a, b) in zip(texts, bounds):
        dur = (b - a) * WINDOW_MS / 1000.0
        if dur <= 0:
            return False
        ratios.append(dur / max(1.0, len(t) / CHARS_PER_SECOND))
    ordered = sorted(ratios)
    mid = ordered[len(ordered) // 2]
    return all(PLAUSIBLE_RATIO[0] * mid <= r <= PLAUSIBLE_RATIO[1] * mid for r in ratios)


def align(frames, rate, channels, width, texts):
    peaks = _peaks(frames, rate, channels, width)
    thr = _threshold(peaks)
    span = _voiced_span(peaks, thr)
    total = len(peaks)
    if span is None or not texts:
        return [(0, total)] * len(texts), 'estimated', total
    if len(texts) == 1:
        return [span], 'silence', total
    gaps = _gaps(peaks, thr, span)
    if len(gaps) >= len(texts) - 1:
        chosen = sorted(sorted(gaps, key=lambda g: g[0] - g[1])[:len(texts) - 1])
        bounds = []
        for k in range(len(texts)):
            a = span[0] if k == 0 else chosen[k - 1][1]
            b = span[1] if k == len(texts) - 1 else chosen[k][0]
            bounds.append((a, b))
        if _plausible(texts, bounds):
            return bounds, 'silence', total
    return _estimate(texts, span), 'estimated', total


async def _default_synth(plan, language):
    return await asyncio.to_thread(tts.synthesize_lesson, plan, language)


async def synthesize(scenes, cast, synth=None):
    synth = synth or _default_synth
    groups = build_groups(scenes, cast)
    parts = []
    status = 'silence'
    models = set()
    for g in groups:
        wav, info = await synth(plan_for(g), LANGUAGE)
        parts.append((g, read_wav(wav)))
        models.add(str(info.get('model') or ''))
    base = parts[0][1]
    for _, p in parts:
        if (p['channels'], p['width'], p['rate']) != (base['channels'], base['width'], base['rate']):
            raise AudioError('format_mismatch')
    gap_frames = b'\x00' * (base['width'] * base['channels'] * (base['rate'] * GAP_MS // 1000))
    chunks = []
    segments = []
    offset_ms = 0
    for k, (g, p) in enumerate(parts):
        texts = [t['text'] for t in g['turns']]
        bounds, st, total = align(p['frames'], p['rate'], p['channels'], p['width'], texts)
        if st != 'silence':
            status = 'estimated'
        for t, (a, b) in zip(g['turns'], bounds):
            segments.append({'id': t['id'], 'section': t['section'], 'character_id': t['character_id'], 'voice': t['voice'],
                             'start_ms': offset_ms + a * WINDOW_MS, 'end_ms': offset_ms + b * WINDOW_MS})
        chunks.append(p['frames'])
        offset_ms += len(p['frames']) * 1000 // (p['rate'] * p['width'] * p['channels'])
        if k < len(parts) - 1:
            chunks.append(gap_frames)
            offset_ms += GAP_MS
    segments.sort(key=lambda s: s['start_ms'])
    wav = write_wav(b''.join(chunks), base['channels'], base['width'], base['rate'])
    timeline = {'version': 1, 'alignment_status': status, 'audio_duration_ms': offset_ms, 'tts_requests': len(groups),
                'segments': segments, 'voices': dict(cast), 'models': sorted(m for m in models if m)}
    return wav, timeline
