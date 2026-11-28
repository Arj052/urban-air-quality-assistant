// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../public/js/api.js';
import { Chat } from '../../public/js/chat.js';
import { byId } from '../../public/js/render.js';
import { loadPage } from './dom.js';

const CONTEXT = {
  location: { latitude: 28.61, longitude: 77.21, name: 'Delhi, India' },
  profile: { conditions: [], ageGroup: 'adult', activity: 'walking' },
};

function setup({ events = [], context = CONTEXT, throwError } = {}) {
  loadPage();
  Element.prototype.scrollIntoView = vi.fn();
  const stream = vi.fn(async function* () {
    for (const event of events) yield event;
    if (throwError) throw throwError;
  });
  const chat = new Chat({
    log: byId(document, 'chat-log'),
    form: byId(document, 'chat-form'),
    input: byId(document, 'chat-input'),
    submit: byId(document, 'chat-submit'),
    error: byId(document, 'chat-error'),
    status: byId(document, 'chat-status'),
    suggestions: document.querySelectorAll('.suggestions .chip'),
    getContext: () => context,
    stream,
  });
  return { chat, stream };
}

beforeEach(() => {
  loadPage();
});

describe('Chat: answering', () => {
  it('streams an answer, renders it and keeps history', async () => {
    const { chat, stream } = setup({
      events: [
        { type: 'source', source: 'claude' },
        { type: 'delta', text: 'Not now. ' },
        { type: 'delta', text: '- Wear an **N95**' },
        { type: 'done' },
      ],
    });
    await chat.ask('  Can I run?  ');

    expect(stream).toHaveBeenCalledWith({ question: 'Can I run?', history: [], ...CONTEXT });
    const log = byId(document, 'chat-log');
    expect(log.querySelector('.message--user')?.textContent).toBe('Can I run?');
    const reply = log.querySelector('.message--assistant');
    expect(reply?.getAttribute('aria-busy')).toBe('false');
    expect(reply?.querySelector('strong')?.textContent).toBe('N95');
    expect(reply?.querySelector('.message__source')?.textContent).toMatch(/Claude/);
    expect(byId(document, 'chat-status').textContent).toBe('Aerhaven says: Not now. - Wear an N95');
    expect(chat.history).toEqual([
      { role: 'user', content: 'Can I run?' },
      { role: 'assistant', content: 'Not now. - Wear an **N95**' },
    ]);
    expect(byId(document, 'chat-submit').disabled).toBe(false);
  });

  it('discards partial text on reset and shows the fallback source', async () => {
    const { chat } = setup({
      events: [
        { type: 'source', source: 'claude' },
        { type: 'delta', text: 'partial' },
        { type: 'reset' },
        { type: 'source', source: 'rules' },
        { type: 'delta', text: 'Full answer.' },
        { type: 'unknown' },
      ],
    });
    await chat.ask('Hi');
    const reply = byId(document, 'chat-log').querySelector('.message--assistant');
    expect(reply?.querySelector('.message__body')?.textContent).toBe('Full answer.');
    expect(reply?.querySelector('.message__source')?.textContent).toMatch(/built-in guidance/);
  });

  it('shows server error events in the reply', async () => {
    const { chat } = setup({ events: [{ type: 'error', message: 'Assistant down.' }] });
    await chat.ask('Hi');
    expect(byId(document, 'chat-log').querySelector('.message__body')?.textContent).toBe(
      'Assistant down.',
    );
    expect(chat.history).toEqual([]);
  });

  it('handles unexpected failures and empty answers', async () => {
    const failing = setup({ throwError: new Error('boom') });
    await failing.chat.ask('Hi');
    expect(byId(document, 'chat-status').textContent).toBe(
      'The assistant is unavailable right now. Please try again.',
    );

    const empty = setup({ events: [{ type: 'done' }] });
    await empty.chat.ask('Hi');
    expect(byId(document, 'chat-status').textContent).toBe(
      'No answer came back. Please try again.',
    );

    const rateLimited = setup({ throwError: new ApiError('Slow down.', 429, 'rate_limited') });
    await rateLimited.chat.ask('Hi');
    expect(byId(document, 'chat-status').textContent).toBe('Slow down.');
  });
});

describe('Chat: input and history', () => {
  it('validates the question and the selected place', async () => {
    const { chat, stream } = setup({ context: null });
    await chat.ask('   ');
    expect(byId(document, 'chat-error').textContent).toBe('Type a question first.');
    expect(byId(document, 'chat-input').getAttribute('aria-invalid')).toBe('true');
    await chat.ask('Hi');
    expect(byId(document, 'chat-error').textContent).toMatch(/Choose a place first/);
    expect(stream).not.toHaveBeenCalled();

    byId(document, 'chat-input').dispatchEvent(new Event('input'));
    expect(byId(document, 'chat-error').hidden).toBe(true);
  });

  it('ignores new questions while answering', async () => {
    const { chat, stream } = setup({ events: [{ type: 'delta', text: 'ok' }] });
    const first = chat.ask('One');
    await chat.ask('Two');
    await first;
    expect(stream).toHaveBeenCalledTimes(1);
  });

  it('sends on Enter, not Shift+Enter, and from suggestion chips', async () => {
    const { stream } = setup({ events: [{ type: 'delta', text: 'ok' }] });
    const input = byId(document, 'chat-input');
    const form = byId(document, 'chat-form');
    form.requestSubmit = vi.fn(() => form.dispatchEvent(new Event('submit', { cancelable: true })));

    input.value = 'Line';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
    expect(form.requestSubmit).not.toHaveBeenCalled();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(form.requestSubmit).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(stream).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(byId(document, 'chat-submit').disabled).toBe(false));

    document.querySelector('.suggestions .chip')?.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(stream).toHaveBeenCalledTimes(2));
    expect(stream.mock.calls[1][0].question).toBe('Is it safe to go for a run now?');
  });

  it('keeps only the most recent turns', async () => {
    const { chat } = setup({ events: [{ type: 'delta', text: 'ok' }] });
    for (let i = 0; i < 6; i += 1) await chat.ask(`Question ${i}`);
    expect(chat.history).toHaveLength(8);
    expect(chat.history[0]).toEqual({ role: 'user', content: 'Question 2' });
  });
});
