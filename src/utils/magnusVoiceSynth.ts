export type MagnusVoiceMode = 'always_magnus' | 'hybrid_browser';

export interface MagnusVoiceSettings {
  voiceMode: MagnusVoiceMode; // 'always_magnus' = real Fenrir voice always (never robotic OS TTS)
  voiceName: string; // optional browser voice profile when hybrid_browser is chosen
  pitch: number; // 0.65 .. 1.25 (default 0.84 for calm baritone Magnus tone)
  rate: number; // 0.75 .. 1.35 (default 0.97)
}

export const MAGNUS_VOICE_SETTINGS_KEY = 'chesslens_magnus_voice_settings_v1';

export const DEFAULT_MAGNUS_VOICE_SETTINGS: MagnusVoiceSettings = {
  voiceMode: 'always_magnus',
  voiceName: '',
  pitch: 0.84,
  rate: 0.97,
};

export function loadMagnusVoiceSettings(): MagnusVoiceSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_MAGNUS_VOICE_SETTINGS };
  try {
    const raw = window.localStorage.getItem(MAGNUS_VOICE_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_MAGNUS_VOICE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<MagnusVoiceSettings>;
    return {
      voiceMode:
        parsed.voiceMode === 'hybrid_browser' ? 'hybrid_browser' : 'always_magnus',
      voiceName: typeof parsed.voiceName === 'string' ? parsed.voiceName : '',
      pitch:
        typeof parsed.pitch === 'number' && Number.isFinite(parsed.pitch)
          ? Math.min(1.25, Math.max(0.65, parsed.pitch))
          : DEFAULT_MAGNUS_VOICE_SETTINGS.pitch,
      rate:
        typeof parsed.rate === 'number' && Number.isFinite(parsed.rate)
          ? Math.min(1.35, Math.max(0.75, parsed.rate))
          : DEFAULT_MAGNUS_VOICE_SETTINGS.rate,
    };
  } catch {
    return { ...DEFAULT_MAGNUS_VOICE_SETTINGS };
  }
}

export function saveMagnusVoiceSettings(next: MagnusVoiceSettings): MagnusVoiceSettings {
  const safe: MagnusVoiceSettings = {
    voiceMode: next.voiceMode === 'hybrid_browser' ? 'hybrid_browser' : 'always_magnus',
    voiceName: next.voiceName.trim(),
    pitch: Math.min(1.25, Math.max(0.65, Number(next.pitch) || DEFAULT_MAGNUS_VOICE_SETTINGS.pitch)),
    rate: Math.min(1.35, Math.max(0.75, Number(next.rate) || DEFAULT_MAGNUS_VOICE_SETTINGS.rate)),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(MAGNUS_VOICE_SETTINGS_KEY, JSON.stringify(safe));
    } catch {
      // Ignore storage quota errors
    }
  }
  return safe;
}

/**
 * Picks the closest local browser voice to Magnus Carlsen's calm, dry Northern-European baritone.
 * Works 100% standalone offline & on GitHub Pages with zero backend dependency.
 */
export function selectBestMagnusBrowserVoice(
  voices: SpeechSynthesisVoice[],
  preferredName?: string
): SpeechSynthesisVoice | null {
  if (!voices || voices.length === 0) return null;

  if (preferredName) {
    const exact = voices.find((v) => v.name === preferredName);
    if (exact) return exact;
  }

  const scored = voices.map((v) => {
    const name = v.name.toLowerCase();
    const lang = v.lang.toLowerCase();
    let score = 0;

    if (lang.startsWith('en-gb')) score += 45;
    else if (lang.startsWith('en-au') || lang.startsWith('en-ie') || lang.startsWith('en-no')) score += 40;
    else if (lang.startsWith('en')) score += 30;
    else if (lang.startsWith('nb') || lang.startsWith('no')) score += 20;

    // Prefer crisp calm male voices across macOS, Windows, Chrome, Android, and iOS
    if (/(google uk english male|daniel|arthur|oliver|george|ryan|guy|aaron|reed|alex|fred|male|david|mark)/i.test(name)) {
      score += 55;
    }
    if (/(natural|neural|online|enhanced|premium)/i.test(name)) {
      score += 18;
    }
    if (/(female|samantha|victoria|zira|karen|susan|tessa|moira)/i.test(name)) {
      score -= 35;
    }
    return { voice: v, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.voice ?? voices[0] ?? null;
}

export function speakAsMagnusLocal(
  text: string,
  settings?: MagnusVoiceSettings,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: () => void;
  }
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const cleaned = text.trim();
  if (!cleaned) return false;

  const activeSettings = settings ?? loadMagnusVoiceSettings();
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleaned);
    const voices = window.speechSynthesis.getVoices();
    const chosen = selectBestMagnusBrowserVoice(voices, activeSettings.voiceName);
    if (chosen) {
      utterance.voice = chosen;
      utterance.lang = chosen.lang;
    } else {
      utterance.lang = 'en-GB';
    }
    utterance.pitch = activeSettings.pitch;
    utterance.rate = activeSettings.rate;
    utterance.onstart = () => callbacks?.onStart?.();
    utterance.onend = () => callbacks?.onEnd?.();
    utterance.onerror = () => callbacks?.onError?.();
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function stopMagnusLocalSpeech(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore cancellation restrictions
  }
}
