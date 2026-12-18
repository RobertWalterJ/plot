/**
 * A small, safe expression language for conditional rules.
 *
 * Rulesets are data, so their conditions ("stallAngle >= 50 && stallAngle < 70")
 * and formulas ("baseWidth + obstructionIncrement * obstructedSides") are
 * strings. This module parses them into an AST once and evaluates them against
 * a plain scope object. It never uses eval or Function, has no property access,
 * and only knows the functions listed in FUNCTIONS.
 *
 * Grammar (lowest to highest precedence):
 *   ternary  := or ( "?" ternary ":" ternary )?
 *   or       := and ( "||" and )*
 *   and      := equality ( "&&" equality )*
 *   equality := compare ( ( "==" | "!=" ) compare )*
 *   compare  := additive ( ( "<" | "<=" | ">" | ">=" ) additive )*
 *   additive := term ( ( "+" | "-" ) term )*
 *   term     := unary ( ( "*" | "/" | "%" ) unary )*
 *   unary    := ( "!" | "-" ) unary | primary
 *   primary  := number | string | true | false | identifier | call | "(" ternary ")"
 */

export type Value = number | string | boolean;
export type Scope = Readonly<Record<string, Value | undefined>>;

export type Expr =
  | { kind: 'num'; value: number }
  | { kind: 'str'; value: string }
  | { kind: 'bool'; value: boolean }
  | { kind: 'ident'; name: string }
  | { kind: 'unary'; op: '!' | '-'; arg: Expr }
  | { kind: 'binary'; op: string; left: Expr; right: Expr }
  | { kind: 'ternary'; test: Expr; then: Expr; else: Expr }
  | { kind: 'call'; name: string; args: Expr[] };

export class ExprError extends Error {
  constructor(message: string, readonly source: string) {
    super(`${message} in expression: ${source}`);
    this.name = 'ExprError';
  }
}

const FUNCTIONS: Readonly<Record<string, (...args: number[]) => number>> = {
  min: Math.min,
  max: Math.max,
  ceil: Math.ceil,
  floor: Math.floor,
  round: Math.round,
  abs: Math.abs,
};

type Token =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string };

const OPERATORS = ['<=', '>=', '==', '!=', '&&', '||', '<', '>', '+', '-', '*', '/', '%', '!', '?', ':', '(', ')', ','];

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new ExprError(`Bad number at ${i}`, src);
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ t: 'id', v: m[0] });
      i += m[0].length;
      continue;
    }
    if (c === "'" || c === '"') {
      const end = src.indexOf(c, i + 1);
      if (end < 0) throw new ExprError('Unterminated string', src);
      out.push({ t: 'str', v: src.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    const op = OPERATORS.find((o) => src.startsWith(o, i));
    if (!op) throw new ExprError(`Unexpected character '${c}' at ${i}`, src);
    out.push({ t: 'op', v: op });
    i += op.length;
  }
  return out;
}

export function parse(src: string): Expr {
  const toks = tokenize(src);
  let pos = 0;
  const peek = () => toks[pos];
  const isOp = (...ops: string[]) => { const k = peek(); return k?.t === 'op' && ops.includes(k.v); };
  const expect = (op: string) => {
    if (!isOp(op)) throw new ExprError(`Expected '${op}'`, src);
    pos++;
  };

  const binaryLevel = (ops: string[], next: () => Expr) => (): Expr => {
    let left = next();
    while (isOp(...ops)) {
      const op = (toks[pos++] as { v: string }).v;
      left = { kind: 'binary', op, left, right: next() };
    }
    return left;
  };

  const primary = (): Expr => {
    const k = toks[pos++];
    if (!k) throw new ExprError('Unexpected end', src);
    if (k.t === 'num') return { kind: 'num', value: k.v };
    if (k.t === 'str') return { kind: 'str', value: k.v };
    if (k.t === 'id') {
      if (k.v === 'true' || k.v === 'false') return { kind: 'bool', value: k.v === 'true' };
      if (isOp('(')) {
        pos++;
        if (!Object.hasOwn(FUNCTIONS, k.v)) throw new ExprError(`Unknown function '${k.v}'`, src);
        const args: Expr[] = [];
        if (!isOp(')')) {
          args.push(ternary());
          while (isOp(',')) { pos++; args.push(ternary()); }
        }
        expect(')');
        return { kind: 'call', name: k.v, args };
      }
      return { kind: 'ident', name: k.v };
    }
    if (k.v === '(') { const e = ternary(); expect(')'); return e; }
    throw new ExprError(`Unexpected '${k.v}'`, src);
  };

  const unary = (): Expr => {
    if (isOp('!', '-')) {
      const op = (toks[pos++] as { v: string }).v as '!' | '-';
      return { kind: 'unary', op, arg: unary() };
    }
    return primary();
  };

  const term = binaryLevel(['*', '/', '%'], unary);
  const additive = binaryLevel(['+', '-'], term);
  const compare = binaryLevel(['<', '<=', '>', '>='], additive);
  const equality = binaryLevel(['==', '!='], compare);
  const and = binaryLevel(['&&'], equality);
  const or = binaryLevel(['||'], and);
  function ternary(): Expr {
    const test = or();
    if (!isOp('?')) return test;
    pos++;
    const then = ternary();
    expect(':');
    return { kind: 'ternary', test, then, else: ternary() };
  }

  const ast = ternary();
  if (pos !== toks.length) throw new ExprError('Unexpected trailing input', src);
  return ast;
}

/** Every identifier the expression reads, for checking against declared inputs. */
export function identifiers(e: Expr, into = new Set<string>()): Set<string> {
  switch (e.kind) {
    case 'ident': into.add(e.name); break;
    case 'unary': identifiers(e.arg, into); break;
    case 'binary': identifiers(e.left, into); identifiers(e.right, into); break;
    case 'ternary': identifiers(e.test, into); identifiers(e.then, into); identifiers(e.else, into); break;
    case 'call': e.args.forEach((a) => identifiers(a, into)); break;
  }
  return into;
}

const num = (v: Value, src: string): number => {
  if (typeof v !== 'number' || Number.isNaN(v)) throw new ExprError(`Expected a number, got ${JSON.stringify(v)}`, src);
  return v;
};
const bool = (v: Value, src: string): boolean => {
  if (typeof v !== 'boolean') throw new ExprError(`Expected true/false, got ${JSON.stringify(v)}`, src);
  return v;
};

export function evaluate(e: Expr, scope: Scope, src = '<expr>'): Value {
  switch (e.kind) {
    case 'num': case 'str': case 'bool': return e.value;
    case 'ident': {
      const v = Object.hasOwn(scope, e.name) ? scope[e.name] : undefined;
      if (v === undefined) throw new ExprError(`Missing input '${e.name}'`, src);
      return v;
    }
    case 'unary':
      return e.op === '!' ? !bool(evaluate(e.arg, scope, src), src) : -num(evaluate(e.arg, scope, src), src);
    case 'ternary':
      return bool(evaluate(e.test, scope, src), src) ? evaluate(e.then, scope, src) : evaluate(e.else, scope, src);
    case 'call': {
      const fn = FUNCTIONS[e.name]!;
      return fn(...e.args.map((a) => num(evaluate(a, scope, src), src)));
    }
    case 'binary': {
      if (e.op === '&&') return bool(evaluate(e.left, scope, src), src) && bool(evaluate(e.right, scope, src), src);
      if (e.op === '||') return bool(evaluate(e.left, scope, src), src) || bool(evaluate(e.right, scope, src), src);
      const l = evaluate(e.left, scope, src);
      const r = evaluate(e.right, scope, src);
      if (e.op === '==') return l === r;
      if (e.op === '!=') return l !== r;
      const a = num(l, src), b = num(r, src);
      switch (e.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': if (b === 0) throw new ExprError('Division by zero', src); return a / b;
        case '%': return a % b;
        case '<': return a < b;
        case '<=': return a <= b;
        case '>': return a > b;
        case '>=': return a >= b;
      }
      throw new ExprError(`Unknown operator '${e.op}'`, src);
    }
  }
}

/** A parsed expression bundled with its source text, ready to evaluate. */
export interface Compiled {
  readonly source: string;
  readonly ast: Expr;
  readonly inputs: ReadonlySet<string>;
  run(scope: Scope): Value;
}

export function compile(source: string): Compiled {
  const ast = parse(source);
  return { source, ast, inputs: identifiers(ast), run: (scope) => evaluate(ast, scope, source) };
}
