import { Chess } from 'chess.js';
import { HistoryMove } from '../types/chess';

export type GamePhase = 'Opening' | 'Middlegame' | 'Endgame';

export interface OpeningInfo {
  name: string;
  eco: string | null;
  phase: GamePhase;
  description: string;
}

interface OpeningPattern {
  moves: string[];
  name: string;
  eco: string;
  description: string;
}

// Ordered from most specific (longer lines) to broader lines when matched by longest prefix
const OPENING_BOOK: OpeningPattern[] = [
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5'],
    name: 'Fried Liver / Two Knights Attack',
    eco: 'C57',
    description: 'Sharp tactical assault targeting the weak f7 square.',
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'],
    name: 'Two Knights Defense',
    eco: 'C55',
    description: 'Active counterattacking defense against the Italian Bishop.',
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'],
    name: 'Giuoco Piano',
    eco: 'C50',
    description: 'Classical Italian battle for central squares and king safety.',
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'],
    name: 'Italian Game',
    eco: 'C50',
    description: 'Rapid development aiming directly at f7 and central control.',
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'],
    name: 'Ruy Lopez (Morphy Defense)',
    eco: 'C70',
    description: 'Deep strategic pressure on Black’s queenside and e5 pawn.',
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
    name: 'Ruy Lopez (Spanish Game)',
    eco: 'C60',
    description: 'Long-term positional squeeze pressuring the defender of e5.',
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4'],
    name: 'Scotch Game',
    eco: 'C45',
    description: 'Immediate central confrontation opening lines for the pieces.',
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6'],
    name: 'Four Knights Game',
    eco: 'C47',
    description: 'Solid symmetrical piece development in the center.',
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'Nf6'],
    name: "Petrov's Defense",
    eco: 'C42',
    description: 'Solid counter-attacking defense mirroring White’s knight.',
  },
  {
    moves: ['e4', 'e5', 'Nf3', 'd6'],
    name: 'Philidor Defense',
    eco: 'C41',
    description: 'Compact pawn defense supporting e5 while preparing counterplay.',
  },
  {
    moves: ['e4', 'e5', 'Nc3'],
    name: 'Vienna Game',
    eco: 'C25',
    description: 'Flexible setup preparing f4 or quick kingside pressure.',
  },
  {
    moves: ['e4', 'e5', 'f4'],
    name: "King's Gambit",
    eco: 'C30',
    description: 'Aggressive pawn sacrifice for rapid attack and open f-file.',
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'],
    name: 'Sicilian Defense (Najdorf)',
    eco: 'B90',
    description: 'Razor-sharp, unbalanced battleground favored by world champions.',
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6'],
    name: 'Sicilian Defense (Dragon)',
    eco: 'B70',
    description: 'Fianchettoed dark-squared bishop aiming down the long diagonal.',
  },
  {
    moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4'],
    name: 'Open Sicilian',
    eco: 'B32',
    description: 'Dynamic asymmetrical fight with opposite-side chances.',
  },
  {
    moves: ['e4', 'c5', 'c3'],
    name: 'Sicilian Alapin',
    eco: 'B22',
    description: 'Practical anti-Sicilian aiming for a clean d4 pawn center.',
  },
  {
    moves: ['e4', 'c5'],
    name: 'Sicilian Defense',
    eco: 'B20',
    description: 'Asymmetrical fight for the center from move one.',
  },
  {
    moves: ['e4', 'e6', 'd4', 'd5'],
    name: 'French Defense',
    eco: 'C00',
    description: 'Locked central pawn chains with flank counterattacks.',
  },
  {
    moves: ['e4', 'e6'],
    name: 'French Defense',
    eco: 'C00',
    description: 'Resilient central counterattack preparing d5.',
  },
  {
    moves: ['e4', 'c6', 'd4', 'd5'],
    name: 'Caro-Kann Defense',
    eco: 'B12',
    description: 'Solid pawn structure keeping the light-squared bishop active.',
  },
  {
    moves: ['e4', 'c6'],
    name: 'Caro-Kann Defense',
    eco: 'B10',
    description: 'Dependable structural defense preparing d5.',
  },
  {
    moves: ['e4', 'd5'],
    name: 'Scandinavian Defense',
    eco: 'B01',
    description: 'Immediate challenge to the e4 pawn on move one.',
  },
  {
    moves: ['e4', 'd6', 'd4', 'Nf6'],
    name: 'Pirc Defense',
    eco: 'B07',
    description: 'Hypermodern defense inviting White to overextend the center.',
  },
  {
    moves: ['e4', 'Nf6'],
    name: "Alekhine's Defense",
    eco: 'B02',
    description: 'Provocative knight sortie tempting White’s pawns forward.',
  },
  {
    moves: ['d4', 'd5', 'c4', 'e6'],
    name: "Queen's Gambit Declined",
    eco: 'D30',
    description: 'Classical central stronghold with solid piece harmony.',
  },
  {
    moves: ['d4', 'd5', 'c4', 'c6'],
    name: 'Slav Defense',
    eco: 'D10',
    description: 'Rock-solid d5 defense keeping Black’s c8 bishop free.',
  },
  {
    moves: ['d4', 'd5', 'c4', 'dxc4'],
    name: "Queen's Gambit Accepted",
    eco: 'D20',
    description: 'Open central play trading the c4 pawn for active piece development.',
  },
  {
    moves: ['d4', 'd5', 'c4'],
    name: "Queen's Gambit",
    eco: 'D06',
    description: 'Positional offer of the c-pawn to dominate the center.',
  },
  {
    moves: ['d4', 'd5', 'Bf4'],
    name: 'London System',
    eco: 'D00',
    description: 'Solid, practical pyramid structure with dark-square control.',
  },
  {
    moves: ['d4', 'Nf6', 'Bf4'],
    name: 'London System',
    eco: 'A45',
    description: 'Reliable system focusing on harmonious piece placement.',
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7'],
    name: "King's Indian Defense",
    eco: 'E60',
    description: 'Dynamic counterattack aiming for a kingside pawn storm.',
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'],
    name: 'Nimzo-Indian Defense',
    eco: 'E20',
    description: 'Hypermodern control of e4 through pinning the c3 knight.',
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'g6'],
    name: "King's Indian / Grünfeld Setup",
    eco: 'E60',
    description: 'Fianchetto counterplay targeting White’s broad center.',
  },
  {
    moves: ['d4', 'Nf6', 'c4', 'e6', 'g3'],
    name: 'Catalan Opening',
    eco: 'E00',
    description: 'Magnus Carlsen favorite: long-diagonal pressure on the queenside.',
  },
  {
    moves: ['d4', 'Nf6', 'c4'],
    name: 'Indian Defense',
    eco: 'A50',
    description: 'Flexible modern response fighting for central dark squares.',
  },
  {
    moves: ['d4', 'f5'],
    name: 'Dutch Defense',
    eco: 'A80',
    description: 'Ambitious flank fight seizing control of the e4 square.',
  },
  {
    moves: ['c4'],
    name: 'English Opening',
    eco: 'A10',
    description: 'Strategic flank opening fighting for d5 from the side.',
  },
  {
    moves: ['Nf3'],
    name: 'Réti Opening',
    eco: 'A04',
    description: 'Hypermodern knight development keeping pawn structure flexible.',
  },
  {
    moves: ['e4', 'e5'],
    name: "King's Pawn Game",
    eco: 'C20',
    description: 'Open classical struggle for central space and initiative.',
  },
  {
    moves: ['e4'],
    name: "King's Pawn Opening",
    eco: 'B00',
    description: 'Direct central claim opening lines for queen and bishop.',
  },
  {
    moves: ['d4', 'd5'],
    name: "Queen's Pawn Game",
    eco: 'D00',
    description: 'Structured strategic battle anchored in the center.',
  },
  {
    moves: ['d4'],
    name: "Queen's Pawn Opening",
    eco: 'A40',
    description: 'Controlled positional start establishing central space.',
  },
];

export function detectGamePhase(fen: string, plyCount = 0): GamePhase {
  try {
    const chess = new Chess(fen);
    const board = chess.board();
    let nonPawnMaterial = 0;
    let queens = 0;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (!piece || piece.type === 'k' || piece.type === 'p') continue;
        if (piece.type === 'q') {
          queens++;
          nonPawnMaterial += 9;
        } else if (piece.type === 'r') {
          nonPawnMaterial += 5;
        } else {
          nonPawnMaterial += 3;
        }
      }
    }

    if (nonPawnMaterial <= 14 || (queens === 0 && nonPawnMaterial <= 18)) {
      return 'Endgame';
    }

    const fullMove = Number(fen.split(' ')[5] ?? '1') || 1;
    if (plyCount <= 16 && fullMove <= 10 && nonPawnMaterial >= 52) {
      return 'Opening';
    }
    return 'Middlegame';
  } catch {
    return 'Middlegame';
  }
}

function detectEndgameSubtype(chess: Chess): OpeningInfo {
  const board = chess.board();
  const types = new Set<string>();
  let pawns = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.type === 'k') continue;
      if (p.type === 'p') pawns++;
      else types.add(p.type);
    }
  }

  if (types.size === 0) {
    return {
      name: pawns > 0 ? 'King & Pawn Endgame' : 'Bare Kings Endgame',
      eco: null,
      phase: 'Endgame',
      description: 'King activity, opposition, and passed-pawn calculation decide everything.',
    };
  }
  if (types.size === 1 && types.has('r')) {
    return {
      name: 'Rook Endgame',
      eco: null,
      phase: 'Endgame',
      description: 'Active rook placement and cutting off the enemy king are decisive.',
    };
  }
  if (types.has('q') && types.size === 1) {
    return {
      name: 'Queen Endgame',
      eco: null,
      phase: 'Endgame',
      description: 'Perpetual check geometry and advancing passed pawns dominate.',
    };
  }
  if (!types.has('q') && !types.has('r')) {
    return {
      name: 'Minor-Piece Endgame',
      eco: null,
      phase: 'Endgame',
      description: 'Color complexes, outposts, and pawn targets determine who grinds out the win.',
    };
  }
  return {
    name: 'Technical Endgame',
    eco: null,
    phase: 'Endgame',
    description: 'Classic Magnus territory — squeeze small structural advantages patiently.',
  };
}

function detectStructureFromFen(fen: string, phase: GamePhase): OpeningInfo {
  const chess = new Chess(fen);
  if (phase === 'Endgame') {
    return detectEndgameSubtype(chess);
  }

  const get = (sq: string) => chess.get(sq as never);
  const isWP = (sq: string) => get(sq)?.type === 'p' && get(sq)?.color === 'w';
  const isBP = (sq: string) => get(sq)?.type === 'p' && get(sq)?.color === 'b';
  const isWB = (sq: string) => get(sq)?.type === 'b' && get(sq)?.color === 'w';
  const isWN = (sq: string) => get(sq)?.type === 'n' && get(sq)?.color === 'w';
  const isBN = (sq: string) => get(sq)?.type === 'n' && get(sq)?.color === 'b';

  // Starting position check
  if (fen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR')) {
    return {
      name: 'Starting Position',
      eco: null,
      phase: 'Opening',
      description: 'Choose an opening move or upload a screenshot of your live board.',
    };
  }

  // Italian / Two Knights structure
  if (isWP('e4') && isWB('c4') && (isBP('e5') || isBN('c6'))) {
    if (isWN('g5') && isBN('f6')) {
      return {
        name: 'Fried Liver / Two Knights Structure',
        eco: 'C57',
        phase,
        description: 'Tactical fight centered on f7 and rapid piece coordination.',
      };
    }
    return {
      name: 'Italian Game Structure',
      eco: 'C50',
      phase,
      description: 'Open kingside diagonal targeting f7 with active central pieces.',
    };
  }

  // Ruy Lopez structure
  if (isWP('e4') && isBP('e5') && isWB('b5') && isBN('c6')) {
    return {
      name: 'Ruy Lopez Structure',
      eco: 'C60',
      phase,
      description: 'Strategic pressure along the a4–e8 diagonal and central squares.',
    };
  }

  // Sicilian structure
  if (isWP('e4') && !isBP('c7') && (isBP('c5') || isBP('d6')) && !isBP('e5')) {
    return {
      name: 'Sicilian Defense Structure',
      eco: 'B20',
      phase,
      description: 'Unbalanced fight with half-open files and dynamic piece play.',
    };
  }

  // French structure
  if ((isWP('e4') || isWP('e5')) && isWP('d4') && isBP('e6') && isBP('d5')) {
    return {
      name: 'French Defense Structure',
      eco: 'C00',
      phase,
      description: 'Central pawn chain tension; target the base of the opponent’s chain.',
    };
  }

  // Caro-Kann structure
  if (isWP('d4') && isBP('c6') && isBP('d5')) {
    return {
      name: 'Caro-Kann Structure',
      eco: 'B12',
      phase,
      description: 'Solid pawn backbone for Black contesting central dark squares.',
    };
  }

  // London System structure
  if (isWP('d4') && isWB('f4') && (isWP('e3') || isWP('c3'))) {
    return {
      name: 'London System Structure',
      eco: 'D00',
      phase,
      description: 'Compact pawn pyramid reinforcing d4 and eyeing the kingside.',
    };
  }

  // Queen's Gambit structure
  if (isWP('d4') && isWP('c4') && isBP('d5')) {
    return {
      name: "Queen's Gambit Structure",
      eco: 'D06',
      phase,
      description: 'Classical central struggle with queenside space and minority-attack plans.',
    };
  }

  // King's Indian / Fianchetto structure
  if (isWP('d4') && isBP('g6') && get('g7')?.type === 'b' && get('g7')?.color === 'b') {
    return {
      name: "King's Indian Structure",
      eco: 'E60',
      phase,
      description: 'Dynamic fianchetto bishop preparing kingside counterplay.',
    };
  }

  if (phase === 'Opening') {
    return {
      name: 'Unbalanced Opening',
      eco: null,
      phase: 'Opening',
      description: 'Fight for central control, develop minor pieces, and secure king safety.',
    };
  }

  return {
    name: 'Active Middlegame',
    eco: null,
    phase: 'Middlegame',
    description: 'Coordinate pieces, spot loose targets, and improve your worst-placed piece.',
  };
}

/**
 * Identifies the chess opening, pawn structure, or endgame subtype from
 * the played move sequence (when available) or directly from the FEN (e.g. screenshot scans).
 */
export function detectOpeningAndPhase(
  fen: string,
  history: HistoryMove[],
  currentPly: number
): OpeningInfo {
  const phase = detectGamePhase(fen, currentPly);
  const slice = history.slice(0, currentPly);
  const hasEdits = slice.some((m) => m.isEdit);
  const playedSans = slice.map((m) => m.san.replace(/[+#]/g, ''));

  if (!hasEdits && playedSans.length > 0 && phase !== 'Endgame') {
    let bestMatch: OpeningPattern | null = null;
    for (const entry of OPENING_BOOK) {
      if (entry.moves.length > playedSans.length) continue;
      let matches = true;
      for (let i = 0; i < entry.moves.length; i++) {
        if (playedSans[i] !== entry.moves[i]) {
          matches = false;
          break;
        }
      }
      if (matches && (!bestMatch || entry.moves.length > bestMatch.moves.length)) {
        bestMatch = entry;
      }
    }

    if (bestMatch) {
      return {
        name: bestMatch.name,
        eco: bestMatch.eco,
        phase,
        description: bestMatch.description,
      };
    }
  }

  return detectStructureFromFen(fen, phase);
}
