import { decksApi, withDeadline } from '../decks';

const fetchMock = jest.fn();
beforeEach(() => {
  global.fetch = fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200, json: async () => ({ decks: [], nextBefore: null }) });
});

it('asks for the catalog of one institution, with the search and the page only when there are any', async () => {
  await decksApi.list('tok', 4, { q: '', before: null });
  await decksApi.list('tok', 4, { q: 'álgebra & más', before: 12 });
  expect(fetchMock.mock.calls.map(([url]) => String(url).replace(/^https?:\/\/[^/]+/, ''))).toEqual([
    '/institutions/4/decks',
    '/institutions/4/decks?q=%C3%A1lgebra%20%26%20m%C3%A1s&before=12',
  ]);
});

it('a connection that never answers ends as no connection', async () => {
  await expect(withDeadline(new Promise(() => undefined), 5)).rejects.toMatchObject({ code: 'NETWORK' });
  await expect(withDeadline(Promise.resolve('ok'), 5)).resolves.toBe('ok');
});
