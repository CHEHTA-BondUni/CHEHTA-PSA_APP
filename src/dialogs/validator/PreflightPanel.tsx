import { Badge, Card, Link, Text, makeStyles, tokens } from '@fluentui/react-components';
import { ErrorCircle16Filled, Warning16Filled, Info16Regular, CheckmarkCircle20Filled } from '@fluentui/react-icons';
import { borderBox, ui } from '../../theme/theme';
import type { PreflightIssue, PreflightReport } from '../../validation/preflight';

const useStyles = makeStyles({
  head: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '6px' },
  item: { display: 'grid', gridTemplateColumns: '18px 1fr', gap: '6px', alignItems: 'start', fontSize: tokens.fontSizeBase200 },
  gold: { backgroundColor: ui.bg, color: ui.text, border: borderBox },
  blocked: { backgroundColor: ui.bg, color: ui.text, border: `2px solid ${ui.text}`, fontWeight: 700 },
  navy: { backgroundColor: ui.header, color: ui.text, border: borderBox, fontWeight: 700 },
});

const ICON = {
  error: <ErrorCircle16Filled color={tokens.colorPaletteRedForeground1} aria-label="Error" />,
  warning: <Warning16Filled color={tokens.colorPaletteDarkOrangeForeground1} aria-label="Warning" />,
  info: <Info16Regular aria-label="Info" />,
};

/** Pre-Flight Validator: errors block the run; warnings allow proceeding. Cell links jump to the cell. */
export function PreflightPanel({ report, onSelectCell }: { report: PreflightReport; onSelectCell?: (cell: string) => void }) {
  const s = useStyles();
  const { summary } = report;
  return (
    <Card>
      <div className={s.head}>
        <Text weight="semibold">Pre-Flight Check</Text>
        {report.canRun
          ? <Badge className={s.navy} icon={<CheckmarkCircle20Filled />}>Ready to run</Badge>
          : <Badge appearance="outline" className={s.blocked} icon={ICON.error}>Blocked: {report.errors} error{report.errors === 1 ? '' : 's'}</Badge>}
        {report.warnings > 0 && <Badge className={s.gold}>{report.warnings} warning{report.warnings === 1 ? '' : 's'}</Badge>}
        {report.requiresFallback && <Badge appearance="outline">Excel fallback needed</Badge>}
      </div>
      <Text size={200}>
        {summary.inputs} inputs · {summary.outputs} outputs · {summary.scenarios} scenario{summary.scenarios === 1 ? '' : 's'} · {summary.formulaCells} formula cells
      </Text>
      {report.issues.length === 0 ? <Text size={200}>No issues found.</Text> : (
        <ul className={s.list} aria-label="Pre-flight issues">
          {report.issues.map((i: PreflightIssue, k) => (
            <li key={k} className={s.item}>
              {ICON[i.severity]}
              <span>
                {i.cell && (
                  <Link onClick={() => onSelectCell?.(i.cell!)} aria-label={`Go to ${i.cell}`} style={{ fontWeight: 600, marginRight: 6 }}>
                    {i.cell}
                  </Link>
                )}
                {i.message}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
