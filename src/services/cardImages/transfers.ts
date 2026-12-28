// Downloads and uploads of images over a connection that may be very slow.
import { withDeadline } from '../api/decks';

/** What whoever asked waits for an image of up to 1 MB. */
export const IMAGE_WAIT_MS = 60_000;
/** After this it is taken for dead, and asking again starts another one. */
export const TRANSFER_LIFE_MS = 180_000;

/**
 * One transfer for each key. It goes on after whoever asked stopped waiting: what already arrived is not thrown away, and
 * asking again waits for the same one instead of spending the data twice.
 */
export function shareTransfers<T>() {
  const running = new Map<string, Promise<T>>();
  return (key: string, start: () => Promise<T>): Promise<T> => {
    let transfer = running.get(key);
    if (!transfer) {
      const started = start();
      transfer = started;
      running.set(key, started);
      const forget = () => {
        clearTimeout(life);
        if (running.get(key) === started) running.delete(key);
      };
      const life = setTimeout(forget, TRANSFER_LIFE_MS);
      started.then(forget, forget);
    }
    return withDeadline(transfer, IMAGE_WAIT_MS);
  };
}
