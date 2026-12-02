import { FEEDBACK_TYPES } from '../shared/feedback';
import { t } from '../shared/i18n';
import type { DraftInProgress, FeedbackDraft, FeedbackType } from './types';

export type DraftCheck =
  { ready: true; draft: FeedbackDraft } | { ready: false; missing: 'type' | 'message' };

const LABELS: Record<FeedbackType, () => string> = {
  idea: () => t('Idea'),
  bug: () => t('Bug'),
  balance: () => t('Balance'),
  other: () => t('Other'),
};

export interface FeedbackTypeOption {
  id: FeedbackType;
  label: string;
}

export function feedbackTypeOptions(): FeedbackTypeOption[] {
  return FEEDBACK_TYPES.map((id) => ({ id, label: LABELS[id]() }));
}

export function checkDraft(draft: DraftInProgress): DraftCheck {
  if (draft.type === null) {
    return { ready: false, missing: 'type' };
  }
  if (draft.message.trim() === '') {
    return { ready: false, missing: 'message' };
  }
  return {
    ready: true,
    draft: { type: draft.type, message: draft.message, context: draft.context },
  };
}

export function clipboardText(draft: DraftInProgress): string {
  return [draft.type === null ? null : LABELS[draft.type](), draft.message]
    .filter((part) => part !== null && part !== '')
    .join('\n\n');
}
