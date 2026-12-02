import type { FeedbackType } from '../shared/feedback';

export type { FeedbackType } from '../shared/feedback';

export interface FeedbackDraft {
  type: FeedbackType;
  message: string;
  context: string;
}

export type DraftInProgress = Omit<FeedbackDraft, 'type'> & { type: FeedbackType | null };

export type FeedbackOutcome = { status: 'sent' } | { status: 'failed' };

export interface FeedbackTransport {
  send(draft: FeedbackDraft): Promise<FeedbackOutcome>;
}
