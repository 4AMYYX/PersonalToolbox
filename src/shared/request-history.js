/** Pure snapshot conversion: missing legacy fields stay missing, never use editor state. */
export function createHistorySnapshot(request, response = {}) {
  return structuredClone({
    version: 1,
    request: request ? { pathParams: [], ...request } : null,
    response: {
      status: Number(response.status) || 0,
      statusText: response.statusText || '',
      headers: response.headers || {},
      body: response.body ?? '',
      ms: Number(response.ms) || 0,
      size: Number(response.size) || 0,
      finalUrl: response.finalUrl || request?.url || '',
      redirected: Boolean(response.redirected),
      error: response.error?.message || ''
    }
  });
}

export function historyDetailSnapshot(entry, snapshot) {
  if (snapshot?.version === 1) {
    return {
      ...(snapshot.request || {}),
      history: true,
      incomplete: !snapshot.request,
      sentAt: snapshot.request?.sentAt ?? entry.at,
      method: snapshot.request?.method ?? entry.method,
      url: snapshot.request?.url ?? entry.url,
      response: structuredClone(snapshot.response || {}),
      responseBody: snapshot.response?.body,
      recordedFields: snapshot.request ? Object.keys(snapshot.request) : [],
      apiName: entry.apiName
    };
  }
  const legacyBodyRecorded = Object.hasOwn(entry, 'body') && !entry.snapshotAvailable && !entry.snapshotRef;
  return {
    history: true, incomplete: true, apiName: entry.apiName,
    url: entry.url, method: entry.method, sentAt: entry.at,
    body: legacyBodyRecorded ? entry.body : undefined,
    response: { status: entry.status, ms: entry.ms, error: entry.error },
    recordedFields: ['url', 'method', 'sentAt', ...(legacyBodyRecorded ? ['body'] : [])]
  };
}
