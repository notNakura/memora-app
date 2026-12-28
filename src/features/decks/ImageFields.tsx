// The photo of an image card and its zones, in the card editor of Nuevo mazo (19).
import { useRef, useState } from 'react';
import { Linking, Text, View, StyleSheet } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { FieldError } from '../../components/form/FieldError';
import { Notice } from '../../components/Notice';
import { PHOTO_GONE, photoUri } from '../../services/cardImages/photos';
import { PhotoError, type PhotoSource, PHOTO_TEXTS, pickPhoto } from '../../services/cardImages/pickPhoto';
import { typography } from '../../theme';
import { useSession } from '../auth/session';
import { ServerImage } from '../cardImages/CardImage';
import { ZoneEditor } from '../cardImages/ZoneEditor';
import { newZone } from '../cardImages/zones';
import { type CardErrors, type FormCard, MAX_ZONE_TEXT, MAX_ZONES } from './deckForm';

type Image = Pick<FormCard, 'photo' | 'imageId'> & { zones: NonNullable<FormCard['zones']> };
type Props = {
  draft: Image;
  errors: CardErrors;
  onChange: (patch: Partial<Image>) => void;
  /** Before the phone shows its camera or its gallery, which may make it close this application. */
  onPick: () => Promise<void>;
  onDragging: (dragging: boolean) => void;
};

export const IMAGE_FIELD_TEXTS = {
  preparing: 'Preparando la foto…',
  zonesKept: 'Cambiaste la foto. Revisa que las zonas sigan en su lugar.',
};

export function ImageFields({ draft: { photo, imageId, zones }, errors, onChange, onPick, onDragging }: Props) {
  const userId = useSession().user?.id ?? 0;
  const [selected, setSelected] = useState(0);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<PhotoError | null>(null);
  const [changed, setChanged] = useState(false);
  /** Changes at once: a double tap must not open the camera twice. */
  const isPicking = useRef(false);

  const pick = async (source: PhotoSource) => {
    if (isPicking.current) return;
    isPicking.current = true;
    setPicking(true);
    setProblem(null);
    try {
      await onPick();
      const chosen = await pickPhoto(source, userId);
      if (!chosen) return;
      setChanged(zones.length > 0);
      onChange({ photo: chosen, imageId: undefined });
    } catch (err) {
      setProblem(err instanceof PhotoError ? err : new PhotoError(PHOTO_TEXTS.unreadable));
    } finally {
      isPicking.current = false;
      setPicking(false);
    }
  };

  const editor = (uri: string, onError: () => void) => (
    <ZoneEditor
      uri={uri}
      zones={zones}
      selected={Math.min(selected, zones.length - 1)}
      maxText={MAX_ZONE_TEXT}
      onSelect={setSelected}
      onChange={(next) => onChange({ zones: next })}
      onDragging={onDragging}
      onError={onError}
    />
  );
  const uri = photo ? photoUri(userId, photo) : null;
  const hasPhoto = Boolean(photo ?? imageId);
  const add = () => {
    onChange({ zones: [...zones, newZone(zones.length)] });
    setSelected(zones.length);
  };
  return (
    <View style={styles.fields}>
      {hasPhoto ? (
        <>
          <Text style={typography.secondary}>Arrastra cada zona a su lugar y su esquina para cambiar el tamaño, o usa los botones.</Text>
          {zones.length < MAX_ZONES ? <Button3D label="Agregar zona" size="secondary" onPress={add} /> : <Notice message={`Una foto puede tener hasta ${MAX_ZONES} zonas.`} />}
        </>
      ) : null}
      {uri ? (
        <View key={uri} style={styles.fields}>
          {editor(uri, () => setProblem(new PhotoError(PHOTO_TEXTS.unreadable)))}
        </View>
      ) : imageId ? (
        <ServerImage key={imageId} imageId={imageId}>
          {editor}
        </ServerImage>
      ) : photo ? (
        <Notice tone="error" message={PHOTO_GONE} />
      ) : null}
      {changed ? <Notice message={IMAGE_FIELD_TEXTS.zonesKept} /> : null}
      <FieldError message={errors.zones} />
      {problem ? <Notice tone="error" message={problem.message} /> : null}
      {problem?.settings ? <Button3D label="Abrir ajustes del teléfono" size="secondary" tone="dark" onPress={() => void Linking.openSettings()} /> : null}
      {picking ? (
        <Text accessibilityLiveRegion="polite" style={typography.secondary}>
          {IMAGE_FIELD_TEXTS.preparing}
        </Text>
      ) : null}
      <Button3D label={hasPhoto ? 'Elegir otra foto' : 'Elegir de la galería'} size="secondary" tone="dark" disabled={picking} onPress={() => void pick('library')} />
      <Button3D label={hasPhoto ? 'Tomar otra foto' : 'Tomar una foto'} size="secondary" tone="dark" disabled={picking} onPress={() => void pick('camera')} />
      <FieldError message={errors.photo} />
    </View>
  );
}

const styles = StyleSheet.create({ fields: { gap: 14 } });
