/** Core value types for the in-memory Excel formula evaluator. */
export type ErrorCode = '#DIV/0!' | '#N/A' | '#NAME?' | '#NULL!' | '#NUM!' | '#REF!' | '#VALUE!' | '#CALC!' | '#SPILL!';
export const ERROR_CODES: ErrorCode[] = ['#DIV/0!', '#N/A', '#NAME?', '#NULL!', '#NUM!', '#REF!', '#VALUE!', '#CALC!', '#SPILL!'];

export class XlError {
  constructor(public readonly code: ErrorCode, public readonly detail?: string) {}
  toString(): string {
    return this.code;
  }
}

export type Scalar = number | string | boolean | null | XlError;
export type Matrix = Scalar[][];

export interface Scope {
  vars: Map<string, Value>;
  parent: Scope | null;
}

export interface LambdaValue {
  kind: 'lambda';
  params: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: import('./ast').Node;
  scope: Scope | null;
}

export type Value = Scalar | Matrix | LambdaValue;

export const isError = (v: unknown): v is XlError => v instanceof XlError;
export const isMatrix = (v: Value): v is Matrix => Array.isArray(v);
export const isLambda = (v: Value): v is LambdaValue =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof XlError) && (v as LambdaValue).kind === 'lambda';

export function errorFromString(s: string): XlError | null {
  const code = ERROR_CODES.find((c) => c === s.toUpperCase());
  return code ? new XlError(code) : null;
}
