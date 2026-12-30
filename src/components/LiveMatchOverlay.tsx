import { useEffect, useMemo, useState } from 'react';
import { FastForward, Heart, Shield, Star, Users } from 'lucide-react';
import { formatNumber } from '../game/rules';
import type { ActiveEventState, MatchResultSummary } from '../types/stadium';

export type MatchPlaybackSpeed = 1 | 2 | 4;

interface LiveMatchOverlayProps {
  clubName: string;
  event: ActiveEventState;
  speed: MatchPlaybackSpeed;
  onChangeSpeed: (speed: MatchPlaybackSpeed) => void;
  onSkipToEnd: () => void;
}

function formatCompactMoney(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toFixed(1).replace('.', ',')}M`;
  }
  if (abs >= 1_000) {
    return `${sign}${Math.round(abs / 1_000)}K`;
  }
  return `${sign}${Math.round(abs)}`;
}

function HomeCrest({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M11 33 C7 26, 8 15, 16 10" fill="none" stroke="#f5b82e" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M37 33 C41 26, 40 15, 32 10" fill="none" stroke="#f5b82e" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M14 9 H34 V24 C34 32 24 38 24 38 C24 38 14 32 14 24 Z" fill="#dc2626" stroke="#f8fafc" strokeWidth="2" />
      <circle cx="24" cy="22" r="5.8" fill="#ffffff" stroke="#111827" strokeWidth="1.2" />
      <polygon points="24,18 26.8,20.2 25.8,23.5 22.2,23.5 21.2,20.2" fill="#111827" />
    </svg>
  );
}

function AwayCrest({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M14 9 H34 V24 C34 32 24 38 24 38 C24 38 14 32 14 24 Z" fill="#1e293b" stroke="#94a3b8" strokeWidth="2" />
      <path d="M15 10 H33 V20 H15 Z" fill="#65a30d" />
      <circle cx="24" cy="23" r="5.8" fill="#ffffff" stroke="#0f172a" strokeWidth="1.2" />
      <polygon points="24,19 26.8,21.2 25.8,24.5 22.2,24.5 21.2,21.2" fill="#0f172a" />
    </svg>
  );
}

// Convert normalized pitch coords u in [0,1] (length: home goal -> away goal), v in [0,1] (width: far -> near)
// to isometric SVG coordinates matching Estadio FC perspective.
function projectPitch(u: number, v: number): { x: number; y: number } {
  const tl = { x: 170, y: 150 };
  const tr = { x: 560, y: 318 };
  const br = { x: 356, y: 446 };
  const bl = { x: -34, y: 278 };
  // Bilinear interpolation for crisp isometric quadrangle
  const topX = tl.x + (tr.x - tl.x) * u;
  const topY = tl.y + (tr.y - tl.y) * u;
  const botX = bl.x + (br.x - bl.x) * u;
  const botY = bl.y + (br.y - bl.y) * u;
  return {
    x: topX + (botX - topX) * v,
    y: topY + (botY - topY) * v,
  };
}

interface CrowdDot {
  x: number;
  y: number;
  color: string;
}

function IsometricPitch({
  minute,
  homeScore,
  awayScore,
  activePlayerName,
  isGoalMoment,
}: {
  minute: number;
  homeScore: number;
  awayScore: number;
  activePlayerName: string;
  isGoalMoment: boolean;
}) {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const loop = (now: number) => {
      setTick((now - start) / 1000);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const crowdDots = useMemo<CrowdDot[]>(() => {
    const dots: CrowdDot[] = [];
    const homePalette = ['#dc2626', '#ef4444', '#ffffff', '#f8fafc', '#991b1b', '#fca5a5'];
    const awayPalette = ['#84cc16', '#65a30d', '#fef08a', '#1e293b', '#ffffff'];
    // Upper-right home stand
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 24; col++) {
        const s = (row * 31 + col * 17) % 100;
        const u = 0.04 + col * 0.039;
        const v = -0.14 - row * 0.065;
        const pt = projectPitch(u, v);
        dots.push({
          x: pt.x + ((s % 5) - 2) * 1.4,
          y: pt.y + (((s * 3) % 5) - 2) * 1.1,
          color: homePalette[s % homePalette.length],
        });
      }
    }
    // Lower-left stand (home red + away green corner near goal)
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 24; col++) {
        const s = (row * 29 + col * 23) % 100;
        const u = 0.03 + col * 0.04;
        const v = 1.12 + row * 0.065;
        const pt = projectPitch(u, v);
        const isAwayCorner = col >= 17;
        const palette = isAwayCorner ? awayPalette : homePalette;
        dots.push({
          x: pt.x + ((s % 5) - 2) * 1.4,
          y: pt.y + (((s * 7) % 5) - 2) * 1.1,
          color: palette[s % palette.length],
        });
      }
    }
    return dots;
  }, []);

  // Ball oscillates across the pitch and surges toward the away goal on goal moments
  const phase = tick * 1.35 + minute * 0.3;
  const ballU = isGoalMoment ? 0.94 : 0.48 + Math.sin(phase * 0.72) * 0.28 + Math.cos(phase * 1.4) * 0.08;
  const ballV = isGoalMoment ? 0.5 : 0.5 + Math.cos(phase * 0.95) * 0.28;
  const ball = projectPitch(Math.max(0.06, Math.min(0.95, ballU)), Math.max(0.1, Math.min(0.9, ballV)));

  // Home & away base formations that drift dynamically with the ball
  const homeFormation: [number, number][] = [
    [0.05, 0.5], // GK
    [0.24, 0.22],
    [0.22, 0.42],
    [0.24, 0.68],
    [0.34, 0.82],
    [0.45, 0.26],
    [0.48, 0.5],
    [0.44, 0.74],
    [0.64, 0.35],
    [0.68, 0.64], // Highlighted attacker
  ];

  const awayFormation: [number, number][] = [
    [0.95, 0.5], // GK
    [0.76, 0.25],
    [0.74, 0.46],
    [0.75, 0.72],
    [0.62, 0.2],
    [0.57, 0.48],
    [0.56, 0.66],
    [0.52, 0.8],
    [0.39, 0.39],
    [0.41, 0.62],
  ];

  const highlightedIdx = 9;
  const pTL = projectPitch(0, 0);
  const pTR = projectPitch(1, 0);
  const pBR = projectPitch(1, 1);
  const pBL = projectPitch(0, 1);
  const midT = projectPitch(0.5, 0);
  const midB = projectPitch(0.5, 1);
  const center = projectPitch(0.5, 0.5);

  const stripeCount = 10;
  const stripes = Array.from({ length: stripeCount }, (_, i) => {
    const u0 = i / stripeCount;
    const u1 = (i + 1) / stripeCount;
    return [projectPitch(u0, 0), projectPitch(u1, 0), projectPitch(u1, 1), projectPitch(u0, 1)];
  });

  // Left & right penalty boxes
  const leftBox = [projectPitch(0, 0.2), projectPitch(0.16, 0.2), projectPitch(0.16, 0.8), projectPitch(0, 0.8)];
  const leftSix = [projectPitch(0, 0.36), projectPitch(0.06, 0.36), projectPitch(0.06, 0.64), projectPitch(0, 0.64)];
  const rightBox = [projectPitch(1, 0.2), projectPitch(0.84, 0.2), projectPitch(0.84, 0.8), projectPitch(1, 0.8)];
  const rightSix = [projectPitch(1, 0.36), projectPitch(0.94, 0.36), projectPitch(0.94, 0.64), projectPitch(1, 0.64)];

  const homeGoalA = projectPitch(0, 0.42);
  const homeGoalB = projectPitch(0, 0.58);
  const awayGoalA = projectPitch(1, 0.42);
  const awayGoalB = projectPitch(1, 0.58);

  const polyStr = (pts: { x: number; y: number }[]) => pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const featuredBase = homeFormation[highlightedIdx];
  const featU = Math.min(0.86, Math.max(0.28, featuredBase[0] + (ballU - 0.5) * 0.24 + Math.sin(phase * 0.85) * 0.04));
  const featV = Math.min(0.86, Math.max(0.18, featuredBase[1] + (ballV - 0.5) * 0.22 + Math.cos(phase * 0.9) * 0.04));
  const featuredPos = projectPitch(featU, featV);

  const bounce = isGoalMoment ? Math.abs(Math.sin(tick * 12)) * 5 : 0;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#1e293b]">
      <svg viewBox="0 0 560 520" className="w-full h-full object-cover" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="standRedGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#b91c1c" />
            <stop offset="100%" stopColor="#7f1d1d" />
          </linearGradient>
          <linearGradient id="standDeckGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f1f5f9" />
            <stop offset="100%" stopColor="#cbd5e1" />
          </linearGradient>
        </defs>

        {/* Stadium concrete bowl background */}
        <rect x="0" y="0" width="560" height="520" fill="#991b1b" />
        <polygon points="0,0 560,0 560,340 135,150" fill="url(#standRedGrad)" />
        <polygon points="325,0 560,0 560,260 245,115" fill="#ef4444" opacity="0.55" />
        <polygon points="0,0 185,0 185,160 0,295" fill="#dc2626" opacity="0.88" />
        <polygon points="0,285 370,455 560,335 560,520 0,520" fill="url(#standDeckGrad)" />
        <polygon points="0,330 375,500 375,520 0,520" fill="#b91c1c" />
        <polygon points="375,520 560,400 560,520" fill="#991b1b" />

        {/* Surrounding pitch apron */}
        <polygon
          points={polyStr([
            projectPitch(-0.07, -0.07),
            projectPitch(1.07, -0.07),
            projectPitch(1.07, 1.07),
            projectPitch(-0.07, 1.07),
          ])}
          fill="#15803d"
        />

        {/* Spectator crowd dots */}
        {crowdDots.map((dot, idx) => (
          <circle key={idx} cx={dot.x} cy={dot.y - bounce * (idx % 2)} r={2.35} fill={dot.color} />
        ))}

        {/* Advertising boards along far touchline */}
        <polygon
          points={polyStr([
            projectPitch(0.08, -0.045),
            projectPitch(0.92, -0.045),
            projectPitch(0.92, -0.015),
            projectPitch(0.08, -0.015),
          ])}
          fill="#0f172a"
        />
        <polygon
          points={polyStr([
            projectPitch(0.18, -0.043),
            projectPitch(0.42, -0.043),
            projectPitch(0.42, -0.017),
            projectPitch(0.18, -0.017),
          ])}
          fill="#16a34a"
        />
        <polygon
          points={polyStr([
            projectPitch(0.58, -0.043),
            projectPitch(0.84, -0.043),
            projectPitch(0.84, -0.017),
            projectPitch(0.58, -0.017),
          ])}
          fill="#eab308"
        />

        {/* Main mowed grass pitch stripes */}
        {stripes.map((pts, i) => (
          <polygon key={i} points={polyStr(pts)} fill={i % 2 === 0 ? '#22a33e' : '#1b8f34'} />
        ))}

        {/* Crisp white pitch markings */}
        <polygon points={polyStr([pTL, pTR, pBR, pBL])} fill="none" stroke="#f8fafc" strokeWidth="2.4" />
        <line x1={midT.x} y1={midT.y} x2={midB.x} y2={midB.y} stroke="#f8fafc" strokeWidth="2.2" />
        <ellipse
          cx={center.x}
          cy={center.y}
          rx="42"
          ry="24"
          fill="none"
          stroke="#f8fafc"
          strokeWidth="2.2"
          transform={`rotate(24 ${center.x} ${center.y})`}
        />
        <circle cx={center.x} cy={center.y} r="3" fill="#f8fafc" />

        {/* Left & Right penalty areas */}
        <polygon points={polyStr(leftBox)} fill="none" stroke="#f8fafc" strokeWidth="2" />
        <polygon points={polyStr(leftSix)} fill="none" stroke="#f8fafc" strokeWidth="1.8" />
        <polygon points={polyStr(rightBox)} fill="none" stroke="#f8fafc" strokeWidth="2" />
        <polygon points={polyStr(rightSix)} fill="none" stroke="#f8fafc" strokeWidth="1.8" />

        {/* Goals (isometric 3D-ish frames) */}
        <g stroke="#f8fafc" strokeWidth="2" fill="rgba(255,255,255,0.22)">
          <polygon
            points={`${homeGoalA.x},${homeGoalA.y} ${homeGoalA.x},${homeGoalA.y - 22} ${homeGoalB.x},${homeGoalB.y - 22} ${homeGoalB.x},${homeGoalB.y}`}
          />
          <polygon
            points={`${awayGoalA.x},${awayGoalA.y} ${awayGoalA.x},${awayGoalA.y - 22} ${awayGoalB.x},${awayGoalB.y - 22} ${awayGoalB.x},${awayGoalB.y}`}
          />
        </g>

        {/* Subtle club mascot pedestal on far touchline */}
        {(() => {
          const m = projectPitch(0.68, -0.09);
          return (
            <g transform={`translate(${m.x}, ${m.y})`}>
              <rect x="-12" y="-12" width="24" height="16" rx="3" fill="#dc2626" stroke="#f8fafc" strokeWidth="1.4" />
              <circle cx="0" cy="-24" r="11" fill="#d97706" stroke="#fef3c7" strokeWidth="1.5" />
              <circle cx="-4" cy="-26" r="1.6" fill="#0f172a" />
              <circle cx="4" cy="-26" r="1.6" fill="#0f172a" />
            </g>
          );
        })()}

        {/* Home Players (Red/White stripes) */}
        {homeFormation.map(([bu, bv], i) => {
          const isGk = i === 0;
          const u = isGk ? 0.05 : i === highlightedIdx ? featU : Math.min(0.88, Math.max(0.12, bu + (ballU - 0.5) * 0.2 + Math.sin(phase + i) * 0.025));
          const v = isGk ? 0.5 + (ballV - 0.5) * 0.16 : i === highlightedIdx ? featV : Math.min(0.88, Math.max(0.12, bv + (ballV - 0.5) * 0.18 + Math.cos(phase + i * 1.2) * 0.025));
          const p = projectPitch(u, v);
          return (
            <g key={`h-${i}`} transform={`translate(${p.x}, ${p.y})`}>
              <ellipse cx="0" cy="2" rx="6" ry="2.8" fill="rgba(0,0,0,0.3)" />
              <rect x="-4.5" y="-10" width="9" height="10" rx="2.5" fill={isGk ? '#f97316' : '#dc2626'} stroke="#1e293b" strokeWidth="1" />
              {!isGk && <rect x="-1.5" y="-10" width="3" height="10" fill="#ffffff" />}
              <circle cx="0" cy="-14" r="4.2" fill="#f3c6a5" stroke="#1e293b" strokeWidth="0.9" />
              {i === highlightedIdx && (
                <ellipse cx="0" cy="1.5" rx="9.5" ry="4.5" fill="none" stroke="#ef4444" strokeWidth="2" />
              )}
            </g>
          );
        })}

        {/* Away Players (Lime green / dark stripes) */}
        {awayFormation.map(([bu, bv], i) => {
          const isGk = i === 0;
          const u = isGk ? 0.95 : Math.min(0.88, Math.max(0.14, bu + (ballU - 0.5) * 0.22 + Math.cos(phase + i * 0.9) * 0.025));
          const v = isGk ? 0.5 + (ballV - 0.5) * 0.16 : Math.min(0.88, Math.max(0.12, bv + (ballV - 0.5) * 0.18 + Math.sin(phase + i * 1.4) * 0.025));
          const p = projectPitch(u, v);
          return (
            <g key={`a-${i}`} transform={`translate(${p.x}, ${p.y})`}>
              <ellipse cx="0" cy="2" rx="6" ry="2.8" fill="rgba(0,0,0,0.3)" />
              <rect x="-4.5" y="-10" width="9" height="10" rx="2.5" fill={isGk ? '#a3e635' : '#65a30d'} stroke="#0f172a" strokeWidth="1" />
              {!isGk && <rect x="-4.5" y="-5" width="9" height="2.6" fill="#0f172a" />}
              <circle cx="0" cy="-14" r="4.2" fill="#e6b89c" stroke="#0f172a" strokeWidth="0.9" />
            </g>
          );
        })}

        {/* Animated soccer ball */}
        <g transform={`translate(${ball.x}, ${ball.y})`}>
          <ellipse cx="0" cy="2.5" rx="4.2" ry="2" fill="rgba(0,0,0,0.35)" />
          <circle cx="0" cy="-2" r="4.4" fill="#ffffff" stroke="#0f172a" strokeWidth="1.2" />
          <circle cx="-1" cy="-2.8" r="1.3" fill="#0f172a" />
        </g>

        {/* Highlighted active player floating badge */}
        <g transform={`translate(${featuredPos.x}, ${featuredPos.y - 31})`}>
          <rect x="-42" y="-11" width="84" height="19" rx="9.5" fill="#ffffff" stroke="#ef4444" strokeWidth="2" />
          <text
            x="0"
            y="2.5"
            textAnchor="middle"
            fill="#0f172a"
            style={{ fontSize: '10.5px', fontWeight: 700, fontFamily: 'Plus Jakarta Sans, sans-serif' }}
          >
            {activePlayerName}
          </text>
        </g>

        {/* Score flash watermarks on goals */}
        {isGoalMoment && (
          <g transform="translate(280, 215)">
            <rect x="-110" y="-32" width="220" height="58" rx="14" fill="rgba(220,38,38,0.92)" stroke="#fef08a" strokeWidth="3" />
            <text
              x="0"
              y="7"
              textAnchor="middle"
              fill="#ffffff"
              style={{ fontSize: '34px', fontWeight: 800, fontFamily: 'Barlow Condensed, sans-serif', letterSpacing: '0.06em' }}
            >
              ¡GOOOL! {homeScore} - {awayScore}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

export function LiveMatchOverlay({
  clubName,
  event,
  speed,
  onChangeSpeed,
  onSkipToEnd,
}: LiveMatchOverlayProps) {
  const possHome = event.possessionHome ?? 51;
  const possAway = 100 - possHome;
  const totalShots = Math.max(1, (event.shotsHome ?? 0) + (event.shotsAway ?? 0));
  const shotsHomePct = ((event.shotsHome ?? 0) / totalShots) * 100;
  const totalOnTarget = Math.max(1, (event.onTargetHome ?? 0) + (event.onTargetAway ?? 0));
  const onTargetHomePct = ((event.onTargetHome ?? 0) / totalOnTarget) * 100;
  const isGoalMoment = event.lastHighlight.includes('GOOOL') || event.lastHighlight.startsWith('Gol de');
  const crowdBonus = event.fanMood === 'EUFÓRICA' ? '+4 %' : event.fanMood === 'ANIMADA' ? '+2 %' : '0 %';
  const crowdFill = event.fanMood === 'EUFÓRICA' ? 92 : event.fanMood === 'ANIMADA' ? 68 : 40;
  const activeName = event.activePlayerName ?? clubName;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-2 sm:p-4"
      data-testid="live-match-overlay"
      role="dialog"
      aria-label="Partido en directo"
    >
      <div className="relative w-full max-w-[540px] h-full max-h-[820px] rounded-2xl overflow-hidden border-2 border-slate-200/80 bg-[#0d141c] shadow-2xl flex flex-col">
        {/* Top Broadcast Scoreboard */}
        <header className="relative px-4 pt-3 pb-2.5 bg-[#0d141c] border-b border-white/10 shrink-0">
          <div className="absolute top-0 left-0 h-1 w-28 bg-[#ef4444]" />
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <div className="flex flex-col items-center min-w-0">
              <HomeCrest size={42} />
              <span className="mt-1 text-xs font-bold text-[#f87171] truncate max-w-full">{clubName}</span>
            </div>

            <div className="flex flex-col items-center px-3">
              <div className="font-display font-extrabold text-4xl leading-none text-white tracking-wider tabular-nums">
                {event.homeScore} - {event.awayScore}
              </div>
              <div className="mt-1.5 px-2.5 py-0.5 rounded bg-[#ef4444] text-white font-mono-tab font-bold text-xs tabular-nums">
                {event.minute}&apos;
              </div>
            </div>

            <div className="flex flex-col items-center min-w-0">
              <AwayCrest size={42} />
              <span className="mt-1 text-xs font-bold text-slate-100 truncate max-w-full">{event.awayTeam}</span>
            </div>
          </div>
        </header>

        {/* Live Pitch Viewport */}
        <div className="relative flex-1 min-h-[260px]">
          <IsometricPitch
            minute={event.minute}
            homeScore={event.homeScore}
            awayScore={event.awayScore}
            activePlayerName={activeName}
            isGoalMoment={isGoalMoment}
          />

          {/* Top-left commentary callout */}
          <div className="absolute top-3 left-3 right-[155px] z-10 flex items-center gap-2 px-3 py-2 rounded-lg bg-white/95 text-[#0f172a] shadow-lg border border-slate-200">
            <Shield className="w-4 h-4 shrink-0 text-[#16a34a]" />
            <span className="text-xs font-semibold leading-snug line-clamp-2">{event.lastHighlight}</span>
          </div>

          {/* Top-right speed controls + Ir al final */}
          <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-1.5">
            <div className="flex items-center gap-1">
              {([1, 2, 4] as MatchPlaybackSpeed[]).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onChangeSpeed(spd)}
                  className={`w-9 h-8 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                    speed === spd
                      ? 'bg-[#e11d48] text-white'
                      : 'bg-[#0f172a]/92 text-slate-100 hover:bg-[#1e293b]'
                  }`}
                >
                  ×{spd}
                </button>
              ))}
            </div>
            <button
              type="button"
              data-testid="skip-match-btn"
              onClick={onSkipToEnd}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0f172a]/95 hover:bg-[#1e293b] text-white text-xs font-semibold border border-white/15 cursor-pointer"
            >
              <FastForward className="w-3.5 h-3.5" />
              <span>Ir al final</span>
            </button>
          </div>
        </div>

        {/* Bottom Fan Atmosphere + Timeline + Dual Stat Bars */}
        <footer className="px-4 py-3 bg-[#0c1218] border-t border-white/10 shrink-0 space-y-2.5">
          {/* Fan atmosphere bar */}
          <div>
            <div className="flex items-center justify-between text-[11px] font-bold mb-1">
              <span className="text-[#f5b82e] tracking-wide">AFICIONADOS · {event.fanMood}</span>
              <span className="text-slate-300 font-mono-tab flex items-center gap-1">
                <Users className="w-3 h-3 text-[#60a5fa]" />
                {formatNumber(event.attendance)} · Efecto en el público: {crowdBonus}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#f5b82e] transition-all duration-300"
                style={{ width: `${crowdFill}%` }}
              />
            </div>
          </div>

          {/* Match timeline with event dots */}
          <div className="relative h-7 flex items-center">
            <div className="w-full h-0.5 bg-white/20 rounded-full relative">
              {/* Half-time tick */}
              <div className="absolute left-1/2 -top-1.5 w-px h-3.5 bg-white/35" />
              {/* Progress track */}
              <div
                className="h-full bg-[#f5b82e]"
                style={{ width: `${Math.min(100, (event.minute / 90) * 100)}%` }}
              />
              {/* Event dots */}
              {event.timeline.map((ev, idx) => {
                const leftPct = Math.min(98, Math.max(2, (ev.minute / 90) * 100));
                const isHome = ev.side === 'home';
                return (
                  <div
                    key={idx}
                    style={{ left: `${leftPct}%` }}
                    title={`${ev.minute}' ${ev.label}`}
                    className={`absolute -translate-x-1/2 ${isHome ? '-top-3.5' : 'top-1.5'}`}
                  >
                    {ev.type === 'goal' ? (
                      <div
                        className={`w-3.5 h-3.5 rounded-full border text-[8px] flex items-center justify-center bg-white ${
                          isHome ? 'border-[#ef4444]' : 'border-[#84cc16]'
                        }`}
                      >
                        ●
                      </div>
                    ) : (
                      <div className={`w-2 h-2 rounded-full ${isHome ? 'bg-[#ef4444]' : 'bg-[#84cc16]'}`} />
                    )}
                  </div>
                );
              })}
              {/* Current minute handle */}
              <div
                className="absolute -top-1.5 -translate-x-1/2 w-3 h-3 rounded-full bg-white shadow"
                style={{ left: `${Math.min(100, (event.minute / 90) * 100)}%` }}
              />
            </div>
          </div>

          {/* 3 Dual-color Horizontal Stat Bars */}
          <div className="space-y-1.5 text-xs font-mono-tab">
            <StatComparisonRow label="Posesión" left={`${possHome}%`} right={`${possAway}%`} leftPct={possHome} />
            <StatComparisonRow label="Tiros" left={`${event.shotsHome ?? 0}`} right={`${event.shotsAway ?? 0}`} leftPct={event.shotsHome || event.shotsAway ? shotsHomePct : 50} />
            <StatComparisonRow label="A puerta" left={`${event.onTargetHome ?? 0}`} right={`${event.onTargetAway ?? 0}`} leftPct={event.onTargetHome || event.onTargetAway ? onTargetHomePct : 50} />
          </div>
        </footer>
      </div>
    </div>
  );
}

function StatComparisonRow({
  label,
  left,
  right,
  leftPct,
}: {
  label: string;
  left: string;
  right: string;
  leftPct: number;
}) {
  return (
    <div className="grid grid-cols-[44px_1fr_44px] items-center gap-2.5">
      <span className="font-bold text-white text-left tabular-nums">{left}</span>
      <div>
        <div className="text-[10px] text-slate-400 text-center leading-none mb-1">{label}</div>
        <div className="h-1.5 rounded-full overflow-hidden flex bg-[#38bdf8]">
          <div className="h-full bg-[#f5b82e] transition-all duration-300" style={{ width: `${leftPct}%` }} />
        </div>
      </div>
      <span className="font-bold text-white text-right tabular-nums">{right}</span>
    </div>
  );
}

interface MatchResultModalProps {
  result: MatchResultSummary;
  onContinue: () => void;
}

export function MatchResultModal({ result, onContinue }: MatchResultModalProps) {
  const headline = result.isVictory ? '¡Victoria!' : result.isDraw ? 'Empate' : 'Derrota';
  const headlineColor = result.isVictory ? 'text-[#4ade80]' : result.isDraw ? 'text-[#fbbf24]' : 'text-[#f87171]';
  const subline = result.isVictory
    ? '¡Gran triunfo ante nuestra afición!'
    : result.isDraw
      ? 'Reparto de puntos muy disputado.'
      : 'Toca ajustar la táctica y reforzar la plantilla.';

  const scorersText =
    result.scorers.length > 0
      ? result.scorers.map((s) => `${s.name} ${s.minute}'`).join(', ')
      : 'Sin goles en el encuentro';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3"
      data-testid="match-result-modal"
      role="dialog"
      aria-label="Resumen del partido"
    >
      <div className="w-full max-w-[440px] max-h-[94vh] flex flex-col rounded-2xl bg-[#101822] border border-white/15 shadow-2xl overflow-hidden text-slate-100">
        <div className="overflow-y-auto px-5 pt-4 pb-3">
          {/* Top Competition Title */}
          <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-[#60a5fa]">
            <Star className="w-3.5 h-3.5 text-[#f5b82e] fill-[#f5b82e]" />
            <span>{result.competition}</span>
          </div>

          <h2 className={`mt-0.5 text-center font-display text-3xl font-extrabold tracking-tight ${headlineColor}`}>
            {headline}
          </h2>
          <p className="text-center text-[11px] font-semibold text-[#38bdf8]">{subline}</p>

          {/* Scoreboard Row */}
          <div className="mt-2.5 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <div className="flex flex-col items-center">
              <HomeCrest size={42} />
              <span className="mt-0.5 text-xs font-bold text-white text-center truncate max-w-[120px]">{result.homeTeam}</span>
            </div>
            <div className="font-display text-4xl font-extrabold tracking-wide text-white tabular-nums px-2">
              {result.homeScore} - {result.awayScore}
            </div>
            <div className="flex flex-col items-center">
              <AwayCrest size={42} />
              <span className="mt-0.5 text-xs font-bold text-white text-center truncate max-w-[120px]">{result.awayTeam}</span>
            </div>
          </div>

          {/* Scorers line */}
          <div className="mt-2 text-center text-[11px] text-slate-300">{scorersText}</div>

          {/* Fan reaction card */}
          <div className="mt-2.5 rounded-xl bg-[#182330] border border-white/10 px-3 py-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-white">{result.fanAuthor}</span>
              <span className="text-[10px] text-slate-400">Este partido</span>
            </div>
            <p className="mt-0.5 text-xs text-slate-100">{result.fanQuote}</p>
            <div className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-[#f472b6]">
              <Heart className="w-3 h-3 fill-[#f472b6]" />
              <span>{result.fanLikes}</span>
            </div>
          </div>

          {/* Financial breakdown */}
          <div className="mt-2.5 rounded-xl bg-[#16202c] border border-white/10 p-3 space-y-1 text-xs">
            <FinanceRow label={`Entradas (${formatNumber(result.attendance)} aficionados)`} value={formatCompactMoney(result.ticketRevenue)} />
            <FinanceRow label="Derechos de TV" value={formatCompactMoney(result.tvRights)} />
            <FinanceRow label="Cafetería, aparcamiento, zona de aficionados" value={formatCompactMoney(result.commercialRevenue)} />
            <FinanceRow label="Gastos de partido" value={`-${formatCompactMoney(result.expenses)}`} negative />
            <div className="h-px bg-white/12 my-1" />
            <FinanceRow label="Neto" value={formatCompactMoney(result.netProfit)} bold negative={result.netProfit < 0} />
          </div>

          {/* XP / Fans badges */}
          <div className="mt-2.5 flex items-center justify-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-[#143326] border border-[#22c55e]/50 text-[#4ade80] text-[11px] font-bold">
              +{result.xpGain} XP
            </span>
            <span className="px-2.5 py-0.5 rounded-md bg-[#341a2b] border border-[#f472b6]/45 text-[#f472b6] text-[11px] font-bold">
              +{formatNumber(result.fansGain)} aficionados
            </span>
          </div>

          {/* Player Progression */}
          {result.progressedPlayers.length > 0 && (
            <div className="mt-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Progresión</div>
              <div className="space-y-1.5">
                {result.progressedPlayers.map((pl) => (
                  <div key={pl.name} className="flex items-center gap-2.5 rounded-lg bg-[#16202c] border border-white/8 px-3 py-1.5">
                    <div className="w-7 h-7 rounded-full bg-[#dc2626] flex items-center justify-center text-[9px] font-extrabold text-white shrink-0">
                      {pl.position}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-white truncate">{pl.name}</div>
                      <div className="mt-0.5 h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div className="h-full bg-[#4ade80]" style={{ width: `${Math.min(100, pl.xpGain * 4.5)}%` }} />
                      </div>
                    </div>
                    <span className="text-[11px] font-bold text-[#4ade80] whitespace-nowrap">+{pl.xpGain} XP</span>
                    <div className="px-2 py-0.5 rounded bg-[#f5b82e]/15 border border-[#f5b82e] text-[#f5b82e] text-xs font-extrabold tabular-nums">
                      {pl.rating}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-white/10 bg-[#0d141c] shrink-0">
          <button
            type="button"
            onClick={onContinue}
            className="w-full py-2.5 rounded-lg bg-[#ef4444] hover:bg-[#dc2626] text-white font-bold text-sm transition-colors cursor-pointer"
          >
            Continuar
          </button>
        </div>
      </div>
    </div>
  );
}

function FinanceRow({
  label,
  value,
  negative,
  bold,
}: {
  label: string;
  value: string;
  negative?: boolean;
  bold?: boolean;
}) {
  return (
    <div className={`flex items-center justify-between gap-2 ${bold ? 'font-bold text-sm pt-0.5' : ''}`}>
      <span className={bold ? 'text-white' : 'text-slate-300'}>{label}</span>
      <span className={`font-mono-tab tabular-nums ${negative ? 'text-[#f87171]' : 'text-[#f5b82e]'}`}>
        ● {value}
      </span>
    </div>
  );
}
