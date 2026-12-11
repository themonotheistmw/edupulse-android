function newerSchoolRelease(candidate, installed) {
  const parse = value => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(value))?.slice(1).map(Number);
  const a = parse(candidate), b = parse(installed);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
// Play editions never fetch or offer a sideloaded APK. The store controls updates.
function watchSchoolReleases(installed) {
  const banner=document.getElementById('schoolRelease');
  if(banner){banner.hidden=true;banner.removeAttribute('href');}
  const login=document.getElementById('loginScreen');
  if(login&&!document.getElementById('privacyRequestPlay')){
    const link=document.createElement('a');
    link.id='privacyRequestPlay';
    link.href='mailto:mhwani61@gmail.com?subject=EduPulse%20privacy%20or%20account%20deletion%20request';
    link.textContent='Privacy / Request account or data deletion';
    link.className='block text-center text-xs underline text-slate-600 dark:text-slate-300 p-3';
    (login.firstElementChild||login).appendChild(link);
  }
}
