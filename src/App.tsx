import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { StickmanGameEngine } from './game/engine';
import { CombatStyleId, HudSnapshot } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'TITLE',
  hp: 100,
  maxHp: 100,
  momentum: 48,
  activeStyle: 'sword',
  manualStyleLocked: false,
  bulletTimeActive: false,
  parryReady: false,
  wave: 1,
  enemiesRemaining: 1,
  score: 0,
  bestScore: 0,
  combo: 0,
  maxCombo: 0,
  airJuggles: 0,
  kos: 0,
  bannerText: '',
  bannerSub: '',
  bannerColor: '#22D3EE',
  bannerVisible: false,
  moveName: '',
  moveVisible: false,
  muted: false,
  bossName: null,
  bossHp: 0,
  bossMaxHp: 0,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<StickmanGameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);

  useEffect(() => {
    if (!canvasRef.current) return;
    const engine = new StickmanGameEngine(canvasRef.current, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback(() => engineRef.current?.startGame(), []);
  const handlePauseToggle = useCallback(() => engineRef.current?.togglePause(), []);
  const handleRestart = useCallback(() => engineRef.current?.startGame(), []);
  const handleHome = useCallback(() => engineRef.current?.returnToMenu(), []);
  const handleMuteToggle = useCallback(() => engineRef.current?.toggleMute(), []);
  const handleSelectStyle = useCallback(
    (style: CombatStyleId) => engineRef.current?.selectStyleFromHud(style),
    [],
  );
  const handleTouchMove = useCallback(
    (dir: -1 | 0 | 1) => engineRef.current?.touchMoveDir(dir),
    [],
  );
  const handleTouchAttackDown = useCallback(() => engineRef.current?.touchAttackDown(), []);
  const handleTouchAttackUp = useCallback(() => engineRef.current?.touchAttackUp(), []);
  const handleTouchParryDown = useCallback(() => engineRef.current?.touchParryDown(), []);
  const handleTouchParryUp = useCallback(() => engineRef.current?.touchParryUp(), []);
  const handleTouchThrow = useCallback(() => engineRef.current?.touchThrow(), []);
  const handleTouchRoll = useCallback(() => engineRef.current?.touchRoll(), []);

  return (
    <main className="relative w-full h-[100dvh] overflow-hidden bg-[#0E1220] select-none touch-none">
      <canvas
        ref={canvasRef}
        className={`block w-full h-full touch-none ${hud.phase === 'PLAYING' ? 'cursor-none' : 'cursor-default'}`}
      />
      <GameHud
        hud={hud}
        onStart={handleStart}
        onPauseToggle={handlePauseToggle}
        onRestart={handleRestart}
        onHome={handleHome}
        onMuteToggle={handleMuteToggle}
        onSelectStyle={handleSelectStyle}
        onTouchMove={handleTouchMove}
        onTouchAttackDown={handleTouchAttackDown}
        onTouchAttackUp={handleTouchAttackUp}
        onTouchParryDown={handleTouchParryDown}
        onTouchParryUp={handleTouchParryUp}
        onTouchThrow={handleTouchThrow}
        onTouchRoll={handleTouchRoll}
      />
    </main>
  );
}
