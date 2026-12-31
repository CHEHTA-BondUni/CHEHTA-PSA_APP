import { hivExample } from './hiv';
import { thrExample } from './thr';
import { voiTreeExample } from './voiTree';
import type { ExampleModel } from './types';

export type { ExampleModel } from './types';
export const BRIGGS_EXAMPLES: (() => ExampleModel)[] = [thrExample, hivExample, voiTreeExample];
export const getExample = (id: string) => BRIGGS_EXAMPLES.map((f) => f()).find((e) => e.id === id);
