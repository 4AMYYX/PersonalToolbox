let parameterSession = {
  headers: null,
  queriesByApi: {},
  timestampMode: null
};

function cloneRows(rows) {
  return Array.isArray(rows) ? rows.map((row) => ({ ...row })) : [];
}

export function getParameterSession() {
  return {
    headers: parameterSession.headers ? cloneRows(parameterSession.headers) : null,
    timestampMode: parameterSession.timestampMode,
    queriesByApi: Object.fromEntries(
      Object.entries(parameterSession.queriesByApi).map(([apiId, rows]) => [apiId, cloneRows(rows)])
    )
  };
}

export function saveHeaderSession(rows, timestampMode = parameterSession.timestampMode) {
  parameterSession = { ...parameterSession, headers: cloneRows(rows), timestampMode };
}

export function saveQuerySession(apiId, rows) {
  const key = String(apiId || '__general__');
  parameterSession = {
    ...parameterSession,
    queriesByApi: { ...parameterSession.queriesByApi, [key]: cloneRows(rows) }
  };
}

export function clearParameterSession() {
  parameterSession = { headers: null, queriesByApi: {}, timestampMode: null };
}
