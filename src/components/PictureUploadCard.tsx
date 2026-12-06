import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Loader2, RefreshCw, Upload, X } from 'lucide-react';
import { BoardScanResponse } from '../types/chess';

interface PictureUploadCardProps {
  onScanSuccess: (result: BoardScanResponse) => void;
  fileInputRef?: React.RefObject<HTMLInputElement | null>;
}

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export const PictureUploadCard: React.FC<PictureUploadCardProps> = ({
  onScanSuccess,
  fileInputRef: externalRef,
}) => {
  const internalRef = useRef<HTMLInputElement | null>(null);
  const inputRef = externalRef ?? internalRef;

  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanSummary, setScanSummary] = useState<string | null>(null);

  const runScan = useCallback(
    async (dataUrl: string) => {
      setIsScanning(true);
      setScanError(null);
      setScanSummary(null);

      try {
        const res = await fetch('/api/scan-board', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageDataUrl: dataUrl,
            orientationHint: 'auto',
            turnHint: 'auto',
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as Partial<BoardScanResponse> & {
          error?: string;
        };

        if (!res.ok || !payload.fen) {
          setScanError(
            payload.error ?? 'Could not read a chessboard from this picture. Try a clearer crop.'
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
        setScanError('Network error while scanning the picture. Please try again.');
      } finally {
        setIsScanning(false);
      }
    },
    [onScanSuccess]
  );

  const handleImageFile = useCallback(
    (file: File | null | undefined) => {
      if (!file) return;
      if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        setScanError('Please upload a PNG, JPEG, or WebP picture.');
        return;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        setScanError('Picture is too large (max 8 MB).');
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setImageDataUrl(reader.result);
          setImageName(file.name || 'Pasted screenshot');
          setScanError(null);
          void runScan(reader.result);
        }
      };
      reader.onerror = () => {
        setScanError('Could not read the selected image file.');
      };
      reader.readAsDataURL(file);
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
            handleImageFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleImageFile]);

  const handleClear = () => {
    setImageDataUrl(null);
    setImageName('');
    setScanError(null);
    setScanSummary(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <section
      aria-label="Board picture upload"
      className="pb-5 border-b border-slate-200 dark:border-slate-800"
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
        accept="image/png,image/jpeg,image/webp"
        aria-label="Upload chess board picture"
        className="sr-only"
        onChange={(e) => {
          handleImageFile(e.target.files?.[0]);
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
            handleImageFile(e.dataTransfer.files?.[0]);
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
            Scans automatically and loads Stockfish recommendations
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
              src={imageDataUrl}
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
                  Scanning board...
                </p>
              ) : scanSummary ? (
                <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                  {scanSummary}
                </p>
              ) : null}
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={isScanning}
                  className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white underline underline-offset-2 disabled:opacity-50 whitespace-nowrap"
                >
                  New Picture
                </button>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => void runScan(imageDataUrl)}
                  disabled={isScanning}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  Re-scan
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
    </section>
  );
};
