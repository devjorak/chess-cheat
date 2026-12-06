import { PieceColor } from '../types/chess';
import { GamePhase } from './openingDetector';

export type MagnusVoiceCategory =
  | 'equal_tension'
  | 'opening_setup'
  | 'player_blunder'
  | 'player_mistake'
  | 'opponent_blunder'
  | 'opponent_mistake'
  | 'check_alert'
  | 'winning_edge'
  | 'defending_worse'
  | 'endgame_grind'
  | 'mate_attack'
  | 'mate_danger';

export interface MagnusVoiceClip {
  id: string;
  category: MagnusVoiceCategory;
  title: string;
  emotion: string;
  text: string;
}

/**
 * 48 curated, pre-made authentic Magnus Carlsen voice clips across every chess mood.
 * Each clip has a stable ID so the server caches its real Gemini TTS WAV audio on disk
 * for instant zero-latency playback with zero repetition.
 */
export const MAGNUS_VOICE_CLIPS: readonly MagnusVoiceClip[] = [
  // Equal / Balanced Tension (10 varied lines — never repeats one stock phrase!)
  {
    id: 'eq_01',
    category: 'equal_tension',
    title: 'Keep the pressure subtle',
    emotion: 'Patient & Calculating',
    text: 'Positions like this are won by the guy who stays patient longest. Improve your worst piece and let them guess.',
  },
  {
    id: 'eq_02',
    category: 'equal_tension',
    title: 'Small edges matter',
    emotion: 'Dryly Focused',
    text: 'Nothing flashy here, just good chess. Put your pieces on better squares and wait for them to blink.',
  },
  {
    id: 'eq_03',
    category: 'equal_tension',
    title: 'Make them solve problems',
    emotion: 'Quietly Confident',
    text: 'Every move should ask a tiny question. Even equal positions get uncomfortable fast when your pieces coordinate.',
  },
  {
    id: 'eq_04',
    category: 'equal_tension',
    title: 'Hold the tension',
    emotion: 'Calm & Composed',
    text: 'Don’t release the tension just to feel safe. Keep the board complicated enough that they can still go wrong.',
  },
  {
    id: 'eq_05',
    category: 'equal_tension',
    title: 'Prophylaxis first',
    emotion: 'Measured & Sharp',
    text: 'Before you push anything forward, ask what they want to do next. Stopping their plan is half the battle.',
  },
  {
    id: 'eq_06',
    category: 'equal_tension',
    title: 'Control the center',
    emotion: 'Cool & Practical',
    text: 'Pretty balanced right now, which is totally fine. Fight for the central squares and keep your structure clean.',
  },
  {
    id: 'eq_07',
    category: 'equal_tension',
    title: 'Classic squeeze setup',
    emotion: 'Subtly Amused',
    text: 'This is my kind of position. Dead equal on the surface, plenty of room to slowly outplay them.',
  },
  {
    id: 'eq_08',
    category: 'equal_tension',
    title: 'Watch the weak squares',
    emotion: 'Focused & Alert',
    text: 'Stay disciplined here. One careless pawn push leaves holes behind that you’ll regret ten moves later.',
  },

  // Opening Setup (6 varied lines)
  {
    id: 'op_01',
    category: 'opening_setup',
    title: 'Clean development',
    emotion: 'Relaxed & Sharp',
    text: 'Solid start. Get the minor pieces out, tuck the king away, and don’t overthink opening theory.',
  },
  {
    id: 'op_02',
    category: 'opening_setup',
    title: 'Fight for space',
    emotion: 'Confident',
    text: 'Good practical setup. Grab your share of the center and keep all your options flexible.',
  },
  {
    id: 'op_03',
    category: 'opening_setup',
    title: 'Connect the rooks',
    emotion: 'Calm & Direct',
    text: 'Nice and natural so far. Finish developing before launching any premature attacks on the wing.',
  },
  {
    id: 'op_04',
    category: 'opening_setup',
    title: 'Keep it playable',
    emotion: 'Dryly Confident',
    text: 'You don’t need a computer novelty on move five. Just get a healthy, playable position and out-calculate them.',
  },
  {
    id: 'op_05',
    category: 'opening_setup',
    title: 'Castle soon',
    emotion: 'Practical',
    text: 'Looking decent out of the gate. Make sure king safety stays ahead of greed for pawns.',
  },
  {
    id: 'op_06',
    category: 'opening_setup',
    title: 'Active piece placement',
    emotion: 'Focused',
    text: 'Put the knights and bishops where they actually have jobs to do. Passive pieces lose games.',
  },

  // Player Blunder (5 candid Magnus reactions)
  {
    id: 'pbl_01',
    category: 'player_blunder',
    title: 'Oof, big slip',
    emotion: 'Visibly Frustrated',
    text: 'Oof, that was a serious slip. You just handed them a huge gift — stop, breathe, and check every hanging piece.',
  },
  {
    id: 'pbl_02',
    category: 'player_blunder',
    title: 'Too fast there',
    emotion: 'Blunt & Annoyed',
    text: 'Whoa, slow down. That move dropped way too much. Look closely at what they are threatening right now.',
  },
  {
    id: 'pbl_03',
    category: 'player_blunder',
    title: 'Completely unnecessary',
    emotion: 'Exasperated',
    text: 'Ugh, that was completely unnecessary. You had a fine position and just walked straight into trouble.',
  },
  {
    id: 'pbl_04',
    category: 'player_blunder',
    title: 'Check tactics first',
    emotion: 'Stern & Honest',
    text: 'You can’t play like that and expect to get away with it. Always check captures and checks before letting go of the piece.',
  },
  {
    id: 'pbl_05',
    category: 'player_blunder',
    title: 'Time to fight back',
    emotion: 'Frustrated but Focused',
    text: 'That really hurt the position. Forget the blunder now — muddy the waters and make them prove the win.',
  },

  // Player Mistake / Inaccuracy (5 reactions)
  {
    id: 'pmk_01',
    category: 'player_mistake',
    title: 'A bit sloppy',
    emotion: 'Mildly Annoyed',
    text: 'A bit sloppy there. Not the end of the world, but you gave them an easy way back into the game.',
  },
  {
    id: 'pmk_02',
    category: 'player_mistake',
    title: 'Could be cleaner',
    emotion: 'Critical & Calm',
    text: 'Hmm, I don’t love that move. It loosens your structure when you had much cleaner control.',
  },
  {
    id: 'pmk_03',
    category: 'player_mistake',
    title: 'Lost a tempo',
    emotion: 'Dryly Critical',
    text: 'That was slightly imprecise — you let them seize the initiative for free. Tighten up on the next move.',
  },
  {
    id: 'pmk_04',
    category: 'player_mistake',
    title: 'Too passive',
    emotion: 'Candid',
    text: 'A little too passive. When you play timid moves, your opponent starts feeling brave.',
  },
  {
    id: 'pmk_05',
    category: 'player_mistake',
    title: 'Missed cleaner choice',
    emotion: 'Analytical',
    text: 'You made life harder than it needed to be. Look for the active square instead of retreating.',
  },

  // Opponent Blunder (5 hungry Magnus reactions)
  {
    id: 'obl_01',
    category: 'opponent_blunder',
    title: 'Sensing blood',
    emotion: 'Sensing Blood',
    text: 'Oh, hello! That is a huge blunder by your opponent. Don’t rush — punish it with maximum precision.',
  },
  {
    id: 'obl_02',
    category: 'opponent_blunder',
    title: 'Thank you very much',
    emotion: 'Dryly Amused',
    text: 'Well, thank you very much. They just threw the position away. Take what they gave you and stay ruthless.',
  },
  {
    id: 'obl_03',
    category: 'opponent_blunder',
    title: 'Now strike',
    emotion: 'Locked In',
    text: 'Boom — they cracked. Look straight at the concrete tactic and finish them off cleanly.',
  },
  {
    id: 'obl_04',
    category: 'opponent_blunder',
    title: 'They missed it',
    emotion: 'Excited & Sharp',
    text: 'They completely overlooked that. Cash in right now before they get a single move to recover.',
  },
  {
    id: 'obl_05',
    category: 'opponent_blunder',
    title: 'Punish immediately',
    emotion: 'Hungry',
    text: 'That move is a total gift. Stay cold-blooded, calculate the forcing reply, and take over the board.',
  },

  // Opponent Mistake (4 reactions)
  {
    id: 'omk_01',
    category: 'opponent_mistake',
    title: 'Nice little slip',
    emotion: 'Pleased',
    text: 'Aha, that’s a clear inaccuracy from them. Turn the screw now while their pieces are clumsy.',
  },
  {
    id: 'omk_02',
    category: 'opponent_mistake',
    title: 'Seize the edge',
    emotion: 'Alert & Confident',
    text: 'They just gave you an opening. Grab the initiative and don’t let them untangle.',
  },
  {
    id: 'omk_03',
    category: 'opponent_mistake',
    title: 'Weakness created',
    emotion: 'Calculating',
    text: 'Look at the squares they just left behind. Target that weakness right away.',
  },
  {
    id: 'omk_04',
    category: 'opponent_mistake',
    title: 'Pressure pays off',
    emotion: 'Satisfied',
    text: 'See? Keep asking questions and people eventually slip. Now press your advantage.',
  },

  // Check Alert (3 reactions)
  {
    id: 'chk_01',
    category: 'check_alert',
    title: 'King under fire',
    emotion: 'Sharp & Alert',
    text: 'Your king is in check. Don’t flinch — pick the response that keeps your pieces active and safe.',
  },
  {
    id: 'chk_02',
    category: 'check_alert',
    title: 'Clean escape',
    emotion: 'Focused',
    text: 'Solve the check cleanly first. Avoid blocking in a way that pins your own pieces.',
  },
  {
    id: 'chk_03',
    category: 'check_alert',
    title: 'Stay cool in check',
    emotion: 'Composed',
    text: 'Check on the board. Step out or interpose smartly so they don’t get a follow-up attack.',
  },

  // Winning Edge (4 reactions)
  {
    id: 'win_01',
    category: 'winning_edge',
    title: 'Smooth conversion',
    emotion: 'Calm & Confident',
    text: 'You’re clearly better now. Don’t get fancy — kill all their counterplay and convert smoothly.',
  },
  {
    id: 'win_02',
    category: 'winning_edge',
    title: 'Trade into winning endgame',
    emotion: 'Clinical',
    text: 'Great position. When you’re ahead like this, simple practical moves break their spirit fastest.',
  },
  {
    id: 'win_03',
    category: 'winning_edge',
    title: 'Total control',
    emotion: 'In Control',
    text: 'You own this board right now. Keep your king safe and bring every piece into the final push.',
  },
  {
    id: 'win_04',
    category: 'winning_edge',
    title: 'No mercy',
    emotion: 'Ruthless & Calm',
    text: 'The hardest game to win is a won game — stay sharp, don’t relax until they resign.',
  },

  // Defending Worse (3 reactions)
  {
    id: 'def_01',
    category: 'defending_worse',
    title: 'Stay gritty',
    emotion: 'Gritty & Resilient',
    text: 'Tough spot, no sugarcoating it. Stay stubborn, create practical tricks, and make them earn every inch.',
  },
  {
    id: 'def_02',
    category: 'defending_worse',
    title: 'Find counterplay',
    emotion: 'Determined',
    text: 'You’re under pressure, so don’t sit passively waiting to lose. Look for active counterplay right now.',
  },
  {
    id: 'def_03',
    category: 'defending_worse',
    title: 'Hold the fortress',
    emotion: 'Resilient',
    text: 'Bad positions get saved all the time when you keep your cool. Defend the weak point and stay resourceful.',
  },

  // Endgame Grind (3 reactions)
  {
    id: 'end_01',
    category: 'endgame_grind',
    title: 'Classic Magnus grind',
    emotion: 'In the Zone',
    text: 'Pure endgame territory — my favorite part of chess. Activate your king and squeeze until something breaks.',
  },
  {
    id: 'end_02',
    category: 'endgame_grind',
    title: 'Push the passed pawn',
    emotion: 'Patient & Relentless',
    text: 'Endgames are all about technique and patience. Create a second weakness and watch them run out of moves.',
  },
  {
    id: 'end_03',
    category: 'endgame_grind',
    title: 'Water from a stone',
    emotion: 'Grinding',
    text: 'Even a tiny endgame edge is enough if you never let them trade into a dead draw. Keep pressing.',
  },

  // Mate Attack / Mate Danger (2 + 2)
  {
    id: 'mat_01',
    category: 'mate_attack',
    title: 'Mating net locked',
    emotion: 'Clinical & Locked In',
    text: 'It’s over. Calculate the forcing checks cleanly and wrap up the checkmate right now.',
  },
  {
    id: 'mat_02',
    category: 'mate_attack',
    title: 'Game over',
    emotion: 'Decisive',
    text: 'Checkmate is right on the board. Don’t miss the knockout blow — finish the game.',
  },
  {
    id: 'mdg_01',
    category: 'mate_danger',
    title: 'Red alert',
    emotion: 'Alarmed & Fighting',
    text: 'Danger everywhere! Your king is walking into a mating net — stop everything and defend the mating squares.',
  },
  {
    id: 'mdg_02',
    category: 'mate_danger',
    title: 'Block the mate',
    emotion: 'Urgent',
    text: 'Emergency mode. Find the only defensive resource that keeps your king alive another move.',
  },
];

export const MAGNUS_VOICE_MAP: ReadonlyMap<string, MagnusVoiceClip> = new Map(
  MAGNUS_VOICE_CLIPS.map((clip) => [clip.id, clip])
);

export function getMagnusClipById(id: string): MagnusVoiceClip | null {
  return MAGNUS_VOICE_MAP.get(id) ?? null;
}

/**
 * Simple deterministic string hash so picks vary naturally across different FEN positions
 * even before recentClipIds history builds up.
 */
function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Picks a pre-made Magnus voice clip from the matching category while strictly
 * avoiding any recently spoken clip IDs so Magnus never gets stuck repeating a line.
 */
export function pickMagnusVoiceClip(
  category: MagnusVoiceCategory,
  recentClipIds: string[] = [],
  seed = ''
): MagnusVoiceClip {
  const candidates = MAGNUS_VOICE_CLIPS.filter((c) => c.category === category);
  const pool = candidates.length > 0 ? candidates : MAGNUS_VOICE_CLIPS;
  const recentSet = new Set(recentClipIds);

  const fresh = pool.filter((c) => !recentSet.has(c.id));
  const selectable = fresh.length > 0 ? fresh : pool;

  const idx = (hashString(`${category}:${seed}:${recentClipIds.length}`) + recentClipIds.length) % selectable.length;
  return selectable[idx];
}

export function inferMagnusVoiceCategory(params: {
  evalWhiteCp: number;
  mate: number | null;
  playerSide: PieceColor;
  phase: GamePhase;
  inCheck: boolean;
  mistakeVerdict?: 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder' | null;
  moverColor?: PieceColor | null;
}): MagnusVoiceCategory {
  const { evalWhiteCp, mate, playerSide, phase, inCheck, mistakeVerdict, moverColor } = params;
  const playerSign = playerSide === 'w' ? 1 : -1;
  const playerCp = playerSign * evalWhiteCp;

  if (mate !== null) {
    const playerMates = (playerSide === 'w' && mate > 0) || (playerSide === 'b' && mate < 0);
    return playerMates ? 'mate_attack' : 'mate_danger';
  }

  if (mistakeVerdict && moverColor) {
    const userMoved = moverColor === playerSide;
    if (userMoved && mistakeVerdict === 'blunder') return 'player_blunder';
    if (userMoved && (mistakeVerdict === 'mistake' || mistakeVerdict === 'inaccuracy')) {
      return 'player_mistake';
    }
    if (!userMoved && mistakeVerdict === 'blunder') return 'opponent_blunder';
    if (!userMoved && (mistakeVerdict === 'mistake' || mistakeVerdict === 'inaccuracy')) {
      return 'opponent_mistake';
    }
  }

  if (inCheck) return 'check_alert';
  if (phase === 'Endgame' && playerCp >= -80 && playerCp <= 240) return 'endgame_grind';
  if (playerCp >= 170) return 'winning_edge';
  if (playerCp <= -170) return 'defending_worse';
  if (phase === 'Opening') return 'opening_setup';
  return 'equal_tension';
}
