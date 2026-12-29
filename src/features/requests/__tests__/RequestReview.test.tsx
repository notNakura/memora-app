import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { RequestReview, type WaitingPerson } from '../RequestReview';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

const person = (id: number, onRoster = false): WaitingPerson => ({
  id,
  name: `Persona ${id}`,
  detail: `p${id}@example.com`,
  onRoster,
  tag: onRoster ? 'En la lista' : 'No está en la lista',
});

it('what is sent is the list that was read, whatever arrives, leaves or changes while the question is open', async () => {
  const onDecide = jest.fn(async () => undefined);
  const at = (people: WaitingPerson[]) => <RequestReview people={people} place="la sección" busy={false} onDecide={onDecide} />;
  const view = await render(at([person(1), person(2), person(3, true)]));
  await fireEvent.press(screen.getByRole('button', { name: 'Rechazar a 2 que no están en la lista' }));
  // 4 arrives, 1 leaves and 2 is now on the roster.
  await view.rerender(at([person(2, true), person(3, true), person(4)]));
  expect(screen.getByRole('header', { name: '¿Rechazar a 2 personas?' })).toBeTruthy();
  expect(screen.getByText('Persona 1 y Persona 2.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Sí, rechazar a 2 personas' }));
  expect(onDecide).toHaveBeenCalledTimes(1);
  expect(onDecide).toHaveBeenCalledWith('reject', [1, 2]);
  // Back in the list, the next decision is about who is waiting now.
  expect(screen.getByRole('button', { name: 'Rechazar a 1 que no está en la lista' })).toBeTruthy();
});

it('names everyone, also those behind "Ver las N restantes"', async () => {
  const people = [1, 2, 3, 4, 5, 6].map((id) => person(id));
  await render(<RequestReview people={people} place="la sección" busy={false} onDecide={jest.fn()} />);
  expect(screen.queryByText('Persona 6')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Rechazar a 6 que no están en la lista' }));
  expect(screen.getByText('Persona 1, Persona 2, Persona 3, Persona 4, Persona 5 y Persona 6.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('link', { name: 'Cancelar' }));
  await fireEvent.press(screen.getByRole('link', { name: 'Ver las 3 restantes' }));
  expect(screen.getByText('Persona 6')).toBeTruthy();
});

it('offers no rejection of outsiders when all of them are marked', async () => {
  await render(<RequestReview people={[person(1), person(2, true)]} place="la sección" busy={false} onDecide={jest.fn()} />);
  await act(async () => fireEvent.press(screen.getByRole('checkbox', { name: /^Persona 1/ })));
  expect(screen.queryByRole('button', { name: /que no está/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Rechazar marcados (1)' })).toBeEnabled();
});
