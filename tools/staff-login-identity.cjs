'use strict';

// Keep the Cloud Shell recovery tool aligned with Founder buildAuthEmail().
// Matches only one named identifier segment; never accepts other schools/domains.
function slug(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function expectedRole(email, schoolId) {
  const normalized = String(email || '').trim().toLowerCase();
  const school = slug(schoolId);
  if (!school) return null;
  if (new RegExp('^admin\\.' + school + '(?:\\.[a-z0-9]+)?@edupulse\\.app$').test(normalized)) return 'admin';
  if (new RegExp('^teacher\\.' + school + '\\.[a-z0-9]+@edupulse\\.app$').test(normalized)) return 'teacher';
  if (new RegExp('^accountant\\.' + school + '\\.[a-z0-9]+@edupulse\\.app$').test(normalized)) return 'accountant';
  return null;
}

module.exports = { slug, expectedRole };
