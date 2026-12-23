/**
 * Deterministic, syntax-verified MersadScript Auto-Repair engine.
 *
 * CRITICAL NATIVE SYNTAX RULES (verified against lexer.ts / parser.ts / check.ts):
 *   - `:=` IS THE VALID, REQUIRED reassignment operator for both `keep` and `let`.
 *     NEVER convert `:=` to `=`!
 *   - `#` is the native comment delimiter (`//` is migrated to `#` outside strings/URLs).
 *   - `keep` replaces Pine `var` / `varip`; `let` replaces JS `const`.
 *   - Redefined `let x = ...` in the same scope becomes `x := ...`.
 *   - Valid `draw ... as <style>` styles: `line` | `columns` | `dots` | `area` | `steps`.
 *   - Pro JS (`js_wasm`) mode is ALWAYS left untouched.
 */

export interface ScriptRepairFix {
  id: string;
  labelEn: string;
  labelAr: string;
  line?: number;
}

export interface ScriptAutoRepairResult {
  repairedCode: string;
  fixesApplied: ScriptRepairFix[];
  changed: boolean;
  skippedReason?: "js_mode" | "empty";
}

const VALID_DRAW_STYLES = new Set([
  "line",
  "columns",
  "histogram",
  "dots",
  "area",
  "steps",
  "خط",
  "أعمدة",
  "اعمدة",
  "نقاط",
  "مساحة",
  "درجات",
]);

const DRAW_STYLE_SYNONYMS: Record<string, "line" | "columns" | "dots" | "area" | "steps"> = {
  hist: "columns",
  col: "columns",
  column: "columns",
  bar: "columns",
  bars: "columns",
  histogram: "columns",
  dot: "dots",
  point: "dots",
  points: "dots",
  circle: "dots",
  circles: "dots",
  step: "steps",
  stepline: "steps",
  stair: "steps",
  fill: "area",
  filled: "area",
  solid: "line",
  dashed: "line",
  dotted: "line",
  anchor: "line",
  anchors: "line",
  linebr: "line",
  cross: "dots",
};

const HEADER_RE =
  /^\s*(?:indicator|strategy|expert|tool|مؤشر|استراتيجية|خبير|أداة|اداة)(?=\s|"|'|“|$)/i;

const BLOCK_OPEN_RE =
  /^\s*(?:if|for|repeat|while|fn|إذا|اذا|لكل|كرر|طالما|دالة)\b/i;

const BLOCK_CLOSE_RE = /^\s*(?:end|نهاية)\b/i;

/**
 * Splits a single line into code portion and trailing `#` comment,
 * respecting quoted strings (`"..."`, `'...'`, `“...”`) and URLs (`http://`, `https://`).
 */
function replaceOutsideStrings(
  line: string,
  transformCode: (segment: string) => string
): string {
  let out = "";
  let buf = "";
  let quote: string | null = null;

  const flush = () => {
    if (buf) {
      out += transformCode(buf);
      buf = "";
    }
  };

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];

    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < line.length) {
        out += line[++i];
        continue;
      }
      if (quote === "“" ? ch === "”" || ch === '"' : ch === quote) {
        quote = null;
      }
      continue;
    }

    if (ch === '"' || ch === "'" || ch === "“") {
      flush();
      quote = ch;
      out += ch;
      continue;
    }

    // Native `#` comment outside hex color literal: stop transforming the rest of the line
    if (ch === "#") {
      const isHex =
        i > 0 &&
        /^#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w])/i.test(
          line.slice(i, i + 10)
        ) &&
        /[=,:(\s]/.test(line[i - 1]);
      if (!isHex) {
        flush();
        out += line.slice(i);
        return out;
      }
    }

    buf += ch;
  }

  flush();
  return out;
}

/**
 * Converts leftover `// comment` to `# comment` strictly outside quoted strings and `://` URLs.
 */
function convertSlashComment(line: string): { text: string; fixed: boolean } {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\" && i + 1 < line.length) {
        i++;
        continue;
      }
      if (quote === "“" ? ch === "”" || ch === '"' : ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "“") {
      quote = ch;
      continue;
    }
    if (ch === "#") {
      // Already a native comment (skip hex color literals)
      const isHex =
        i > 0 &&
        /^#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w])/i.test(
          line.slice(i, i + 10)
        ) &&
        /[=,:(\s]/.test(line[i - 1]);
      if (!isHex) return { text: line, fixed: false };
    }
    if (ch === "/" && line[i + 1] === "/") {
      // Ignore `http://` / `https://` protocol slashes
      if (i > 0 && line[i - 1] === ":") continue;
      const before = line.slice(0, i);
      const after = line.slice(i + 2);
      return { text: `${before}#${after}`, fixed: true };
    }
  }
  return { text: line, fixed: false };
}

/**
 * Strips trailing semicolons `;` outside quoted strings and `#` comments.
 */
function stripTrailingSemicolon(line: string): { text: string; fixed: boolean } {
  let quote: string | null = null;
  let commentIdx = line.length;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\" && i + 1 < line.length) {
        i++;
        continue;
      }
      if (quote === "“" ? ch === "”" || ch === '"' : ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "“") {
      quote = ch;
      continue;
    }
    if (ch === "#") {
      const isHex =
        i > 0 &&
        /^#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w])/i.test(
          line.slice(i, i + 10)
        ) &&
        /[=,:(\s]/.test(line[i - 1]);
      if (!isHex) {
        commentIdx = i;
        break;
      }
    }
  }

  const codePart = line.slice(0, commentIdx);
  const commentPart = line.slice(commentIdx);
  const stripped = codePart.replace(/;+(\s*)$/, "$1");
  if (stripped !== codePart) {
    return { text: stripped + commentPart, fixed: true };
  }
  return { text: line, fixed: false };
}

/**
 * Balances unclosed `(` and `[` on unambiguous single-line statements.
 * Skips strings, `#` comments, and multi-line continuation lines.
 */
function balanceSingleLineDelimiters(line: string): { text: string; fixed: boolean } {
  let quote: string | null = null;
  let commentIdx = line.length;
  const stack: Array<"(" | "["> = [];

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\" && i + 1 < line.length) {
        i++;
        continue;
      }
      if (quote === "“" ? ch === "”" || ch === '"' : ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "“") {
      quote = ch;
      continue;
    }
    if (ch === "#") {
      const isHex =
        i > 0 &&
        /^#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w])/i.test(
          line.slice(i, i + 10)
        ) &&
        /[=,:(\s]/.test(line[i - 1]);
      if (!isHex) {
        commentIdx = i;
        break;
      }
    }
    if (ch === "(" || ch === "[") {
      stack.push(ch);
    } else if (ch === ")" && stack[stack.length - 1] === "(") {
      stack.pop();
    } else if (ch === "]" && stack[stack.length - 1] === "[") {
      stack.pop();
    }
  }

  if (stack.length === 0) return { text: line, fixed: false };

  const codeTrimmed = line.slice(0, commentIdx).trimEnd();
  // Skip obvious multi-line continuations ending with operators, comma, or open delimiter
  if (/[+\-*/%^=:,(\[]\s*$/.test(codeTrimmed)) {
    return { text: line, fixed: false };
  }
  if (/\b(?:and|or|not|then)\s*$/i.test(codeTrimmed)) {
    return { text: line, fixed: false };
  }

  const closing = stack
    .reverse()
    .map((c) => (c === "(" ? ")" : "]"))
    .join("");
  const trailingSpace = line.slice(codeTrimmed.length, commentIdx);
  const commentPart = line.slice(commentIdx);
  return {
    text: `${codeTrimmed}${closing}${trailingSpace}${commentPart}`,
    fixed: true,
  };
}

/**
 * Normalizes invalid `draw ... as <unknown>` style tokens to valid MersadScript draw styles.
 */
function repairInvalidDrawStyle(line: string): {
  text: string;
  fixed: boolean;
  oldStyle?: string;
  newStyle?: string;
} {
  const trimmed = line.trimStart();
  if (!/^(?:draw|ارسم)\s+/i.test(trimmed)) {
    return { text: line, fixed: false };
  }

  let fixed = false;
  let oldStyle: string | undefined;
  let newStyle: string | undefined;

  const updated = replaceOutsideStrings(line, (seg) =>
    seg.replace(/\b(as)\s+([A-Za-z_\u0600-\u06FF][\w\u0600-\u06FF]*)/g, (full, kw, styleTok) => {
      const lower = String(styleTok).toLowerCase();
      if (VALID_DRAW_STYLES.has(lower)) return full;
      const replacement = DRAW_STYLE_SYNONYMS[lower] ?? "line";
      fixed = true;
      oldStyle = styleTok;
      newStyle = replacement;
      return `${kw} ${replacement}`;
    })
  );

  return { text: updated, fixed, oldStyle, newStyle };
}

function isInlineSingleLineBlock(trimmed: string): boolean {
  if (/^(?:if|إذا|اذا)\b/i.test(trimmed)) {
    // e.g. `if cond then stmt` (contains code after `then` and does NOT end with `then`)
    const match = /\b(?:then|إذن|اذن|ثم)\b(.*)$/i.exec(trimmed);
    if (match && match[1].trim().length > 0 && !/\b(?:end|نهاية)\b/i.test(match[1])) {
      return true;
    }
  }
  if (/^(?:fn|دالة)\s+[\w\u0600-\u06FF]+\s*\([^)]*\)\s*=/i.test(trimmed)) {
    return true;
  }
  return false;
}

export function autoRepairMersadScript(
  source: string,
  errorMessage?: string | null,
  scriptMode: "mersadscript" | "js_wasm" = "mersadscript"
): ScriptAutoRepairResult {
  if (scriptMode === "js_wasm") {
    return {
      repairedCode: source,
      fixesApplied: [],
      changed: false,
      skippedReason: "js_mode",
    };
  }
  if (!source || !source.trim()) {
    return {
      repairedCode: source,
      fixesApplied: [],
      changed: false,
      skippedReason: "empty",
    };
  }

  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const fixesApplied: ScriptRepairFix[] = [];

  // Track declarations per block scope so sibling `if`/`else` blocks stay valid `let`,
  // while same-scope / top-level redefinitions convert `let x = ...` → `x := ...`.
  const globalDeclared = new Set<string>();
  const scopeStack: Array<Set<string>> = [new Set<string>()];
  let hasHeader = false;

  const isRedefError = Boolean(errorMessage && /\[redefined\]|already defined/i.test(errorMessage));
  const isNoHeaderError = Boolean(errorMessage && /\[no_header\]|should start with/i.test(errorMessage));

  const outLines = lines.map((origLine, idx) => {
    const lineNo = idx + 1;
    let line = origLine;

    // 1. Convert Pine/JS `// comment` → `# comment` outside strings/URLs
    const slashRes = convertSlashComment(line);
    if (slashRes.fixed) {
      line = slashRes.text;
      fixesApplied.push({
        id: `comment-${lineNo}`,
        line: lineNo,
        labelEn: "Converted `//` comment to `#`",
        labelAr: "تحويل تعليق `//` إلى `#`",
      });
    }

    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      return line;
    }

    if (HEADER_RE.test(trimmed)) {
      hasHeader = true;
    }

    // Track closing block before checking declarations
    if (BLOCK_CLOSE_RE.test(trimmed) && scopeStack.length > 1) {
      scopeStack.pop();
    } else if (/^\s*(?:else|elif|وإلا|والا|وإلا_إذا|والا_اذا)\b/i.test(trimmed)) {
      // Sibling branch gets its own fresh local declaration scope
      if (scopeStack.length > 1) {
        scopeStack[scopeStack.length - 1] = new Set<string>();
      }
    }

    // 2. Convert Pine `var ` / `varip ` → `keep `
    const varMatch = /^(\s*)(?:varip|var)\s+(.+)$/.exec(line);
    if (varMatch) {
      line = `${varMatch[1]}keep ${varMatch[2]}`;
      fixesApplied.push({
        id: `var-${lineNo}`,
        line: lineNo,
        labelEn: "Converted `var`/`varip` to `keep`",
        labelAr: "تحويل `var`/`varip` إلى `keep`",
      });
    }

    // 3. Convert JS `const ` → `let `
    const constMatch = /^(\s*)const\s+(.+)$/.exec(line);
    if (constMatch) {
      line = `${constMatch[1]}let ${constMatch[2]}`;
      fixesApplied.push({
        id: `const-${lineNo}`,
        line: lineNo,
        labelEn: "Converted `const` to `let`",
        labelAr: "تحويل `const` إلى `let`",
      });
    }

    // Register `input` and `keep` declarations (they occupy global scope)
    const inpMatch = /^\s*input\s+(?:(?:bool|boolean|int|integer|float|number|num|string|str|text|symbol|time|point|color)\s+)?([\p{L}_][\p{L}\p{N}_]*)/u.exec(line);
    if (inpMatch) {
      globalDeclared.add(inpMatch[1]);
    }
    const keepMatch = /^\s*keep\s+([\p{L}_][\p{L}\p{N}_]*)\s*=/u.exec(line);
    if (keepMatch) {
      globalDeclared.add(keepMatch[1]);
    }

    // 4. Redefined `let x = ...` in the same scope → `x := ...` (PRESERVE `:=`, NEVER convert to `=`)
    const letMatch = /^(\s*)let\s+([\p{L}_][\p{L}\p{N}_]*)\s*=\s*(.+)$/u.exec(line);
    if (letMatch) {
      const [, indent, name, rhs] = letMatch;
      const curScope = scopeStack[scopeStack.length - 1];
      const alreadyDeclared =
        curScope.has(name) || globalDeclared.has(name);
      if (alreadyDeclared) {
        line = `${indent}${name} := ${rhs}`;
        fixesApplied.push({
          id: `redef-${lineNo}`,
          line: lineNo,
          labelEn: `Changed duplicate \`let ${name}\` to \`${name} :=\``,
          labelAr: `تحويل إعادة تعريف \`let ${name}\` إلى \`${name} :=\``,
        });
      } else {
        curScope.add(name);
        if (scopeStack.length === 1) {
          globalDeclared.add(name);
        }
      }
    } else if (isRedefError) {
      // Fallback: if error explicitly flags a redefined identifier on this line with tuple or spacing
      const m = /\[redefined\][^\n]*"([^"]+)"/i.exec(errorMessage ?? "");
      if (m) {
        const targetName = m[1];
        const re = new RegExp(`^(\\s*)let\\s+${targetName}\\s*=\\s*(.+)$`);
        const hit = re.exec(line);
        if (hit && line.includes(`let ${targetName}`)) {
          line = `${hit[1]}${targetName} := ${hit[2]}`;
          fixesApplied.push({
            id: `redef-err-${lineNo}`,
            line: lineNo,
            labelEn: `Changed redefined \`let ${targetName}\` to \`${targetName} :=\``,
            labelAr: `تحويل إعادة تعريف \`let ${targetName}\` إلى \`${targetName} :=\``,
          });
        }
      }
    }

    // 5. Trailing semicolons `;` outside strings/comments
    const semiRes = stripTrailingSemicolon(line);
    if (semiRes.fixed) {
      line = semiRes.text;
      fixesApplied.push({
        id: `semi-${lineNo}`,
        line: lineNo,
        labelEn: "Removed trailing semicolon `;`",
        labelAr: "إزالة الفاصلة المنقوطة `;`",
      });
    }

    // 6. Pine/JS logical operators `&&` / `||` outside strings/comments → `and` / `or`
    const opBefore = line;
    line = replaceOutsideStrings(line, (seg) =>
      seg.replace(/&&/g, "and").replace(/\|\|/g, "or")
    );
    if (line !== opBefore) {
      fixesApplied.push({
        id: `logic-${lineNo}`,
        line: lineNo,
        labelEn: "Converted `&&`/`||` to `and`/`or`",
        labelAr: "تحويل `&&`/`||` إلى `and`/`or`",
      });
    }

    // 7. Invalid `draw ... as <unknown>` style normalization
    const drawRes = repairInvalidDrawStyle(line);
    if (drawRes.fixed) {
      line = drawRes.text;
      fixesApplied.push({
        id: `style-${lineNo}`,
        line: lineNo,
        labelEn: `Normalized draw style \`${drawRes.oldStyle}\` → \`${drawRes.newStyle}\``,
        labelAr: `تصحيح نمط الرسم \`${drawRes.oldStyle}\` ← \`${drawRes.newStyle}\``,
      });
    }

    // 8. Balance unclosed `(` / `[` on unambiguous single-line calls
    const parenRes = balanceSingleLineDelimiters(line);
    if (parenRes.fixed) {
      line = parenRes.text;
      fixesApplied.push({
        id: `paren-${lineNo}`,
        line: lineNo,
        labelEn: "Closed unmatched bracket/parenthesis",
        labelAr: "إغلاق قوس غير مغلق",
      });
    }

    // Open block scope after inspecting this line
    if (BLOCK_OPEN_RE.test(trimmed) && !isInlineSingleLineBlock(trimmed) && !BLOCK_CLOSE_RE.test(trimmed)) {
      scopeStack.push(new Set<string>());
    }

    return line;
  });

  // 9. Missing header (`no_header` error) → prepend `indicator "Untitled" overlay`
  if (!hasHeader && isNoHeaderError) {
    outLines.unshift('indicator "Untitled" overlay', "");
    fixesApplied.unshift({
      id: "header-1",
      line: 1,
      labelEn: 'Prepended missing `indicator "Untitled" overlay` header',
      labelAr: 'إضافة الترويسة المفقودة `indicator "Untitled" overlay`',
    });
  }

  const repairedCode = outLines.join("\n");
  return {
    repairedCode,
    fixesApplied,
    changed: repairedCode !== source.replace(/\r\n?/g, "\n"),
  };
}
