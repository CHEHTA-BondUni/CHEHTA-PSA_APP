import { addInput, identity, removeInput, setSymmetric } from '../../src/dialogs/correlation/matrixState';

it('edits correlation matrices symmetrically', () => {
  let m = setSymmetric(identity(3), 0, 2, 1.7);
  expect(m[0][2]).toBe(1);
  expect(m[2][0]).toBe(1);
  m = addInput(m);
  expect(m.length).toBe(4);
  expect(m[3][3]).toBe(1);
  expect(removeInput(m, 0)).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
});
