const REQUIRED_CREDENTIALS = [
  ['token', 'X-JOS-Access-Token'],
  ['appKey', 'X-JOS-App-Key'],
  ['secret', 'X-JOS-App-Secret']
];

function getSystemValue(rows, kind) {
  const row = rows.find((item) => item?.kind === kind);
  return row ? String(row.value ?? '').trim() : '';
}

function getRawSystemValue(rows, kind) {
  const row = rows.find((item) => item?.kind === kind);
  return row ? String(row.value ?? '') : '';
}

function isStandardBeijingTimestamp(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth[month - 1]
    && hour <= 23 && minute <= 59 && second <= 59;
}

function validateTimestamp(row, value) {
  const controlType = row?.controlType || 'timestamp13';
  const valid = controlType === 'timestamp13'
    ? /^\d{13}$/.test(value)
    : controlType === 'timestamp10'
      ? /^\d{10}$/.test(value)
      : controlType === 'standardTimestamp'
        ? isStandardBeijingTimestamp(value)
        : false;
  if (!valid) throw new Error(`X-JOS-Timestamp 格式无效（${controlType}）`);
}

export function validateJdRequestPayload({ headerRows = [] } = {}) {
  for (const [kind, label] of REQUIRED_CREDENTIALS) {
    if (!getSystemValue(headerRows, kind)) throw new Error(`请先填写 ${label}`);
  }
  validateTimestamp(headerRows.find((row) => row?.kind === 'timestamp'), getRawSystemValue(headerRows, 'timestamp'));
}
