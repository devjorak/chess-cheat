/**
 * Manifest of real pre-recorded Magnus Carlsen (Fenrir) audio assets bundled in
 * public/magnus-voice/ so they ship directly to GitHub Pages and work 100% offline
 * with zero API calls, zero quota limits, and zero robotic OS browser speech.
 */

export const BUNDLED_MAGNUS_TOKEN_IDS: readonly string[] = [
  'play',
  'go_with',
  'best_move',
  'try',
  'lock_in',
  'pawn',
  'knight',
  'bishop',
  'rook',
  'queen',
  'king',
  'castles_k',
  'castles_q',
  'to',
  'takes',
  'check',
  'checkmate',
  'promotes',
  'your_turn',
  'file_a',
  'file_b',
  'file_c',
  'file_d',
  'file_e',
  'file_f',
  'file_g',
  'file_h',
  'rank_1',
  'rank_2',
  'rank_3',
  'rank_4',
  'rank_5',
  'rank_6',
  'rank_7',
  'rank_8',
];

export const BUNDLED_MAGNUS_CLIP_IDS: readonly string[] = [
  'chk_02',
  'chk_03',
  'def_01',
  'def_02',
  'end_01',
  'eq_01',
  'eq_04',
  'eq_05',
  'eq_06',
  'mat_01',
  'mdg_01',
  'obl_05',
  'omk_01',
  'op_01',
  'op_04',
  'pbl_02',
  'pmk_01',
  'win_01',
  'win_03',
];

export const BUNDLED_TOKEN_SET: ReadonlySet<string> = new Set(BUNDLED_MAGNUS_TOKEN_IDS);
export const BUNDLED_CLIP_SET: ReadonlySet<string> = new Set(BUNDLED_MAGNUS_CLIP_IDS);
