function newerSchoolRelease(candidate, installed) {
  const parse = value => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(value))?.slice(1).map(Number);
  const a = parse(candidate), b = parse(installed);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

function watchSchoolReleases(installed) {
  const banner = document.getElementById('schoolRelease');
  const repository = 'themonotheistmw/edupulsedownload';
  let nextCheck = 0;
  async function check() {
    if (document.hidden || Date.now() < nextCheck) return;
    nextCheck = Date.now() + 15 * 60 * 1000;
    try {
      const response = await fetch('https://api.github.com/repos/' + repository + '/releases/latest', {credentials:'omit'});
      if (!response.ok) return;
      const release = await response.json();
      if (release.draft || release.prerelease || !newerSchoolRelease(release.tag_name,installed)) return;
      const version = release.tag_name.replace(/^v/,'');
      const apk = release.assets.find(asset => asset.state === 'uploaded' && asset.size > 0 &&
        ['app-release.apk','EduPulse-School-' + version + '.apk'].includes(asset.name));
      if (!apk) return;
      banner.href = 'https://github.com/' + repository + '/releases/download/' + release.tag_name + '/' + apk.name;
      banner.textContent = 'Update available · Download EduPulse School ' + version;
      banner.hidden = false;
    } catch { /* Retry on the next foreground or periodic check. */ }
  }
  check();
  document.addEventListener('visibilitychange',check);
  window.addEventListener('online',check);
  window.setInterval(check,15 * 60 * 1000);
}
