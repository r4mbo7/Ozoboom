import type { FeedbackTransport } from './types';

type Post = (url: string, init: RequestInit) => Promise<Response>;

// A Worker that takes the connection and never answers must not hold the form busy: past this,
// the send fails, and the player gets Copy and Try again back.
export const SEND_TIMEOUT_MS = 15_000;

// A form, not JSON: the browser posts it to the Worker with no CORS preflight.
export function relay(
  url: string | undefined,
  post: Post = (target, init) => fetch(target, init),
): FeedbackTransport {
  return {
    async send(draft) {
      if (url === undefined || url === '') {
        return { status: 'failed' };
      }
      const body = new FormData();
      body.append('type', draft.type);
      body.append('message', draft.message);
      body.append('context', draft.context);
      const abort = new AbortController();
      const timer = setTimeout(() => {
        abort.abort(new DOMException('feedback send timed out', 'TimeoutError'));
      }, SEND_TIMEOUT_MS);
      try {
        const response = await post(`${url}/feedback`, {
          method: 'POST',
          body,
          signal: abort.signal,
        });
        return response.ok ? { status: 'sent' } : { status: 'failed' };
      } catch (error) {
        if (error instanceof TypeError || abort.signal.aborted) {
          return { status: 'failed' };
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
