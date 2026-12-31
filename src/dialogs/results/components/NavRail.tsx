import { Button, tokens } from '@fluentui/react-components';
import { bond } from '../../../theme/bondTheme';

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

export function NavRail({ active, onSelect }: { active: ViewId; onSelect: (v: ViewId) => void }) {
  return (
    <nav aria-label="Results views" style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: 8,
      borderRight: `1px solid ${tokens.colorNeutralStroke2}` }}>
      {VIEWS.map((v) => (
        <Button key={v.id} appearance="subtle" onClick={() => onSelect(v.id)} aria-current={active === v.id}
          style={{ justifyContent: 'flex-start', borderLeft: `4px solid ${active === v.id ? bond.gold : 'transparent'}`,
            fontWeight: active === v.id ? 600 : 400 }}>
          {v.label}
        </Button>
      ))}
    </nav>
  );
}
