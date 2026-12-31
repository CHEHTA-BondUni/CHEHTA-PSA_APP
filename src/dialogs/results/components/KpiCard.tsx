import { Text } from '@fluentui/react-components';
import { borderBox, headerBar, ui } from '../../../theme/theme';

/** KPI tile: shaded header label over a white value area, boxed in dark grey. */
export function KpiCard({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ border: borderBox, borderRadius: 4, background: ui.bg, overflow: 'hidden' }}>
      <div style={{ ...headerBar, padding: '4px 10px', fontSize: 12 }}>{label}</div>
      <Text as="p" size={600} weight="bold" style={{ color: ui.text, margin: 0, padding: '8px 10px' }}>{value}</Text>
    </div>
  );
}
