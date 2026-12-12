import path from 'node:path';

/** Resolve an app://bundle resource into one of the explicitly exposed source roots. */
export function resolveAppResourcePath(pathname, roots) {
  try {
    const decoded = decodeURIComponent(String(pathname || ''));
    const relativeUrlPath = decoded.replace(/^[\\/]+/, '');
    const namespace = relativeUrlPath.split(/[\\/]/, 1)[0].toLowerCase();
    const hasNamespace = namespace !== 'renderer'
      && Object.prototype.hasOwnProperty.call(roots, namespace);
    const root = path.resolve(hasNamespace ? roots[namespace] : roots.renderer);
    const relativePath = hasNamespace
      ? relativeUrlPath.slice(namespace.length).replace(/^[\\/]+/, '')
      : relativeUrlPath;
    const filePath = path.resolve(root, path.normalize(relativePath));
    const fromRoot = path.relative(root, filePath);

    if (
      fromRoot === '..'
      || fromRoot.startsWith(`..${path.sep}`)
      || path.isAbsolute(fromRoot)
    ) return null;

    return filePath;
  } catch {
    return null;
  }
}
