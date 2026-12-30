import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import { GestureHandling, Map3D, MapMode, Marker3D, Popover, useMap3D } from '@vis.gl/react-google-maps/3d';
import type { Map3DRef } from '@vis.gl/react-google-maps/3d';
import type { StadiumSummary } from '../types/stadium';
import { computeSummaryCapacity, formatNumber } from '../game/rules';
import { buildStadiumFootprint3D, offsetMeters } from '../game/stadiumGeo3d';

// User-specified Valladolid coordinates. Altitude ~690 m matches Valladolid's ground
// elevation so defaultRange=800 looks down over the city instead of sitting below street level.
export const VALLADOLID_CENTER = {
  lat: 41.6523,
  lng: -4.7245,
  altitude: 690,
} as const;

interface ValladolidMap3DProps {
  stadiums: StadiumSummary[];
  activeStadiumId: string;
  onSelectStadium: (stadiumId: string) => void;
  onStartMatchForStadium: (stadiumId: string) => void;
  onOpenClubView: (stadiumId: string) => void;
  managingOnMap?: boolean;
}

interface PlacedStadium {
  stadium: StadiumSummary;
  origin: { lat: number; lng: number };
  markerPosition: { lat: number; lng: number; altitude: number };
  capacity: number;
}

// Minimum ~350m spacing around Valladolid center so each Flattener zone clears its own plot cleanly
const LOCAL_METER_OFFSETS: ReadonlyArray<{ dx: number; dy: number }> = [
  { dx: 0, dy: 0 },
  { dx: 360, dy: 240 },
  { dx: -360, dy: 220 },
  { dx: 340, dy: -260 },
  { dx: -350, dy: -240 },
  { dx: 0, dy: 410 },
];

function createBadgeDataUri(isCurrent: boolean): string {
  const bg = isCurrent ? '#dc2626' : '#0f172a';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="38" height="38" viewBox="0 0 38 38">` +
    `<circle cx="19" cy="19" r="16" fill="${bg}" stroke="#f8fafc" stroke-width="2.5"/>` +
    `<rect x="9" y="13" width="20" height="12" rx="4" fill="#16a34a" stroke="#ffffff" stroke-width="1.5"/>` +
    `<line x1="19" y1="13" x2="19" y2="25" stroke="#ffffff" stroke-width="1.2"/>` +
    `<circle cx="19" cy="19" r="2.6" fill="none" stroke="#ffffff" stroke-width="1.2"/>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Imperatively attaches FlattenerElement (clears/flattens existing 3D buildings under each stadium)
 * plus extruded Polygon3DElement & Polyline3DElement stadium geometry directly onto Map3DElement.
 * Memoized by visual signature so match ticks or UI state never flicker/recreate 3D geometry.
 */
function StadiumStructuresLayer({
  placedStadiums,
  visualKey,
}: {
  placedStadiums: PlacedStadium[];
  visualKey: string;
}) {
  const map3d = useMap3D('valladolid-map-3d');
  const maps3dLib = useMapsLibrary('maps3d');

  useEffect(() => {
    if (!map3d || !maps3dLib) return;

    const created: HTMLElement[] = [];

    for (const entry of placedStadiums) {
      const footprint = buildStadiumFootprint3D(entry.stadium, entry.origin);

      // 1. Clear / flatten existing 3D buildings in the stadium's plot using 2D lat/lng path
      try {
        if (maps3dLib.FlattenerElement) {
          const flattener = new maps3dLib.FlattenerElement();
          flattener.path = footprint.flattenPath.map(({ lat, lng }) => ({ lat, lng }));
          map3d.appendChild(flattener);
          created.push(flattener);
        }
      } catch {
        // Skip flattening gracefully if unsupported on current GPU/channel
      }

      // 2. Render extruded 3D stadium plaza, facade bowl, seating tiers, roof ring, pitch & towers
      for (const polySpec of footprint.polygons) {
        try {
          const poly = new maps3dLib.Polygon3DElement();
          poly.altitudeMode = 'RELATIVE_TO_GROUND';
          poly.extruded = polySpec.extruded;
          poly.drawsOccludedSegments = false;
          poly.fillColor = polySpec.fillColor;
          if (polySpec.strokeColor) poly.strokeColor = polySpec.strokeColor;
          if (polySpec.strokeWidth !== undefined) poly.strokeWidth = polySpec.strokeWidth;
          poly.path = polySpec.path;
          if (polySpec.innerPaths && polySpec.innerPaths.length > 0) {
            poly.innerPaths = polySpec.innerPaths;
          }
          map3d.appendChild(poly);
          created.push(poly);
        } catch {
          // Ignore individual geometry error without crashing map
        }
      }

      // 3. Crisp white FIFA pitch markings (touchlines, halfway line, center circle, boxes)
      for (const lineSpec of footprint.polylines) {
        try {
          const line = new maps3dLib.Polyline3DElement();
          line.altitudeMode = 'RELATIVE_TO_GROUND';
          line.extruded = false;
          line.strokeColor = lineSpec.strokeColor;
          line.strokeWidth = lineSpec.strokeWidth;
          line.path = lineSpec.path;
          map3d.appendChild(line);
          created.push(line);
        } catch {
          // Ignore line error safely
        }
      }
    }

    return () => {
      for (const node of created) {
        try {
          node.remove();
        } catch {
          // Already detached
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map3d, maps3dLib, visualKey]);

  return null;
}

class MapErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled gracefully by fallback UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          style={{
            width: '100vw',
            height: '100vh',
            background: '#0b0f14',
            color: '#f8fafc',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '14px',
            padding: '24px',
            textAlign: 'center',
          }}
        >
          No se pudo cargar el mapa 3D de Valladolid en este navegador (requiere WebGL2).
        </div>
      );
    }
    return this.props.children;
  }
}

export function ValladolidMap3D({
  stadiums,
  activeStadiumId,
  onSelectStadium,
  onStartMatchForStadium,
  onOpenClubView,
  managingOnMap = false,
}: ValladolidMap3DProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const mapRef = useRef<Map3DRef | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);

  const visualKey = useMemo(
    () =>
      stadiums
        .map(
          (s) =>
            `${s.id}:${s.customization.shape}:${s.customization.tierCount}:${s.customization.roofStyle}:${s.customization.facadeStyle}:${s.customization.facadeColor}:${s.customization.seatPrimaryColor}:${s.customization.seatSecondaryColor}:${s.customization.pitchPattern}:${(s.customization.capacityMultiplier ?? 1).toFixed(2)}:${s.customization.name}`,
        )
        .join('|'),
    [stadiums],
  );

  const placedStadiums = useMemo<PlacedStadium[]>(() => {
    return stadiums.map((stadium, index) => {
      const off = LOCAL_METER_OFFSETS[index % LOCAL_METER_OFFSETS.length];
      const pt = offsetMeters(VALLADOLID_CENTER, off.dx, off.dy, 0);
      const origin = { lat: pt.lat, lng: pt.lng };
      return {
        stadium,
        origin,
        capacity: computeSummaryCapacity(stadium),
        markerPosition: {
          lat: origin.lat,
          lng: origin.lng,
          altitude: 30,
        },
      };
    });
  }, [stadiums]);

  const selected = useMemo(
    () => placedStadiums.find((p) => p.stadium.id === selectedId) ?? null,
    [placedStadiums, selectedId],
  );

  // Fly smoothly to newly selected active stadium or frame it cleanly above the editor drawer when managingOnMap
  const prevActiveRef = useRef(activeStadiumId);
  const prevManagingRef = useRef(managingOnMap);
  useEffect(() => {
    const activeChanged = prevActiveRef.current !== activeStadiumId;
    const managingChanged = prevManagingRef.current !== managingOnMap;
    prevActiveRef.current = activeStadiumId;
    prevManagingRef.current = managingOnMap;
    if (!activeChanged && !managingChanged) return;
    const entry = placedStadiums.find((p) => p.stadium.id === activeStadiumId);
    if (!entry || !mapRef.current) return;
    // Shift camera target slightly south when drawer is docked at the bottom so stadium sits clearly in upper viewport
    const targetPt = managingOnMap ? offsetMeters(entry.origin, 0, -75, 0) : entry.origin;
    try {
      mapRef.current.flyCameraTo({
        endCamera: {
          center: {
            lat: targetPt.lat,
            lng: targetPt.lng,
            altitude: VALLADOLID_CENTER.altitude,
          },
          tilt: managingOnMap ? 58 : 65,
          range: managingOnMap ? 540 : 800,
          heading: 0,
        },
        durationMillis: 850,
      });
    } catch {
      // Ignore camera animation failure on unsupported browsers
    }
  }, [activeStadiumId, managingOnMap, placedStadiums]);

  const handleMarkerClick = useCallback(
    (entry: PlacedStadium) => {
      setSelectedId(entry.stadium.id);
      onSelectStadium(entry.stadium.id);
      try {
        mapRef.current?.flyCameraTo({
          endCamera: {
            center: {
              lat: entry.origin.lat,
              lng: entry.origin.lng,
              altitude: VALLADOLID_CENTER.altitude,
            },
            tilt: 65,
            range: 460,
            heading: 0,
          },
          durationMillis: 850,
        });
      } catch {
        // Ignore camera animation failure on unsupported browsers
      }
    },
    [onSelectStadium],
  );

  return (
    <MapErrorBoundary>
      <div
        style={{ width: '100vw', height: '100vh', position: 'relative', overflow: 'hidden', background: '#0b0f14' }}
        data-testid="valladolid-map-3d-wrapper"
      >
        <APIProvider
          apiKey={apiKey}
          libraries={['maps3d', 'marker']}
          language="es"
          region="ES"
        >
          <Map3D
            ref={mapRef}
            id="valladolid-map-3d"
            style={{ width: '100vw', height: '100vh', display: 'block' }}
            defaultCenter={VALLADOLID_CENTER}
            defaultTilt={65}
            defaultRange={800}
            defaultHeading={0}
            mode={MapMode.HYBRID}
            gestureHandling={GestureHandling.AUTO}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            onError={() => {
              setMapError('No se pudo inicializar la vista WebGL2 del mapa 3D de Valladolid.');
            }}
          >
            <StadiumStructuresLayer placedStadiums={placedStadiums} visualKey={visualKey} />

            {placedStadiums.map((entry) => {
              const isCurrent = entry.stadium.id === activeStadiumId;
              return (
                <Marker3D
                  key={entry.stadium.id}
                  position={entry.markerPosition}
                  altitudeMode="RELATIVE_TO_GROUND"
                  label={entry.stadium.customization.name}
                  title={`${entry.stadium.customization.name} · ${formatNumber(entry.capacity)} asientos`}
                  onClick={() => handleMarkerClick(entry)}
                >
                  <img
                    src={createBadgeDataUri(isCurrent)}
                    alt=""
                    width={38}
                    height={38}
                    style={{ display: 'block' }}
                  />
                </Marker3D>
              );
            })}

            {selected && (
              <Popover
                position={{
                  lat: selected.origin.lat,
                  lng: selected.origin.lng,
                  altitude: 44,
                }}
                altitudeMode="RELATIVE_TO_GROUND"
                open
                onClose={() => setSelectedId(null)}
                headerContent={
                  <div style={{ fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>
                    {selected.stadium.customization.name}
                  </div>
                }
              >
                <div
                  style={{
                    minWidth: '210px',
                    fontFamily: 'Plus Jakarta Sans, system-ui, sans-serif',
                    color: '#0f172a',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ fontSize: '12px', color: '#475569' }}>
                    {selected.stadium.customization.clubName} · {formatNumber(selected.capacity)} asientos
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        const id = selected.stadium.id;
                        setSelectedId(null);
                        onStartMatchForStadium(id);
                      }}
                      style={{
                        flex: 1,
                        background: '#dc2626',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '7px 10px',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Jugar partido
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const id = selected.stadium.id;
                        setSelectedId(null);
                        onOpenClubView(id);
                      }}
                      style={{
                        flex: 1,
                        background: '#0f172a',
                        color: '#f8fafc',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '7px 10px',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Gestionar
                    </button>
                  </div>
                </div>
              </Popover>
            )}
          </Map3D>
        </APIProvider>

        {mapError && (
          <div
            role="alert"
            style={{
              position: 'fixed',
              bottom: '16px',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 40,
              background: '#111827',
              color: '#f8fafc',
              border: '1px solid #f59e0b',
              borderRadius: '8px',
              padding: '10px 16px',
              fontSize: '13px',
            }}
          >
            {mapError}
          </div>
        )}
      </div>
    </MapErrorBoundary>
  );
}
