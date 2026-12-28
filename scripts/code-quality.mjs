import { SyntaxKind } from 'typescript/unstable/ast';
import { API, SignatureKind } from 'typescript/unstable/sync';
import {
  isExpressionStatement,
  isBinaryExpression,
  isParenthesizedExpression,
  isConditionalExpression,
  isVoidExpression,
  isAwaitExpression,
  isCallExpression,
  isPropertyAccessExpression,
} from 'typescript/unstable/ast/is';
import { withResourceCleanup } from './resource-cleanup.ts';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promiseFiles, typedFiles } from './quality-files.mjs';

/** @param {import('typescript/unstable/sync').Project} project @param {string[]} files */
export function floatingPromises(project, files) {
  const checker = project.checker;
  /** @type {{file:string,line:number,column:number,message:string}[]} */
  const problems = [];
  /** @param {import('typescript/unstable/sync').Type | undefined} type @param {import('typescript/unstable/ast').Node} location @returns {boolean} */
  const promise = (type, location) => {
    if (!type) throw new Error('Compiler did not provide the expression type');
    if (type.isUnionType()) return type.getTypes().some((item) => promise(item, location));
    if (type.isTypeReference() && (checker.isArrayType(type) || checker.isTupleType(type)))
      return checker.getTypeArguments(type).some((item) => promise(item, location));
    const then = checker.getPropertyOfType(type, 'then');
    return (
      !!then &&
      checker.getSignaturesOfType(
        checker.getTypeOfSymbolAtLocation(then, location),
        SignatureKind.Call,
      ).length > 0
    );
  };
  for (const file of files) {
    const source = project.program.getSourceFile(path.resolve(file));
    if (!source) throw new Error('Promise check source is absent: ' + file);
    /** @param {import('typescript/unstable/ast').Expression} expression @returns {boolean} */
    const unhandled = (expression) => {
      if (isParenthesizedExpression(expression)) return unhandled(expression.expression);
      if (isVoidExpression(expression) || isAwaitExpression(expression)) return false;
      if (
        isBinaryExpression(expression) &&
        [
          SyntaxKind.CommaToken,
          SyntaxKind.AmpersandAmpersandToken,
          SyntaxKind.BarBarToken,
          SyntaxKind.QuestionQuestionToken,
        ].includes(expression.operatorToken.kind)
      )
        return unhandled(expression.left) || unhandled(expression.right);
      if (isConditionalExpression(expression))
        return (
          unhandled(expression.condition) ||
          unhandled(expression.whenTrue) ||
          unhandled(expression.whenFalse)
        );
      const errorHandler =
        isCallExpression(expression) && isPropertyAccessExpression(expression.expression)
          ? expression.expression.name.text === 'catch'
            ? expression.arguments[0]
            : expression.expression.name.text === 'then'
              ? expression.arguments[1]
              : undefined
          : undefined;
      const handlerType = errorHandler && checker.getTypeAtLocation(errorHandler);
      const handled =
        !!handlerType && checker.getSignaturesOfType(handlerType, SignatureKind.Call).length > 0;
      return !handled && promise(checker.getTypeAtLocation(expression), expression);
    };
    /** @param {import('typescript/unstable/ast').Node} node */
    const visit = (node) => {
      if (isExpressionStatement(node) && unhandled(node.expression)) {
        const position = source.getLineAndCharacterOfPosition(node.expression.getStart(source));
        problems.push({
          file,
          line: position.line + 1,
          column: position.character + 1,
          message:
            'Promise needs await, return, an error handler, or an explicit void ownership decision.',
        });
      }
      node.forEachChild(visit);
    };
    visit(source);
  }
  return problems;
}

/** @param {import('typescript/unstable/sync').Project} project @param {string[]} files */
export function explicitAny(project, files) {
  /** @type {{file:string,line:number,column:number,message:string}[]} */
  const problems = [];
  for (const file of files) {
    const source = project.program.getSourceFile(path.resolve(file));
    if (!source) throw new Error('Typed source is absent: ' + file);
    /** @param {import('typescript/unstable/ast').Node} node */
    const visit = (node) => {
      if (node.kind === SyntaxKind.AnyKeyword) {
        const position = source.getLineAndCharacterOfPosition(node.getStart(source));
        problems.push({
          file,
          line: position.line + 1,
          column: position.character + 1,
          message:
            'Business DTO/state requires a concrete type or validated unknown; explicit any is not allowed.',
        });
      }
      node.forEachChild(visit);
    };
    visit(source);
  }
  return problems;
}

/** Retry only the public close API: a failed snapshot-release RPC disposes its
 * local snapshot first, so the next close can reach the owned client shutdown.
 * Even a successful retry preserves the initial cleanup failure. */
/** @param {{close():void}} api */
export function closeCompiler(api) {
  try {
    api.close();
  } catch (primary) {
    try {
      api.close();
    } catch (secondary) {
      throw new AggregateError([primary, secondary], 'Compiler close and retry failed', {
        cause: primary,
      });
    }
    throw primary;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // The pinned native TS 7 API starts its own compiler. Always close it, including
  // parse/type lookup failures; never leave an analysis process behind.
  const api = new API({ cwd: process.cwd() });
  await withResourceCleanup(async () => {
    const snapshot = api.updateSnapshot({ openProjects: ['tsconfig.json'] });
    const project = snapshot.getProject(path.resolve('tsconfig.json'));
    if (!project) throw new Error('TypeScript project did not open');
    const problems = [
      ...floatingPromises(project, promiseFiles),
      ...explicitAny(project, typedFiles),
    ];
    for (const problem of problems)
      console.error(`${problem.file}:${problem.line}:${problem.column} ${problem.message}`);
    if (problems.length) process.exitCode = 1;
  }, [() => closeCompiler(api)]);
}
