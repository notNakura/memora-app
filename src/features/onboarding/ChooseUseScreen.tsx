// The choice of step 1 again (RF-01), for who touched "¿Coordinas una universidad o un curso? Regístralo" by mistake:
// screen 33 is their start screen until they have an active membership. Same options and look as screen 01.
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { OptionRow } from '../../components/OptionRow';
import type { SignupChoice } from '../../services/signupChoiceStore';
import { colors, spacing } from '../../theme';
import { ScreenHeader } from './ScreenHeader';

const USES: { value: SignupChoice; title: string; description: string }[] = [
  { value: 'student', title: 'Soy estudiante', description: 'Te unes a tu sección con su código' },
  { value: 'teacher', title: 'Soy profesor', description: 'Te unes a tu institución y ella confirma tu rol' },
  { value: 'institution', title: 'Coordino una institución', description: 'Registras tu universidad, instituto o curso' },
];

type Props = { initial: SignupChoice; onChoose: (choice: SignupChoice) => Promise<void>; onBack: () => void };

export function ChooseUseScreen({ initial, onChoose, onBack }: Props) {
  const [choice, setChoice] = useState(initial);
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader title="¿Cómo usarás Memora?" onBack={onBack} fontSize={26} />
        <View accessibilityRole="radiogroup" accessibilityLabel="¿Cómo usarás Memora?" style={styles.uses}>
          {USES.map((u) => (
            <OptionRow
              key={u.value}
              title={u.title}
              description={u.description}
              selected={choice === u.value}
              onPress={() => setChoice(u.value)}
            />
          ))}
        </View>
        <View style={styles.footer}>
          <Button3D label="Continuar" onPress={() => void onChoose(choice)} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { flexGrow: 1, paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 28, gap: 20 },
  uses: { gap: 10 },
  footer: { marginTop: 'auto' },
});
