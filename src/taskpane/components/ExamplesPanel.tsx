import { Button, Card, Text } from '@fluentui/react-components';
import { borderBox, primaryButton, ui } from '../../theme/theme';
import { BRIGGS_EXAMPLES, type ExampleModel } from '../../examples/briggs-2007';

export function ExamplesPanel({ inExcel, busy, onRun, onLoad }: { inExcel: boolean; busy: boolean; onRun(e: ExampleModel): void; onLoad(e: ExampleModel): void }) {
  return (
    <>
      {BRIGGS_EXAMPLES.map((f) => {
        const e = f();
        return (
          <Card key={e.id} style={{ borderLeft: `4px solid ${ui.text}` }}>
            <Text weight="semibold">{e.title}</Text>
            <Text size={200}>{e.description}</Text>
            <Text size={100} italic={false}>{e.citation}</Text>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button size="small" appearance="primary" style={primaryButton} disabled={busy} onClick={() => onRun(e)}>Run in memory</Button>
              <Button size="small" appearance="outline" style={{ border: borderBox }} disabled={!inExcel || busy} onClick={() => onLoad(e)} title={inExcel ? '' : 'Requires Excel'}>Load into workbook</Button>
            </div>
          </Card>
        );
      })}
    </>
  );
}
