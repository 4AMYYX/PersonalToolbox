const KEYWORDS = new Set(['abstract','assert','break','case','catch','class','const','continue','default','do','else','enum','extends','final','finally','for','if','implements','import','instanceof','interface','native','new','package','private','protected','public','return','static','strictfp','super','switch','synchronized','this','throw','throws','transient','try','volatile','while','record','sealed','permits','yield','var']);
const TYPES = new Set(['boolean','byte','char','double','float','int','long','short','void']);
const ATOMS = new Set(['false','null','true']);

export function registerJavaMode(CodeMirror) {
  if (CodeMirror.modes['toolbox-java']) return;
  CodeMirror.defineMode('toolbox-java', () => ({
    startState: () => ({ blockComment: false, textBlock: false }),
    token(stream, state) {
      if (stream.eatSpace()) return null;
      if (state.blockComment) {
        if (stream.skipTo('*/')) { stream.match('*/'); state.blockComment = false; }
        else stream.skipToEnd();
        return 'comment';
      }
      if (state.textBlock) {
        if (stream.skipTo('"""')) { stream.match('"""'); state.textBlock = false; }
        else stream.skipToEnd();
        return 'string';
      }
      if (stream.match('//')) { stream.skipToEnd(); return 'comment'; }
      if (stream.match('/*')) { state.blockComment = true; return 'comment'; }
      if (stream.match('"""')) { state.textBlock = true; return 'string'; }
      if (stream.match(/"(?:\\.|[^"\\])*"?/)) return 'string';
      if (stream.match(/'(?:\\.|[^'\\])*'?/)) return 'string-2';
      if (stream.match(/@[A-Za-z_$][\w$]*/)) return 'meta';
      if (stream.match(/(?:0[xX][\da-fA-F_]+(?:\.[\da-fA-F_]*)?(?:[pP][+-]?[\d_]+)?|0[bB][01_]+|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?[\d_]+)?)[fFdDlL]?/)) return 'number';
      if (stream.match(/[A-Za-z_$][\w$]*/)) {
        const word = stream.current();
        if (KEYWORDS.has(word)) return 'keyword';
        if (TYPES.has(word)) return 'type';
        if (ATOMS.has(word)) return 'atom';
        if (/^[A-Z]/.test(word)) return 'type';
        return null;
      }
      if (stream.match(/(?:>>>?=|<<=?|>>=?|&&|\|\||==|!=|<=|>=|\+\+|--|->|::|[+*/%&|^~!=<>?:=-])/)) return 'operator';
      if (stream.match(/[{}()[\]]/)) return 'bracket';
      stream.next();
      return null;
    }
  }));
  CodeMirror.defineMIME('text/x-java', 'toolbox-java');
}
