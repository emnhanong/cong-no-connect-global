/* Bo tinh cong thuc Excel don gian + dich tham chieu khi chen/xoa dong */
(function (g) {
  'use strict';
  const CN = (g.CN = g.CN || {});
  const U = CN.util;
  const F = (CN.formula = {});

  class FErr { constructor(code) { this.code = code; } toString() { return this.code; } }
  F.FErr = FErr;

  // ------------------------------------------------------------ token
  const RX = [
    ['ws', /^\s+/],
    ['str', /^"(?:[^"]|"")*"/],
    ['err', /^#(?:REF|VALUE|DIV\/0|NAME|N\/A)[!?]?/],
    ['range', /^\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+(?![\w(])/],
    ['func', /^[A-Za-z][A-Za-z0-9.]*(?=\()/],
    ['ref', /^\$?[A-Z]{1,3}\$?\d+(?![\w(])/],
    ['bool', /^(?:TRUE|FALSE)(?![\w(])/i],
    ['num', /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/],
    ['op', /^(?:<=|>=|<>|[-+*\/^&=<>(),%])/],
  ];
  function tokenize(src) {
    const out = []; let i = 0;
    while (i < src.length) {
      const rest = src.slice(i); let hit = null;
      for (const [t, re] of RX) { const m = re.exec(rest); if (m) { hit = { t, s: m[0] }; break; } }
      if (!hit) throw new Error('Ky tu khong hop le: ' + rest[0]);
      out.push(hit); i += hit.s.length;
    }
    return out;
  }
  F.tokenize = tokenize;

  // ------------------------------------------------------------ parser
  function parse(src) {
    const toks = tokenize(src.replace(/^=/, '')).filter((t) => t.t !== 'ws');
    let p = 0;
    const peek = () => toks[p]; const next = () => toks[p++];
    const isOp = (s) => peek() && peek().t === 'op' && peek().s === s;
    function cmp() {
      let a = cat();
      while (peek() && peek().t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().s)) { const op = next().s; a = { k: 'bin', op, a, b: cat() }; }
      return a;
    }
    function cat() { let a = add(); while (isOp('&')) { next(); a = { k: 'bin', op: '&', a, b: add() }; } return a; }
    function add() { let a = mul(); while (isOp('+') || isOp('-')) { const op = next().s; a = { k: 'bin', op, a, b: mul() }; } return a; }
    function mul() { let a = pow(); while (isOp('*') || isOp('/')) { const op = next().s; a = { k: 'bin', op, a, b: pow() }; } return a; }
    function pow() { let a = unary(); while (isOp('^')) { next(); a = { k: 'bin', op: '^', a, b: unary() }; } return a; }
    function unary() {
      if (isOp('-')) { next(); return { k: 'un', op: '-', a: unary() }; }
      if (isOp('+')) { next(); return unary(); }
      return pct();
    }
    function pct() { let a = primary(); while (isOp('%')) { next(); a = { k: 'pct', a }; } return a; }
    function primary() {
      const t = next();
      if (!t) throw new Error('Cong thuc thieu doi so');
      switch (t.t) {
        case 'num': return { k: 'num', v: parseFloat(t.s) };
        case 'str': return { k: 'str', v: t.s.slice(1, -1).replace(/""/g, '"') };
        case 'bool': return { k: 'bool', v: t.s.toUpperCase() === 'TRUE' };
        case 'err': return { k: 'err', v: t.s };
        case 'ref': { const r = U.parseRef(t.s); return { k: 'ref', c: r.c, r: r.r }; }
        case 'range': { const r = U.parseRange(t.s); return { k: 'range', c1: r.c1, r1: r.r1, c2: r.c2, r2: r.r2 }; }
        case 'func': {
          next(); // (
          const args = [];
          if (isOp(')')) { next(); return { k: 'call', name: t.s.toUpperCase(), args }; }
          for (;;) { args.push(cmp()); if (isOp(',')) { next(); continue; } if (isOp(')')) { next(); break; } throw new Error('Thieu dau )'); }
          return { k: 'call', name: t.s.toUpperCase(), args };
        }
        case 'op':
          if (t.s === '(') { const e = cmp(); if (!isOp(')')) throw new Error('Thieu dau )'); next(); return e; }
      }
      throw new Error('Cu phap sai gan "' + t.s + '"');
    }
    const ast = cmp();
    if (p < toks.length) throw new Error('Cu phap sai gan "' + toks[p].s + '"');
    return ast;
  }
  const astCache = new Map();
  F.parse = (src) => { if (!astCache.has(src)) astCache.set(src, parse(src)); return astCache.get(src); };

  // ------------------------------------------------------------ evaluate
  const isBlank = (x) => x === null || x === undefined || x === '';
  function toNum(x) {
    if (x instanceof FErr) throw x;
    if (isBlank(x)) return 0;
    if (typeof x === 'number') return x;
    if (typeof x === 'boolean') return x ? 1 : 0;
    const s = String(x).trim().replace(/,/g, '');
    if (/^-?\d*\.?\d+(e[+-]?\d+)?$/i.test(s)) return parseFloat(s);
    throw new FErr('#VALUE!');
  }
  const toStr = (x) => { if (x instanceof FErr) throw x; return isBlank(x) ? '' : typeof x === 'number' ? U.fmtNumber(x, 'General') : String(x); };
  const toBool = (x) => { if (x instanceof FErr) throw x; if (typeof x === 'string') return x.toUpperCase() === 'TRUE'; return !!toNum(x); };
  const round = (x, n) => { const m = Math.pow(10, n); return Math.sign(x) * Math.round(Math.abs(x) * m + 1e-9) / m; };

  function critFn(crit) {
    if (typeof crit === 'string') {
      const m = /^(<=|>=|<>|=|<|>)?(.*)$/.exec(crit);
      const op = m[1] || '='; const rhs = m[2];
      const rn = rhs.trim() !== '' && !isNaN(Number(rhs)) ? Number(rhs) : null;
      return (v) => {
        if (rn !== null && typeof v === 'number') {
          return op === '=' ? v === rn : op === '<>' ? v !== rn : op === '<' ? v < rn : op === '>' ? v > rn : op === '<=' ? v <= rn : v >= rn;
        }
        const a = isBlank(v) ? '' : String(v).toLowerCase(); const b = rhs.toLowerCase();
        return op === '=' ? a === b : op === '<>' ? a !== b : false;
      };
    }
    const n = toNum(crit);
    return (v) => typeof v === 'number' && v === n;
  }

  function evalNode(n, ctx) {
    switch (n.k) {
      case 'num': case 'str': case 'bool': return n.v;
      case 'err': return new FErr(n.v);
      case 'ref': return ctx.get(n.c, n.r);
      case 'range': throw new FErr('#VALUE!');
      case 'pct': return toNum(evalNode(n.a, ctx)) / 100;
      case 'un': return -toNum(evalNode(n.a, ctx));
      case 'bin': {
        const a = evalNode(n.a, ctx); const b = evalNode(n.b, ctx);
        if (a instanceof FErr) throw a; if (b instanceof FErr) throw b;
        switch (n.op) {
          case '+': return toNum(a) + toNum(b);
          case '-': return toNum(a) - toNum(b);
          case '*': return toNum(a) * toNum(b);
          case '/': { const d = toNum(b); if (d === 0) throw new FErr('#DIV/0!'); return toNum(a) / d; }
          case '^': return Math.pow(toNum(a), toNum(b));
          case '&': return toStr(a) + toStr(b);
          default: {
            let x = a, y = b;
            if (typeof x === 'string' && typeof y === 'string') { x = x.toLowerCase(); y = y.toLowerCase(); }
            else { x = isBlank(x) ? (typeof y === 'string' ? '' : 0) : x; y = isBlank(y) ? (typeof x === 'string' ? '' : 0) : y; }
            return n.op === '=' ? x === y : n.op === '<>' ? x !== y : n.op === '<' ? x < y : n.op === '>' ? x > y : n.op === '<=' ? x <= y : x >= y;
          }
        }
      }
      case 'call': return callFn(n, ctx);
    }
    throw new FErr('#VALUE!');
  }

  function rangeVals(n, ctx) { const out = []; for (let r = n.r1; r <= n.r2; r++) for (let c = n.c1; c <= n.c2; c++) out.push(ctx.get(c, r)); return out; }
  function flatArgs(args, ctx) {
    const out = [];
    for (const a of args) {
      if (a.k === 'range') { for (const v of rangeVals(a, ctx)) { if (v instanceof FErr) throw v; out.push({ v, fromRange: true }); } }
      else { const v = evalNode(a, ctx); if (v instanceof FErr) throw v; out.push({ v, fromRange: false }); }
    }
    return out;
  }
  const nums = (args, ctx) => flatArgs(args, ctx).filter((x) => (x.fromRange ? typeof x.v === 'number' : !isBlank(x.v))).map((x) => (x.fromRange ? x.v : toNum(x.v)));
  const need = (n, min, max) => { if (n.args.length < min || n.args.length > max) throw new FErr('#VALUE!'); };

  function callFn(n, ctx) {
    const a = n.args;
    const ev = (i) => evalNode(a[i], ctx);
    switch (n.name) {
      case 'SUM': return nums(a, ctx).reduce((s, x) => s + x, 0);
      case 'MAX': { const v = nums(a, ctx); return v.length ? Math.max(...v) : 0; }
      case 'MIN': { const v = nums(a, ctx); return v.length ? Math.min(...v) : 0; }
      case 'ABS': need(n, 1, 1); return Math.abs(toNum(ev(0)));
      case 'ROUND': need(n, 2, 2); return round(toNum(ev(0)), toNum(ev(1)));
      case 'IF': { need(n, 2, 3); const c = toBool(ev(0)); return c ? ev(1) : (a.length > 2 ? ev(2) : false); }
      case 'IFERROR': { need(n, 2, 2); try { const v = ev(0); if (v instanceof FErr) throw v; return v; } catch (e) { if (e instanceof FErr) return ev(1); throw e; } }
      case 'AND': return flatArgs(a, ctx).every((x) => toBool(x.v));
      case 'OR': return flatArgs(a, ctx).some((x) => toBool(x.v));
      case 'NOT': need(n, 1, 1); return !toBool(ev(0));
      case 'VALUE': { need(n, 1, 1); return toNum(ev(0)); }
      case 'LEN': return toStr(ev(0)).length;
      case 'TRIM': return toStr(ev(0)).trim().replace(/\s+/g, ' ');
      case 'UPPER': return toStr(ev(0)).toUpperCase();
      case 'LOWER': return toStr(ev(0)).toLowerCase();
      case 'CONCATENATE': return a.map((_, i) => toStr(ev(i))).join('');
      case 'TODAY': return U.todaySerial();
      case 'SUBSTITUTE': {
        need(n, 3, 4);
        const t = toStr(ev(0)), o = toStr(ev(1)), r = toStr(ev(2));
        if (o === '') return t;
        if (a.length === 4) { let k = toNum(ev(3)), idx = -1, from = 0; while (k-- > 0) { idx = t.indexOf(o, from); if (idx < 0) return t; from = idx + o.length; } return t.slice(0, idx) + r + t.slice(idx + o.length); }
        return t.split(o).join(r);
      }
      case 'SUMIF': case 'COUNTIF': {
        const isSum = n.name === 'SUMIF';
        need(n, isSum ? 2 : 2, isSum ? 3 : 2);
        if (a[0].k !== 'range') throw new FErr('#VALUE!');
        const test = critFn(ev(1));
        const rg = a[0]; const sg = isSum && a[2] && a[2].k === 'range' ? a[2] : rg;
        let tot = 0;
        for (let r = rg.r1; r <= rg.r2; r++) for (let c = rg.c1; c <= rg.c2; c++) {
          const v = ctx.get(c, r); if (v instanceof FErr) throw v;
          if (!test(v)) continue;
          if (!isSum) { tot++; continue; }
          const sv = ctx.get(sg.c1 + (c - rg.c1), sg.r1 + (r - rg.r1));
          if (sv instanceof FErr) throw sv;
          if (typeof sv === 'number') tot += sv;
        }
        return tot;
      }
      case 'COUNTA': return flatArgs(a, ctx).filter((x) => !isBlank(x.v)).length;
    }
    throw new FErr('#NAME?');
  }

  // Tinh 1 cong thuc. ctx.get(c, r) tra ve gia tri o (so | chuoi | null | FErr).
  F.evaluate = (src, ctx) => {
    try {
      const v = evalNode(F.parse(src), ctx);
      if (v instanceof FErr) return v;
      if (typeof v === 'number' && !isFinite(v)) return new FErr('#DIV/0!');
      return v;
    } catch (e) {
      if (e instanceof FErr) return e;
      return new FErr('#NAME?');
    }
  };
  F.check = (src) => { try { F.parse(src); return null; } catch (e) { return e.message; } };

  // ------------------------------------------------------------ dich tham chieu
  const REF = /^(\$?)([A-Z]{1,3})(\$?)(\d+)$/;
  function mapRefs(src, fn) {
    const toks = tokenize(src);
    return toks.map((t) => {
      if (t.t === 'ref') {
        const m = REF.exec(t.s);
        const res = fn({ kind: 'ref', r: +m[4] });
        return res === '#REF!' ? '#REF!' : m[1] + m[2] + m[3] + res.r;
      }
      if (t.t === 'range') {
        const [x, y] = t.s.split(':'); const mx = REF.exec(x), my = REF.exec(y);
        const res = fn({ kind: 'range', r1: +mx[4], r2: +my[4] });
        return res === '#REF!' ? '#REF!' : mx[1] + mx[2] + mx[3] + res.r1 + ':' + my[1] + my[2] + my[3] + res.r2;
      }
      return t.s;
    }).join('');
  }
  // Chen n dong tai dong `at` (cac dong >= at doi xuong)
  F.insertRows = (src, o) => mapRefs(src, (x) => {
    if (x.kind === 'ref') return { r: x.r >= o.at ? x.r + o.n : x.r };
    let r1 = x.r1 >= o.at ? x.r1 + o.n : x.r1;
    let r2 = x.r2 >= o.at ? x.r2 + o.n : x.r2;
    if (o.extendStart && x.r1 === o.at) r1 = x.r1;
    if (o.extendEnd && x.r2 === o.at - 1) r2 = x.r2 + o.n;
    return { r1, r2 };
  });
  // Xoa n dong tu dong `at`
  F.deleteRows = (src, o) => mapRefs(src, (x) => {
    const end = o.at + o.n - 1;
    if (x.kind === 'ref') return x.r >= o.at && x.r <= end ? '#REF!' : { r: x.r > end ? x.r - o.n : x.r };
    const r1 = x.r1 < o.at ? x.r1 : x.r1 > end ? x.r1 - o.n : o.at;
    const r2 = x.r2 < o.at ? x.r2 : x.r2 > end ? x.r2 - o.n : o.at - 1;
    return r1 > r2 ? '#REF!' : { r1, r2 };
  });
  // Sao chep cong thuc sang dong khac: tham chieu tuong doi o dong `from` -> dong `to`
  F.translateRow = (src, from, to) => {
    const toks = tokenize(src);
    return toks.map((t) => {
      if (t.t === 'ref') { const m = REF.exec(t.s); return m[3] === '$' || +m[4] !== from ? t.s : m[1] + m[2] + m[3] + to; }
      return t.s;
    }).join('');
  };
})(globalThis);
