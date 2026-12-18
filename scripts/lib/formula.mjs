/**
 * Tiny, safe arithmetic formula evaluator used for custom wealth guidelines.
 * It never uses eval/Function: only numbers, variables, + - * / %, parentheses
 * and a small set of math functions are accepted.
 */

const FUNCTIONS = {
    abs: Math.abs,
    ceil: Math.ceil,
    clamp: (value, min, max) => Math.min(max, Math.max(min, value)),
    floor: Math.floor,
    max: Math.max,
    min: Math.min,
    round: Math.round,
    sqrt: Math.sqrt,
};

/**
 * Split a formula into tokens.
 * @param {string} input
 * @returns {Array<{ type: string, value: string|number }>}
 */
function tokenize(input) {
    const tokens = [];
    let index = 0;
    while (index < input.length) {
        const char = input[index];
        if (/\s/.test(char)) {
            index++;
        } else if (/[0-9.]/.test(char)) {
            const start = index;
            while (index < input.length && /[0-9.]/.test(input[index])) index++;
            const value = Number(input.slice(start, index));
            if (!Number.isFinite(value)) throw new Error("Invalid number");
            tokens.push({ type: "number", value });
        } else if (/[a-zA-Z_]/.test(char)) {
            const start = index;
            while (index < input.length && /[a-zA-Z0-9_]/.test(input[index])) index++;
            tokens.push({ type: "identifier", value: input.slice(start, index) });
        } else if ("+-*/%(),".includes(char)) {
            tokens.push({ type: char === "(" || char === ")" || char === "," ? "paren" : "op", value: char });
            index++;
        } else {
            throw new Error(`Unexpected character: ${char}`);
        }
    }
    return tokens;
}

/**
 * Evaluate an arithmetic expression.
 * @param {string} expression
 * @param {Record<string, number>} [variables]
 * @returns {number|null} The result, or null if the formula is invalid
 */
export function evaluateFormula(expression, variables = {}) {
    try {
        const tokens = tokenize(String(expression ?? ""));
        let index = 0;
        const peek = () => tokens[index];
        const next = () => tokens[index++];

        const parseExpression = () => {
            let value = parseTerm();
            while (peek()?.type === "op" && (peek().value === "+" || peek().value === "-")) {
                const operator = next().value;
                const right = parseTerm();
                value = operator === "+" ? value + right : value - right;
            }
            return value;
        };

        const parseTerm = () => {
            let value = parseUnary();
            while (peek()?.type === "op" && ["*", "/", "%"].includes(peek().value)) {
                const operator = next().value;
                const right = parseUnary();
                if (operator === "*") value *= right;
                else if (operator === "/") value = right === 0 ? Number.NaN : value / right;
                else value = right === 0 ? Number.NaN : value % right;
            }
            return value;
        };

        const parseUnary = () => {
            if (peek()?.type === "op" && (peek().value === "+" || peek().value === "-")) {
                const operator = next().value;
                const value = parseUnary();
                return operator === "-" ? -value : value;
            }
            return parsePrimary();
        };

        const parsePrimary = () => {
            const token = next();
            if (!token) return Number.NaN;
            if (token.type === "number") return token.value;
            if (token.type === "identifier") {
                if (peek()?.value === "(") {
                    next();
                    const args = [];
                    if (peek()?.value !== ")") {
                        args.push(parseExpression());
                        while (peek()?.value === ",") {
                            next();
                            args.push(parseExpression());
                        }
                    }
                    if (next()?.value !== ")") return Number.NaN;
                    const fn = FUNCTIONS[String(token.value).toLowerCase()];
                    return fn ? fn(...args) : Number.NaN;
                }
                const value = Number(variables[token.value]);
                return Number.isFinite(value) ? value : Number.NaN;
            }
            if (token.value === "(") {
                const value = parseExpression();
                return next()?.value === ")" ? value : Number.NaN;
            }
            return Number.NaN;
        };

        const result = parseExpression();
        if (index !== tokens.length || !Number.isFinite(result)) return null;
        return result;
    } catch {
        return null;
    }
}
