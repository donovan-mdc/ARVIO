// Babel plugin: rewrites RegExp("pattern", "flags") / new RegExp(...) calls whose
// arguments are string literals and use regex features Chromium 53 lacks
// (\p{...} property escapes, the s and v flags). Minifiers emit this call form
// for regex literals, which the stock Babel regex plugins never see.
const rewritePattern = require("regexpu-core");
module.exports = function regexpStrings({ types: t }) {
  function visit(path) {
    const { node } = path;
    if (!t.isIdentifier(node.callee, { name: "RegExp" })) return;
    const [patternNode, flagsNode] = node.arguments;
    if (!t.isStringLiteral(patternNode) || (flagsNode && !t.isStringLiteral(flagsNode))) return;
    const pattern = patternNode.value;
    const flags = flagsNode ? flagsNode.value : "";
    const modern = /\\[pP]\{/.test(pattern) || /[sv]/.test(flags);
    if (!modern) return;
    if (/\(\?<[A-Za-z_$]/.test(pattern)) throw path.buildCodeFrameError("Named groups in RegExp() strings are not supported by the legacy build");
    const rewritten = rewritePattern(pattern, flags, {
      unicodePropertyEscapes: "transform", unicodeSetsFlag: "transform", dotAllFlag: "transform", unicodeFlag: flags.includes("u") ? undefined : undefined
    });
    patternNode.value = rewritten;
    patternNode.extra = undefined;
    if (flagsNode) {
      flagsNode.value = flags.replace(/[sv]/g, "").replace("v", "u") + (flags.includes("v") && !flags.includes("u") ? "u" : "");
      flagsNode.extra = undefined;
    }
  }
  return { visitor: { CallExpression: visit, NewExpression: visit } };
};
