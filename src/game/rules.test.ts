import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceConstructionPhase,
  advanceMonth,
  buildFacility,
  buyPlayer,
  clearLastMatchResult,
  completeAllConstruction,
  computePortfolioCapacity,
  computeSecurityCompliance,
  computeStadiumCapacity,
  computeTierLevel,
  createAdditionalStadium,
  createInitialGameState,
  hireStaff,
  refreshTransferMarket,
  renameClub,
  repairAllMaintenance,
  sellPlayer,
  skipActiveEventToEnd,
  startEventNow,
  startMonthlyFixture,
  stepActiveEvent,
  switchActiveStadium,
  takeLoan,
  unlockParcel,
} from './rules';
import { buildStadiumFootprint3D } from './stadiumGeo3d';

test('campaign starts on an empty site at phase 0 with tighter €9.8M balance', () => {
  const s = createInitialGameState('campana');
  assert.equal(s.constructionPhase, 0);
  assert.equal(computeStadiumCapacity(s), 0);
  assert.equal(s.balance, 9800000);
  assert.ok(s.squad.length >= 7);
  assert.equal(s.transferMarket.length, 8);
});

test('advancing construction phases increments phase, reduces balance, and increases capacity after phase 7', () => {
  let s = createInitialGameState('campana');
  const startBalance = s.balance;
  for (let i = 0; i < 8; i++) {
    const res = advanceConstructionPhase(s);
    assert.equal(res.ok, true);
    s = res.next;
  }
  assert.equal(s.constructionPhase, 8);
  assert.ok(s.balance < startBalance);
  assert.ok(computeStadiumCapacity(s) > 0);
});

test('cannot build facility in locked parcel until unlocked', () => {
  let s = takeLoan(createInitialGameState('campana'), 7000000);
  s = completeAllConstruction(s);
  const fail = buildFacility(s, 'hotel_campus');
  assert.equal(fail.ok, false);
  const unl = unlockParcel(s, 'este');
  assert.equal(unl.ok, true);
  const ok = buildFacility(unl.next, 'hotel_campus');
  assert.equal(ok.ok, true);
  assert.ok(ok.next.builtFacilities.includes('hotel_campus'));
});

test('hiring security staff increases security compliance', () => {
  let s = createInitialGameState('campana');
  const before = computeSecurityCompliance(s);
  const res = hireStaff(s, 'seguridad');
  assert.equal(res.ok, true);
  assert.ok(computeSecurityCompliance(res.next) > before);
});

test('tier level scales from 1 to 5 with capacity and reputation', () => {
  assert.equal(computeTierLevel(2000, 0.5), 1);
  assert.equal(computeTierLevel(9000, 1.8), 2);
  assert.equal(computeTierLevel(25000, 2.8), 3);
  assert.equal(computeTierLevel(48000, 3.8), 4);
  assert.equal(computeTierLevel(85000, 4.6), 5);
});

test('launching and completing an event yields revenue and increments eventsHosted', () => {
  let s = createInitialGameState('libre');
  const started = startEventNow(s, 'partido_liga', 45);
  assert.equal(started.ok, true);
  s = started.next;
  assert.ok(s.activeEvent !== null);
  for (let i = 0; i < 20; i++) {
    s = stepActiveEvent(s, 1.0).next;
  }
  assert.equal(s.activeEvent, null);
  assert.equal(s.eventsHosted, 4);
});

test('advanceMonth appends a ledger entry and decays maintenance', () => {
  const s = createInitialGameState('libre');
  const beforeLen = s.monthlyHistory.length;
  const next = advanceMonth(s);
  assert.equal(next.monthlyHistory.length, beforeLen + 1);
  const rep = repairAllMaintenance(next);
  assert.equal(rep.ok, true);
  assert.equal(rep.next.maintenance.every((m) => m.health === 100), true);
});

test('advancing past 12 months keeps monthIndex keys strictly unique', () => {
  let s = createInitialGameState('libre');
  for (let i = 0; i < 15; i++) {
    s = advanceMonth(s);
  }
  const indices = s.monthlyHistory.map((h) => h.monthIndex);
  assert.equal(indices.length, 12);
  assert.equal(new Set(indices).size, indices.length);
});

test('multi-stadium portfolio supports creating and switching between stadiums', () => {
  let s = createInitialGameState('libre');
  assert.equal(s.stadiums.length, 2);
  const initialPortfolio = computePortfolioCapacity(s);
  const coastalId = s.stadiums[1].id;

  s = switchActiveStadium(s, coastalId);
  assert.equal(s.activeStadiumId, coastalId);
  assert.equal(s.customization.biome, 'costa');

  const created = createAdditionalStadium(s, {
    name: 'Coliseo Cumbre Norte',
    city: 'Pirineos',
    biome: 'montana',
    shape: 'octagonal',
    primaryColor: '#7f1d1d',
    secondaryColor: '#d9a441',
    built: true,
  });
  assert.equal(created.ok, true);
  s = created.next;
  assert.equal(s.stadiums.length, 3);
  assert.equal(s.customization.biome, 'montana');
  assert.ok(computePortfolioCapacity(s) > initialPortfolio);
});

test('monthly fixtures rotate each month and can be played with result recorded', () => {
  let s = createInitialGameState('libre');
  assert.equal(s.monthlyFixtures.length, 5);
  assert.equal(new Set(s.monthlyFixtures.map((f) => f.title)).size, 5);
  const firstMonthIds = s.monthlyFixtures.map((f) => f.id).join(',');

  const fx = s.monthlyFixtures[0];
  const started = startMonthlyFixture(s, fx.id);
  assert.equal(started.ok, true);
  s = started.next;
  assert.equal(s.activeEvent?.fixtureId, fx.id);
  for (let i = 0; i < 20; i++) {
    s = stepActiveEvent(s, 1.0).next;
  }
  assert.equal(s.monthlyFixtures[0].played, true);
  assert.ok(s.monthlyFixtures[0].resultText);

  const nextMonth = advanceMonth(s);
  assert.equal(nextMonth.monthlyFixtures.length, 5);
  assert.notEqual(nextMonth.monthlyFixtures.map((f) => f.id).join(','), firstMonthIds);
  assert.equal(nextMonth.monthlyFixtures.every((f) => !f.played), true);
});

test('buying, selling, scouting players and renaming club sync across state', () => {
  let s = createInitialGameState('libre');
  const startLen = s.squad.length;
  const target = s.transferMarket[0];
  const bought = buyPlayer(s, target.id);
  assert.equal(bought.ok, true);
  s = bought.next;
  assert.equal(s.squad.length, startLen + 1);
  assert.ok(s.squad.some((p) => p.id === target.id));

  const sold = sellPlayer(s, target.id);
  assert.equal(sold.ok, true);
  s = sold.next;
  assert.equal(s.squad.length, startLen);

  const scouted = refreshTransferMarket(s);
  assert.equal(scouted.ok, true);
  s = scouted.next;
  assert.equal(s.transferMarket.length, 8);

  s = renameClub(s, 'Atlético Galaxia');
  assert.equal(s.customization.clubName, 'Atlético Galaxia');
  assert.ok(s.stadiums.every((st) => st.customization.clubName === 'Atlético Galaxia'));
  assert.ok(s.leagueStandings.find((r) => r.isPlayer)?.team === 'Atlético Galaxia');
});

test('new desert, island, and arctic worlds can be created cleanly', () => {
  let s = createInitialGameState('libre');
  for (const biome of ['desierto', 'isla', 'artico'] as const) {
    const res = createAdditionalStadium(s, {
      name: `Arena ${biome}`,
      city: `Ciudad ${biome}`,
      biome,
      shape: 'bowl',
      primaryColor: '#b45309',
      secondaryColor: '#fef3c7',
      built: true,
    });
    assert.equal(res.ok, true);
    s = res.next;
    assert.equal(s.customization.biome, biome);
  }
  assert.equal(s.stadiums.length, 5);
});

test('live football match tracks minute, timeline, stats, skip-to-end, and post-match summary', () => {
  let s = createInitialGameState('libre');
  const fx = s.monthlyFixtures.find((f) => f.category === 'deportivo');
  assert.ok(fx, 'expected at least one deportivo monthly fixture');
  const started = startMonthlyFixture(s, fx.id);
  assert.equal(started.ok, true);
  s = started.next;
  assert.equal(s.activeEvent?.minute, 0);
  assert.ok((s.activeEvent?.possessionHome ?? 0) > 0);

  // Step halfway through the match
  for (let i = 0; i < 9; i++) {
    s = stepActiveEvent(s, 1.0).next;
  }
  assert.ok((s.activeEvent?.minute ?? 0) >= 40);
  assert.ok((s.activeEvent?.minute ?? 0) <= 50);

  // Skip to end and verify MatchResultSummary is populated
  const skipped = skipActiveEventToEnd(s);
  assert.equal(skipped.finished, true);
  s = skipped.next;
  assert.equal(s.activeEvent, null);
  assert.ok(s.lastMatchResult);
  assert.equal(s.lastMatchResult?.homeTeam, s.customization.clubName);
  assert.equal(s.lastMatchResult?.awayTeam, fx.rival);
  assert.ok((s.lastMatchResult?.attendance ?? 0) > 0);
  assert.ok((s.lastMatchResult?.ticketRevenue ?? 0) > 0);

  s = clearLastMatchResult(s);
  assert.equal(s.lastMatchResult, null);
});

test('buildStadiumFootprint3D creates a closed Flattener clearing and hollow 3D stadium layers', () => {
  const s = createInitialGameState('libre');
  const origin = { lat: 41.6523, lng: -4.7245 };
  const fp = buildStadiumFootprint3D(s.stadiums[0], origin);
  assert.ok(fp.flattenPath.length >= 12);
  assert.deepEqual(fp.flattenPath[0], fp.flattenPath[fp.flattenPath.length - 1]);

  for (const poly of fp.polygons) {
    assert.ok(poly.path.length >= 4);
    assert.deepEqual(poly.path[0], poly.path[poly.path.length - 1]);
    for (const pt of poly.path) {
      assert.ok(Number.isFinite(pt.lat) && Number.isFinite(pt.lng) && Number.isFinite(pt.altitude));
    }
  }

  const facade = fp.polygons.find((p) => p.id.endsWith('-facade'));
  assert.ok(facade && facade.extruded && facade.innerPaths && facade.innerPaths.length === 1);
  const roof = fp.polygons.find((p) => p.id.endsWith('-roof'));
  assert.ok(roof && !roof.extruded && roof.innerPaths && roof.innerPaths.length === 1);
  assert.ok(fp.polylines.length >= 6);
});

test('buildStadiumFootprint3D reacts live to tierCount, pitchPattern, roofStyle, and facadeStyle', () => {
  const s = createInitialGameState('libre');
  const base = s.stadiums[0];
  const origin = { lat: 41.6523, lng: -4.7245 };

  const edited = {
    ...base,
    customization: {
      ...base.customization,
      shape: 'octagonal' as const,
      tierCount: 3 as const,
      pitchPattern: 'cuadros' as const,
      roofStyle: 'abierta' as const,
      facadeStyle: 'iluminada' as const,
      capacityMultiplier: 1.15,
    },
  };
  const fpEdited = buildStadiumFootprint3D(edited, origin);
  assert.ok(fpEdited.polygons.some((p) => p.id.endsWith('-tier-top')));
  assert.ok(fpEdited.polygons.some((p) => p.id.endsWith('-tier-mid')));
  assert.ok(fpEdited.polygons.some((p) => p.id.includes('-cell-')));
  assert.equal(fpEdited.polygons.some((p) => p.id.endsWith('-roof')), false);
  const facade = fpEdited.polygons.find((p) => p.id.endsWith('-facade'));
  assert.ok(facade?.strokeColor?.includes('250, 204, 21'));
});

