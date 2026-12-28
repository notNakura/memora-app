import { render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PracticeEnd } from '../PracticeEnd';

jest.mock('expo-haptics', () => ({}));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

it.each([
  [0, 'Tus próximos repasos siguen igual.'],
  [1, 'Tus próximos repasos siguen igual. Una tarjeta quedó sin practicar porque falta su imagen.'],
  [2, 'Tus próximos repasos siguen igual. 2 tarjetas quedaron sin practicar porque faltan sus imágenes.'],
])('with %i cards left without their image, says "%s"', async (withoutImage, text) => {
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <PracticeEnd ratings={[3, 1]} withoutImage={withoutImage} onAgain={jest.fn()} onExit={jest.fn()} />
    </SafeAreaProvider>,
  );
  expect(screen.getByText(text)).toBeTruthy();
});
