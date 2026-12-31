import { useEffect, useMemo, useState } from 'react';
import {
  Badge, Button, Card, Dropdown, Field, Input, MessageBar, MessageBarBody, Option, Text, makeStyles, tokens,
} from '@fluentui/react-components';
import { Add20Regular, Delete20Regular, Save20Regular, Wrench20Regular } from '@fluentui/react-icons';
import { borderBox, headerBar, primaryButton, ui } from '../../theme/theme';
import { nearestCorrelationMatrix, validateCorrelationMatrix } from '../../engine/correlation';
import { loadConfigFromWorkbook, saveConfigToWorkbook, type CorrelationSpec, type PSAConfig } from '../../config/psaConfigService';
import { addInput, identity, removeInput, setSymmetric } from './matrixState';

const useStyles = makeStyles({
  header: { ...headerBar, padding: '12px 20px' },
  body: { padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '14px' },
  table: { borderCollapse: 'collapse' },
  th: { padding: '4px 6px', fontWeight: 600, textAlign: 'center', backgroundColor: ui.header, color: ui.text, borderBottom: borderBox, minWidth: '90px' },
  td: { padding: '2px', border: `1px solid ${ui.grid}` },
  row: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'end' },
  gold: { backgroundColor: ui.bg, color: ui.text, border: borderBox },
  ok: { backgroundColor: ui.header, color: ui.text, border: borderBox, fontWeight: 700 },
});

/** Monochrome diverging cell tint: grey density for |ρ|; negative values are additionally hatched. */
const tint = (v: number) => {
  const a = (Math.min(1, Math.abs(v)) * 0.3).toFixed(3);
  const fill = `rgba(17,17,17,${a})`;
  return v >= 0 ? fill : `repeating-linear-gradient(135deg, ${fill} 0 4px, rgba(255,255,255,0) 4px 7px)`;
};

export function CorrelationEditor() {
  const s = useStyles();
  const [cfg, setCfg] = useState<PSAConfig | null>(null);
  const [name, setName] = useState('Correlation 1');
  const [inputs, setInputs] = useState<string[]>(['Input 1', 'Input 2', 'Input 3']);
  const [matrix, setMatrix] = useState<number[][]>(identity(3));
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => { loadConfigFromWorkbook().then(setCfg).catch((e) => setMsg(String(e))); }, []);
  const validation = useMemo(() => validateCorrelationMatrix(matrix), [matrix]);

  const loadSpec = (spec: CorrelationSpec) => {
    setName(spec.name); setInputs([...spec.inputs]); setMatrix(spec.matrix.map((r) => [...r])); setDrafts({});
  };

  const save = async () => {
    if (!cfg) return;
    if (!validation.valid) { setMsg('Fix the matrix before saving: it must be a valid positive semi-definite correlation matrix.'); return; }
    const spec: CorrelationSpec = { name, inputs, matrix };
    const next = { ...cfg, correlations: [...cfg.correlations.filter((c) => c.name !== name), spec] };
    await saveConfigToWorkbook(next);
    setCfg(next);
    setMsg(`Saved “${name}” to _PSA_Config.`);
  };

  const commit = (i: number, j: number) => {
    const key = `${i},${j}`;
    if (!(key in drafts)) return;
    setMatrix((m) => setSymmetric(m, i, j, parseFloat(drafts[key])));
    setDrafts(({ [key]: _, ...rest }) => { void _; return rest; });
  };

  return (
    <div>
      <div className={s.header}>
        <Text weight="bold" size={500}>Correlation Matrix Editor</Text>
        <div><Text size={200}>Target Spearman rank correlations, induced by Iman–Conover at simulation time</Text></div>
      </div>
      <div className={s.body}>
        <div className={s.row}>
          <Field label="Matrix name"><Input value={name} onChange={(_, d) => setName(d.value)} /></Field>
          {cfg && cfg.correlations.length > 0 && (
            <Field label="Load saved">
              <Dropdown placeholder="Select…" onOptionSelect={(_, d) => {
                const spec = cfg.correlations.find((c) => c.name === d.optionValue);
                if (spec) loadSpec(spec);
              }}>
                {cfg.correlations.map((c) => <Option key={c.name} value={c.name}>{c.name}</Option>)}
              </Dropdown>
            </Field>
          )}
          <Button icon={<Add20Regular />} onClick={() => { setInputs((x) => [...x, `Input ${x.length + 1}`]); setMatrix(addInput); }}>Add input</Button>
        </div>

        <Card style={{ overflowX: 'auto' }}>
          <table className={s.table} aria-label="Correlation matrix">
            <thead>
              <tr>
                <th className={s.th}>Input</th>
                {inputs.map((n, j) => <th key={j} className={s.th}>{n}</th>)}
                <th />
              </tr>
            </thead>
            <tbody>
              {inputs.map((n, i) => (
                <tr key={i}>
                  <td className={s.td}>
                    <Input size="small" value={n} aria-label={`Input ${i + 1} name / cell`}
                      onChange={(_, d) => setInputs((x) => x.map((v, k) => (k === i ? d.value : v)))} />
                  </td>
                  {inputs.map((_, j) => {
                    const key = `${i},${j}`;
                    const v = matrix[i][j];
                    return (
                      <td key={j} className={s.td} style={{ background: i === j ? tokens.colorNeutralBackground3 : tint(v) }}>
                        <Input size="small" type="number" disabled={i === j} aria-label={`r(${inputs[i]}, ${inputs[j]})`}
                          value={drafts[key] ?? String(+v.toFixed(4))} input={{ step: 0.05, min: -1, max: 1 }}
                          onChange={(_, d) => setDrafts((x) => ({ ...x, [key]: d.value }))}
                          onBlur={() => commit(i, j)} onKeyDown={(e) => e.key === 'Enter' && commit(i, j)}
                          style={{ width: 84 }} />
                      </td>
                    );
                  })}
                  <td>
                    <Button appearance="subtle" icon={<Delete20Regular />} aria-label={`Remove ${n}`} disabled={inputs.length <= 2}
                      onClick={() => { setInputs((x) => x.filter((_, k) => k !== i)); setMatrix((m) => removeInput(m, i)); setDrafts({}); }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <div className={s.row}>
          {validation.valid
            ? <Badge appearance="outline" className={s.ok}>Valid · PSD (λmin = {validation.minEigenvalue.toFixed(4)})</Badge>
            : <Badge appearance="outline" className={s.gold}>Not valid</Badge>}
          <Button icon={<Wrench20Regular />} disabled={validation.valid}
            onClick={() => { setMatrix(nearestCorrelationMatrix(matrix).matrix); setDrafts({}); }}>
            Use nearest valid matrix
          </Button>
          <Button appearance="primary" icon={<Save20Regular />} style={primaryButton} disabled={!cfg} onClick={() => void save()}>
            Save to _PSA_Config
          </Button>
        </div>
        {!validation.valid && (
          <MessageBar intent="warning"><MessageBarBody>{validation.errors.join(' ')}</MessageBarBody></MessageBar>
        )}
        {msg && <MessageBar intent="info"><MessageBarBody>{msg}</MessageBarBody></MessageBar>}
      </div>
    </div>
  );
}
