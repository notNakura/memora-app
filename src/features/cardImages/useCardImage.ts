// The image of a card: the file of the phone or, when it is missing, its download.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../services/api/client';
import { fetchImage, holdImage, imageUri, onImageSaved } from '../../services/cardImages';
import { useSession } from '../auth/session';

export const IMAGE_TEXTS = {
  offline: 'La imagen de esta tarjeta todavía no está en tu teléfono y no hay conexión a internet.',
  gone: 'La imagen de esta tarjeta ya no está disponible.',
  failed: 'No pudimos descargar la imagen de esta tarjeta.',
  damaged: 'No pudimos mostrar la imagen de esta tarjeta.',
};

export type CardImageState = { status: 'loading' } | { status: 'ready'; uri: string } | { status: 'missing'; message: string };

function reasonOf(err: unknown) {
  if (!(err instanceof ApiError)) return IMAGE_TEXTS.failed;
  if (err.code === 'NETWORK') return IMAGE_TEXTS.offline;
  return err.status === 404 ? IMAGE_TEXTS.gone : IMAGE_TEXTS.failed;
}

export function useCardImage(imageId: string) {
  const { user, withAccess } = useSession();
  const userId = user?.id ?? 0;
  const call = useRef(withAccess);
  call.current = withAccess;
  const [state, setState] = useState<CardImageState>(() => {
    const uri = imageUri(userId, imageId);
    return uri ? { status: 'ready', uri } : { status: 'loading' };
  });
  const shown = useRef(true);

  const download = useCallback(async () => {
    setState({ status: 'loading' });
    const next = await fetchImage((fn, owner) => call.current(fn, owner), userId, imageId).then(
      (uri): CardImageState => ({ status: 'ready', uri }),
      (err): CardImageState => ({ status: 'missing', message: reasonOf(err) }),
    );
    if (shown.current) setState(next);
  }, [userId, imageId]);

  useEffect(() => {
    shown.current = true;
    const release = holdImage(imageId);
    if (!imageUri(userId, imageId)) void download();
    // It may arrive with the others after a sync, while the card says that it is missing.
    const stop = onImageSaved(() => {
      const uri = imageUri(userId, imageId);
      if (uri) setState((now) => (now.status === 'missing' ? { status: 'ready', uri } : now));
    });
    return () => {
      shown.current = false;
      stop();
      release();
    };
  }, [userId, imageId, download]);

  return { state, retry: () => void download(), fail: () => setState({ status: 'missing', message: IMAGE_TEXTS.damaged }) };
}
