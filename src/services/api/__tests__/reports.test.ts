import { reportsApi } from '../reports';

it('asks for the reports of one institution and dismisses those of a card up to the last one read', async () => {
  const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ reports: [], problemCards: [] }) });
  global.fetch = fetchMock;
  await reportsApi.list('tok', 4);
  await reportsApi.dismiss('tok', 4, 7, { lastReportId: 12, response: 'Está bien así.' });
  expect(fetchMock.mock.calls[0][0]).toMatch(/\/institutions\/4\/reports$/);
  expect(fetchMock.mock.calls[1][0]).toMatch(/\/institutions\/4\/reports\/cards\/7\/dismiss$/);
  expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'POST', body: '{"lastReportId":12,"response":"Está bien así."}' });
});
