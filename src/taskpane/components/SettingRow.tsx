import { Text } from '@fluentui/react-components';

export function SettingRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
      <Text>{label}</Text>
      <Text weight="semibold">{value}</Text>
    </div>
  );
}
