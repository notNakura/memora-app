// Who will be an administrator (34, CU-34 steps 4-6): the active people of the institution, without whoever already has
// that same role.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { OptionRow } from '../../components/OptionRow';
import { Outcome, type Result } from '../../components/Outcome';
import { TextLink } from '../../components/TextLink';
import type { AdminEntry, Candidate } from '../../services/api/admin';
import { LoadGate, useLoad } from '../teacher/parts';
import { adminStyles } from './AdminFrame';
import type { AdminService } from './adminService';
import { adminScope } from './adminText';

type Props = {
  service: Pick<AdminService, 'candidates'>;
  /** null: the whole institution. */
  areaId: number | null;
  admins: AdminEntry[];
  busy: boolean;
  result: Result | null;
  onPick: (person: Candidate) => void;
  onCancel: () => void;
};

export function AdminPicker({ service, areaId, admins, busy, result, onPick, onCancel }: Props) {
  const { state, reload } = useLoad(() => service.candidates());
  const [chosen, setChosen] = useState<Candidate | null>(null);
  const rolesOf = (userId: number) => admins.filter((a) => a.userId === userId);

  return (
    <View style={adminStyles.panel}>
      <Text style={adminStyles.strong}>Elige a una persona activa de la institución</Text>
      <LoadGate state={state} onRetry={reload}>
        {({ candidates }) => {
          // Another role does not stop anyone: it goes next to the name.
          const eligible = candidates.filter((c) => !rolesOf(c.userId).some((a) => a.areaId === areaId));
          return (
            <>
              <View accessibilityRole="radiogroup" accessibilityLabel="Miembros activos" style={styles.list}>
                {eligible.map((c) => (
                  <OptionRow
                    key={c.userId}
                    title={c.name}
                    description={[c.email, ...rolesOf(c.userId).map((a) => `ya administra ${adminScope(a)}`)].join(' · ')}
                    selected={chosen?.userId === c.userId}
                    onPress={() => setChosen(c)}
                  />
                ))}
              </View>
              {eligible.length === 0 ? (
                <Text style={adminStyles.muted}>
                  No hay otra persona activa para nombrar. Primero tiene que entrar con el código de la institución.
                </Text>
              ) : null}
              <Button3D
                label="Nombrar administrador"
                size="secondary"
                tone="amber"
                disabled={busy || chosen === null}
                onPress={() => {
                  if (chosen) onPick(chosen);
                }}
              />
              <Outcome result={result} at="assign" />
            </>
          );
        }}
      </LoadGate>
      <TextLink label="Cancelar" onPress={onCancel} />
    </View>
  );
}

const styles = StyleSheet.create({ list: { gap: 10 } });
