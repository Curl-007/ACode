// 上游 guarded-*.test.ts 的 vitest → node:test 适配（上游 v4 移植 A6b，
// apps/acode-cli/specs/guarded-collaboration-mode-port.md §3.5）。
// 只覆盖上游测试实际用到的面：describe/it/it.each/it.skipIf + expect matcher。
import assert from "node:assert/strict";
import { describe as nodeDescribe, it as nodeIt } from "node:test";

export const describe = nodeDescribe;

function formatTitle(title: string, args: readonly unknown[]): string {
  let index = 0;
  return title.replace(/%[sdifjo#%]/g, (token) =>
    token === "%%" ? "%" : String(args[index++]),
  );
}

type TestFn = (...args: never[]) => unknown;

interface ItLike {
  (title: string, fn: TestFn): void;
  each: (cases: readonly unknown[]) => (title: string, fn: TestFn) => void;
  skipIf: (condition: boolean) => (title: string, fn: TestFn) => void;
}

const itBase = ((title: string, fn: TestFn) => nodeIt(title, fn)) as ItLike;
itBase.each = (cases: readonly unknown[]) => (title: string, fn: TestFn) => {
  for (const item of cases) {
    const args = Array.isArray(item) ? item : [item];
    nodeIt(formatTitle(title, args), () => fn(...(args as never[])));
  }
};
itBase.skipIf = (condition: boolean) => (title: string, fn: TestFn) => {
  nodeIt(title, { skip: condition }, fn);
};
export const it = itBase;

function isSubset(actual: unknown, expected: unknown): boolean {
  if (expected === null || typeof expected !== "object") return Object.is(actual, expected);
  if (actual === null || typeof actual !== "object") return false;
  if (Array.isArray(expected)) {
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((item, index) => isSubset(actual[index], item))
    );
  }
  return Object.entries(expected as Record<string, unknown>).every(([key, value]) =>
    isSubset((actual as Record<string, unknown>)[key], value),
  );
}

class Expectation {
  constructor(
    private readonly actual: unknown,
    private readonly negated = false,
    private readonly message?: string,
  ) {}

  get not(): Expectation {
    return new Expectation(this.actual, !this.negated, this.message);
  }

  private check(pass: boolean, detail: string): void {
    assert.ok(this.negated ? !pass : pass, this.message ?? detail);
  }

  toBe(expected: unknown): void {
    this.check(Object.is(this.actual, expected), `expected ${String(expected)}, got ${String(this.actual)}`);
  }

  toEqual(expected: unknown): void {
    let pass = true;
    try {
      assert.deepStrictEqual(this.actual, expected);
    } catch {
      pass = false;
    }
    this.check(pass, `deepEqual mismatch: ${JSON.stringify(this.actual)} vs ${JSON.stringify(expected)}`);
  }

  toMatchObject(expected: unknown): void {
    this.check(isSubset(this.actual, expected), `subset mismatch: ${JSON.stringify(this.actual)} vs ${JSON.stringify(expected)}`);
  }

  get rejects(): { toMatchObject: (expected: unknown) => Promise<void> } {
    return {
      toMatchObject: async (expected: unknown) => {
        let error: unknown;
        try {
          await (this.actual as Promise<unknown>);
        } catch (caught) {
          error = caught;
        }
        assert.ok(error !== undefined, "expected promise to reject");
        assert.ok(isSubset(error, expected), `rejection subset mismatch: ${JSON.stringify(error)}`);
      },
    };
  }
}

export function expect(actual: unknown, message?: string): Expectation {
  return new Expectation(actual, false, message);
}