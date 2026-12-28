// Reads the QR of Invitar a la sección (26) with the camera (RF-04). It exists only while it is open, so the camera is
// off the rest of the time. No picture is taken nor kept.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { successFeedback } from '../../components/feedback';
import { Notice } from '../../components/Notice';
import { invitationCode } from '../../services/invitation';
import { colors, radius, spacing, typography } from '../../theme';

export const QR_TEXTS = {
  aim: 'Apunta al código QR que proyecta tu profesor.',
  other: 'Ese código QR no es de una sección de Memora. Prueba con el que muestra tu profesor.',
  why: 'Memora necesita la cámara para leer el código QR. No guarda ninguna foto.',
  denied: 'Memora no tiene permiso para usar la cámara. Puedes permitirlo en los ajustes del teléfono o escribir el código.',
  broken: 'No pudimos abrir la cámara. Escribe el código de la sección.',
};

type Props = { onCode: (code: string) => void; onClose: () => void };

export function QrScanner({ onCode, onClose }: Props) {
  const [permission, request, check] = useCameraPermissions();
  const [isOther, setIsOther] = useState(false);
  const [isBroken, setIsBroken] = useState(false);
  /** The camera reads the same QR many times a second. */
  const isDone = useRef(false);

  const canAsk = permission !== null && !permission.granted && permission.canAskAgain;
  const wasAsked = useRef(false);
  useEffect(() => {
    if (!canAsk || wasAsked.current) return;
    wasAsked.current = true;
    void request().catch(() => undefined);
  }, [canAsk, request]);
  // They may come back from the settings of the phone.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check().catch(() => undefined);
    });
    return () => subscription.remove();
  }, [check]);

  const read = (text: string) => {
    if (isDone.current) return;
    const code = invitationCode(text);
    if (!code) return setIsOther(true);
    isDone.current = true;
    successFeedback();
    onCode(code);
  };

  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <Text accessibilityRole="header" style={typography.title}>
          Escanear código QR
        </Text>
        {permission === null ? null : isBroken ? (
          <Notice tone="error" message={QR_TEXTS.broken} />
        ) : permission.granted ? (
          <>
            <Text style={typography.body}>{QR_TEXTS.aim}</Text>
            <View style={styles.camera}>
              <CameraView
                accessibilityLabel="Cámara"
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={({ data }) => read(data)}
                onMountError={() => setIsBroken(true)}
              />
            </View>
            {isOther ? <Notice tone="error" message={QR_TEXTS.other} /> : null}
          </>
        ) : permission.canAskAgain ? (
          <>
            <Text style={typography.body}>{QR_TEXTS.why}</Text>
            <Button3D label="Permitir la cámara" onPress={() => void request().catch(() => undefined)} />
          </>
        ) : (
          <>
            <Notice tone="error" message={QR_TEXTS.denied} />
            <Button3D label="Abrir ajustes del teléfono" size="secondary" tone="dark" onPress={() => void Linking.openSettings()} />
          </>
        )}
        <View style={styles.footer}>
          <Button3D label="Escribir el código" size="secondary" tone="dark" onPress={onClose} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, gap: 20, backgroundColor: colors.appBackground, paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 28 },
  camera: { flex: 1, minHeight: 200, borderRadius: radius.field, overflow: 'hidden', backgroundColor: colors.surface },
  footer: { marginTop: 'auto' },
});
