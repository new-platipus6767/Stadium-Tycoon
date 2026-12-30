import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  advanceConstructionPhase,
  advanceMonth,
  buildFacility,
  buyPlayer,
  clearLastMatchResult,
  completeAllConstruction,
  computeSecurityCompliance,
  createAdditionalStadium,
  createInitialGameState,
  fireStaff,
  formatNumber,
  getSnapshot,
  hireStaff,
  isUnlimitedMoney,
  loadGameState,
  refreshTransferMarket,
  renameClub,
  repairAllMaintenance,
  repairMaintenanceItem,
  saveGameState,
  sellPlayer,
  skipActiveEventToEnd,
  startEventNow,
  startMonthlyFixture,
  stepActiveEvent,
  switchActiveStadium,
  syncActiveStadium,
  takeLoan,
  unlockParcel,
} from './game/rules';
import { soundEngine } from './game/sound';
import { StadiumCanvas } from './scene/StadiumCanvas';
import { TitleScreen } from './components/TitleScreen';
import { TopHudBar } from './components/TopHudBar';
import { BottomDock } from './components/BottomDock';
import { ManagementDrawer } from './components/ManagementDrawer';
import { PauseModal } from './components/PauseModal';
import { ValladolidMap3D } from './components/ValladolidMap3D';
import { LiveMatchOverlay, MatchResultModal } from './components/LiveMatchOverlay';
import type { MatchPlaybackSpeed } from './components/LiveMatchOverlay';
import type {
  CameraMode,
  FacilityZone,
  GameMode,
  GameScreenState,
  GameState,
  ManagementTab,
  StadiumBiome,
  StadiumCustomization,
  StadiumShape,
  TimeOfDayPreset,
  WeatherType,
} from './types/stadium';

export default function App() {
  const initialSave = useMemo(() => loadGameState(), []);
  const autoStart = useMemo(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('autostart') === '1',
    [],
  );

  const initialView = useMemo<'mapa' | 'juego'>(() => {
    if (typeof window === 'undefined') return 'mapa';
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1' || params.get('vista') === 'juego') return 'juego';
    return 'mapa';
  }, []);

  const [viewMode, setViewMode] = useState<'mapa' | 'juego'>(initialView);
  const [managingOnMap, setManagingOnMap] = useState(false);
  const [selectedMode, setSelectedMode] = useState<GameMode>('campana');
  const [screenState, setScreenState] = useState<GameScreenState>(autoStart || initialView === 'mapa' ? 'playing' : 'title');
  const [gameState, setGameState] = useState<GameState>(() =>
    createInitialGameState(autoStart || initialView === 'mapa' ? 'libre' : 'campana'),
  );
  const [cameraMode, setCameraMode] = useState<CameraMode>('aerial');
  const [activeTab, setActiveTab] = useState<ManagementTab | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [muted, setMuted] = useState(false);
  const [fireworkTrigger, setFireworkTrigger] = useState(0);
  const [matchSpeed, setMatchSpeed] = useState<MatchPlaybackSpeed>(1);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [toastText, setToastText] = useState<{ id: number; text: string; tone: 'gold' | 'green' | 'amber' | 'red' } | null>(null);

  const snapshot = useMemo(() => getSnapshot(gameState), [gameState]);

  // Listen for Google Maps Platform demo key quota exhaustion
  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Mirror state machine to body dataset
  useEffect(() => {
    document.body.dataset.state = viewMode === 'mapa' ? (managingOnMap ? 'mapa-gestion' : 'mapa') : screenState;
  }, [screenState, viewMode, managingOnMap]);

  // Show toast briefly whenever state updates lastToast
  useEffect(() => {
    if (!gameState.lastToast) return;
    setToastText(gameState.lastToast);
    const id = window.setTimeout(() => {
      setToastText((curr) => (curr?.id === gameState.lastToast?.id ? null : curr));
    }, 3600);
    return () => window.clearTimeout(id);
  }, [gameState.lastToast]);

  // Simulation heartbeat (4 Hz, completely decoupled from Three.js render loop)
  useEffect(() => {
    if (viewMode === 'juego' && screenState !== 'playing') return;
    const timer = window.setInterval(() => {
      setGameState((prev) => {
        if (!prev.activeEvent && !prev.autoCycleTime) return prev;
        let next = prev;
        if (viewMode === 'juego' && prev.autoCycleTime) {
          next = { ...next, hourOfDay: (prev.hourOfDay + 0.04) % 24 };
        }
        if (next.activeEvent) {
          const dt = next.activeEvent.category === 'deportivo' ? 0.25 * matchSpeed : 0.25;
          const res = stepActiveEvent(next, dt);
          next = res.next;
          if (res.goalScored) {
            soundEngine.playGoalHorn();
            setFireworkTrigger((c) => c + 1);
          }
          if (res.finished) {
            soundEngine.playCash();
            soundEngine.playCrowdCheer(1.5);
          }
        }
        return next;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [screenState, viewMode, matchSpeed]);

  // Global keyboard shortcuts (1-4 cameras, H toggle dock, M mute, Esc/P pause)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      if (viewMode === 'mapa' && !managingOnMap) return;
      if (viewMode === 'juego' && screenState === 'title') return;

      const key = e.key.toLowerCase();
      if (key === 'escape') {
        e.preventDefault();
        if (viewMode === 'mapa') {
          if (screenState === 'paused') {
            setScreenState('playing');
          } else if (activeTab) {
            setActiveTab(null);
          } else {
            setManagingOnMap(false);
          }
          return;
        }
        setScreenState((s) => (s === 'playing' ? 'paused' : s === 'paused' ? 'playing' : s));
        return;
      }
      if (key === 'p' && viewMode === 'juego') {
        e.preventDefault();
        setScreenState((s) => (s === 'playing' ? 'paused' : s === 'paused' ? 'playing' : s));
        return;
      }
      if (screenState !== 'playing') return;

      if (viewMode === 'juego') {
        if (key === '1') setCameraMode('aerial');
        else if (key === '2') setCameraMode('first_person');
        else if (key === '3') setCameraMode('third_person');
        else if (key === '4') setCameraMode('cinematic');
      }
      if (key === 'h') setDockCollapsed((c) => !c);
      else if (key === 'm') {
        setMuted((m) => {
          soundEngine.setMuted(!m);
          return !m;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screenState, viewMode, managingOnMap, activeTab]);

  const handleStartNew = useCallback(() => {
    soundEngine.playClick();
    const fresh = createInitialGameState(selectedMode);
    setGameState(fresh);
    setCameraMode('aerial');
    setActiveTab(selectedMode === 'campana' ? 'construccion' : null);
    setDockCollapsed(false);
    setScreenState('playing');
    document.body.dataset.state = 'playing';
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, [selectedMode]);

  const handleContinue = useCallback(() => {
    if (!initialSave) return;
    soundEngine.playClick();
    setGameState(initialSave.state);
    setScreenState('playing');
    document.body.dataset.state = 'playing';
  }, [initialSave]);

  const handleSave = useCallback(() => {
    const ok = saveGameState(gameState);
    soundEngine.playClick();
    setGameState((prev) => ({
      ...prev,
      lastToast: {
        id: Date.now(),
        text: ok ? 'Partida guardada localmente.' : 'No se pudo guardar la partida.',
        tone: ok ? 'green' : 'amber',
      },
    }));
  }, [gameState]);

  const handleAdvancePhase = useCallback(() => {
    setGameState((prev) => {
      const res = advanceConstructionPhase(prev);
      if (res.ok) {
        soundEngine.playBuild();
        if (res.next.constructionPhase === 17) {
          soundEngine.playFirework();
          soundEngine.playCrowdCheer(2.0);
          setFireworkTrigger((c) => c + 1);
        }
        return res.next;
      }
      return {
        ...prev,
        lastToast: { id: Date.now(), text: res.reason ?? 'No se pudo construir.', tone: 'amber' },
      };
    });
  }, []);

  const handleCompleteAll = useCallback(() => {
    setGameState((prev) => {
      const next = completeAllConstruction(prev);
      if (next.constructionPhase === 17 && prev.constructionPhase < 17) {
        soundEngine.playFirework();
        soundEngine.playCrowdCheer(2.0);
        setFireworkTrigger((c) => c + 1);
      }
      return next;
    });
  }, []);

  const handleUpdateCustomization = useCallback((patch: Partial<StadiumCustomization>) => {
    setGameState((prev) => {
      let next = prev;
      if (patch.clubName !== undefined && patch.clubName !== prev.customization.clubName) {
        next = renameClub(next, patch.clubName);
      }
      const { clubName: _ignored, ...rest } = patch;
      if (Object.keys(rest).length === 0) return next;
      return syncActiveStadium({
        ...next,
        customization: { ...next.customization, ...rest },
      });
    });
  }, []);

  const handleRenameClub = useCallback((newName: string) => {
    soundEngine.playClick();
    setGameState((prev) => renameClub(prev, newName));
  }, []);

  const handleBuyPlayer = useCallback((playerId: string) => {
    setGameState((prev) => {
      const res = buyPlayer(prev, playerId);
      if (res.ok) {
        soundEngine.playCash();
        return res.next;
      }
      return {
        ...prev,
        lastToast: { id: Date.now(), text: res.reason ?? 'No se pudo fichar.', tone: 'amber' },
      };
    });
  }, []);

  const handleSellPlayer = useCallback((playerId: string) => {
    setGameState((prev) => {
      const res = sellPlayer(prev, playerId);
      if (res.ok) {
        soundEngine.playCash();
        return res.next;
      }
      return {
        ...prev,
        lastToast: { id: Date.now(), text: res.reason ?? 'No se pudo vender.', tone: 'amber' },
      };
    });
  }, []);

  const handleRefreshMarket = useCallback(() => {
    setGameState((prev) => {
      const res = refreshTransferMarket(prev);
      if (res.ok) {
        soundEngine.playClick();
        return res.next;
      }
      return {
        ...prev,
        lastToast: { id: Date.now(), text: res.reason ?? 'Sin saldo para ojeadores.', tone: 'amber' },
      };
    });
  }, []);

  const handleSwitchStadium = useCallback((stadiumId: string) => {
    soundEngine.playClick();
    setGameState((prev) => switchActiveStadium(prev, stadiumId));
    setFireworkTrigger((c) => c + 1);
  }, []);

  const handleCreateStadium = useCallback(
    (opts: {
      name: string;
      city: string;
      biome: StadiumBiome;
      shape: StadiumShape;
      primaryColor: string;
      secondaryColor: string;
      built?: boolean;
    }) => {
      setGameState((prev) => {
        const res = createAdditionalStadium(prev, opts);
        if (res.ok) {
          soundEngine.playBuild();
          soundEngine.playFirework();
          setFireworkTrigger((c) => c + 1);
          return res.next;
        }
        return {
          ...prev,
          lastToast: { id: Date.now(), text: res.reason ?? 'No se pudo crear el estadio.', tone: 'amber' },
        };
      });
    },
    [],
  );

  const handleBuildFacility = useCallback((id: string) => {
    setGameState((prev) => {
      const res = buildFacility(prev, id);
      if (res.ok) {
        soundEngine.playBuild();
        return res.next;
      }
      return {
        ...prev,
        lastToast: { id: Date.now(), text: res.reason ?? 'No se pudo construir.', tone: 'amber' },
      };
    });
  }, []);

  const handleUnlockParcel = useCallback((zone: FacilityZone) => {
    setGameState((prev) => {
      const res = unlockParcel(prev, zone);
      if (res.ok) {
        soundEngine.playCash();
        return res.next;
      }
      return {
        ...prev,
        lastToast: { id: Date.now(), text: res.reason ?? 'No se pudo ampliar.', tone: 'amber' },
      };
    });
  }, []);

  const handleAdvanceMonth = useCallback(() => {
    soundEngine.playCash();
    setGameState((prev) => advanceMonth(prev));
  }, []);

  const handleTakeLoan = useCallback((amount: number) => {
    soundEngine.playCash();
    setGameState((prev) => takeLoan(prev, amount));
  }, []);

  const handleStartEvent = useCallback((definitionId: string) => {
    setGameState((prev) => {
      const res = startEventNow(prev, definitionId, prev.ticketPrice);
      if (res.ok) {
        soundEngine.playCrowdCheer(1.6);
        if (res.next.activeEvent?.fireworksActive) {
          soundEngine.playFirework();
          setFireworkTrigger((c) => c + 1);
        }
        return res.next;
      }
      return {
        ...prev,
        lastToast: { id: Date.now(), text: res.reason ?? 'No se pudo iniciar el evento.', tone: 'amber' },
      };
    });
  }, []);

  const handleStartFixture = useCallback((fixtureId: string) => {
    setGameState((prev) => {
      const res = startMonthlyFixture(prev, fixtureId);
      if (res.ok) {
        soundEngine.playCrowdCheer(1.8);
        if (res.next.activeEvent?.fireworksActive) {
          soundEngine.playFirework();
          setFireworkTrigger((c) => c + 1);
        }
        return res.next;
      }
      return {
        ...prev,
        lastToast: { id: Date.now(), text: res.reason ?? 'No se pudo iniciar el partido.', tone: 'amber' },
      };
    });
  }, []);

  const handleHireStaff = useCallback((roleId: string) => {
    setGameState((prev) => {
      const res = hireStaff(prev, roleId);
      if (res.ok) {
        soundEngine.playClick();
        return res.next;
      }
      return {
        ...prev,
        lastToast: { id: Date.now(), text: res.reason ?? 'Sin saldo suficiente.', tone: 'amber' },
      };
    });
  }, []);

  const handleUpgradeSecurity = useCallback((kind: 'cctv' | 'exits' | 'access' | 'fire') => {
    setGameState((prev) => {
      const costs = { cctv: 65000, exits: 90000, access: 140000, fire: 120000 };
      const cost = costs[kind];
      if (!isUnlimitedMoney(prev) && prev.balance < cost) {
        return { ...prev, lastToast: { id: Date.now(), text: 'Saldo insuficiente para seguridad.', tone: 'amber' } };
      }
      const nextSec = { ...prev.security };
      if (kind === 'cctv') nextSec.cctvCameras += 8;
      if (kind === 'exits') nextSec.emergencyExits += 4;
      if (kind === 'access') nextSec.accessControl = true;
      if (kind === 'fire') nextSec.fireProtection = true;
      const updated = {
        ...prev,
        balance: isUnlimitedMoney(prev) ? prev.balance : prev.balance - cost,
        security: nextSec,
        lastToast: { id: Date.now(), text: 'Sistema de seguridad mejorado.', tone: 'green' as const },
      };
      updated.security.complianceScore = computeSecurityCompliance(updated);
      soundEngine.playBuild();
      return updated;
    });
  }, []);

  const handleSetTimePreset = useCallback((preset: TimeOfDayPreset) => {
    const map: Record<TimeOfDayPreset, number> = {
      manana: 8.5,
      mediodia: 13.0,
      atardecer: 17.6,
      noche: 22.0,
    };
    setGameState((prev) => ({ ...prev, hourOfDay: map[preset] }));
  }, []);

  const handleSetWeather = useCallback((w: WeatherType) => {
    setGameState((prev) => ({ ...prev, weather: w }));
  }, []);

  const handleStartMatchForStadium = useCallback((stadiumId: string) => {
    setMatchSpeed(1);
    setGameState((prev) => {
      const switched = switchActiveStadium(prev, stadiumId);
      const nextFixture = switched.monthlyFixtures.find((f) => !f.played && f.category === 'deportivo');
      const res = nextFixture
        ? startMonthlyFixture(switched, nextFixture.id)
        : startEventNow(switched, 'partido_liga', switched.ticketPrice);
      if (res.ok) {
        soundEngine.playCrowdCheer(1.6);
        return res.next;
      }
      return {
        ...switched,
        lastToast: { id: Date.now(), text: res.reason ?? 'No se pudo iniciar el partido.', tone: 'amber' },
      };
    });
  }, []);

  const handleOpenClubView = useCallback((stadiumId: string) => {
    soundEngine.playClick();
    setGameState((prev) => switchActiveStadium(prev, stadiumId));
    setActiveTab('estadio');
    setDockCollapsed(false);
    setManagingOnMap(true);
    setScreenState('playing');
  }, []);

  const handleSkipMatch = useCallback(() => {
    setGameState((prev) => {
      if (!prev.activeEvent) return prev;
      const res = skipActiveEventToEnd(prev);
      if (res.finished) {
        soundEngine.playCash();
        soundEngine.playCrowdCheer(1.4);
      }
      return res.next;
    });
  }, []);

  const handleDismissMatchResult = useCallback(() => {
    soundEngine.playClick();
    setGameState((prev) => clearLastMatchResult(prev));
  }, []);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#0b0f14]">
      {/* Mandatory Demo Key Quota Exceeded Banner (Case A) */}
      {quotaExceeded && (
        <div
          role="alert"
          className="fixed top-0 left-0 right-0 z-50 bg-amber-50 border-b border-amber-300 px-4 py-2 text-xs text-amber-900 flex items-center justify-center gap-2"
        >
          <span>
            La cuota diaria de la clave de demostración de Google Maps se ha agotado.{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline"
            >
              Ver instrucciones para activar tu propia clave
            </a>
          </span>
        </div>
      )}

      {/* Default pure 100vw x 100vh Photorealistic 3D Google Map of Valladolid */}
      {viewMode === 'mapa' ? (
        <ValladolidMap3D
          stadiums={gameState.stadiums}
          activeStadiumId={gameState.activeStadiumId}
          managingOnMap={managingOnMap}
          onSelectStadium={(id) => setGameState((prev) => switchActiveStadium(prev, id))}
          onStartMatchForStadium={handleStartMatchForStadium}
          onOpenClubView={handleOpenClubView}
        />
      ) : (
        <>
          {/* Persistent 3D World Canvas (only when explicitly requested via ?vista=juego) */}
          <StadiumCanvas
            gameState={gameState}
            cameraMode={cameraMode}
            screenState={screenState}
            fireworkTriggerCount={fireworkTrigger}
          />

          {/* Title Screen overlay on live orbiting stadium */}
          {screenState === 'title' && (
            <TitleScreen
              selectedMode={selectedMode}
              onSelectMode={setSelectedMode}
              onStartNew={handleStartNew}
              hasSave={!!initialSave}
              onContinue={handleContinue}
            />
          )}
        </>
      )}

      {/* Management HUD floating over Valladolid 3D Map (when managingOnMap) OR standalone 3D world */}
      {((viewMode === 'mapa' && managingOnMap && screenState === 'playing') ||
        (viewMode === 'juego' && screenState === 'playing')) && (
        <>
          <TopHudBar
            gameState={gameState}
            snapshot={snapshot}
            cameraMode={cameraMode}
            muted={muted}
            onChangeCamera={setCameraMode}
            onSetWeather={handleSetWeather}
            onSetTimePreset={handleSetTimePreset}
            onToggleMute={() => {
              soundEngine.setMuted(!muted);
              setMuted(!muted);
            }}
            onSave={handleSave}
            onPause={() => setScreenState('paused')}
            onSwitchStadium={handleSwitchStadium}
            cleanMapLabel={viewMode === 'mapa' ? 'Mapa limpio' : 'Mapa 3D'}
            hideWorldControls={viewMode === 'mapa'}
            onOpenMap3D={() => {
              soundEngine.playClick();
              setActiveTab(null);
              if (viewMode === 'mapa') {
                setManagingOnMap(false);
              } else {
                setViewMode('mapa');
              }
            }}
          />

          {/* Compact banner for non-football events (concerts/specials) */}
          {gameState.activeEvent && gameState.activeEvent.category !== 'deportivo' && (
            <div className="fixed top-[66px] left-1/2 -translate-x-1/2 z-20 px-5 py-2.5 rounded-lg bg-[#0d131a]/95 border border-[#d9a441]/60 flex items-center gap-5 pointer-events-none">
              <div className="text-center">
                <div className="text-[10px] uppercase tracking-wider text-[#d9a441]">En directo</div>
                <div className="font-display font-bold text-xl text-[#eef2f6] tracking-wide whitespace-nowrap">
                  {gameState.activeEvent.name}
                </div>
              </div>
              <div className="h-7 w-px bg-white/12" />
              <div className="text-xs">
                <div className="text-[#eef2f6] font-medium whitespace-nowrap">{gameState.activeEvent.lastHighlight}</div>
                <div className="mt-1 flex items-center gap-2 text-[10px] text-[#98a6b5] font-mono-tab">
                  <span>{formatNumber(gameState.activeEvent.attendance)} esp.</span>
                  <div className="w-24 h-1.5 rounded bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[#d9a441] transition-all"
                      style={{ width: `${Math.round(gameState.activeEvent.progress * 100)}%` }}
                    />
                  </div>
                  <span>{Math.round(gameState.activeEvent.progress * 100)}%</span>
                </div>
              </div>
            </div>
          )}

          {/* Non-blocking status toast */}
          {toastText && (
            <div
              role="status"
              className={`fixed top-[68px] right-4 z-30 px-4 py-2 rounded-md border text-xs font-medium pointer-events-none ${
                toastText.tone === 'gold'
                  ? 'bg-[#2a2315]/95 border-[#d9a441] text-[#f2c361]'
                  : toastText.tone === 'green'
                    ? 'bg-[#13291f]/95 border-[#22c55e]/60 text-[#4ade80]'
                    : 'bg-[#2b2012]/95 border-[#f59e0b]/60 text-[#fcd34d]'
              }`}
            >
              {toastText.text}
            </div>
          )}

          {/* Compact camera controls hint when walking in 1st/3rd person (standalone 3D world only) */}
          {viewMode === 'juego' && (cameraMode === 'first_person' || cameraMode === 'third_person') && !activeTab && (
            <div className="fixed bottom-[86px] left-1/2 -translate-x-1/2 z-10 px-4 py-1.5 rounded-md bg-[#0d131a]/88 border border-white/10 text-xs text-[#c7d2de] pointer-events-none whitespace-nowrap">
              WASD Caminar · Q/E Girar · 1 Volver a aérea
            </div>
          )}

          {/* Active Management Drawer docked cleanly above bottom bar */}
          {activeTab && !dockCollapsed && (
            <ManagementDrawer
              activeTab={activeTab}
              compactOnMap={viewMode === 'mapa'}
              gameState={gameState}
              snapshot={snapshot}
              onClose={() => setActiveTab(null)}
              onAdvancePhase={handleAdvancePhase}
              onCompleteAll={handleCompleteAll}
              onUpdateCustomization={handleUpdateCustomization}
              onBuildFacility={handleBuildFacility}
              onUnlockParcel={handleUnlockParcel}
              onAdvanceMonth={handleAdvanceMonth}
              onTakeLoan={handleTakeLoan}
              onSetTicketPrice={(price) => setGameState((p) => syncActiveStadium({ ...p, ticketPrice: price }))}
              onStartEvent={handleStartEvent}
              onStartFixture={handleStartFixture}
              onSwitchStadium={handleSwitchStadium}
              onCreateStadium={handleCreateStadium}
              onBuyPlayer={handleBuyPlayer}
              onSellPlayer={handleSellPlayer}
              onRefreshMarket={handleRefreshMarket}
              onRenameClub={handleRenameClub}
              onHireStaff={handleHireStaff}
              onFireStaff={(id) => setGameState((p) => fireStaff(p, id))}
              onRepairOne={(id) =>
                setGameState((p) => {
                  const res = repairMaintenanceItem(p, id);
                  if (res.ok) soundEngine.playBuild();
                  return res.ok ? res.next : p;
                })
              }
              onRepairAll={() =>
                setGameState((p) => {
                  const res = repairAllMaintenance(p);
                  if (res.ok) soundEngine.playBuild();
                  return res.ok ? res.next : p;
                })
              }
              onUpgradeSecurity={handleUpgradeSecurity}
              onToggleSponsor={(spId) =>
                setGameState((p) => ({
                  ...p,
                  sponsors: p.sponsors.map((s) => (s.id === spId ? { ...s, active: !s.active } : s)),
                }))
              }
              onUpgradeMarketing={() =>
                setGameState((p) => {
                  if (p.marketingLevel >= 5) return p;
                  const cost = 180000;
                  if (!isUnlimitedMoney(p) && p.balance < cost) return p;
                  soundEngine.playCash();
                  return {
                    ...p,
                    balance: isUnlimitedMoney(p) ? p.balance : p.balance - cost,
                    marketingLevel: p.marketingLevel + 1,
                    seasonTickets: p.seasonTickets + 1800,
                    lastToast: { id: Date.now(), text: `Marketing subido a Nivel ${p.marketingLevel + 1}`, tone: 'green' },
                  };
                })
              }
            />
          )}

          <BottomDock
            activeTab={activeTab}
            collapsed={dockCollapsed}
            onSelectTab={(tab) => {
              soundEngine.playClick();
              setActiveTab((curr) => (curr === tab ? null : tab));
            }}
            onToggleCollapse={() => setDockCollapsed((c) => !c)}
          />
        </>
      )}

      {/* Pause Modal */}
      {screenState === 'paused' && (
        <PauseModal
          gameState={gameState}
          snapshot={snapshot}
          onResume={() => setScreenState('playing')}
          onSave={handleSave}
          onRestart={() => {
            handleStartNew();
            if (viewMode === 'mapa') setManagingOnMap(true);
          }}
          onReturnTitle={() => {
            setActiveTab(null);
            if (viewMode === 'mapa') {
              setManagingOnMap(false);
              setScreenState('playing');
            } else {
              setScreenState('title');
            }
          }}
        />
      )}

      {/* Full Broadcast Live Match Screen (works over BOTH Valladolid 3D map and Club 3D mode) */}
      {gameState.activeEvent && gameState.activeEvent.category === 'deportivo' && (
        <LiveMatchOverlay
          clubName={gameState.customization.clubName}
          event={gameState.activeEvent}
          speed={matchSpeed}
          onChangeSpeed={setMatchSpeed}
          onSkipToEnd={handleSkipMatch}
        />
      )}

      {/* Post-Match Result / Victory Summary Modal */}
      {!gameState.activeEvent && gameState.lastMatchResult && (
        <MatchResultModal
          result={gameState.lastMatchResult}
          onContinue={handleDismissMatchResult}
        />
      )}
    </main>
  );
}
