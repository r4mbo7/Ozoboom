// A player's feedback, as the game sends it and the feedback Worker stores it (ADR 0030).
export const FEEDBACK_TYPES = ['idea', 'bug', 'balance', 'other'] as const;

export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

export const MAX_FEEDBACK_MESSAGE = 2000;
export const MAX_FEEDBACK_CONTEXT = 4000;
