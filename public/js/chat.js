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
   * @param {string} rawQuestion
   * @returns {Promise<void>}
   */
  async ask(rawQuestion) {
    if (this.busy) return;
    const question = rawQuestion.trim();
    if (question === '') {
      this.showError('Type a question first.');
      this.input.focus();
      return;
    }
    const context = this.getContext();
    if (!context) {
      this.showError('Choose a place first, so answers can use its live readings.');
      return;
    }
    this.showError('');
    this.input.value = '';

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
    this.status.textContent = 'Aerhaven is answering.';
    this.setBusy(true);

    let answer = '';
    try {
      const events = this.stream({ question, history: [...this.history], ...context });
      for await (const event of events) {
        if (event.type === 'source')
          source.textContent = SOURCE_NOTES[/** @type {'claude'|'rules'} */ (event.source)] ?? '';
        else if (event.type === 'reset') answer = '';
        else if (event.type === 'delta') answer += event.text;
        else if (event.type === 'error') throw new ApiError(event.message, 0, 'assistant_error');
        else continue;
        renderRichText(body, answer);
        // Keep the newest text in view while the answer streams in.
        this.log.scrollTop = this.log.scrollHeight;
      }
      if (answer.trim() === '')
        throw new ApiError('No answer came back. Please try again.', 0, 'empty');
      this.history.push(
        { role: 'user', content: question },
        { role: 'assistant', content: answer },
      );
      this.history = this.history.slice(-MAX_HISTORY_TURNS);
      this.status.textContent = `Aerhaven says: ${answer.replace(/\*\*/g, '')}`;
    } catch (error) {
      const text =
        error instanceof ApiError
          ? error.message
          : 'The assistant is unavailable right now. Please try again.';
      renderRichText(body, text);
      source.textContent = '';
      this.status.textContent = text;
    } finally {
      message.setAttribute('aria-busy', 'false');
      this.setBusy(false);
    }
  }
}
