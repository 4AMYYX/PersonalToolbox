const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

export function parseVersion(input) {
  const raw = String(input || '').trim().replace(/^v/i, '');
  const match = raw.match(SEMVER_PATTERN);
  if (!match) throw new Error(`版本号不合法：${input}`);
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] || ''
  };
}

export function formatVersion(version) {
  const base = `${version.major}.${version.minor}.${version.patch}`;
  return version.prerelease ? `${base}-${version.prerelease}` : base;
}

export function bumpVersion(current, type) {
  const version = parseVersion(current);

  if (type === 'patch') return formatVersion({ ...version, patch: version.patch + 1, prerelease: '' });
  if (type === 'minor') return formatVersion({ ...version, minor: version.minor + 1, patch: 0, prerelease: '' });
  if (type === 'major') return formatVersion({ ...version, major: version.major + 1, minor: 0, patch: 0, prerelease: '' });

  const explicit = parseVersion(type);
  return formatVersion(explicit);
}

export function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] > b[key] ? 1 : -1;
  }
  if (a.prerelease === b.prerelease) return 0;
  if (!a.prerelease) return 1;
  if (!b.prerelease) return -1;
  return a.prerelease.localeCompare(b.prerelease);
}
