import { Card, Text, tokens } from '@fluentui/react-components';
import { bond } from '../../../theme/bondTheme';

export function KpiCard({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <Card style={{ borderTop: `4px solid ${accent ? bond.gold : bond.navy}` }}>
      <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>{label}</Text>
      <Text size={600} weight="bold" style={{ color: tokens.colorBrandForeground1 }}>{value}</Text>
    </Card>
  );
}
