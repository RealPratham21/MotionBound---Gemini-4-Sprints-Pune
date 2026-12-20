import type { BanterDisplayState } from '../game/banter/types';

export interface BanterBarProps {
  banter: BanterDisplayState;
  bgmMuted: boolean;
  sfxMuted: boolean;
  onToggleMute: () => void;
  onToggleBgmMute: () => void;
  onToggleSfxMute: () => void;
}

function getStatusBadge(status: BanterDisplayState['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'gemini-live-voice':
      return { label: 'GEMINI LIVE · VOICE', className: 'live-voice' };
    case 'gemini-live-text':
      return { label: 'GEMINI LIVE · TEXT', className: 'live-text' };
    case 'ai-ready':
      return { label: 'GEMINI READY', className: 'ready' };
    case 'local-fallback':
      return { label: 'LOCAL FALLBACK', className: 'fallback' };
    case 'offline':
      return { label: 'AI OFFLINE', className: 'offline' };
    default:
      return { label: 'CHECKING AI…', className: 'checking' };
  }
}

export function BanterBar({
  banter,
  bgmMuted,
  sfxMuted,
  onToggleMute,
  onToggleBgmMute,
  onToggleSfxMute,
}: BanterBarProps) {
  const badge = getStatusBadge(banter.status);

  return (
    <section className="banter-bar" aria-live="polite" aria-label="Rival Banter">
      <div className="banter-speaker-col">
        <span
          className={`banter-speaker-tag ${banter.isSpeaking ? 'speaking' : ''}`}
        >
          <span className="banter-dot" aria-hidden="true" />
          {banter.speaker}
        </span>
        {banter.isLoading && (
          <span className="banter-loading">COOKING…</span>
        )}
      </div>

      <div className="banter-text-col">
        <p className="banter-dialogue">“{banter.dialogue}”</p>
        <div className="banter-submeta">
          {banter.style && (
            <span className="banter-style-tag">{banter.style}</span>
          )}
          {banter.detailNote && (
            <span className="banter-note">{banter.detailNote}</span>
          )}
          {banter.latencyMs !== null && banter.status.startsWith('gemini-live') && (
            <span className="banter-latency">{banter.latencyMs} ms</span>
          )}
        </div>
      </div>

      <div className="banter-controls-col">
        <span
          className={`ai-status-pill ${badge.className}`}
          title={banter.modelLabel ?? undefined}
        >
          {badge.label}
        </span>
        <button
          type="button"
          className={`btn ghost banter-mute-btn ${bgmMuted ? 'muted' : ''}`}
          onClick={onToggleBgmMute}
          aria-pressed={bgmMuted}
        >
          {bgmMuted ? 'Music: Off' : 'Music: On'}
        </button>
        <button
          type="button"
          className={`btn ghost banter-mute-btn ${sfxMuted ? 'muted' : ''}`}
          onClick={onToggleSfxMute}
          aria-pressed={sfxMuted}
        >
          {sfxMuted ? 'SFX: Off' : 'SFX: On'}
        </button>
        <button
          type="button"
          className={`btn ghost banter-mute-btn ${banter.isMuted ? 'muted' : ''}`}
          onClick={onToggleMute}
          aria-pressed={banter.isMuted}
        >
          {banter.isMuted ? 'Voice: Muted' : 'Voice: On'}
        </button>
      </div>
    </section>
  );
}
