import { Button } from '@fluentui/react-components';
import { borderBox, ui } from '../../../theme/theme';

export const VIEWS = [
  { id: 'overview', label: 'Overview' },
  { id: 'ceplane', label: 'Cost-Effectiveness Plane' },
  { id: 'ceac', label: 'CEAC / CEAF' },
  { id: 'evpi', label: 'EVPI / EVPPI' },
  { id: 'tornado', label: 'Tornado' },
  { id: 'distributions', label: 'Distributions' },
  { id: 'rvalidation', label: 'R Validation' },
] as const;
export type ViewId = (typeof VIEWS)[number]['id'] | 'export';

/** Left navigation rail: white, dark-grey divider; the active tab is shaded #F3F4F6 with bold black text. */
export function NavRail({ active, onSelect }: { active: ViewId; onSelect: (v: ViewId) => void }) {
  return (
    <nav aria-label="Results views" style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: 8, background: ui.bg, borderRight: borderBox }}>
      {VIEWS.map((v) => {
        const on = active === v.id;
        return (
          <Button key={v.id} appearance="subtle" onClick={() => onSelect(v.id)} aria-current={on ? 'page' : undefined}
            style={{
              justifyContent: 'flex-start', textAlign: 'left', color: ui.text, borderRadius: 3,
              background: on ? ui.header : ui.bg, fontWeight: on ? 700 : 400,
              border: on ? borderBox : '1px solid transparent', borderLeft: on ? `4px solid ${ui.text}` : '4px solid transparent',
            }}>
            {v.label}
          </Button>
        );
      })}
    </nav>
  );
}
