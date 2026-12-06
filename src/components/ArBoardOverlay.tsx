import React, { useMemo, useRef, useState } from 'react';
import { PieceColor } from '../types/chess';
import {
  BoardCorners,
  Point2D,
  computeBoardHomography,
  projectBoardGridLines,
  projectSquareCenter,
  projectSquarePolygon,
} from '../engine/arHomography';
import { EnginePersona } from '../engine/magnusEngine';

export interface ArOverlayArrow {
  from: string;
  to: string;
  san: string;
  evalLabel: string;
  isPrimary: boolean;
}

interface ArBoardOverlayProps {
  corners: BoardCorners;
  orientation: PieceColor;
  arrows: ArOverlayArrow[];
  shouldShowArrows: boolean;
  enginePersona: EnginePersona;
  showGrid: boolean;
  isCalibrating: boolean;
  onCornersChange?: (next: BoardCorners) => void;
  gateHeadline: string;
  gateSublabel: string;
  boardStyleLabel?: string;
}

type CornerKey = keyof BoardCorners;

const CORNER_META: Array<{ key: CornerKey; label: string }> = [
  { key: 'topLeft', label: 'TL' },
  { key: 'topRight', label: 'TR' },
  { key: 'bottomRight', label: 'BR' },
  { key: 'bottomLeft', label: 'BL' },
];

export const ArBoardOverlay: React.FC<ArBoardOverlayProps> = ({
  corners,
  orientation,
  arrows,
  shouldShowArrows,
  enginePersona,
  showGrid,
  isCalibrating,
  onCornersChange,
  gateHeadline,
  gateSublabel,
  boardStyleLabel,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [draggingCorner, setDraggingCorner] = useState<CornerKey | null>(null);

  const homography = useMemo(() => computeBoardHomography(corners), [corners]);
  const gridLines = useMemo(() => projectBoardGridLines(homography), [homography]);

  const outlinePoints = `${corners.topLeft.x * 100},${corners.topLeft.y * 100} ${corners.topRight.x * 100},${corners.topRight.y * 100} ${corners.bottomRight.x * 100},${corners.bottomRight.y * 100} ${corners.bottomLeft.x * 100},${corners.bottomLeft.y * 100}`;

  const primaryColor = enginePersona === 'magnus' ? '#F59E0B' : '#10B981';
  const secondaryColor = enginePersona === 'magnus' ? '#38BDF8' : '#38BDF8';

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingCorner || !onCornersChange || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / rect.height));
    onCornersChange({
      ...corners,
      [draggingCorner]: { x, y },
    });
  };

  const renderProjectedArrow = (arrow: ArOverlayArrow, index: number) => {
    const start = projectSquareCenter(homography, arrow.from, orientation);
    const end = projectSquareCenter(homography, arrow.to, orientation);
    const fromPoly = projectSquarePolygon(homography, arrow.from, orientation);
    const toPoly = projectSquarePolygon(homography, arrow.to, orientation);
    if (!start || !end || !fromPoly || !toPoly) return null;

    const sx = start.x * 100;
    const sy = start.y * 100;
    const ex = end.x * 100;
    const ey = end.y * 100;
    const dx = ex - sx;
    const dy = ey - sy;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;

    // Shorten tip slightly so arrowhead lands crisply in the target square center
    const headLen = arrow.isPrimary ? 3.8 : 2.9;
    const tipX = ex - ux * 0.4;
    const tipY = ey - uy * 0.4;
    const shaftEndX = tipX - ux * headLen;
    const shaftEndY = tipY - uy * headLen;

    const perpX = -uy;
    const perpY = ux;
    const halfWidth = arrow.isPrimary ? 2.1 : 1.5;

    const p1 = `${tipX},${tipY}`;
    const p2 = `${shaftEndX + perpX * halfWidth},${shaftEndY + perpY * halfWidth}`;
    const p3 = `${shaftEndX - perpX * halfWidth},${shaftEndY - perpY * halfWidth}`;

    const color = arrow.isPrimary ? primaryColor : secondaryColor;
    const opacity = arrow.isPrimary ? 0.94 : 0.62;

    const toPolyStr = toPoly.map((p: Point2D) => `${p.x * 100},${p.y * 100}`).join(' ');
    const fromPolyStr = fromPoly.map((p: Point2D) => `${p.x * 100},${p.y * 100}`).join(' ');

    const midX = sx + dx * 0.52;
    const midY = sy + dy * 0.52;

    return (
      <g key={`${arrow.from}-${arrow.to}-${index}`} opacity={opacity}>
        {arrow.isPrimary && (
          <>
            <polygon
              points={fromPolyStr}
              fill={color}
              fillOpacity={0.22}
              stroke={color}
              strokeWidth={0.42}
            />
            <polygon
              points={toPolyStr}
              fill={color}
              fillOpacity={0.34}
              stroke={color}
              strokeWidth={0.55}
            />
          </>
        )}

        {/* Dark shadow stroke for high contrast over any wooden/marble/light/dark board */}
        <line
          x1={sx}
          y1={sy}
          x2={shaftEndX}
          y2={shaftEndY}
          stroke="#090D14"
          strokeOpacity={0.65}
          strokeWidth={arrow.isPrimary ? 2.1 : 1.35}
          strokeLinecap="round"
        />
        <line
          x1={sx}
          y1={sy}
          x2={shaftEndX}
          y2={shaftEndY}
          stroke={color}
          strokeWidth={arrow.isPrimary ? 1.45 : 0.9}
          strokeLinecap="round"
        />
        <polygon points={`${p1} ${p2} ${p3}`} fill={color} stroke="#090D14" strokeWidth={0.25} />

        {/* Crisp callout label pinned on the primary AR arrow */}
        {arrow.isPrimary && (
          <g transform={`translate(${midX}, ${midY})`}>
            <rect
              x={-8.2}
              y={-2.9}
              width={16.4}
              height={5.8}
              rx={1.4}
              fill="#0B0F17"
              fillOpacity={0.92}
              stroke={color}
              strokeWidth={0.35}
            />
            <text
              x={0}
              y={0.95}
              textAnchor="middle"
              fill="#F8FAFC"
              fontSize={2.7}
              fontFamily="JetBrains Mono, monospace"
              fontWeight={700}
            >
              {arrow.san} {arrow.evalLabel}
            </text>
          </g>
        )}
      </g>
    );
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerUp={() => setDraggingCorner(null)}
      onPointerLeave={() => setDraggingCorner(null)}
      className={`absolute inset-0 select-none ${isCalibrating ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'}`}
      data-testid="ar-board-overlay"
      data-arrows-visible={shouldShowArrows ? 'true' : 'false'}
    >
      {/* Perspective Homography SVG Layer */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="w-full h-full"
        aria-hidden="true"
      >
        {/* Outer board tracking quad */}
        <polygon
          points={outlinePoints}
          fill="none"
          stroke={isCalibrating ? '#F59E0B' : shouldShowArrows ? primaryColor : '#94A3B8'}
          strokeWidth={isCalibrating ? 0.55 : 0.35}
          strokeDasharray={isCalibrating ? '1.6 1.1' : undefined}
          strokeOpacity={0.85}
        />

        {/* Perspective 8x8 calibration mesh */}
        {(showGrid || isCalibrating) &&
          gridLines.map((line, i) => (
            <line
              key={i}
              x1={line.from.x * 100}
              y1={line.from.y * 100}
              x2={line.to.x * 100}
              y2={line.to.y * 100}
              stroke={isCalibrating ? '#F59E0B' : '#E2E8F0'}
              strokeWidth={0.18}
              strokeOpacity={isCalibrating ? 0.65 : 0.32}
            />
          ))}

        {/* AR Move Arrows (strictly gated by opponent-only vs both-turns toggle!) */}
        {shouldShowArrows && arrows.map((arrow, idx) => renderProjectedArrow(arrow, idx))}
      </svg>

      {/* Draggable 4-Corner Calibration Handles */}
      {isCalibrating &&
        onCornersChange &&
        CORNER_META.map(({ key, label }) => {
          const pt = corners[key];
          return (
            <button
              key={key}
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                setDraggingCorner(key);
              }}
              aria-label={`Drag ${label} board corner`}
              style={{
                left: `${pt.x * 100}%`,
                top: `${pt.y * 100}%`,
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-amber-500 text-slate-950 font-mono text-[10px] font-bold shadow-lg border-2 border-white flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
            >
              {label}
            </button>
          );
        })}

      {/* Measured contrast HUD scrim at top of viewfinder */}
      <div className="absolute top-0 inset-x-0 bg-gradient-to-b from-black/80 via-black/45 to-transparent px-3.5 py-2.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p
            className="text-xs font-semibold text-white truncate"
            data-testid="ar-gate-headline"
          >
            {gateHeadline}
          </p>
          <p className="text-[11px] text-slate-300 truncate">{gateSublabel}</p>
        </div>

        {boardStyleLabel && (
          <div className="text-right shrink-0">
            <span className="text-[11px] font-medium text-emerald-300 whitespace-nowrap">
              {boardStyleLabel}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
