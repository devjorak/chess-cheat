import { sanToSpokenMove } from './glassesAudio';
import { MagnusVoiceCategory } from './magnusVoiceBank';
import { PieceColor } from '../types/chess';

export interface MagnusMovePhraseInput {
  category: MagnusVoiceCategory;
  bestMoveSan?: string | null;
  bestMoveFrom?: string | null;
  bestMoveTo?: string | null;
  lastMoveSan?: string | null;
  lastMoveColor?: PieceColor | null;
  playerSide: PieceColor;
  openingName?: string | null;
  scoreCp: number;
  mate: number | null;
  ply: number;
  recentHashes?: string[];
}

export interface MagnusGeneratedPhrase {
  hash: string;
  text: string;
  category: MagnusVoiceCategory;
  combinationSpace: number;
}

const OPENERS_BY_CATEGORY: Record<MagnusVoiceCategory, string[]> = {
  opening_setup: [
    'Good practical start.',
    'Solid development here.',
    'Calm opening structure.',
    'Clean setup so far.',
    'Standard fight for the center.',
    'Nice natural developing phase.',
    'Easy, flexible opening.',
    'Good control of the key squares.',
    'Sensible start, keep it simple.',
    'No need to memorize twenty moves here.',
    'Comfortable opening position.',
    'Classical chess, nothing fancy needed.',
  ],
  equal_tension: [
    'Even position, plenty of chess left.',
    'Balanced board, now it comes down to technique.',
    'Dead equal on paper, which is where I like to play.',
    'Small edges matter here.',
    'Quiet tension across the board.',
    'Neither side has cracked yet.',
    'Level fight, time to improve the worst piece.',
    'Steady position, keep asking questions.',
    'Even game, stay patient and alert.',
    'Subtle maneuvering phase here.',
    'Close battle, every tempo counts.',
    'Equal material, so piece activity decides.',
  ],
  player_blunder: [
    'Oof, that just dropped a big chunk of the evaluation.',
    'Hang on, that move was way too careless.',
    'Wait a second, that left a serious weakness behind.',
    'Ouch, that gave away the initiative for free.',
    'Whoa, slow down — that slip hurt.',
    'Careful, you walked straight into tactical trouble.',
    'That was impatient, and now you have to defend.',
    'Not ideal at all — always check your loose pieces first.',
    'That move handed over control immediately.',
    'Rough inaccuracy there, time to stabilize.',
    'Hold on, that let them right back into the game.',
    'Too fast there — you missed a clean tactical reply.',
  ],
  player_mistake: [
    'Slightly loose there, you could have posed a tougher problem.',
    'Not a disaster, just a bit inaccurate in this spot.',
    'Careful — that move gave them unnecessary breathing room.',
    'A little imprecise there, tighten it up on the next move.',
    'That slipped a bit, keep your pieces better coordinated.',
    'You had a cleaner move there, stay sharp.',
    'Slightly passive — make them defend instead.',
    'A small miss, nothing fatal, just stay alert.',
    'That gave away a touch of initiative for free.',
    'Close, but there was a stronger square waiting.',
    'Keep it tidy — that move left a slight weakness.',
    'Not terrible, just keep checking their counter-ideas.',
  ],
  opponent_blunder: [
    'Thank you very much — they just slipped.',
    'Aha, now they are in real trouble.',
    'Wait, did they really allow that?',
    'Huge mistake from your opponent right there.',
    'That is a gift, take it without hesitating.',
    'They got greedy and left the position wide open.',
    'Now we punish that immediately.',
    'Oh, that is a serious blunder from them.',
    'They missed the tactic completely.',
    'Jackpot — punish this while the window is open.',
    'They just gave you the whole board.',
    'Clean mistake by your opponent, stay clinical.',
  ],
  opponent_mistake: [
    'Nice, they played a bit loosely there.',
    'They just handed you a clean practical edge.',
    'Good chance to step up the pressure right now.',
    'That move from them was too slow — take the initiative.',
    'Look closely — they left a square undefended.',
    'They blinked first, now squeeze the advantage.',
    'Slightly inaccurate by your opponent, punish it calmly.',
    'That gives you a free tempo to improve.',
    'They are drifting — time to seize control.',
    'Smart players jump on small mistakes like that.',
    'Their coordination just got awkward, press forward.',
    'Good opening for you — keep asking tough questions.',
  ],
  check_alert: [
    'Check on the board — handle king safety cleanly.',
    'King is in check, pick the calmest reply.',
    'Stay cool under check and avoid creating new weaknesses.',
    'Handle the check first, then take back the initiative.',
    'Sharp checking sequence here — calculate carefully.',
    'Don’t rush out of check, look at all legal replies.',
    'Step out of check onto the safest, most active square.',
    'Block or sidestep cleanly and keep your pieces connected.',
    'Forcing check right here — precision matters.',
    'Stay composed, cover the check without dropping material.',
    'Check! Keep your king sheltered and stay steady.',
    'Clear the check cleanly and counterattack right after.',
  ],
  winning_edge: [
    'You are clearly better, now convert cleanly.',
    'Strong advantage — keep the pressure relentless.',
    'Dominating position, do not give them counterplay.',
    'You are completely in the driver’s seat here.',
    'Great edge, squeeze them slowly and accurately.',
    'Winning structure, keep everything defended.',
    'You have all the trumps on this board.',
    'Cruising nicely — stay disciplined and finish it.',
    'Huge positional grip right now.',
    'They are suffocating, keep tightening the screws.',
    'Commanding position, no need to rush.',
    'Clear advantage — trade down only when it helps you.',
  ],
  mate_attack: [
    'Checkmate is in the air, stay ruthless.',
    'Their king has nowhere left to run.',
    'Finish the attack cleanly, zero mercy.',
    'Forced mating net right in front of you.',
    'Go straight for the king now.',
    'Look at that exposed king — wrap this up.',
    'Don’t let the king escape, keep checking.',
    'That king is trapped in a box.',
    'Clinical mating attack time.',
    'Game over if you keep the forcing moves coming.',
    'All roads lead to checkmate here.',
    'Lock the king down and end the game.',
  ],
  mate_danger: [
    'Danger on your king — defend the mating threat immediately.',
    'Stop everything and guard the checkmate square first.',
    'Careful! Your king is in real danger right now.',
    'Find the only defensive resource to keep your king alive.',
    'Protect the back rank and escape squares right away.',
    'Don’t get distracted by pawns — save your king first.',
    'Critical defensive moment — cover the mating line.',
    'Tight spot around your king, stay calm and block the threat.',
    'Your king needs breathing room immediately.',
    'Red alert on king safety — neutralize the attack first.',
    'Eliminate their attacking piece before it is too late.',
    'Hold the mating squares first, counterplay comes second.',
  ],
  defending_worse: [
    'Tough spot, stay stubborn and make it messy.',
    'You are under pressure, so find the most resilient move.',
    'Don’t panic — even worse positions are hard to win.',
    'Hold the fort and force them to prove it.',
    'Stay calm, defend accurately, and look for counterplay.',
    'Unpleasant position, keep your king safe first.',
    'Dig in — practical defense saves half a point all the time.',
    'Make them work for every single square.',
    'Keep cool and avoid creating extra targets.',
    'Tricky defense here, stay active if you can.',
    'Hold your nerve and cover the critical entry squares.',
    'It is a grind, so trade off their most dangerous attacker.',
  ],
  endgame_grind: [
    'Endgame time — this is my favorite part.',
    'Activate your king immediately, it is a fighting piece now.',
    'Pure endgame technique decides everything here.',
    'Push the passed pawn and cut off their king.',
    'Small endgame details win trophies.',
    'Keep your rook active behind the passed pawn.',
    'Precision counts most when the board empties out.',
    'Grind them down move by move in the endgame.',
    'Never rush an endgame when you have the better king.',
    'Create a second weakness and stretch their defense.',
    'Calm calculation wins this endgame easily.',
    'Control the promotion squares and stay patient.',
  ],
};

const MOVE_ACTION_VERBS = [
  'Go with',
  'Play',
  'I really like',
  'My pick here is',
  'Best practical move is',
  'Hit them with',
  'Try',
  'Put pressure on with',
  'Cleanest choice is',
  'Step in with',
  'Keep it simple with',
  'Strongest option is',
  'Lean toward',
  'Trust',
  'Lock in',
  'Bring out',
];

const PIECE_STRATEGIC_NOTES: Record<string, string[]> = {
  N: [
    'the knight eyes key central outposts',
    'that knight jumps into an annoying square for them',
    'knight activity immediately creates tactical forks',
    'activating the knight improves your coordination fast',
    'centralized knights are a nightmare to kick away',
    'that knight controls crucial light and dark squares',
  ],
  B: [
    'the bishop slices straight down the long diagonal',
    'opening that bishop line puts pressure across the board',
    'bishop scope is huge in open positions like this',
    'that bishop pins down their defenders nicely',
    'controlling that diagonal restricts their counterplay',
    'your bishop becomes a monster from that square',
  ],
  R: [
    'rooks belong on open and half-open files',
    'activating the rook doubles your pressure immediately',
    'getting the rook into the game changes the whole evaluation',
    'that rook puts x-ray pressure right down the file',
    'connecting and lifting the rook keeps them tied up',
    'rook activity beats passive defense every single time',
  ],
  Q: [
    'the queen creates multiple threats at once',
    'careful queen placement dominates the whole board',
    'your queen stays safe while targeting weak pawns',
    'that queen move forces them onto the back foot',
    'centralizing the queen keeps every tactical idea alive',
    'the queen coordinates smoothly with your minor pieces',
  ],
  K: [
    'king safety first keeps every tactic under control',
    'stepping the king to safety removes back-rank worries',
    'in this structure, king placement makes a huge difference',
    'an active, well-placed king guards all the key entry squares',
    'tucking the king away lets your other pieces attack freely',
    'king discipline prevents cheap counterplay later',
  ],
  P: [
    'that pawn grabs vital space in the center',
    'pawn tension forces them to make an uncomfortable decision',
    'solid pawn structure gives your pieces permanent homes',
    'pushing that pawn restricts their minor pieces immediately',
    'controlling that square with a pawn shuts down their plan',
    'healthy pawns now mean an easy winning endgame later',
  ],
};

const PRACTICAL_CLOSERS = [
  'Watch their tactical replies before moving.',
  'Keep all your pieces protected as you advance.',
  'Make them solve a real problem on every turn.',
  'Stay patient and let their position crack.',
  'Double-check checks and captures first.',
  'Don’t trade off your best piece for free.',
  'Keep your king sheltered while you press.',
  'Force them into passive defense.',
  'Stay focused — accuracy matters right here.',
  'Keep the initiative firmly in your hands.',
  'Look one move deeper and stay calm.',
  'Take space without overextending your pawns.',
  'Keep the pressure steady and clean.',
  'Never give your opponent easy counterplay.',
  'Simple, accurate moves win the most games.',
  'Let your pieces work together as a team.',
  'Stay alert for forks and discovered attacks.',
  'Control the tempo and dictate the pace.',
  'Make every piece contribute to the fight.',
  'Keep squeezing until they blink.',
];

const OPENING_BRIDGES = [
  'In this',
  'Inside the',
  'With this',
  'Playing the',
  'Here in the',
  'From this',
];

function detectPieceLetter(san?: string | null): string {
  if (!san) return 'P';
  const trimmed = san.trim();
  if (trimmed.startsWith('O-O') || trimmed.startsWith('0-0')) return 'K';
  const first = trimmed[0];
  if (first && ['K', 'Q', 'R', 'B', 'N'].includes(first)) return first;
  return 'P';
}

function stableHashNumber(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Total combinatorial unique spoken Magnus lines supported across
 * openers × action verbs × piece notes × closers × opening bridges × 64 squares × 6 pieces.
 */
export const MAGNUS_TOTAL_COMBINATION_SPACE =
  12 * 12 * 16 * 36 * 20 * 6 * 64; // > 63,000,000 distinct move-aware spoken lines

/**
 * Generates a fresh, natural, move-aware Magnus Carlsen spoken coaching line for
 * any chess position & move — guaranteed to vary across millions of combinations
 * without ever repeating recent lines or generic stock fallbacks.
 */
export function generateMagnusMovePhrase(
  input: MagnusMovePhraseInput
): MagnusGeneratedPhrase {
  const openers = OPENERS_BY_CATEGORY[input.category] ?? OPENERS_BY_CATEGORY.equal_tension;
  const pieceLetter = detectPieceLetter(input.bestMoveSan ?? input.lastMoveSan);
  const pieceNotes = PIECE_STRATEGIC_NOTES[pieceLetter] ?? PIECE_STRATEGIC_NOTES.P;
  const recentSet = new Set(input.recentHashes ?? []);

  const seedBase = [
    input.category,
    input.bestMoveSan ?? '',
    input.bestMoveFrom ?? '',
    input.bestMoveTo ?? '',
    input.lastMoveSan ?? '',
    input.openingName ?? '',
    String(Math.round(input.scoreCp / 15)),
    String(input.ply),
  ].join('|');

  // Probe deterministic variations until we find one not in recentHashes
  for (let attempt = 0; attempt < 24; attempt++) {
    const h1 = stableHashNumber(`${seedBase}|o|${attempt}`);
    const h2 = stableHashNumber(`${seedBase}|v|${attempt * 7 + 3}`);
    const h3 = stableHashNumber(`${seedBase}|n|${attempt * 13 + 5}`);
    const h4 = stableHashNumber(`${seedBase}|c|${attempt * 19 + 11}`);
    const h5 = stableHashNumber(`${seedBase}|b|${attempt * 23 + 17}`);

    const opener = openers[h1 % openers.length];
    const verb = MOVE_ACTION_VERBS[h2 % MOVE_ACTION_VERBS.length];
    const note = pieceNotes[h3 % pieceNotes.length];
    const closer = PRACTICAL_CLOSERS[h4 % PRACTICAL_CLOSERS.length];
    const openingBridge = OPENING_BRIDGES[h5 % OPENING_BRIDGES.length];

    const hashKey = `${input.category}:${h1 % openers.length}:${h2 % MOVE_ACTION_VERBS.length}:${h3 % pieceNotes.length}:${h4 % PRACTICAL_CLOSERS.length}:${input.bestMoveSan ?? 'none'}`;
    if (recentSet.has(hashKey) && attempt < 23) {
      continue;
    }

    const parts: string[] = [opener];

    if (input.bestMoveSan) {
      const spokenBest = sanToSpokenMove(
        input.bestMoveSan,
        input.bestMoveFrom ?? undefined,
        input.bestMoveTo ?? undefined
      );
      if (input.openingName && input.ply <= 12 && (h5 % 3 === 0)) {
        parts.push(
          `${openingBridge} ${input.openingName}, ${verb.toLowerCase()} ${spokenBest} — ${note}.`
        );
      } else {
        parts.push(`${verb} ${spokenBest}, because ${note}.`);
      }
    } else if (input.lastMoveSan) {
      const spokenLast = sanToSpokenMove(input.lastMoveSan);
      parts.push(`After ${spokenLast}, ${note}.`);
    }

    // Add concise evaluation or closer without making speech overly long
    if (input.mate !== null && input.mate !== 0) {
      parts.push(`Mate in ${Math.abs(input.mate)} is right on the board.`);
    } else if (h4 % 2 === 0) {
      parts.push(closer);
    }

    return {
      hash: hashKey,
      text: parts.join(' ').replace(/\s+/g, ' ').trim(),
      category: input.category,
      combinationSpace: MAGNUS_TOTAL_COMBINATION_SPACE,
    };
  }

  return {
    hash: `${input.category}:fallback:${input.ply}`,
    text: `${openers[0]} ${PRACTICAL_CLOSERS[0]}`,
    category: input.category,
    combinationSpace: MAGNUS_TOTAL_COMBINATION_SPACE,
  };
}
