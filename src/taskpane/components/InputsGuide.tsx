import { Card, Text } from '@fluentui/react-components';

const GUIDE: Record<string, { title: string; body: string; example: string }> = {
  distribution: { title: 'Distribution inputs', body: 'Replace a fixed parameter with a PSA distribution. Excel shows its expected value; simulations substitute sampled draws.', example: '=CHEHTA.PSA_BETAMEANSE(0.8, 0.04)' },
  output: { title: 'Model outputs', body: 'Wrap each result to collect. Name pairs “Cost - Strategy” and “QALY - Strategy” so CE analyses can pair them.', example: '=CHEHTA.PSA_OUTPUT(B20, "Cost - New")' },
  simtable: { title: 'Simtable', body: 'Run Sim 1..M scenarios; each scenario uses the k-th value with common random numbers.', example: '=CHEHTA.PSA_SIMTABLE({0.05, 0.035})' },
  scenarios: { title: 'Scenarios', body: 'Each Simtable value defines a scenario. All Simtables should have the same length.', example: '=CHEHTA.PSA_SIMTABLE(D2:F2)' },
  correlation: { title: 'Correlation', body: 'Use the Correlation ribbon button to define a rank-correlation matrix between univariate inputs (Iman–Conover).', example: 'Inputs: Inputs!B1, Inputs!B2' },
};

export function InputsGuide({ view }: { view: string }) {
  const g = GUIDE[view] ?? GUIDE.distribution;
  return (
    <Card>
      <Text weight="semibold">{g.title}</Text>
      <Text size={200}>{g.body}</Text>
      <code style={{ fontSize: 12 }}>{g.example}</code>
    </Card>
  );
}
