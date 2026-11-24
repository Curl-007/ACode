// vitest → node:test/assert 适配 shim（ACode 测试约定 node --import tsx --test）。
// 只覆盖 design-plugin 测试用到的 API 面：describe/it/beforeEach/afterEach + expect matcher。
// 来源：ACode 自撰（上游测试用 vitest，本仓不引入 vitest 依赖）。
import assert from "node:assert/strict";
import {
  afterEach as nodeAfterEach,
  beforeEach as nodeBeforeEach,
  describe as nodeDescribe,
  it as nodeIt,
} from "node:test";

export const describe = nodeDescribe;
export const beforeEach = nodeBeforeEach;
export const afterEach = nodeAfterEach;

// it.skipIf(cond)：cond 为真时跳过（node:test 的 skip 选项）。
type ItFn = typeof nodeIt & { skipIf: (condition: boolean) => typeof nodeIt };
const itWithSkipIf = nodeIt as ItFn;
itWithSkipIf.skipIf = (condition: boolean) =>
  ((name: string, fn: () => void | Promise<void>) =>
    nodeIt(name, { skip: condition }, fn)) as typeof nodeIt;
export const it = itWithSkipIf;

type Matcher = (actual: unknown, expected?: unknown, message?: string) => void;

function makeExpect(actual: unknown, negated: boolean) {
  const check = (pass: boolean, message: string) => {
    if (negated ? pass : !pass) {
      assert.fail(message);
    }
  };
  const api = {
    toBe(expected: unknown) {
      check(Object.is(actual, expected), `expected ${JSON.stringify(actual)} ${negated ? "not " : ""}toBe ${JSON.stringify(expected)}`);
    },
    toEqual(expected: unknown) {
      let pass = true;
      const containing = expected as { [ARRAY_CONTAINING]?: unknown[] };
      if (containing && Array.isArray(containing[ARRAY_CONTAINING])) {
        pass =
          Array.isArray(actual) &&
          containing[ARRAY_CONTAINING]!.every((item) =>
            (actual as unknown[]).some((element) => {
              try {
                assert.deepStrictEqual(element, item);
                return true;
              } catch {
                return false;
              }
            }),
          );
      } else if (Array.isArray(actual) && Array.isArray(expected)) {
        pass =
          actual.length === expected.length &&
          expected.every((item, index) => matchesExpected(actual[index], item));
      } else {
        pass = matchesExpected(actual, expected);
      }
      check(pass, `expected ${JSON.stringify(actual)} ${negated ? "not " : ""}toEqual ${JSON.stringify(expected)}`);
    },
    toContain(expected: unknown) {
      const pass =
        typeof actual === "string"
          ? actual.includes(String(expected))
          : Array.isArray(actual)
            ? actual.includes(expected)
            : false;
      check(pass, `expected ${JSON.stringify(actual)} ${negated ? "not " : ""}toContain ${JSON.stringify(expected)}`);
    },
    toMatch(expected: RegExp | string) {
      const pass = typeof actual === "string" && (typeof expected === "string" ? actual.includes(expected) : expected.test(actual));
      check(pass, `expected ${JSON.stringify(actual)} ${negated ? "not " : ""}toMatch ${String(expected)}`);
    },
    toHaveLength(expected: number) {
      const length = (actual as { length?: number })?.length;
      check(length === expected, `expected length ${length} ${negated ? "not " : ""}toBe ${expected}`);
    },
    toBeUndefined() {
      check(actual === undefined, `expected ${JSON.stringify(actual)} ${negated ? "not " : ""}toBeUndefined`);
    },
    toBeNull() {
      check(actual === null, `expected ${JSON.stringify(actual)} ${negated ? "not " : ""}toBeNull`);
    },
    toBeGreaterThan(expected: number) {
      check((actual as number) > expected, `expected ${actual} ${negated ? "not " : ""}> ${expected}`);
    },
    toBeLessThan(expected: number) {
      check((actual as number) < expected, `expected ${actual} ${negated ? "not " : ""}< ${expected}`);
    },
    toBeLessThanOrEqual(expected: number) {
      check((actual as number) <= expected, `expected ${actual} ${negated ? "not " : ""}<= ${expected}`);
    },
    toBeGreaterThanOrEqual(expected: number) {
      check((actual as number) >= expected, `expected ${actual} ${negated ? "not " : ""}>= ${expected}`);
    },
    toMatchObject(expected: Record<string, unknown>) {
      let pass = actual !== null && typeof actual === "object";
      if (pass) {
        for (const [key, value] of Object.entries(expected)) {
          try {
            assert.deepStrictEqual((actual as Record<string, unknown>)[key], value);
          } catch {
            pass = false;
            break;
          }
        }
      }
      check(pass, `expected ${JSON.stringify(actual)} ${negated ? "not " : ""}toMatchObject ${JSON.stringify(expected)}`);
    },
    toHaveProperty(key: string) {
      const pass = actual !== null && typeof actual === "object" && key in (actual as Record<string, unknown>);
      check(pass, `expected object ${negated ? "not " : ""}toHaveProperty ${key}`);
    },
    toThrow() {
      let threw = false;
      try {
        (actual as () => unknown)();
      } catch {
        threw = true;
      }
      check(threw, `expected function ${negated ? "not " : ""}toThrow`);
    },
    get not() {
      return makeExpect(actual, !negated);
    },
  };
  return api;
}

export function expect(actual: unknown) {
  return makeExpect(actual, false);
}

// expect.arrayContaining：toEqual 右侧的不对称匹配器（数组包含全部期望元素）。
const ARRAY_CONTAINING = Symbol("arrayContaining");
expect.arrayContaining = (expected: unknown[]) => ({ [ARRAY_CONTAINING]: expected });

// expect.stringContaining：字符串包含匹配器（deepStrictEqual 逐元素比较时识别）。
const STRING_CONTAINING = Symbol("stringContaining");
expect.stringContaining = (expected: string) => ({ [STRING_CONTAINING]: expected });

function matchesExpected(actual: unknown, expected: unknown): boolean {
  const str = expected as { [STRING_CONTAINING]?: string };
  if (str && typeof str[STRING_CONTAINING] === "string") {
    return typeof actual === "string" && actual.includes(str[STRING_CONTAINING]);
  }
  try {
    assert.deepStrictEqual(actual, expected);
    return true;
  } catch {
    return false;
  }
}