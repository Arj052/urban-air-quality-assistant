// @ts-check
import { ApiError, streamChat } from './api.js';
import { h, renderRichText } from './render.js';

/** @typedef {{ role: 'user' | 'assistant', content: string }} ChatTurn */
/**
 * @typedef {{
 *   location: { latitude: number, longitude: number, name: string },
 *   profile: { conditions: string[], ageGroup: string, activity: string }
 * }} ChatContext
 */

const MAX_HISTORY_TURNS = 8;

const SOURCE_NOTES = {
  claude: 'Answered by Claude using the live readings.',
  rules: "Answered by Aerhaven's built-in guidance using the live readings.",
};

/**
 * Chat panel controller: sends questions, streams answers and keeps a short history.
 */
export class Chat {
  /**
   * @param {{
   *   log: HTMLElement, form: HTMLFormElement, input: HTMLTextAreaElement,
   *   submit: HTMLButtonElement, error: HTMLElement, status: HTMLElement,
   *   suggestions: Iterable<HTMLButtonElement>,
   *   getContext: () => ChatContext | null,
   *   stream?: typeof streamChat
   * }} options
   */
  constructor({
    log,
    form,
    input,
    submit,
    error,
    status,
    suggestions,
    getContext,
    stream = streamChat,
  }) {
    this.log = log;
    this.form = form;
    this.input = input;
    this.submit = submit;
    this.error = error;
    this.status = status;
    this.getContext = getContext;
    this.stream = stream;
    /** @type {ChatTurn[]} */
    this.history = [];
    this.busy = false;

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.ask(input.value);
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    input.addEventListener('input', () => this.showError(''));
    for (const button of suggestions) {
      button.addEventListener('click', () => void this.ask(button.textContent ?? ''));
    }
  }

  /** @param {string} message empty string clears the error */
  showError(message) {
    this.error.textContent = message;
    this.error.hidden = message === '';
    this.input.setAttribute('aria-invalid', message === '' ? 'false' : 'true');
  }

  /** @param {boolean} busy */
  setBusy(busy) {
    this.busy = busy;
    this.submit.disabled = busy;
    this.submit.textContent = busy ? 'Answering…' : 'Ask';
  }

  /**
   * Checks the question and that a place is chosen; shows the reason when it can't be asked.
   * @param {string} question trimmed
   */
  readyToAsk(question) {
    if (question === '') {
      this.showError('Type a question first.');
      this.input.focus();
      return null;
    }
    const context = this.getContext();
    if (!context) this.showError('Choose a place first, so answers can use its live readings.');
    return context;
  }

  /**
   * Adds the question and an empty, busy answer bubble to the log.
   * @param {string} question
   */
  appendExchange(question) {
    this.log.append(h('div', { className: 'message message--user' }, [h('p', { text: question })]));
    const body = h('div', { className: 'message__body' });
    const source = h('p', { className: 'message__source' });
    const message = h(
      'div',
      { className: 'message message--assistant', attrs: { 'aria-busy': 'true' } },
      [body, source],
    );
    this.log.append(message);
    message.scrollIntoView({ block: 'nearest' });
    return { message, body, source };
  }

  /**
   * Reads the answer stream into the bubble and returns the full answer text.
   * @param {AsyncIterable<{ type: string, [key: string]: any }>} events
   * @param {{ body: HTMLElement, source: HTMLElement }} bubble
   */
  async streamInto(events, { body, source }) {
    let answer = '';
    for await (const event of events) {
      const next = applyEvent(event, answer, source);
      if (next === null) continue;
      answer = next;
      renderRichText(body, answer);
      // Keep the newest text in view while the answer streams in.
      this.log.scrollTop = this.log.scrollHeight;
    }
    if (answer.trim() === '')
      throw new ApiError('No answer came back. Please try again.', 0, 'empty');
    return answer;
  }

  /**
   * @param {string} question
   * @param {string} answer
   */
  remember(question, answer) {
    this.history.push({ role: 'user', content: question }, { role: 'assistant', content: answer });
    this.history = this.history.slice(-MAX_HISTORY_TURNS);
    this.status.textContent = `Aerhaven says: ${answer.replace(/\*\*/g, '')}`;
  }

  /**
   * @param {string} rawQuestion
   * @returns {Promise<void>}
   */
  async ask(rawQuestion) {
    if (this.busy) return;
    const question = rawQuestion.trim();
    const context = this.readyToAsk(question);
    if (!context) return;
    this.showError('');
    this.input.value = '';

    const bubble = this.appendExchange(question);
    this.status.textContent = 'Aerhaven is answering.';
    this.setBusy(true);
    try {
      const events = this.stream({ question, history: [...this.history], ...context });
      this.remember(question, await this.streamInto(events, bubble));
    } catch (error) {
      const text =
        error instanceof ApiError
          ? error.message
          : 'The assistant is unavailable right now. Please try again.';
      renderRichText(bubble.body, text);
      bubble.source.textContent = '';
      this.status.textContent = text;
    } finally {
      bubble.message.setAttribute('aria-busy', 'false');
      this.setBusy(false);
    }
  }
}

/**
 * Applies one stream event. Returns the updated answer text, or null when the event doesn't
 * change it (unknown types are ignored, so the server can add new ones safely).
 * @param {{ type: string, [key: string]: any }} event
 * @param {string} answer text so far
 * @param {HTMLElement} source the "answered by" note
 * @returns {string | null}
 */
function applyEvent(event, answer, source) {
  switch (event.type) {
    case 'source':
      source.textContent = SOURCE_NOTES[/** @type {'claude'|'rules'} */ (event.source)] ?? '';
      return answer;
    case 'reset':
      return '';
    case 'delta':
      return answer + event.text;
    case 'error':
      throw new ApiError(event.message, 0, 'assistant_error');
    default:
      return null;
  }
}
