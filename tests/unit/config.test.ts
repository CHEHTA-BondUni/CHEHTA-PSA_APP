import { DEFAULT_CONFIG, normalizeConfig } from '../../src/config/psaConfigService';
import { generateMockIterations, summarize } from '../../src/engine/mockPsa';

describe('normalizeConfig', () => {
  it('applies defaults', () => {
    expect(normalizeConfig({})).toEqual(DEFAULT_CONFIG);
    expect(DEFAULT_CONFIG.iterations).toBe(5000);
    expect(DEFAULT_CONFIG.samplingMethod).toBe('LHS');
  });
  it('rejects invalid values', () => {
    const c = normalizeConfig({ iterations: -3, samplingMethod: 'X', wtpThreshold: 'a', seed: 1.7 });
    expect(c.iterations).toBe(1);
    expect(c.samplingMethod).toBe('LHS');
    expect(c.wtpThreshold).toBe(50000);
    expect(c.seed).toBe(1);
  });
});

describe('mock PSA', () => {
  it('is reproducible and EVPI non-negative', () => {
    const a = generateMockIterations(500, 1), b = generateMockIterations(500, 1);
    expect(a).toEqual(b);
    expect(summarize(a, 50000).evpi).toBeGreaterThanOrEqual(0);
  });
});
