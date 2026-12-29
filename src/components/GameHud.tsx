import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Home,
  Pause,
  Play,
  RotateCcw,
  Swords,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { COMBAT_STYLES, CombatStyleId, HudSnapshot, STYLE_ORDER } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  onStart: () => void;
  onPauseToggle: () => void;
  onRestart: () => void;
  onHome: () => void;
  onMuteToggle: () => void;
  onSelectStyle: (style: CombatStyleId) => void;
  onTouchMove: (dir: -1 | 0 | 1) => void;
  onTouchAttackDown: () => void;
  onTouchAttackUp: () => void;
  onTouchParryDown: () => void;
  onTouchParryUp: () => void;
  onTouchThrow: () => void;
  onTouchRoll: () => void;
}

function useShowTouchControls() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const update = () => {
      const coarse =
        typeof window !== 'undefined' &&
        (window.matchMedia('(pointer: coarse)').matches ||
          'ontouchstart' in window ||
          navigator.maxTouchPoints > 0 ||
          window.innerWidth < 900);
      setShow(coarse);
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return show;
}

export function GameHud({
  hud,
  onStart,
  onPauseToggle,
  onRestart,
  onHome,
  onMuteToggle,
  onSelectStyle,
  onTouchMove,
  onTouchAttackDown,
  onTouchAttackUp,
  onTouchParryDown,
  onTouchParryUp,
  onTouchThrow,
  onTouchRoll,
}: GameHudProps) {
  const showTouch = useShowTouchControls();
  const activeDef = COMBAT_STYLES[hud.activeStyle];
  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const momPct = Math.max(0, Math.min(100, hud.momentum));

  // ---------------- TITLE SCREEN ----------------
  if (hud.phase === 'TITLE') {
    return (
      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-4 sm:p-8 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
        {/* Top clean wordmark band keeping the hero silhouette wide open */}
        <header className="flex flex-col items-center text-center pt-1 sm:pt-2 drop-shadow-[0_2px_10px_rgba(7,18,38,0.72)]">
          <h1 className="font-display text-4xl sm:text-6xl font-bold tracking-tight text-white leading-none">
            Stick Master
          </h1>
          <p className="mt-2 text-xs sm:text-sm text-[#EFF6FF] max-w-md px-2 font-medium">
            Clean 1v1 rooftop training arena. Build and test each combat technique one by one.
          </p>
          {hud.bestScore > 0 && (
            <div className="mt-1.5 flex items-center gap-2 text-[11px] sm:text-xs text-[#E2E8F0]">
              <span className="font-mono-num">Best {hud.bestScore.toLocaleString()}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">Max Combo {hud.maxCombo || 0}x</span>
            </div>
          )}
        </header>

        {/* Bottom sleek control launcher */}
        <div className="pointer-events-auto mx-auto w-full max-w-[780px] hud-panel-strong rounded-md p-3.5 sm:p-5 flex flex-col gap-3 sm:gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="flex flex-col gap-1 text-[11px] sm:text-xs text-[#CBD5E1]">
              {showTouch ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    <strong className="text-[#F8FAFC]">◀ / ▶:</strong> Move
                  </span>
                  <span>
                    <strong className="text-[#F8FAFC]">Strike:</strong> Jab · Cross · Hook · Uppercut
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    <strong className="text-[#F8FAFC]">Left Click:</strong> Jab · Cross · Hook · Uppercut
                  </span>
                  <span>
                    <strong className="text-[#F8FAFC]">Move Mouse:</strong> Walk & Aim
                  </span>
                  <span>
                    <strong className="text-[#F8FAFC]">1–4 / Tab:</strong> Style
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onMuteToggle}
                aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
                className="h-11 w-11 inline-flex items-center justify-center rounded-sm border border-[#94C5FF]/20 bg-[#141A2B] text-[#E2E8F0] hover:bg-[#1E2740] transition-colors"
              >
                {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onStart}
                className="h-11 flex-1 sm:flex-initial px-6 sm:px-7 inline-flex items-center justify-center gap-2 rounded-sm bg-[#22D3EE] text-[#071019] text-sm font-bold hover:bg-[#67E8F9] active:scale-[0.98] transition-all whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                Start Fight
              </button>
            </div>
          </div>

          {/* 4-Style Progression Preview */}
          <div className="hidden sm:grid grid-cols-2 md:grid-cols-4 gap-2 pt-3 border-t border-[#94C5FF]/12 text-[11px]">
            {STYLE_ORDER.map((id) => {
              const st = COMBAT_STYLES[id];
              return (
                <div key={id} className="flex flex-col gap-0.5">
                  <div className="flex items-center gap-1.5 font-semibold" style={{ color: st.primaryColor }}>
                    <span>{st.shortName}</span>
                    <span className="font-mono-num text-[10px] text-[#94A3B8]">
                      {st.id === 'blaster' ? '100%' : `${st.minMomentum}–${st.maxMomentum}%`}
                    </span>
                  </div>
                  <div className="text-[#94A3B8] leading-snug truncate">{st.description}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ---------------- ACTIVE PLAY & OVERLAYS ----------------
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between">
      {/* Slim responsive top HUD */}
      <header className="w-full px-3 sm:px-6 pt-[max(0.65rem,env(safe-area-inset-top))] flex items-start justify-between gap-2 sm:gap-4">
        {/* Left: Health & Momentum Meter */}
        <div className="w-[38%] max-w-[280px] min-w-[116px] flex flex-col gap-1 drop-shadow-[0_1px_6px_rgba(7,18,38,0.75)]">
          <div className="flex items-baseline justify-between gap-1 text-[10px] sm:text-xs">
            <span className="font-display font-bold tracking-wide text-white truncate">Stick Master</span>
            <span className="font-mono-num text-[10px] sm:text-[11px] text-[#EFF6FF] shrink-0">
              {hud.hp}/{hud.maxHp}
            </span>
          </div>
          <div className="w-full h-2 sm:h-2.5 bg-[#090C16]/85 border border-[#94C5FF]/25 overflow-hidden">
            <div
              className="h-full transition-all duration-100"
              style={{
                width: `${hpPct}%`,
                backgroundColor: hpPct > 35 ? '#38BDF8' : '#F43F5E',
              }}
            />
          </div>

          <div className="flex items-baseline justify-between gap-1 text-[10px] sm:text-[11px] mt-0.5">
            <span className="font-semibold truncate" style={{ color: activeDef.primaryColor }}>
              {showTouch ? activeDef.shortName : activeDef.name}
            </span>
            <span className="font-mono-num text-white shrink-0">{hud.momentum}%</span>
          </div>
          <div className="w-full h-1.5 sm:h-2 bg-[#090C16]/85 border border-[#94C5FF]/22 relative overflow-hidden">
            <div
              className="h-full transition-all duration-75"
              style={{
                width: `${momPct}%`,
                backgroundColor: activeDef.primaryColor,
              }}
            />
            <div className="absolute top-0 bottom-0 left-[25%] w-[1px] bg-[#FFFFFF]/40" />
            <div className="absolute top-0 bottom-0 left-[60%] w-[1px] bg-[#FFFFFF]/40" />
          </div>
        </div>

        {/* Center: Wave, Score & Live Combo */}
        <div className="flex flex-col items-center text-center shrink-0 min-w-[78px] drop-shadow-[0_1px_6px_rgba(7,18,38,0.75)]">
          <div className="text-[10px] sm:text-[11px] text-[#EFF6FF] font-medium whitespace-nowrap">
            W{hud.wave} · {hud.enemiesRemaining} left
          </div>
          <div className="font-mono-num text-base sm:text-2xl font-bold text-white leading-tight">
            {hud.score.toLocaleString()}
          </div>
          {hud.combo >= 2 && (
            <div
              className="font-display text-xs sm:text-sm font-bold tracking-wide whitespace-nowrap"
              style={{ color: activeDef.coreColor }}
            >
              {hud.combo}x
            </div>
          )}
          {hud.moveVisible && hud.moveName && (
            <div className="max-w-[190px] sm:max-w-none truncate leading-tight">
              <span
                className="inline-block font-display text-[10px] sm:text-[11px] font-bold tracking-wide whitespace-nowrap bg-clip-text text-transparent"
                style={{
                  backgroundImage: `linear-gradient(95deg, #FFFFFF 0%, ${activeDef.rimColor} 42%, ${activeDef.primaryColor} 78%, ${activeDef.accentColor} 100%)`,
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                }}
              >
                {hud.moveName}
              </span>
            </div>
          )}
        </div>

        {/* Right: Quick Action Controls */}
        <div className="pointer-events-auto flex items-center justify-end gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onMuteToggle}
            aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            className="p-1.5 sm:p-2 rounded-sm hud-panel text-[#E2E8F0] hover:bg-[#1E2740] transition-colors"
          >
            {hud.muted ? <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
          </button>
          <button
            type="button"
            onClick={onPauseToggle}
            aria-label={hud.phase === 'PAUSED' ? 'Resume game' : 'Pause game'}
            className="p-1.5 sm:p-2 rounded-sm hud-panel text-[#E2E8F0] hover:bg-[#1E2740] transition-colors"
          >
            {hud.phase === 'PAUSED' ? <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
          </button>
          <button
            type="button"
            onClick={onRestart}
            aria-label="Restart fight"
            className="hidden sm:inline-flex p-2 rounded-sm hud-panel text-[#E2E8F0] hover:bg-[#1E2740] transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onHome}
            aria-label="Return to menu"
            className="p-1.5 sm:p-2 rounded-sm hud-panel text-[#E2E8F0] hover:bg-[#1E2740] transition-colors"
          >
            <Home className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>
      </header>

      {/* Minimal Boss Health Bar when active */}
      {hud.bossName && hud.bossMaxHp > 0 && hud.phase === 'PLAYING' && (
        <div className="mx-auto mt-1.5 w-[min(360px,84vw)] flex flex-col gap-1 drop-shadow-[0_2px_8px_rgba(7,12,24,0.8)]">
          <div className="flex items-center justify-between text-[10px] sm:text-xs font-display font-bold tracking-wider uppercase text-white">
            <span className="text-[#FCA5A5]">{hud.bossName}</span>
            <span className="font-mono-num text-[#FEE2E2]">
              {hud.bossHp}/{hud.bossMaxHp}
            </span>
          </div>
          <div className="w-full h-2 sm:h-2.5 bg-[#090C16]/85 border border-[#EF4444]/45 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#B91C1C] via-[#EF4444] to-[#FCA5A5] transition-all duration-100"
              style={{
                width: `${Math.max(0, Math.min(100, (hud.bossHp / Math.max(1, hud.bossMaxHp)) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Center transient style/wave/parry banner */}
      {hud.bannerVisible && hud.phase === 'PLAYING' && (
        <div className="mx-auto mt-2 sm:mt-3 px-4 py-1.5 sm:px-5 sm:py-2 hud-panel rounded-sm text-center max-w-[90vw]">
          <div className="font-display text-base sm:text-xl font-bold text-[#F8FAFC] leading-tight">
            {hud.bannerText}
          </div>
          <div className="text-[10px] sm:text-[11px] font-medium mt-0.5" style={{ color: hud.bannerColor }}>
            {hud.bannerSub}
          </div>
        </div>
      )}

      {/* Modal overlays: PAUSED or GAME OVER */}
      {(hud.phase === 'PAUSED' || hud.phase === 'GAME_OVER') && (
        <div
          className={`pointer-events-auto mx-auto hud-panel-strong rounded-md px-6 py-5 sm:px-8 sm:py-6 w-[min(420px,92vw)] text-center ${
            hud.phase === 'GAME_OVER' ? 'mt-4 sm:mt-8 mb-auto' : 'my-auto'
          }`}
        >
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
            {hud.phase === 'PAUSED' ? 'Paused' : 'Defeated'}
          </h2>
          <p className="mt-1.5 text-xs sm:text-sm text-[#CBD5E1]">
            {hud.phase === 'PAUSED'
              ? 'Take a breath and dive back into the rooftop duel.'
              : `Reached Wave ${hud.wave} · ${hud.kos} KOs · ${hud.airJuggles} Air Juggles`}
          </p>
          <div className="mt-4 flex items-center justify-center gap-5 sm:gap-6 text-xs text-[#94A3B8]">
            <div>
              <div className="font-mono-num text-base sm:text-lg font-bold text-[#F8FAFC]">
                {hud.score.toLocaleString()}
              </div>
              <div>Score</div>
            </div>
            <div>
              <div className="font-mono-num text-base sm:text-lg font-bold text-[#22D3EE]">
                {hud.maxCombo}x
              </div>
              <div>Max Combo</div>
            </div>
            <div>
              <div className="font-mono-num text-base sm:text-lg font-bold text-[#F59E0B]">
                {hud.bestScore.toLocaleString()}
              </div>
              <div>Best</div>
            </div>
          </div>

          <div className="mt-5 sm:mt-6 flex flex-wrap items-center justify-center gap-2">
            {hud.phase === 'PAUSED' && (
              <button
                type="button"
                onClick={onPauseToggle}
                className="px-5 py-2.5 rounded-sm bg-[#22D3EE] text-[#071019] text-sm font-bold hover:bg-[#67E8F9] transition-colors inline-flex items-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                Resume
              </button>
            )}
            <button
              type="button"
              onClick={onRestart}
              className="px-5 py-2.5 rounded-sm bg-[#F8FAFC] text-[#0E1220] text-sm font-bold hover:bg-[#E2E8F0] transition-colors inline-flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              {hud.phase === 'PAUSED' ? 'Restart' : 'Play Again'}
            </button>
            <button
              type="button"
              onClick={onHome}
              className="px-4 py-2.5 rounded-sm border border-[#94C5FF]/22 bg-[#141A2B] text-[#E2E8F0] text-sm font-medium hover:bg-[#1E2740] transition-colors"
            >
              Menu
            </button>
          </div>
        </div>
      )}

      {hud.phase === 'PLAYING' && <div className="flex-1" />}

      {/* Bottom area: Mobile Touch Controls (when on phone/tablet/narrow screen) + Style Strip */}
      <footer className="pointer-events-none px-3 sm:px-5 pb-[max(0.65rem,env(safe-area-inset-bottom))] flex flex-col gap-2.5">
        {hud.phase === 'PLAYING' && showTouch && (
          <div className="pointer-events-none flex items-end justify-between gap-2 w-full">
            {/* Left Thumb Pad: Move Left / Right */}
            <div className="pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                aria-label="Move Left"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  onTouchMove(-1);
                }}
                onPointerUp={() => onTouchMove(0)}
                onPointerCancel={() => onTouchMove(0)}
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full hud-panel flex items-center justify-center text-[#F1F5F9] active:scale-95 active:bg-[#1E293B] touch-none"
              >
                <ChevronLeft className="w-7 h-7" />
              </button>
              <button
                type="button"
                aria-label="Move Right"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  onTouchMove(1);
                }}
                onPointerUp={() => onTouchMove(0)}
                onPointerCancel={() => onTouchMove(0)}
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full hud-panel flex items-center justify-center text-[#F1F5F9] active:scale-95 active:bg-[#1E293B] touch-none"
              >
                <ChevronRight className="w-7 h-7" />
              </button>
            </div>

            {/* Right Thumb Cluster: Basic Strike */}
            <div className="pointer-events-auto flex items-end justify-end">
              <button
                type="button"
                aria-label="Strike"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  onTouchAttackDown();
                }}
                onPointerUp={() => onTouchAttackUp()}
                onPointerCancel={() => onTouchAttackUp()}
                className="w-16 h-16 sm:w-18 sm:h-18 rounded-full flex flex-col items-center justify-center font-bold shadow-lg active:scale-[0.92] transition-transform touch-none border-2"
                style={{
                  backgroundColor: `${activeDef.primaryColor}DD`,
                  borderColor: activeDef.coreColor,
                  color: '#071019',
                }}
              >
                <Swords className="w-6 h-6" />
                <span className="text-[10px] font-bold leading-none mt-0.5">Strike</span>
              </button>
            </div>
          </div>
        )}

        {/* Style Selector Bar */}
        <div className="pointer-events-auto mx-auto hud-panel rounded-sm px-2 py-1.5 flex items-center gap-1 sm:gap-1.5 max-w-full overflow-x-auto">
          {STYLE_ORDER.map((id) => {
            const st = COMBAT_STYLES[id];
            const active = hud.activeStyle === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectStyle(id)}
                className="px-2.5 sm:px-3 py-1 rounded-sm text-[11px] font-semibold transition-colors whitespace-nowrap active:scale-95"
                style={{
                  backgroundColor: active ? st.primaryColor : 'rgba(20, 26, 43, 0.72)',
                  color: active ? '#071019' : '#CBD5E1',
                }}
              >
                {st.shortName}
              </button>
            );
          })}
          {!showTouch && (
            <>
              <span className="hidden lg:inline text-[#94C5FF]/25 px-1" aria-hidden="true">|</span>
              <span className="hidden lg:inline text-[11px] text-[#94A3B8] whitespace-nowrap pr-1">
                Click: Jab · Cross · Hook · Uppercut · Move Mouse: Walk · 1–4: Style
              </span>
            </>
          )}
        </div>
      </footer>
    </div>
  );
}
