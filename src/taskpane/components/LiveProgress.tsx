import { Button, Card, ProgressBar, Text } from '@fluentui/react-components';
import { Dismiss20Regular } from '@fluentui/react-icons';
import { bond } from '../../theme/bondTheme';
import type { SimulationProgress } from '../../engine/runner';

export function formatEta(ms: number): string {
  if (!Number.isFinite(ms)) return 'estimating…';
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export function LiveProgress({ p, onCancel, cancelling }: { p: SimulationProgress; onCancel: () => void; cancelling: boolean }) {
  const frac = (p.scenario - 1 + p.iteration / p.iterations) / p.scenarios;
  return (
    <Card style={{ borderLeft: `4px solid ${bond.gold}` }} aria-live="polite">
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <Text weight="semibold">{p.iteration.toLocaleString()} / {p.iterations.toLocaleString()}</Text>
        <Text>Sim {p.scenario} of {p.scenarios}</Text>
      </div>
      <ProgressBar value={frac} thickness="large" color="brand" aria-label="Simulation progress" />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text size={200}>ETA {formatEta(p.etaMs)} · {p.path === 'fast' ? 'in-memory' : 'via Excel'}</Text>
        <Button size="small" icon={<Dismiss20Regular />} onClick={onCancel} disabled={cancelling}>
          {cancelling ? 'Cancelling…' : 'Cancel'}
        </Button>
      </div>
    </Card>
  );
}
