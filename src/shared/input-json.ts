export function inputObject(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('需要 JSON 对象');
  // JSON.parse validates syntax. Scan string tokens followed by a colon in each object scope.
  const stack: Set<string>[] = [];
  for (const [token] of text.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)) {
    if (token === '{') stack.push(new Set());
    else if (token === '}') stack.pop();
    else if (token.endsWith(':')) {
      const key: string = JSON.parse(token.slice(0, -1));
      const keys = stack[stack.length - 1];
      if (keys.has(key)) throw Error('重复键 ' + key);
      keys.add(key);
    }
  }
  return value as Record<string, unknown>;
}
