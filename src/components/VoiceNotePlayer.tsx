import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { formatDurationSeconds } from '../utils/workspaceLogic';

interface VoiceNotePlayerProps {
  audioUrl?: string;
  durationSec: number;
  waveform: number[];
  isOwn: boolean;
}

export const VoiceNotePlayer: React.FC<VoiceNotePlayerProps> = ({
  audioUrl,
  durationSec,
  waveform,
  isOwn,
}) => {
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [actualDuration, setActualDuration] = useState<number>(Math.max(1, durationSec || 1));
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const hasRealAudio = Boolean(
    audioUrl && (audioUrl.startsWith('data:audio') || audioUrl.startsWith('blob:') || audioUrl.startsWith('http'))
  );

  useEffect(() => {
    setActualDuration(Math.max(1, durationSec || 1));
  }, [durationSec]);

  useEffect(() => {
    // Cleanup previous audio element if URL changes or unmounts
    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
        audioRef.current = null;
      }
    };
  }, [audioUrl]);

  const stopFallbackTimer = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const ensureAudioElement = () => {
    if (!hasRealAudio || !audioUrl) return null;
    if (!audioRef.current) {
      const audio = new Audio(audioUrl);
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setActualDuration(Math.max(1, Math.round(audio.duration)));
        }
      };
      audio.ontimeupdate = () => {
        setElapsed(audio.currentTime);
      };
      audio.onended = () => {
        setPlaying(false);
        setElapsed(0);
        stopFallbackTimer();
      };
      audioRef.current = audio;
    }
    return audioRef.current;
  };

  const togglePlay = async () => {
    if (playing) {
      setPlaying(false);
      stopFallbackTimer();
      if (audioRef.current) {
        audioRef.current.pause();
      }
      return;
    }

    const audio = ensureAudioElement();
    if (audio) {
      try {
        if (audio.ended || audio.currentTime >= actualDuration) {
          audio.currentTime = 0;
          setElapsed(0);
        }
        await audio.play();
        setPlaying(true);
        return;
      } catch {
        // Fallback to visual timer if autoplay policy blocks audio element
      }
    }

    // Visual timer fallback when playback cannot start directly via HTMLAudioElement
    setPlaying(true);
    if (elapsed >= actualDuration) setElapsed(0);
    stopFallbackTimer();
    timerRef.current = window.setInterval(() => {
      setElapsed((prev) => {
        if (prev + 1 >= actualDuration) {
          stopFallbackTimer();
          setPlaying(false);
          return 0;
        }
        return prev + 1;
      });
    }, 1000);
  };

  const handleSeek = (barIndex: number) => {
    const ratio = waveform.length > 0 ? barIndex / waveform.length : 0;
    const targetSec = ratio * actualDuration;
    setElapsed(targetSec);
    if (audioRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
      audioRef.current.currentTime = ratio * audioRef.current.duration;
    }
  };

  const safeDuration = Math.max(1, actualDuration);
  const progressRatio = Math.min(1, elapsed / safeDuration);
  const activeBars = Math.round(progressRatio * waveform.length);

  return (
    <div
      data-testid="voice-note-player"
      data-has-audio={hasRealAudio ? 'true' : 'false'}
      className={`flex items-center gap-2.5 px-3 py-2 rounded-2xl min-w-[230px] max-w-[290px] ${
        isOwn ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-900'
      }`}
    >
      <button
        type="button"
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        onClick={() => void togglePlay()}
        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
          isOwn ? 'bg-white text-[#435DF9]' : 'bg-[#111827] text-white'
        }`}
      >
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
      </button>

      <span className="text-[11px] tabular-nums shrink-0 opacity-85">
        {formatDurationSeconds(elapsed)}
      </span>

      <div className="flex-1 flex items-center gap-[2px] h-6">
        {waveform.map((heightPct, idx) => {
          const filled = idx < activeBars;
          return (
            <button
              key={idx}
              type="button"
              tabIndex={-1}
              aria-label={`Seek voice note ${idx + 1}`}
              onClick={() => handleSeek(idx)}
              style={{ height: `${Math.max(22, Math.min(100, heightPct))}%` }}
              className={`flex-1 rounded-full transition-colors ${
                filled
                  ? isOwn
                    ? 'bg-white'
                    : 'bg-[#435DF9]'
                  : isOwn
                    ? 'bg-white/40'
                    : 'bg-slate-300'
              }`}
            />
          );
        })}
      </div>

      <span className="text-[11px] tabular-nums shrink-0 opacity-85">
        {formatDurationSeconds(safeDuration)}
      </span>
    </div>
  );
};
