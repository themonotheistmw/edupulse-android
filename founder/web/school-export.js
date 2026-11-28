function createSchoolExport(code, records, exportedAt) {
  if (!code || !records || typeof records !== 'object') throw Error('School data unavailable.');
  const { sheetsSyncConfig, ...school } = records;
  return { formatVersion:1, schoolCode:code, exportedAt, school };
}
