export type PieceColor = 'w' | 'b';

export type WorkspaceTab = 'analysis' | 'scan' | 'custom' | 'uci' | 'themes';

export type AnalysisMode = 'hybrid' | 'engine' | 'manual';

export type GamePlayMode = 'analyze' | 'vs-engine';

export type PlatformLayout = 'chesscom' | 'lichess' | 'transparent';

export interface BoardEditorPiece {
  type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
  color: PieceColor;
}

export interface BoardScanResponse {
  detected: boolean;
  fen: string;
  orientation: PieceColor;
  turn: PieceColor;
  pieceCount: number;
  confidence: 'high' | 'medium' | 'low';
  summary: string;
  suggestedTitle: string;
}

export interface SavedCustomGame {
  id: string;
  title: string;
  fen: string;
  orientation: PieceColor;
  source: 'screenshot' | 'custom';
  createdAt: number;
  summary?: string;
}

export interface EngineLine {
  multipv: number;
  depth: number;
  scoreCp: number; // Centipawns from White's perspective
  mate: number | null; // Positive = White mates in N, Negative = Black mates in N
  pvUci: string[];
  pvSan: string[];
  bestFrom: string;
  bestTo: string;
  bestSan: string;
  nodes: number;
}

export interface EngineAnalysisResult {
  fen: string;
  turn: PieceColor;
  depth: number;
  nodes: number;
  nps: number;
  timeMs: number;
  lines: EngineLine[];
  engineName: string;
  status: 'idle' | 'analyzing' | 'ready' | 'checkmate' | 'draw';
}

export type AnnotationSymbol = '!!' | '!' | '!?' | '?!' | '?' | 'Prep' | 'Custom';

export interface CustomMoveAnnotation {
  id: string;
  fen: string;
  from: string;
  to: string;
  uci: string;
  san: string;
  evalLabel: string;
  symbol: AnnotationSymbol;
  note: string;
  color: 'emerald' | 'sky' | 'amber' | 'rose' | 'violet';
  createdAt: number;
}

export type TacticalType = 'mate' | 'check' | 'fork' | 'pin' | 'skewer' | 'hanging';

export interface TacticalArrow {
  from: string;
  to: string;
  kind: TacticalType;
}

export interface TacticalPattern {
  id: string;
  type: TacticalType;
  side: PieceColor;
  title: string;
  summary: string;
  squares: string[];
  arrows: TacticalArrow[];
  severity: 'critical' | 'tactical' | 'info';
}

export interface BoardTheme {
  id: string;
  name: string;
  platform: PlatformLayout;
  platformLabel: string;
  lightSquare: string;
  darkSquare: string;
  lastMoveLight: string;
  lastMoveDark: string;
  coordLight: string;
  coordDark: string;
  bestArrowColor: string;
  altArrowColor: string;
  boardBorder: string;
  isTranslucent?: boolean;
}

export type EngineSource = 'builtin' | 'websocket' | 'worker';

export interface UciConfig {
  source: EngineSource;
  depth: number;
  multiPv: number;
  skillLevel: number;
  threads: number;
  hashMb: number;
  wsUrl: string;
  workerUrl: string;
}

export interface UciLogEntry {
  id: string;
  direction: 'in' | 'out' | 'sys';
  text: string;
  timestamp: string;
}

export interface OverlaySettings {
  enabled: boolean;
  opacity: number; // 35 to 100
  backdropBlur: boolean;
  showCoordinates: boolean;
  showEvalBar: boolean;
  showEngineArrows: boolean;
  showTacticalOverlay: boolean;
  showCustomArrows: boolean;
  compactHud: boolean;
  arrowOpacity: number; // 40 to 100
}

export interface PositionPreset {
  id: string;
  name: string;
  platform: 'Lichess' | 'Chess.com' | 'Study';
  category: string;
  fen: string;
  description: string;
}

export interface HistoryMove {
  ply: number;
  moveNumber: number;
  color: PieceColor;
  san: string;
  uci: string;
  fenAfter: string;
  from: string;
  to: string;
  isEdit?: boolean;
  fighter?: 'magnus' | 'stockfish';
}

