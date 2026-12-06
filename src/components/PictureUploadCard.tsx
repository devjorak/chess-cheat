import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Crop, Loader2, Pencil, RefreshCw, Upload, X } from 'lucide-react';
import { BoardScanResponse } from '../types/chess';
import { isBackendLikelyAvailable, resolveApiUrl } from '../utils/runtimeEnv';
import { scanBoardImageLocally } from '../engine/clientBoardScanner';

interface PictureUploadCardProps {
  onScanSuccess: (result: BoardScanResponse) => void;
  onOpenPieceEditor?: () => void;
  fileInputRef?: React.RefObject<HTMLInputElement | null>;
}

const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const MAX_SCAN_DIMENSION = 1440;

interface CropRect {
  // Normalized 0..1 coordinates relative to image dimensions
  x: number;
  y: number;
  w: number;
  h: number;
}

function parseDataUrl(dataUrl: string): { mimeType: string; imageBase64: string } | null {
  const match = dataUrl.trim().match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  return {
    mimeType: rawMime === 'image/jpg' ? 'image/jpeg' : rawMime,
    imageBase64: match[2],
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read image file.'));
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image.'));
    img.src = src;
  });
}

/**
 * Prepares a crisp lossless PNG (avoiding JPEG compression artifacts on piece colors/outlines)
 * capped at MAX_SCAN_DIMENSION so even 4K screenshots scan crisply and accurately.
 */
async function prepareCrispPngForScan(file: File): Promise<{
  dataUrl: string;
  width: number;
  height: number;
}> {
  const rawDataUrl = await readFileAsDataUrl(file);
  try {
    const img = await loadImageElement(rawDataUrl);
    const w = img.naturalWidth || 800;
    const h = img.naturalHeight || 800;
    const longest = Math.max(w, h);
    const parsed = parseDataUrl(rawDataUrl);

    if (
      parsed &&
      parsed.mimeType === 'image/png' &&
      longest <= MAX_SCAN_DIMENSION &&
      file.size <= 3.5 * 1024 * 1024
    ) {
      return { dataUrl: rawDataUrl, width: w, height: h };
    }

    const scale = longest > MAX_SCAN_DIMENSION ? MAX_SCAN_DIMENSION / longest : 1;
    const targetW = Math.max(1, Math.round(w * scale));
    const targetH = Math.max(1, Math.round(h * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { dataUrl: rawDataUrl, width: w, height: h };

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Lossless PNG preserves exact piece fill colors (White vs Black) without chroma blur
    const pngUrl = canvas.toDataURL('image/png');
    return { dataUrl: pngUrl.startsWith('data:image/') ? pngUrl : rawDataUrl, width: targetW, height: targetH };
  } catch {
    return { dataUrl: rawDataUrl, width: 800, height: 800 };
  }
}

async function renderCroppedBoardPng(sourceDataUrl: string, crop: CropRect): Promise<string> {
  const img = await loadImageElement(sourceDataUrl);
  const sx = Math.max(0, Math.round(crop.x * img.naturalWidth));
  const sy = Math.max(0, Math.round(crop.y * img.naturalHeight));
  const sw = Math.max(32, Math.round(crop.w * img.naturalWidth));
  const sh = Math.max(32, Math.round(crop.h * img.naturalHeight));

  const boardSize = 800;
  const margin = 28;
  const canvas = document.createElement('canvas');
  canvas.width = boardSize + margin;
  canvas.height = boardSize + margin;
  const ctx = canvas.getContext('2d');
  if (!ctx) return sourceDataUrl;

  // Clean dark outer margin with crisp R1..R8 and C1..C8 alignment markers (outside the board pixels)
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, margin, margin, boardSize, boardSize);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cell = boardSize / 8;
  for (let i = 0; i < 8; i++) {
    ctx.fillText(`C${i + 1}`, margin + i * cell + cell / 2, margin / 2);
    ctx.fillText(`R${i + 1}`, margin / 2, margin + i * cell + cell / 2);
  }

  return canvas.toDataURL('image/png');
}

function getDefaultSquareCrop(width: number, height: number): CropRect {
  if (!width || !height) return { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
  const aspect = width / height;
  if (aspect >= 0.88 && aspect <= 1.14) {
    return { x: 0.02, y: 0.02, w: 0.96, h: 0.96 };
  }
  if (aspect > 1.14) {
    // Wide desktop screenshot: board is usually a large square slightly left-of-center or centered
    const side = 0.78;
    const normW = Math.min(0.85, (side * height) / width);
    return { x: Math.max(0.04, (0.5 - normW / 2) * 0.75), y: 0.1, w: normW, h: side };
  }
  // Tall mobile screenshot: board is usually centered vertically
  const side = 0.9;
  const normH = Math.min(0.85, (side * width) / height);
  return { x: 0.05, y: Math.max(0.05, 0.5 - normH / 2), w: side, h: normH };
}

export const PictureUploadCard: React.FC<PictureUploadCardProps> = ({
  onScanSuccess,
  onOpenPieceEditor,
  fileInputRef: externalRef,
}) => {
  const internalRef = useRef<HTMLInputElement | null>(null);
  const inputRef = externalRef ?? internalRef;

  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [croppedPreviewUrl, setCroppedPreviewUrl] = useState<string | null>(null);
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({ w: 800, h: 800 });
  const [imageName, setImageName] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanSummary, setScanSummary] = useState<string | null>(null);

  // Interactive 8x8 Cropper modal state
  const [isCropOpen, setIsCropOpen] = useState(false);
  const [cropRect, setCropRect] = useState<CropRect>({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 });
  const [orientationHint, setOrientationHint] = useState<'auto' | 'w' | 'b'>('auto');
  const cropStageRef = useRef<HTMLDivElement | null>(null);
  const dragModeRef = useRef<{
    type: 'move' | 'resize';
    startX: number;
    startY: number;
    orig: CropRect;
  } | null>(null);

  const runScan = useCallback(
    async (dataUrl: string, orient: 'auto' | 'w' | 'b' = 'auto') => {
      const parsedImage = parseDataUrl(dataUrl);
      if (!parsedImage) {
        setScanError('Could not read image data. Try uploading a PNG, JPEG, or WebP screenshot.');
        return;
      }

      setIsScanning(true);
      setScanError(null);
      setScanSummary(null);

      try {
        if (!isBackendLikelyAvailable()) {
          const localResult = await scanBoardImageLocally(dataUrl, orient, 'auto');
          setScanSummary(
            `${localResult.pieceCount} pieces detected locally · Tap Edit Pieces for any 1-click tweak`
          );
          onScanSuccess(localResult);
          return;
        }

        const res = await fetch(resolveApiUrl('/api/scan-board'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mimeType: parsedImage.mimeType,
            imageBase64: parsedImage.imageBase64,
            orientationHint: orient,
            turnHint: 'auto',
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as Partial<BoardScanResponse> & {
          error?: string;
        };

        if (!res.ok || !payload.fen) {
          // On static GitHub Pages (404/405/503) or missing backend, scan locally in the browser
          if (res.status === 404 || res.status === 405 || res.status === 503 || res.status >= 500) {
            const localResult = await scanBoardImageLocally(dataUrl, orient, 'auto');
            setScanSummary(
              `${localResult.pieceCount} pieces detected locally · Tap Edit Pieces for any 1-click tweak`
            );
            onScanSuccess(localResult);
            return;
          }
          setScanError(
            payload.error ?? 'Could not read a chessboard from this picture. Click Crop Board to frame the 8×8 squares.'
          );
          return;
        }

        const result: BoardScanResponse = {
          detected: true,
          fen: payload.fen,
          orientation: payload.orientation === 'b' ? 'b' : 'w',
          turn: payload.turn === 'b' ? 'b' : 'w',
          pieceCount: payload.pieceCount ?? 0,
          confidence: payload.confidence ?? 'medium',
          summary: payload.summary ?? 'Board scanned from picture.',
          suggestedTitle: payload.suggestedTitle ?? 'Scanned Position',
        };

        setScanSummary(
          `${result.pieceCount} pieces detected · ${result.turn === 'w' ? 'White' : 'Black'} to move`
        );
        onScanSuccess(result);
      } catch {
        // Offline / static GitHub Pages fallback: scan the 8x8 board directly in the browser!
        try {
          const localResult = await scanBoardImageLocally(dataUrl, orient, 'auto');
          setScanSummary(
            `${localResult.pieceCount} pieces detected locally · Tap Edit Pieces for any 1-click tweak`
          );
          onScanSuccess(localResult);
        } catch {
          setScanError('Could not scan picture locally. Try cropping closely around the 8×8 board.');
        }
      } finally {
        setIsScanning(false);
      }
    },
    [onScanSuccess]
  );

  const handleImageFile = useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      if (file.type && !file.type.toLowerCase().startsWith('image/')) {
        setScanError('Please upload an image screenshot (PNG, JPEG, or WebP).');
        return;
      }
      if (file.size > MAX_INPUT_BYTES) {
        setScanError('Picture is too large (max 20 MB).');
        return;
      }

      setScanError(null);
      setImageName(file.name || 'Pasted screenshot');
      setCroppedPreviewUrl(null);
      setOrientationHint('auto');

      try {
        const prepared = await prepareCrispPngForScan(file);
        setImageDataUrl(prepared.dataUrl);
        setImgDims({ w: prepared.width, h: prepared.height });
        setCropRect(getDefaultSquareCrop(prepared.width, prepared.height));
        void runScan(prepared.dataUrl, 'auto');
      } catch {
        setScanError('Could not read the selected image file.');
      }
    },
    [runScan]
  );

  // Global clipboard paste support (Ctrl+V / Cmd+V anywhere on page)
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            void handleImageFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleImageFile]);

  // Pointer drag handlers for the 8x8 crop box
  useEffect(() => {
    if (!isCropOpen) return;

    const onPointerMove = (e: PointerEvent) => {
      const drag = dragModeRef.current;
      const stage = cropStageRef.current;
      if (!drag || !stage) return;

      const rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const dx = (e.clientX - drag.startX) / rect.width;
      const dy = (e.clientY - drag.startY) / rect.height;

      if (drag.type === 'move') {
        const nextX = Math.max(0, Math.min(1 - drag.orig.w, drag.orig.x + dx));
        const nextY = Math.max(0, Math.min(1 - drag.orig.h, drag.orig.y + dy));
        setCropRect({ ...drag.orig, x: nextX, y: nextY });
      } else {
        // Keep square pixel aspect ratio on screen so the 8x8 grid aligns cleanly with a square board
        const aspect = rect.width / rect.height;
        const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy / aspect;
        const nextW = Math.max(0.15, Math.min(1 - drag.orig.x, drag.orig.w + delta));
        const nextH = nextW * aspect;
        if (drag.orig.y + nextH <= 1) {
          setCropRect({ ...drag.orig, w: nextW, h: nextH });
        } else {
          const clampedH = Math.max(0.15, 1 - drag.orig.y);
          setCropRect({ ...drag.orig, w: clampedH / aspect, h: clampedH });
        }
      }
    };

    const onPointerUp = () => {
      dragModeRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [isCropOpen]);

  const handleScanCrop = async () => {
    if (!imageDataUrl) return;
    setIsCropOpen(false);
    try {
      const cropped = await renderCroppedBoardPng(imageDataUrl, cropRect);
      setCroppedPreviewUrl(cropped);
      void runScan(cropped, orientationHint);
    } catch {
      void runScan(imageDataUrl, orientationHint);
    }
  };

  const handleClear = () => {
    setImageDataUrl(null);
    setCroppedPreviewUrl(null);
    setImageName('');
    setScanError(null);
    setScanSummary(null);
    setIsCropOpen(false);
    if (inputRef.current) inputRef.current.value = '';
  };

  const displayPreview = croppedPreviewUrl ?? imageDataUrl;

  return (
    <section
      aria-label="Board picture upload"
      className="pb-4 border-b border-slate-200 dark:border-slate-800"
    >
      <div className="flex items-baseline justify-between gap-2 mb-2.5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Board Picture
        </h2>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          Drop, upload, or Ctrl+V
        </span>
      </div>

      <input
        ref={inputRef}
        id="board-picture-input"
        type="file"
        accept="image/*"
        aria-label="Upload chess board picture"
        className="sr-only"
        onChange={(e) => {
          void handleImageFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {!imageDataUrl ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            void handleImageFile(e.dataTransfer.files?.[0]);
          }}
          className={`rounded-lg border border-dashed p-4 text-center transition-colors ${
            isDragging
              ? 'border-emerald-500 bg-emerald-500/10'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 hover:border-slate-400 dark:hover:border-slate-600'
          }`}
        >
          <Camera
            className="w-5 h-5 mx-auto mb-1.5 text-slate-500 dark:text-slate-400"
            aria-hidden="true"
          />
          <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
            Drop a chessboard screenshot or press Ctrl+V
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 mb-3">
            High-accuracy 8×8 grid scanner with built-in cropper
          </p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Choose Picture
          </button>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-2.5">
          <div className="flex items-center gap-3">
            <img
              src={displayPreview ?? imageDataUrl}
              alt="Uploaded chessboard screenshot"
              referrerPolicy="no-referrer"
              className="w-16 h-16 object-cover rounded border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-950"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                {imageName}
              </p>
              {isScanning ? (
                <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  Inspecting all 64 squares...
                </p>
              ) : scanSummary ? (
                <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                  {scanSummary}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <button
                  type="button"
                  onClick={() => setIsCropOpen(true)}
                  disabled={isScanning}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline underline-offset-2 disabled:opacity-50 whitespace-nowrap"
                >
                  <Crop className="w-3 h-3" aria-hidden="true" />
                  Crop 8×8
                </button>
                <button
                  type="button"
                  onClick={() => void runScan(displayPreview ?? imageDataUrl, orientationHint)}
                  disabled={isScanning}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  Re-scan
                </button>
                {onOpenPieceEditor && (
                  <button
                    type="button"
                    onClick={onOpenPieceEditor}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white whitespace-nowrap"
                  >
                    <Pencil className="w-3 h-3" aria-hidden="true" />
                    Fix Pieces
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={isScanning}
                  className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 disabled:opacity-50 whitespace-nowrap"
                >
                  New
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClear}
              aria-label="Remove uploaded picture"
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors self-start"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {scanError && (
        <p className="mt-2 text-xs text-rose-600 dark:text-rose-400 leading-snug" role="alert">
          {scanError}
        </p>
      )}

      {/* Interactive 8x8 Chessboard Crop Modal */}
      {isCropOpen && imageDataUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Crop chessboard to 8x8 grid"
        >
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1520] p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Align the 8×8 Grid Over Your Chessboard
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Drag the box to move, or drag the bottom-right corner to match all 64 squares for peak accuracy.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCropOpen(false)}
                aria-label="Close cropper"
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex justify-center bg-slate-950 rounded-lg p-2 overflow-hidden">
              <div
                ref={cropStageRef}
                className="relative inline-block max-h-[55vh] select-none touch-none"
                style={{ aspectRatio: `${imgDims.w} / ${imgDims.h}` }}
              >
                <img
                  src={imageDataUrl}
                  alt="Screenshot for 8x8 board cropping"
                  draggable={false}
                  className="block max-h-[55vh] w-auto h-auto pointer-events-none"
                />

                {/* Draggable 8x8 Alignment Box */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragModeRef.current = {
                      type: 'move',
                      startX: e.clientX,
                      startY: e.clientY,
                      orig: cropRect,
                    };
                  }}
                  className="absolute border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(2,6,23,0.58)] cursor-move"
                  style={{
                    left: `${cropRect.x * 100}%`,
                    top: `${cropRect.y * 100}%`,
                    width: `${cropRect.w * 100}%`,
                    height: `${cropRect.h * 100}%`,
                  }}
                >
                  {/* 8x8 Gridlines */}
                  <div className="w-full h-full grid grid-cols-8 grid-rows-8 pointer-events-none">
                    {Array.from({ length: 64 }).map((_, idx) => (
                      <div key={idx} className="border border-emerald-400/35" />
                    ))}
                  </div>

                  {/* Resize Corner Handle */}
                  <button
                    type="button"
                    aria-label="Resize 8x8 crop box"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragModeRef.current = {
                        type: 'resize',
                        startX: e.clientX,
                        startY: e.clientY,
                        orig: cropRect,
                      };
                    }}
                    className="absolute -bottom-2.5 -right-2.5 w-5 h-5 rounded-full bg-emerald-400 border-2 border-slate-950 cursor-nwse-resize"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Bottom side:</span>
                <div
                  className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  role="group"
                  aria-label="Board perspective hint"
                >
                  {(['auto', 'w', 'b'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setOrientationHint(opt)}
                      aria-pressed={orientationHint === opt}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                        orientationHint === opt
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {opt === 'auto' ? 'Auto' : opt === 'w' ? 'White' : 'Black'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsCropOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleScanCrop()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-500 transition-colors"
                >
                  <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                  Scan Cropped Board
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
