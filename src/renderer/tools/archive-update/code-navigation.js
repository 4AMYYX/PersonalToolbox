const RESERVED = new Set(['assert', 'catch', 'do', 'else', 'for', 'if', 'new', 'return', 'switch', 'throw', 'try', 'while', 'synchronized']);

function maskNonCode(source) {
  const chars = source.split('');
  let state = 'code';
  for (let i = 0; i < chars.length; i += 1) {
    const current = chars[i], next = chars[i + 1];
    if (state === 'line') { if (current === '\n') state = 'code'; else chars[i] = ' '; }
    else if (state === 'block') {
      if (current === '*' && next === '/') { chars[i] = chars[i + 1] = ' '; i += 1; state = 'code'; }
      else if (current !== '\n') chars[i] = ' ';
    } else if (state === 'string' || state === 'char') {
      if (current === '\\') { chars[i] = ' '; if (next !== undefined) { if (next !== '\n') chars[i + 1] = ' '; i += 1; } }
      else if ((state === 'string' && current === '"') || (state === 'char' && current === "'")) { chars[i] = ' '; state = 'code'; }
      else if (current !== '\n') chars[i] = ' ';
    } else if (state === 'text') {
      if (current === '"' && next === '"' && chars[i + 2] === '"') { chars[i] = chars[i + 1] = chars[i + 2] = ' '; i += 2; state = 'code'; }
      else if (current !== '\n') chars[i] = ' ';
    } else if (current === '/' && next === '/') { chars[i] = chars[i + 1] = ' '; i += 1; state = 'line'; }
    else if (current === '/' && next === '*') { chars[i] = chars[i + 1] = ' '; i += 1; state = 'block'; }
    else if (current === '"' && next === '"' && chars[i + 2] === '"') { chars[i] = chars[i + 1] = chars[i + 2] = ' '; i += 2; state = 'text'; }
    else if (current === '"') { chars[i] = ' '; state = 'string'; }
    else if (current === "'") { chars[i] = ' '; state = 'char'; }
  }
  return chars.join('');
}

function argumentCount(text, open) {
  let parens = 1, brackets = 0, braces = 0, commas = 0, hasValue = false;
  for (let i = open + 1; i < text.length; i += 1) {
    const char = text[i];
    if (char === '(') parens += 1;
    else if (char === ')') {
      parens -= 1;
      if (parens === 0) return hasValue ? commas + 1 : 0;
    } else if (char === '[') brackets += 1;
    else if (char === ']') brackets = Math.max(0, brackets - 1);
    else if (char === '{') braces += 1;
    else if (char === '}') braces = Math.max(0, braces - 1);
    else if (char === ',' && parens === 1 && brackets === 0 && braces === 0) commas += 1;
    else if (parens === 1 && brackets === 0 && braces === 0 && !/\s/.test(char)) hasValue = true;
  }
  return -1;
}

function findMethodDeclarations(code, classNames) {
  const declarations = new Map();
  const start = /^[\t ]*([^\n]*?\b([A-Za-z_$][\w$]*)\s*\()/gm;
  let match;
  while ((match = start.exec(code))) {
    const name = match[2];
    const prefix = match[1].slice(0, match[1].lastIndexOf(name)).trim();
    const first = prefix.split(/\s+/)[0] || '';
    if (RESERVED.has(first) || prefix.endsWith('.') || (!prefix && !classNames.has(name))) continue;
    const open = start.lastIndex - 1;
    let depth = 0, close = -1;
    for (let i = open; i < code.length; i += 1) {
      if (code[i] === '(') depth += 1;
      else if (code[i] === ')' && --depth === 0) { close = i; break; }
    }
    if (close < 0 || !/^\s*(?:throws\s+[\w.$,\s]+)?\s*[;{]/.test(code.slice(close + 1))) continue;
    const startOffset = match.index + match[0].indexOf(name);
    const line = code.slice(0, startOffset).split('\n').length - 1;
    const overloads = declarations.get(name) || [];
    overloads.push({ line, start: startOffset, arity: argumentCount(code, open) });
    declarations.set(name, overloads);
  }
  return declarations;
}

function occurrences(source, masked, name) {
  const found = [];
  let index = 0;
  while ((index = source.indexOf(name, index)) !== -1) {
    const before = source[index - 1] || '', after = source[index + name.length] || '';
    if (!/[\w$]/.test(before) && !/[\w$]/.test(after) && masked.slice(index, index + name.length) === name) found.push(index);
    index += name.length;
  }
  return found;
}

function classMethods(item) {
  return (item.methods || []).map(value => {
    const slash = value.lastIndexOf('/');
    return slash < 0 ? { name: value, arity: -1 } : { name: value.slice(0, slash), arity: Number(value.slice(slash + 1)) };
  });
}

function methodOwner(candidates, name, arity) {
  if (!candidates?.length) return null;
  for (const candidate of candidates) {
    const methods = classMethods(candidate);
    if (methods.some(method => method.name === name && (method.arity < 0 || method.arity === arity))) return candidate;
  }
  // Some archive nodes may not have been indexed with method metadata yet.
  // Keep a unique class candidate linkable; destination source parsing still
  // validates that the requested declaration can be shown before navigating.
  return candidates.length === 1 && classMethods(candidates[0]).length === 0 ? candidates[0] : null;
}

export function createCodeNavigation(editor, onNavigate) {
  let marks = [], targets = new Map(), declarations = new Map(), classDeclarations = new Map(), currentId = '';
  function clear() { for (const mark of marks) mark.clear(); marks = []; targets.clear(); declarations.clear(); classDeclarations.clear(); }
  function mark(source, masked, text, target) {
    if (!text) return;
    for (const offset of occurrences(source, masked, text)) {
      const marker = editor.markText(editor.posFromIndex(offset), editor.posFromIndex(offset + text.length),
        { className: 'decompile-linkable', attributes: { title: target.kind === 'class' ? '跳转到类' : '跳转到方法' } });
      targets.set(marker, target); marks.push(marker);
    }
  }
  function setSource(source, classIndex, nodeId) {
    clear(); currentId = nodeId;
    const masked = maskNonCode(source);
    const classesByName = new Map();
    for (const item of classIndex) { const list = classesByName.get(item.name) || []; list.push(item); classesByName.set(item.name, list); }
    const simpleIdentifiers = new Set([...masked.matchAll(/[A-Za-z_$][\w$]*/g)].map(item => item[0]));
    const qualifiedIdentifiers = new Set([...masked.matchAll(/[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+/g)].map(item => item[0]));
    const packageName = masked.match(/^\s*package\s+([\w.]+)\s*;/m)?.[1] || '';
    const classNames = new Set([...masked.matchAll(/\b(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/g)].map(item => item[1]));
    const simpleTargets = new Map();
    const staticTargets = new Map();
    for (const imported of masked.matchAll(/^\s*import\s+(?!static\b)([\w.$]+)\s*;/gm)) {
      const candidates = classesByName.get(imported[1]);
      if (candidates?.length) simpleTargets.set(imported[1].split('.').at(-1), candidates);
    }
    for (const imported of masked.matchAll(/^\s*import\s+(?!static\b)([\w.]+)\.\*\s*;/gm)) {
      const prefix = imported[1] + '.';
      for (const [name, candidates] of classesByName) if (name.startsWith(prefix) && !name.slice(prefix.length).includes('.') && simpleIdentifiers.has(name.slice(prefix.length))) simpleTargets.set(name.slice(prefix.length), candidates);
    }
    for (const imported of masked.matchAll(/^\s*import\s+static\s+([\w.$]+)\.([A-Za-z_$][\w$]*)\s*;/gm)) {
      const candidates = classesByName.get(imported[1]);
      if (candidates?.length) staticTargets.set(imported[2], candidates);
    }
    for (const imported of masked.matchAll(/^\s*import\s+static\s+([\w.$]+)\.\*\s*;/gm)) {
      const candidates = classesByName.get(imported[1]);
      if (!candidates?.length) continue;
      for (const method of classMethods(candidates[0])) if (!staticTargets.has(method.name)) staticTargets.set(method.name, candidates);
    }
    if (packageName) for (const [name, candidates] of classesByName) if (name.startsWith(packageName + '.') && !name.slice(packageName.length + 1).includes('.') && simpleIdentifiers.has(name.slice(packageName.length + 1))) simpleTargets.set(name.slice(packageName.length + 1), candidates);
    for (const [name, candidates] of classesByName) {
      const destination = candidates.find(item => item.id !== nodeId);
      if (destination && qualifiedIdentifiers.has(name)) mark(source, masked, name, { kind: 'class', id: destination.id, name });
    }
    for (const [name, candidates] of simpleTargets) {
      const destination = candidates.find(item => item.id !== nodeId);
      if (destination && simpleIdentifiers.has(name)) mark(source, masked, name, { kind: 'class', id: destination.id, name: destination.name });
    }

    const foundClasses = [...masked.matchAll(/\b(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/g)];
    for (const match of foundClasses) {
      const name = match[1], offset = match.index + match[0].lastIndexOf(name);
      classDeclarations.set(name, { line: masked.slice(0, offset).split('\n').length - 1, start: offset });
    }
    declarations = findMethodDeclarations(masked, classNames);
    const importedTypes = simpleTargets;
    const variableTypes = new Map();
    for (const declaration of masked.matchAll(/\b([A-Za-z_$][\w$]*)\s+([A-Za-z_$][\w$]*)\s*(?=[=;,])/g)) {
      const candidates = importedTypes.get(declaration[1]);
      if (candidates?.length) variableTypes.set(declaration[2], candidates);
    }
    const linkedCalls = new Set();
    // CFR may keep the declaring class fully qualified when the archive has
    // no compilation classpath (for example example.deep.HelperFactory.make).
    // Keep the whole receiver so cross-JAR symbols still resolve in that form.
    for (const call of masked.matchAll(/\b([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/g)) {
      const receiver = call[1], name = call[2];
      const candidates = classesByName.get(receiver) || importedTypes.get(receiver) || variableTypes.get(receiver);
      if (!candidates) continue;
      const open = call.index + call[0].lastIndexOf('('), arity = argumentCount(masked, open);
      const item = methodOwner(candidates, name, arity);
      if (!item) continue;
      const offset = call.index + call[0].indexOf(name);
      const marker = editor.markText(editor.posFromIndex(offset), editor.posFromIndex(offset + name.length),
        { className: 'decompile-linkable', attributes: { title: `跳转到 ${item.name}.${name}` } });
      targets.set(marker, { kind: 'method', classId: item.id, className: item.name, methodName: name, arity });
      marks.push(marker); linkedCalls.add(offset);
    }
    for (const [name, candidates] of staticTargets) {
      for (const offset of occurrences(source, masked, name)) {
        let open = offset + name.length;
        while (/\s/.test(masked[open] || '')) open += 1;
        if (masked[open] !== '(') continue;
        const arity = argumentCount(masked, open);
        const item = methodOwner(candidates, name, arity);
        if (!item || linkedCalls.has(offset)) continue;
        const marker = editor.markText(editor.posFromIndex(offset), editor.posFromIndex(offset + name.length),
          { className: 'decompile-linkable', attributes: { title: `跳转到 ${item.name}.${name}` } });
        targets.set(marker, { kind: 'method', classId: item.id, className: item.name, methodName: name, arity });
        marks.push(marker); linkedCalls.add(offset);
      }
    }
    for (const [name, overloads] of declarations) {
      for (const offset of occurrences(source, masked, name)) {
        let open = offset + name.length;
        while (/\s/.test(masked[open] || '')) open += 1;
        if (masked[open] !== '(' || overloads.some(item => item.start === offset)) continue;
        const arity = argumentCount(masked, open);
        const declaration = overloads.find(item => item.arity === arity) || (overloads.length === 1 ? overloads[0] : null);
        if (!declaration || linkedCalls.has(offset)) continue;
        const marker = editor.markText(editor.posFromIndex(offset), editor.posFromIndex(offset + name.length),
          { className: 'decompile-linkable', attributes: { title: `跳转到方法 ${name}` } });
        targets.set(marker, { kind: 'method', nodeId: currentId, methodName: name, arity, line: declaration.line }); marks.push(marker);
      }
    }
  }
  function getLocation(position) {
    const scroll = editor.getScrollInfo();
    return { nodeId: currentId, line: position?.line ?? editor.getCursor().line, ch: position?.ch ?? editor.getCursor().ch, scrollTop: scroll.top, scrollLeft: scroll.left };
  }
  function goToMethod(name, arity = -1) {
    const overloads = declarations.get(name) || [];
    const declaration = overloads.find(item => item.arity === arity) || (overloads.length === 1 ? overloads[0] : null);
    if (!declaration) return false;
    editor.setCursor({ line: declaration.line, ch: 0 }); editor.scrollIntoView({ line: declaration.line, ch: 0 }, 80); editor.focus(); return true;
  }
  function goToClass(name) {
    const simple = String(name || '').split('.').at(-1);
    const declaration = classDeclarations.get(simple);
    if (!declaration) return false;
    editor.setCursor({ line: declaration.line, ch: 0 }); editor.scrollIntoView({ line: declaration.line, ch: 0 }, 80); editor.focus(); return true;
  }
  function onMouseDown(event) {
    if (event.button !== 0) return;
    const position = editor.coordsChar({ left: event.clientX, top: event.clientY });
    const marker = editor.findMarksAt(position).find(item => targets.has(item));
    if (!marker) return;
    event.preventDefault(); event.stopPropagation();
    onNavigate(targets.get(marker), getLocation(position));
  }
  editor.getWrapperElement().addEventListener('mousedown', onMouseDown, true);
  return { setSource, goToMethod, goToClass, getLocation, clear, destroy() { clear(); editor.getWrapperElement().removeEventListener('mousedown', onMouseDown, true); } };
}
