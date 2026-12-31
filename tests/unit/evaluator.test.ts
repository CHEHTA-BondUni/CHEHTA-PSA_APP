import { describe, expect, it } from 'vitest';
import { parseFormula, printFormula } from '../../src/evaluator/ast';
import { evaluate, type EvalContext } from '../../src/evaluator/evaluator';
import { compileModel } from '../../src/evaluator/graph';
import { ModelEngine } from '../../src/evaluator/engine';
import { buildModel } from '../../src/evaluator/model';
import { XlError, type Scalar, type Value } from '../../src/evaluator/types';

/** Evaluate a single formula against a sheet of constants. */
function calc(formula: string, cells: Record<string, Scalar> = {}): Value {
  const model = buildModel({ S: { ...cells, ZZ1: formula } as Record<string, number | string | boolean | null> });
  const e = new ModelEngine(model);
  const v = e.getValue('S!ZZ1');
  // Return spilled matrices when present
  const c = e.compiled.cells.get('S!ZZ1')!;
  const ctx: EvalContext = { sheet: 'S', cellKey: 'S!ZZ1', getCell: (_s, r, col) => e.values.get(`S!${String.fromCharCode(64 + col)}${r}`) ?? null };
  const full = evaluate(c.ast!, ctx);
  return Array.isArray(full) ? full : v;
}

describe('parser', () => {
  it('parses references, ranges, sheets, operators and precedence', () => {
    expect(printFormula(parseFormula('=1+2*3^2'))).toBe('(1+(2*(3^2)))');
    expect(printFormula(parseFormula("=Sheet2!B5+'My Sheet'!$A$1:B2"))).toBe("(Sheet2!B5+'My Sheet'!A1:B2)");
    expect(printFormula(parseFormula('=-A1%>=B$2&"x"'))).toBe('(-A1%>=(B2&"x"))');
    const call = parseFormula('=CHEHTA.PSA_NORMAL(1, 2)');
    expect(call).toMatchObject({ type: 'call', fn: 'PSA_NORMAL' });
    expect(parseFormula('=_xlfn.XLOOKUP(1,A1:A3,B1:B3)')).toMatchObject({ fn: 'XLOOKUP' });
    expect(parseFormula('=LOG10(100)')).toMatchObject({ type: 'call', fn: 'LOG10' });
    expect(parseFormula('={1,2;3,4}')).toMatchObject({ type: 'array' });
  });
  it('rejects malformed formulas', () => {
    expect(() => parseFormula('=1+')).toThrow();
    expect(() => parseFormula('=SUM(A:A)')).toThrow(/Whole-column/);
    expect(() => parseFormula('="abc')).toThrow(/Unterminated/);
  });
});

describe('Layer 1 core functions', () => {
  const cells = { A1: 1, A2: 2, A3: 3, B1: 10, B2: 20, B3: 30, C1: 'x', C2: true };
  it.each([
    ['=SUM(A1:A3, 4)', 10], ['=AVERAGE(A1:A3)', 2], ['=MIN(A1:B3)', 1], ['=MAX(A1:B3)', 30],
    ['=IF(A1>0, "pos", "neg")', 'pos'], ['=IF(A1>5, 1)', false], ['=AND(A1>0, A2>1)', true], ['=OR(A1>5, A2>5)', false],
    ['=NOT(A1=1)', false], ['=ABS(-2.5)', 2.5], ['=EXP(0)', 1], ['=LN(EXP(2))', 2], ['=LOG10(1000)', 3],
    ['=SQRT(16)', 4], ['=POWER(2, 10)', 1024], ['=ROUND(2.675, 2)', 2.68], ['=ROUND(-1.5, 0)', -2], ['=ROUND(1234, -2)', 1200],
    ['=SUMPRODUCT(A1:A3, B1:B3)', 140], ['=INDEX(B1:B3, 2)', 20], ['=INDEX(A1:B3, 3, 2)', 30],
    ['=MATCH(20, B1:B3, 0)', 2], ['=MATCH(25, B1:B3, 1)', 2], ['=NPV(0.1, 110, 121)', 200],
    ['=COUNT(A1:C3)', 6], ['=COUNTA(A1:C3)', 8], ['=10/4', 2.5], ['="a"&"b"', 'ab'], ['=2^-1', 0.5], ['=-2^2', 4], ['=50%', 0.5],
  ])('%s', (f, expected) => {
    const v = calc(f, cells);
    if (typeof expected === 'number') expect(v as number).toBeCloseTo(expected, 10);
    else expect(v).toBe(expected);
  });
  it('MMULT and TRANSPOSE', () => {
    expect(calc('=MMULT({1,2;3,4},{5;6})')).toEqual([[17], [39]]);
    expect(calc('=TRANSPOSE({1,2,3})')).toEqual([[1], [2], [3]]);
  });
  it('propagates errors', () => {
    expect(calc('=1/0')).toBeInstanceOf(XlError);
    expect((calc('=LN(-1)') as XlError).code).toBe('#NUM!');
    expect((calc('=MATCH(99, {1,2}, 0)') as XlError).code).toBe('#N/A');
  });
});

describe('Layer 2 modern functions', () => {
  const cells = { A1: 'drug', A2: 'hosp', A3: 'drug', B1: 100, B2: 50, B3: 25, C1: 1, C2: 2, C3: 3 };
  it.each([
    ['=SUMIFS(B1:B3, A1:A3, "drug")', 125], ['=SUMIFS(B1:B3, A1:A3, "drug", C1:C3, ">1")', 25],
    ['=COUNTIFS(A1:A3, "d*")', 2], ['=COUNTIFS(B1:B3, ">=50")', 2], ['=COUNTIFS(A1:A3, "<>drug")', 1],
    ['=XLOOKUP("hosp", A1:A3, B1:B3)', 50], ['=XLOOKUP("none", A1:A3, B1:B3, -1)', -1],
    ['=XLOOKUP(2.5, C1:C3, B1:B3, , -1)', 50], ['=XLOOKUP(2.5, C1:C3, B1:B3, , 1)', 25], ['=XLOOKUP("drug", A1:A3, B1:B3, , 0, -1)', 25],
    ['=LET(x, 2, y, x*3, x+y)', 8], ['=LAMBDA(a, b, a*b)(3, 4)', 12], ['=LET(sq, LAMBDA(v, v^2), sq(5)+sq(2))', 29],
    ['=IFERROR(1/0, 99)', 99], ['=IFERROR(4, 99)', 4],
  ])('%s', (f, expected) => {
    expect(calc(f, cells) as number).toBeCloseTo(expected as number, 10);
  });
});

describe('3-state Markov transition (MMULT / SUMPRODUCT)', () => {
  it('advances a cohort trace and accumulates discounted costs', () => {
    const m = buildModel({
      M: {
        // transition matrix P (Well, Sick, Dead)
        A1: 0.85, B1: 0.1, C1: 0.05,
        A2: 0, B2: 0.7, C2: 0.3,
        A3: 0, B3: 0, C3: 1,
        // state costs
        E1: 500, F1: 3000, G1: 0,
        // trace
        A5: 1, B5: 0, C5: 0,
        A6: '=MMULT(A5:C5, $A$1:$C$3)', // spills to A6:C6
        A7: '=MMULT(A6:C6, $A$1:$C$3)',
        E6: '=SUMPRODUCT(A6:C6, $E$1:$G$1)/(1.035)^1',
        E7: '=SUMPRODUCT(A7:C7, $E$1:$G$1)/(1.035)^2',
        E8: '=SUM(E6:E7)',
        F6: '=SUM(A6:C6)',
      },
    });
    const e = new ModelEngine(m);
    expect(e.getValue('M!A6')).toBeCloseTo(0.85, 12);
    expect(e.getValue('M!B6')).toBeCloseTo(0.1, 12);
    expect(e.getValue('M!C6')).toBeCloseTo(0.05, 12);
    expect(e.getValue('M!A7')).toBeCloseTo(0.7225, 12);
    expect(e.getValue('M!B7')).toBeCloseTo(0.085 + 0.07, 12);
    expect(e.getValue('M!F6')).toBeCloseTo(1, 12);
    const c1 = (0.85 * 500 + 0.1 * 3000) / 1.035, c2 = (0.7225 * 500 + 0.155 * 3000) / 1.035 ** 2;
    expect(e.getValue('M!E8')).toBeCloseTo(c1 + c2, 9);
    // spill children are tracked as dependents of the anchor
    expect(e.compiled.spillAnchors.get('M!B6')).toBe('M!A6');
    expect(e.compiled.order.indexOf('M!A6')).toBeLessThan(e.compiled.order.indexOf('M!E6'));
  });
});

describe('DAG', () => {
  it('orders cells topologically across sheets', () => {
    const cm = compileModel(buildModel({ A: { A1: '=B!A1*2', A2: '=A1+1' }, B: { A1: '=C1', C1: 5 } }));
    expect(cm.order).toEqual(['B!A1', 'A!A1', 'A!A2']);
    expect(cm.cycles).toEqual([]);
  });
  it('detects circular references including self-reference', () => {
    const cm = compileModel(buildModel({ S: { A1: '=B1+1', B1: '=C1', C1: '=A1', D1: '=D1', E1: '=A1' } }));
    expect(cm.cycles).toEqual(expect.arrayContaining([['S!A1', 'S!B1', 'S!C1'], ['S!D1']]));
    expect(cm.order).not.toContain('S!A1');
  });
  it('flags unsupported and volatile functions', () => {
    const cm = compileModel(buildModel({ S: { A1: '=VLOOKUP(1,B1:C2,2,FALSE)', A2: '=RAND()', A3: '=OFFSET(A1,1,0)', A4: '=SUM(A:A)' } }));
    expect(cm.cells.get('S!A1')!.unsupported).toEqual(['function VLOOKUP']);
    expect(cm.cells.get('S!A2')!.volatile).toEqual(['RAND']);
    expect(cm.cells.get('S!A3')!.volatile).toEqual(['OFFSET']);
    expect(cm.cells.get('S!A4')!.parseError).toMatch(/Whole-column/);
  });
});

describe('PSA interception', () => {
  it('returns expected values deterministically and draws in sample mode', () => {
    const e = new ModelEngine(buildModel({ S: { A1: '=CHEHTA.PSA_NORMAL(10, 2)', A2: '=A1*3', A3: '=CHEHTA.PSA_DIRICHLET({1,3})', A4: '=INDEX(CHEHTA.PSA_DIRICHLET({1,1}), 2)' } }));
    expect(e.getValue('S!A2')).toBe(30);
    expect(e.getValue('S!B3')).toBeCloseTo(0.75, 12);
    expect(e.stochasticSites.map((s) => [s.fn, s.dimension])).toEqual([['PSA_NORMAL', 1], ['PSA_DIRICHLET', 2], ['PSA_DIRICHLET', 2]]);
    e.runDirty({ kind: 'sample', scenario: 1, uniforms: (s) => new Array(s.dimension).fill(0.975) });
    expect(e.getValue('S!A1')).toBeCloseTo(10 + 2 * 1.959963984540054, 9);
    expect(e.getValue('S!A2')).toBeCloseTo(3 * (10 + 2 * 1.959963984540054), 9);
  });
});
