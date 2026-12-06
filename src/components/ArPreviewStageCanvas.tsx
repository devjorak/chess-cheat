import React, { useEffect, useRef } from 'react';
import { Chess } from 'chess.js';
import { PieceColor } from '../types/chess';
import {
  BoardCorners,
  computeBoardHomography,
  projectPoint,
  projectSquareCenter,
  projectSquarePolygon,
} from '../engine/arHomography';
import { ArBoardThemePreset } from '../engine/arTurnTracker';

interface ArPreviewStageCanvasProps {
  fen: string;
  orientation: PieceColor;
  corners: BoardCorners;
  preset: ArBoardThemePreset;
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
}

const PIECE_GLYPHS: Record<string, string> = {
  K: '♔',
  Q: '♕',
  R: '♖',
  B: '♗',
  N: '♘',
  P: '♙',
  k: '♚',
  q: '♛',
  r: '♜',
  b: '♝',
  n: '♞',
  p: '♟',
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

/**
 * Renders a realistic angled physical or flat 2D chessboard onto a canvas
 * using the exact perspective homography so users can calibrate, test universal
 * board recognition, and verify AR arrow alignment immediately on any device.
 */
export const ArPreviewStageCanvas: React.FC<ArPreviewStageCanvasProps> = ({
  fen,
  orientation,
  corners,
  preset,
  canvasRef: externalRef,
}) => {
  const internalRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = externalRef ?? internalRef;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 960;
    const H = 640;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    // Studio tabletop or desk backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    if (preset.appearance.boardType === 'physical') {
      bgGrad.addColorStop(0, '#1B1F27');
      bgGrad.addColorStop(0.55, '#252B36');
      bgGrad.addColorStop(1, '#12161D');
    } else {
      bgGrad.addColorStop(0, '#14171D');
      bgGrad.addColorStop(1, '#1C2029');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const hom = computeBoardHomography(corners);

    // Outer physical wooden/vinyl border frame projected slightly outside [0,1]
    const pad = preset.appearance.boardType === 'physical' ? 0.055 : 0.025;
    const fTL = projectPoint(hom, -pad, -pad);
    const fTR = projectPoint(hom, 1 + pad, -pad);
    const fBR = projectPoint(hom, 1 + pad, 1 + pad);
    const fBL = projectPoint(hom, -pad, 1 + pad);

    // Cast shadow beneath physical board
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = preset.frameColor;
    ctx.beginPath();
    ctx.moveTo(fTL.x * W, fTL.y * H);
    ctx.lineTo(fTR.x * W, fTR.y * H);
    ctx.lineTo(fBR.x * W, fBR.y * H);
    ctx.lineTo(fBL.x * W, fBL.y * H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Subtle rim bevel on board frame
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Draw all 64 perspective-projected squares
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const rankNum = orientation === 'w' ? 8 - r : r + 1;
        const fileIdx = orientation === 'w' ? c : 7 - c;
        const sq = `${FILES[fileIdx]}${rankNum}`;
        const poly = projectSquarePolygon(hom, sq, orientation);
        if (!poly) continue;

        const isLight = (fileIdx + rankNum) % 2 === 1;
        ctx.fillStyle = isLight ? preset.lightSquare : preset.darkSquare;
        ctx.beginPath();
        ctx.moveTo(poly[0].x * W, poly[0].y * H);
        ctx.lineTo(poly[1].x * W, poly[1].y * H);
        ctx.lineTo(poly[2].x * W, poly[2].y * H);
        ctx.lineTo(poly[3].x * W, poly[3].y * H);
        ctx.closePath();
        ctx.fill();

        if (preset.woodGrain) {
          ctx.fillStyle = isLight ? 'rgba(120, 72, 24, 0.04)' : 'rgba(255, 232, 198, 0.04)';
          ctx.fill();
        }
        if (preset.marbleTexture) {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
          ctx.lineWidth = 0.7;
          ctx.stroke();
        }
      }
    }

    // Draw edge rank/file labels on frame
    ctx.fillStyle = 'rgba(241, 245, 249, 0.68)';
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < 8; c++) {
      const fileLabel = orientation === 'w' ? FILES[c] : FILES[7 - c];
      const pt = projectPoint(hom, (c + 0.5) / 8, 1 + pad * 0.52);
      ctx.fillText(fileLabel, pt.x * W, pt.y * H);
    }
    for (let r = 0; r < 8; r++) {
      const rankLabel = String(orientation === 'w' ? 8 - r : r + 1);
      const pt = projectPoint(hom, -pad * 0.52, (r + 0.5) / 8);
      ctx.fillText(rankLabel, pt.x * W, pt.y * H);
    }

    // Render chess pieces back-to-front so nearer physical 3D pieces overlap cleanly
    try {
      const chess = new Chess(fen);
      const board = chess.board();
      const rowOrder = orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

      for (const boardRow of rowOrder) {
        for (let boardCol = 0; boardCol < 8; boardCol++) {
          const piece = board[boardRow][boardCol];
          if (!piece) continue;
          const sq = `${FILES[boardCol]}${8 - boardRow}`;
          const center = projectSquareCenter(hom, sq, orientation);
          const poly = projectSquarePolygon(hom, sq, orientation);
          if (!center || !poly) continue;

          const sqWidth = Math.hypot((poly[1].x - poly[0].x) * W, (poly[1].y - poly[0].y) * H);
          const cx = center.x * W;
          const cy = center.y * H;
          const isWhite = piece.color === 'w';
          const charKey = isWhite ? piece.type.toUpperCase() : piece.type;
          const glyph = PIECE_GLYPHS[charKey] ?? '';

          // Base shadow ellipse for physical 3D feel
          if (preset.appearance.boardType === 'physical') {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
            ctx.beginPath();
            ctx.ellipse(cx + 2, cy + sqWidth * 0.22, sqWidth * 0.31, sqWidth * 0.14, 0, 0, Math.PI * 2);
            ctx.fill();
          }

          // Piece base disc for clear high-contrast camera recognition
          const discR = sqWidth * 0.32;
          ctx.beginPath();
          ctx.arc(cx, cy + (preset.perspective ? 2 : 0), discR, 0, Math.PI * 2);
          ctx.fillStyle = isWhite ? '#FAF8F2' : '#1E242E';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = isWhite ? '#1E293B' : '#CBD5E1';
          ctx.stroke();

          // Crisp piece symbol
          ctx.font = `700 ${Math.round(sqWidth * 0.56)}px "Segoe UI Symbol", "Apple Symbols", serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = isWhite ? '#111827' : '#F8FAFC';
          ctx.fillText(glyph, cx, cy + (preset.perspective ? 1 : 0));
        }
      }
    } catch {
      // Ignore invalid FEN
    }
  }, [fen, orientation, corners, preset, canvasRef]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full object-contain block"
      aria-label={`AR board preview (${preset.label})`}
      data-testid="ar-preview-canvas"
    />
  );
};
