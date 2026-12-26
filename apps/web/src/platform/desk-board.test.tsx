import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { platform } from '@quad/core';

let data: platform.StaffBoardResponse | undefined;
vi.mock('./api', () => ({ api: vi.fn(), useApi: () => ({ data, error: '' }) }));
const { Answer, BoardDesk } = await import('./desk-board');

const fact = (over: Partial<platform.BoardFact> = {}): platform.BoardFact => ({ id: 'money.total', section: 'money', label: 'All money in', value: '$12.00', says: 'Everything.', state: 'live', from: 'money_events', ...over });
const board = (facts: platform.BoardFact[], ask = false): platform.StaffBoardResponse => ({ at: '2027-04-19T15:00:00.000Z', days: 30, campus: null, facts, ask });

describe('the staff Money board', () => {
  it('labels every fact with its kind, and draws no number where nobody measured one', () => {
    data = board([fact(), fact({ id: 'a', section: 'brain', state: 'guess', value: '9.1 cents' }), fact({ id: 'b', state: 'test' }), fact({ id: 'c', section: 'gaps', state: 'unmeasured', value: null })]);
    const html = renderToStaticMarkup(<BoardDesk />);
    for (const [state, word] of [['live', 'Live'], ['guess', 'Guess'], ['test', 'Test mode'], ['unmeasured', 'Not measured']]) expect(html).toMatch(new RegExp(`data-state="${state}".*?bd-state">${word}<`));
    expect(html.match(/bd-value/g)).toHaveLength(3);
    expect(html).not.toContain('Tests');
  });

  it('has a question box only when the server has a model', () => {
    data = board([fact()]);
    expect(renderToStaticMarkup(<BoardDesk />)).not.toContain('Ask the machine why');
    data = board([fact()], true);
    expect(renderToStaticMarkup(<BoardDesk />)).toContain('Ask the machine why');
  });

  it('shows an answer with the facts it cites under it, and an unsure one with no numbers', () => {
    const html = renderToStaticMarkup(<Answer answer={{ answer: 'cited', lines: [{ text: 'It was $12.00.', cites: ['money.total'] }], facts: [fact()], model: 'm' }} />);
    expect(html).toContain('It was $12.00.');
    expect(html).toContain('(All money in)');
    expect(html).toContain('bd-value">$12.00');
    expect(renderToStaticMarkup(<Answer answer={{ answer: 'unsure', lines: [], facts: [], model: 'm' }} />)).toContain('Nothing on this board answers that.');
  });
});
