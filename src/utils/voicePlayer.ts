import type { AppLanguage } from '../types/abdm';

let activeAudio: HTMLAudioElement | null = null;

export function stopSpeaking(): void {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export async function speakSummary(
  text: string,
  language: AppLanguage,
  onDone?: () => void
): Promise<void> {
  stopSpeaking();
  const clean = text.trim();
  if (!clean) {
    onDone?.();
    return;
  }

  // Try Gemini TTS when online for natural Hindi/English voice
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean, language }),
      });
      if (res.ok) {
        const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
        if (data.audioBase64) {
          const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
          activeAudio = audio;
          audio.onended = () => {
            activeAudio = null;
            onDone?.();
          };
          audio.onerror = () => {
            activeAudio = null;
            onDone?.();
          };
          await audio.play();
          return;
        }
      }
    } catch {
      // Fallback cleanly to browser SpeechSynthesis below
    }
  }

  // Offline / fallback browser speech synthesis
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
    utter.rate = 0.95;
    utter.onend = () => onDone?.();
    utter.onerror = () => onDone?.();
    window.speechSynthesis.speak(utter);
  } else {
    onDone?.();
  }
}
