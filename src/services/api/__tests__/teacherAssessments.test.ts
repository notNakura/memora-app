import { API_URL } from '../client';
import { teacherAssessmentsApi as api } from '../teacherAssessments';

const fetchMock = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as Response);
beforeEach(() => {
  fetchMock.mockClear();
  global.fetch = fetchMock as unknown as typeof fetch;
});

it('each action goes to its route of the institution', async () => {
  const closesAt = '2027-01-18T03:59:00.000Z';
  await api.list('tok', 7);
  await api.detail('tok', 7, 40);
  await api.update('tok', 7, 40, { minMastery: 70 });
  await api.remove('tok', 7, 40);
  await api.availableCards('tok', 7, 40);
  await api.addQuestions('tok', 7, 40, [5]);
  await api.reorder('tok', 7, 40, [2, 1]);
  await api.rewrite('tok', 7, 40, 2, 'Dos');
  await api.removeQuestion('tok', 7, 40, 2);
  await api.publish('tok', 7, 40);
  await api.close('tok', 7, 40);
  await api.reopen('tok', 7, 40, closesAt);
  await api.list('tok', 7, true);
  await api.grades('tok', 7, 40);
  await api.grant('tok', 7, 40, 3, { extraTimeSec: 600, reason: 'Reposo' });
  const calls = fetchMock.mock.calls as unknown as [string, { method: string; body?: string }][];
  expect(calls.map(([url, { method, body }]) => [method, url.replace(`${API_URL}/institutions/7/assessments`, ''), body && JSON.parse(body)])).toEqual([
    ['GET', '', undefined],
    ['GET', '/40', undefined],
    ['PATCH', '/40', { minMastery: 70 }],
    ['DELETE', '/40', undefined],
    ['GET', '/40/available-cards', undefined],
    ['POST', '/40/questions', { cardIds: [5] }],
    ['PUT', '/40/questions/order', { questionIds: [2, 1] }],
    ['PATCH', '/40/questions/2', { prompt: 'Dos' }],
    ['DELETE', '/40/questions/2', undefined],
    ['POST', '/40/publish', undefined],
    ['POST', '/40/close', undefined],
    ['POST', '/40/reopen', { closesAt }],
    ['GET', '?archived=true', undefined],
    ['GET', '/40/grades', undefined],
    ['PUT', '/40/exceptions/3', { extraTimeSec: 600, reason: 'Reposo' }],
  ]);
});

it('brings the grades file as text, and its errors as any other', async () => {
  fetchMock.mockResolvedValueOnce({ ok: true, status: 200, text: async () => 'Cédula;Nombre' } as Response);
  expect(await api.gradesCsv('tok', 7, 40)).toBe('Cédula;Nombre');
  expect(fetchMock).toHaveBeenLastCalledWith(`${API_URL}/institutions/7/assessments/40/grades.csv`, expect.anything());
  const error = { code: 'ASSESSMENT_NOT_PUBLISHED', message: 'Publica la evaluación.' };
  fetchMock.mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error }) } as Response);
  await expect(api.gradesCsv('tok', 7, 40)).rejects.toMatchObject({ status: 409, ...error });
});
